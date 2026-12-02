import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cpus, freemem, totalmem } from 'node:os';
import {
  fitFor,
  type CatalogEntry,
  type ChatProvider,
  type Fit,
  type Hardware,
  type InstalledModel,
  type LocalStatus,
  type UnifiedChatRequest,
  type UnifiedChunk,
} from '@zer0bot/core';
import type { ChatHistoryItem, GbnfJsonSchema, Llama, LlamaContext, LlamaEmbeddingContext, LlamaModel } from 'node-llama-cpp';
import { CATALOG, hfDownloadUrl, hfFileInfo } from './catalog';
import { Downloader } from './downloader';

/** Shown as the provider name for models running inside zer0bot. */
export const BUILTIN_ID = 'builtin';
const DEFAULT_CONTEXT = 8192;

/** GPU/RAM exhaustion from llama.cpp (Vulkan, CUDA, Metal) or node-llama-cpp's own checks. */
export const isOutOfMemory = (err: unknown) =>
  /OutOf(Device|Host)Memory|out of (device |video |gpu )?memory|failed to allocate|cudaMalloc|InsufficientMemory|not enough (v?ram|memory)|too large for (the )?(available )?(v?ram|memory)/i.test(
    err instanceof Error ? err.message : String(err),
  );

/** Ways to load a model, most capable first. Each out-of-memory failure moves a model one step down. */
const LOAD_STEPS = [
  { gpuLayers: 'auto' as const, context: DEFAULT_CONTEXT, label: null },
  { gpuLayers: 'auto' as const, context: 4096, label: 'a shorter memory (4K context)' },
  { gpuLayers: 0, context: 4096, label: 'the CPU (slower)' },
];

export const OOM_MESSAGE =
  'This model doesn’t fit in your graphics memory right now. Close other apps that use the GPU (games, browsers with many tabs, other AI apps), or pick a smaller model in Settings → Local models.';

const slug = (s: string) => s.toLowerCase().replace(/\.gguf$/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/**
 * The built-in engine: downloads GGUF models, keeps one loaded at a time, and serves it as the
 * `builtin` chat provider. Everything runs in-process via node-llama-cpp (GPU when available).
 */
export function createLocalEngine(modelsDir: string, onStatus: (s: LocalStatus) => void, fetchImpl: typeof fetch = fetch) {
  mkdirSync(modelsDir, { recursive: true });
  const indexPath = join(modelsDir, 'models.json');
  let llama: Promise<Llama> | null = null;
  let loaded: { id: string; model: LlamaModel; context: LlamaContext } | null = null;
  let loading: string | null = null;
  /** Embedding model, loaded on demand and kept alongside the chat model (it's small). */
  let embedder: { id: string; model: LlamaModel; ctx: LlamaEmbeddingContext } | null = null;
  let loadError: string | null = null;
  /** Per model: which LOAD_STEPS entry last worked (after out-of-memory failures). */
  const step = new Map<string, number>();
  const retried = new WeakSet<AbortSignal>();

  const readIndex = (): InstalledModel[] => {
    try {
      return (JSON.parse(readFileSync(indexPath, 'utf8')) as InstalledModel[]).filter((m) => existsSync(m.path));
    } catch {
      return [];
    }
  };
  const writeIndex = (models: InstalledModel[]) => writeFileSync(indexPath, JSON.stringify(models, null, 2));
  const addInstalled = (m: InstalledModel) => writeIndex([...readIndex().filter((x) => x.id !== m.id), m]);

  const status = (): LocalStatus => ({ loaded: loaded?.id ?? null, loading, loadError, downloads: downloader.states() });
  const emit = () => onStatus(status());

  const downloader = new Downloader(
    () => emit(),
    (job) => {
      const cat = CATALOG.find((c) => c.id === job.id);
      addInstalled({
        id: job.id,
        name: job.name,
        path: job.dest,
        size: statSync(job.dest).size,
        sha256: job.sha256,
        source: cat ? 'catalog' : 'huggingface',
        catalogId: cat?.id,
        addedAt: Date.now(),
      });
      emit();
    },
    fetchImpl,
  );

  const getLlama = () =>
    (llama ??= import('node-llama-cpp').then(({ getLlama, LlamaLogLevel }) => getLlama({ gpu: 'auto', logLevel: LlamaLogLevel.error })));

  async function hardware(): Promise<Hardware> {
    const base = { ramTotal: totalmem(), ramFree: freemem(), cpuCores: cpus().length };
    try {
      const l = await getLlama();
      const vram = l.gpu ? await l.getVramState() : { total: 0, used: 0, free: 0, unifiedSize: 0 };
      // Vulkan on Windows reports dedicated + shared memory as "total"; only dedicated is fast.
      const shared = vram.unifiedSize ?? 0;
      const dedicated = Math.max(0, vram.total - shared);
      return {
        ...base,
        gpu: l.gpu,
        gpuNames: l.gpu ? await l.getGpuDeviceNames() : [],
        vramTotal: dedicated,
        vramFree: Math.max(0, dedicated - vram.used),
        vramShared: shared,
      };
    } catch {
      return { ...base, gpu: false, gpuNames: [], vramTotal: 0, vramFree: 0, vramShared: 0 };
    }
  }

  async function unload() {
    const current = loaded;
    loaded = null;
    if (current) {
      await current.context.dispose();
      await current.model.dispose();
    }
    emit();
  }

  async function load(modelId: string) {
    if (loaded?.id === modelId) return;
    const entry = readIndex().find((m) => m.id === modelId);
    if (!entry) throw new Error('Model not installed');
    loading = modelId;
    loadError = null;
    emit();
    try {
      await unload();
      const l = await getLlama();
      for (let i = step.get(modelId) ?? 0; ; i++) {
        const s = LOAD_STEPS[i]!;
        let model: LlamaModel | null = null;
        try {
          model = await l.loadModel({ modelPath: entry.path, gpuLayers: s.gpuLayers });
          const context = await model.createContext({ contextSize: { max: s.context }, sequences: 2 });
          loaded = { id: modelId, model, context };
          step.set(modelId, i);
          if (s.label) console.warn(`[local] ${modelId} loaded on ${s.label} after running out of graphics memory`);
          break;
        } catch (err) {
          await model?.dispose().catch(() => {});
          if (!isOutOfMemory(err) || i === LOAD_STEPS.length - 1) throw err;
          await disposeEmbedder(); // frees VRAM for the chat model; reloads on the next knowledge search
        }
      }
    } catch (err) {
      loadError = isOutOfMemory(err) ? OOM_MESSAGE : err instanceof Error ? err.message : String(err);
      throw isOutOfMemory(err) ? new Error(OOM_MESSAGE) : err;
    } finally {
      loading = null;
      emit();
    }
  }

  /**
   * Unified history → node-llama-cpp chat history. Tool calls and their results become function-call
   * items inside the model turn (how node-llama-cpp expects them). Images are noted, not shown.
   */
  function toHistory(req: UnifiedChatRequest): ChatHistoryItem[] {
    const out: ChatHistoryItem[] = req.system ? [{ type: 'system', text: req.system }] : [];
    const textOf = (content: UnifiedChatRequest['messages'][number]['content']) =>
      content
        .map((p) =>
          p.type === 'text' ? p.text
          : p.type === 'file' ? `<file name="${p.name}">\n${p.text}\n</file>`
          : p.type === 'image' ? '[image attached: this local model cannot see images]'
          : '',
        )
        .filter(Boolean)
        .join('\n\n');
    const msgs = req.messages;
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i]!;
      if (m.role === 'tool') continue; // folded into the preceding model turn
      if (m.role === 'user') {
        out.push({ type: 'user', text: textOf(m.content) });
        continue;
      }
      const results = msgs[i + 1]?.role === 'tool' ? msgs[i + 1]!.content : [];
      const calls = m.content.flatMap((p) => (p.type === 'tool_call' ? [p] : []));
      const text = textOf(m.content);
      out.push({
        type: 'model',
        response: [
          ...(text ? [text] : []),
          ...calls.map((c) => {
            const r = results.find((x) => x.type === 'tool_result' && x.toolCallId === c.id);
            return { type: 'functionCall' as const, name: c.name, params: safeJson(c.arguments), result: r?.type === 'tool_result' ? r.content : '(no result)' };
          }),
        ],
      });
    }
    return out;
  }


  const provider: ChatProvider = {
    id: BUILTIN_ID,
    displayName: 'On this computer',
    authMethods: ['none'],
    // Tool calls are grammar-constrained, so even small models produce valid calls.
    supports: { vision: false, tools: true, reasoning: true, json: false, embeddings: false, audio: false },

    async listModels() {
      return readIndex().filter((m) => CATALOG.find((c) => c.id === m.catalogId)?.kind !== 'embedding').map((m) => {
        const cat = CATALOG.find((c) => c.id === m.catalogId);
        return {
          id: m.id,
          providerId: BUILTIN_ID,
          displayName: m.name,
          contextWindow: Math.min(cat?.contextWindow ?? DEFAULT_CONTEXT, DEFAULT_CONTEXT),
          knowledge: cat?.knowledge,
          capabilities: { vision: false, tools: true, reasoning: false, local: true },
        };
      });
    },

    async *streamChat(req, _creds, signal): AsyncGenerator<UnifiedChunk> {
      let started = false;
      try {
        if (loaded?.id !== req.model) await load(req.model);
        const ctx = loaded!.context;
        const { LlamaChat } = await import('node-llama-cpp');
        const sequence = ctx.getSequence();
        const chat = new LlamaChat({ contextSequence: sequence, autoDisposeSequence: true });
        const history = toHistory(req);
        const queue: UnifiedChunk[] = [];
        let wake: (() => void) | null = null;
        let finished = false;
        const push = (c: UnifiedChunk) => {
          queue.push(c);
          wake?.();
        };
        const done = chat
          .generateResponse(history, {
            signal,
            stopOnAbortSignal: true,
            maxTokens: req.maxTokens,
            temperature: req.temperature,
            // Discourage repeating recent tokens; chat-stream.ts stops any loop that still happens.
            repeatPenalty: { lastTokens: 128, penalty: 1.12, frequencyPenalty: 0.1, presencePenalty: 0.05 },
            ...(req.tools?.length && {
              functions: Object.fromEntries(req.tools.map((t) => [t.name, { description: t.description, params: toGbnfSchema(t.parameters) }])),
            }),
            onResponseChunk: (chunk) => {
              if (!chunk.text) return;
              if (chunk.type === 'segment' && chunk.segmentType === 'thought') push({ type: 'reasoning', delta: chunk.text });
              else if (chunk.type !== 'segment') push({ type: 'text', delta: chunk.text });
            },
          })
          .finally(() => {
            // Mark finished before waking, so the loop below can't go back to sleep.
            finished = true;
            wake?.();
          });
        done.catch(() => {}); // surfaced by `await done` below
        while (!finished || queue.length) {
          if (!queue.length) await new Promise<void>((r) => (wake = r));
          wake = null;
          if (queue.length) started = true;
          while (queue.length) yield queue.shift()!;
        }
        const res = await done;
        const calls = 'functionCalls' in res ? (res.functionCalls ?? []) : [];
        calls.forEach((c, i) => {
          queue.push({ type: 'tool_call', id: `call_${Date.now().toString(36)}_${i}`, name: c.functionName, arguments: JSON.stringify(dropNulls(c.params ?? {})) });
        });
        while (queue.length) yield queue.shift()!;
        const meter = sequence.tokenMeter;
        yield { type: 'usage', inputTokens: meter.usedInputTokens, outputTokens: meter.usedOutputTokens };
        chat.dispose();
        const reason = res.metadata.stopReason;
        yield { type: 'finish', reason: calls.length ? 'tool_calls' : reason === 'abort' ? 'aborted' : reason === 'maxTokens' ? 'length' : 'stop' };
      } catch (err) {
        if (signal.aborted) return yield { type: 'finish', reason: 'aborted' };
        // Ran out of graphics memory mid-reply (long chats grow the cache): step down and retry once, if nothing was shown yet.
        const level = step.get(req.model) ?? 0;
        if (isOutOfMemory(err) && !started && !retried.has(signal) && level < LOAD_STEPS.length - 1) {
          retried.add(signal);
          step.set(req.model, level + 1);
          await unload();
          return yield* provider.streamChat(req, _creds, signal);
        }
        yield { type: 'error', message: isOutOfMemory(err) ? OOM_MESSAGE : err instanceof Error ? err.message : String(err) };
        yield { type: 'finish', reason: 'error' };
      }
    },
  };

  async function disposeEmbedder() {
    const e = embedder;
    embedder = null;
    if (e) {
      await e.ctx.dispose();
      await e.model.dispose();
    }
  }

  /** Installed embedding models (for knowledge search). */
  const embeddingModels = () => readIndex().filter((m) => CATALOG.find((c) => c.id === m.catalogId)?.kind === 'embedding');

  /** Embeds texts with a local embedding model. `mode` adds the task prefixes nomic models expect. */
  async function embed(modelId: string, texts: string[], mode: 'document' | 'query'): Promise<number[][]> {
    if (embedder?.id !== modelId) {
      const entry = readIndex().find((m) => m.id === modelId);
      if (!entry) throw new Error('Embedding model not installed');
      await disposeEmbedder();
      const l = await getLlama();
      const model = await l.loadModel({ modelPath: entry.path, gpuLayers: 'auto' });
      embedder = { id: modelId, model, ctx: await model.createEmbeddingContext({ contextSize: 2048 }) };
    }
    const prefix = modelId.startsWith('nomic') ? (mode === 'query' ? 'search_query: ' : 'search_document: ') : '';
    const out: number[][] = [];
    for (const t of texts) out.push([...(await embedder.ctx.getEmbeddingFor(prefix + t.slice(0, 6000))).vector]);
    return out;
  }

  return {
    provider,
    embed,
    embeddingModels,
    hardware,
    status,
    load,
    unload,

    async catalog(): Promise<(CatalogEntry & { fit: Fit; installed: boolean })[]> {
      const hw = await hardware();
      const installed = new Set(readIndex().map((m) => m.catalogId));
      return CATALOG.map((c) => ({ ...c, fit: fitFor(c.size, hw), installed: installed.has(c.id) }));
    },

    installed: readIndex,

    async download(input: { catalogId: string } | { repo: string; file: string }) {
      const cat = 'catalogId' in input ? CATALOG.find((c) => c.id === input.catalogId) : undefined;
      if ('catalogId' in input && !cat) throw new Error('Unknown model');
      const repo = cat?.repo ?? (input as { repo: string }).repo;
      const file = cat?.file ?? (input as { file: string }).file;
      const id = cat?.id ?? slug(`${repo.split('/')[1]}-${basename(file)}`);
      const info = await hfFileInfo(repo, file, fetchImpl);
      downloader.start({
        id,
        name: cat?.name ?? basename(file, '.gguf'),
        url: hfDownloadUrl(repo, file),
        dest: join(modelsDir, `${id}.gguf`),
        sha256: info.sha256,
        size: info.size,
      });
      emit();
      return { id };
    },
    pause: (id: string) => downloader.pause(id),
    resume: (id: string) => downloader.resume(id),
    cancel: (id: string) => downloader.cancel(id),
    waitForDownload: (id: string) => downloader.wait(id),

    /** Adds a GGUF from disk. Files outside the models folder are copied in so they can't vanish. */
    importFile(path: string): InstalledModel {
      if (!/\.gguf$/i.test(path)) throw new Error('Choose a .gguf model file');
      const id = slug(basename(path));
      const dest = join(modelsDir, `${id}.gguf`);
      if (path !== dest) copyFileSync(path, dest);
      const m: InstalledModel = { id, name: basename(path, '.gguf'), path: dest, size: statSync(dest).size, sha256: null, source: 'import', addedAt: Date.now() };
      addInstalled(m);
      emit();
      return m;
    },

    async remove(modelId: string) {
      if (loaded?.id === modelId) await unload();
      const m = readIndex().find((x) => x.id === modelId);
      if (m) rmSync(m.path, { force: true });
      writeIndex(readIndex().filter((x) => x.id !== modelId));
      emit();
    },

    async dispose() {
      await unload();
      if (embedder) await embedder.model.dispose();
      if (llama) await (await llama).dispose();
    },
  };
}

export type LocalEngine = ReturnType<typeof createLocalEngine>;

const safeJson = (s: string): unknown => {
  try {
    return JSON.parse(s || '{}');
  } catch {
    return {};
  }
};

/**
 * Tool JSON Schemas → the subset node-llama-cpp can turn into a grammar (type, properties, items,
 * enum, description). Anything unsupported becomes a plain string. The grammar makes every property
 * required, so optional ones (`optional`) may also be null; nulls are stripped before the tool runs.
 */
export function toGbnfSchema(schema: unknown, optional = false): GbnfJsonSchema {
  const s = (schema ?? {}) as Record<string, unknown>;
  const description = typeof s['description'] === 'string' ? { description: s['description'] } : {};
  if (Array.isArray(s['enum']) && s['enum'].every((v) => ['string', 'number', 'boolean'].includes(typeof v) || v === null)) {
    return { enum: [...(s['enum'] as (string | number | boolean | null)[]), ...(optional ? [null] : [])], ...description };
  }
  const type = s['type'];
  if (type === 'object') {
    const props = (s['properties'] ?? {}) as Record<string, unknown>;
    const required = new Set(Array.isArray(s['required']) ? (s['required'] as string[]) : []);
    return { type: 'object', properties: Object.fromEntries(Object.entries(props).map(([k, v]) => [k, toGbnfSchema(v, !required.has(k))])), ...description };
  }
  if (type === 'array') return { type: 'array', items: toGbnfSchema(s['items']), ...description };
  if (type === 'string' || type === 'number' || type === 'integer' || type === 'boolean') return { type: optional ? [type, 'null'] : type, ...description };
  return { type: optional ? ['string', 'null'] : 'string', ...description };
}

/** Drops null-valued keys (the grammar's stand-in for "not given"). */
export const dropNulls = (v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => [k, dropNulls(x)])) : v;
