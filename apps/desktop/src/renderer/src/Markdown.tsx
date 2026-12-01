import { memo, useContext, useEffect, useId, useState } from 'react';
import type { Options } from 'react-markdown';

type PluggableList = NonNullable<Options['remarkPlugins']>;
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Download, PanelRight } from 'lucide-react';
import { CanvasContext } from './Canvas';
import type { HighlighterCore } from 'shiki/core';
import { api } from './api';

// --- Shiki: JS regex engine (no WASM, so the strict CSP stays intact), languages loaded on demand.
let highlighter: Promise<HighlighterCore> | null = null;
async function getHighlighter() {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, dark, light] = await Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
      import('shiki/themes/github-dark-default.mjs'),
      import('shiki/themes/github-light-default.mjs'),
    ]);
    return createHighlighterCore({ themes: [dark.default, light.default], langs: [], engine: createJavaScriptRegexEngine() });
  })();
  return highlighter;
}

async function highlight(code: string, lang: string): Promise<string | null> {
  const { bundledLanguages } = await import('shiki/langs');
  const hl = await getHighlighter();
  const id = (lang in bundledLanguages ? lang : null) as keyof typeof bundledLanguages | null;
  if (!id) return null;
  if (!hl.getLoadedLanguages().includes(id)) await hl.loadLanguage(bundledLanguages[id]);
  return hl.codeToHtml(code, { lang: id, themes: { dark: 'github-dark-default', light: 'github-light-default' }, defaultColor: false });
}

const EXT: Record<string, string> = {
  javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', tsx: 'tsx', jsx: 'jsx', python: 'py', py: 'py', rust: 'rs', go: 'go',
  java: 'java', csharp: 'cs', cs: 'cs', cpp: 'cpp', c: 'c', ruby: 'rb', php: 'php', swift: 'swift', kotlin: 'kt', bash: 'sh',
  sh: 'sh', shell: 'sh', powershell: 'ps1', json: 'json', yaml: 'yml', yml: 'yml', html: 'html', css: 'css', sql: 'sql', markdown: 'md', md: 'md',
};

const CodeBlock = memo(function CodeBlock({ code, lang, streaming }: { code: string; lang: string; streaming: boolean }) {
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const openCanvas = useContext(CanvasContext);

  useEffect(() => {
    let live = true;
    // While streaming, re-highlight at most every 250 ms.
    const t = setTimeout(() => void highlight(code, lang).then((h) => live && setHtml(h)).catch(() => {}), streaming ? 250 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [code, lang, streaming]);

  const copy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="code-block not-prose my-3 overflow-hidden rounded-xl border border-border bg-bg">
      <div className="flex items-center gap-1 border-b border-border px-3 py-1 text-xs text-muted">
        <span className="flex-1 font-mono">{lang || 'text'}</span>
        <button type="button" onClick={copy} aria-label="Copy code" className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-2 hover:text-fg">
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
        </button>
        <button
          type="button"
          onClick={() => void api.invoke('files:saveText', { defaultName: `snippet.${EXT[lang] ?? 'txt'}`, content: code })}
          aria-label="Save code as file"
          className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-2 hover:text-fg"
        >
          <Download size={12} /> Save
        </button>
        {openCanvas && !streaming && (
          <button type="button" onClick={() => openCanvas(code, lang || 'text')} aria-label="Open code in Canvas" className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-2 hover:text-fg">
            <PanelRight size={12} /> Canvas
          </button>
        )}
      </div>
      {html ? (
        // Shiki output is generated from escaped code tokens; it contains no user-controlled markup.
        <div className="shiki-wrap overflow-x-auto text-[0.8125rem]" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="overflow-x-auto px-4 py-3 text-[0.8125rem]"><code>{code}</code></pre>
      )}
    </div>
  );
});

function Mermaid({ code, streaming }: { code: string; streaming: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (streaming) return; // partial diagrams don't parse; render once complete
    let live = true;
    void (async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        const dark = matchMedia('(prefers-color-scheme: dark)').matches;
        // Labels use the app's text and surface colours so they meet contrast in every theme.
        const css = getComputedStyle(document.documentElement);
        const fg = css.getPropertyValue('--z-fg').trim();
        const surface = css.getPropertyValue('--z-surface-2').trim();
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: dark ? 'dark' : 'default',
          fontFamily: 'Inter Variable',
          themeVariables: { textColor: fg, labelTextColor: fg, edgeLabelBackground: surface, tertiaryTextColor: fg },
        });
        const out = await mermaid.render(`m${id}`, code);
        if (live) setSvg(out.svg);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [code, id, streaming]);

  if (svg) {
    // securityLevel 'strict' sanitizes the SVG with DOMPurify inside mermaid.
    return <div className="my-3 flex justify-center overflow-x-auto rounded-xl border border-border bg-bg p-4" dangerouslySetInnerHTML={{ __html: svg }} />;
  }
  return <CodeBlock code={code} lang="mermaid" streaming={streaming || !failed} />;
}

function SortableTable({ children }: { children?: React.ReactNode }) {
  return (
    <div className="my-3 overflow-x-auto">
      <table
        onClick={(e) => {
          // Click a header to sort by that column; click again to reverse.
          const th = (e.target as HTMLElement).closest('th');
          const table = e.currentTarget;
          const body = table.tBodies[0];
          if (!th || !body) return;
          const col = Array.from(th.parentElement!.children).indexOf(th);
          const dir = th.dataset.sort === 'asc' ? -1 : 1;
          table.querySelectorAll('th').forEach((h) => delete h.dataset.sort);
          th.dataset.sort = dir === 1 ? 'asc' : 'desc';
          const val = (r: HTMLTableRowElement) => r.cells[col]?.textContent?.trim() ?? '';
          const rows = Array.from(body.rows).sort((a, b) => {
            const [x, y] = [val(a), val(b)];
            const [nx, ny] = [Number(x.replace(/[$,%]/g, '')), Number(y.replace(/[$,%]/g, ''))];
            return dir * (!Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y));
          });
          body.append(...rows);
        }}
      >
        {children}
      </table>
    </div>
  );
}

// Math support (KaTeX + its CSS/fonts) loads only the first time a reply contains math.
type MathPlugins = { remark: PluggableList; rehype: PluggableList };
let mathPlugins: MathPlugins | null = null;
let mathLoading: Promise<MathPlugins> | null = null;
const loadMath = () =>
  (mathLoading ??= Promise.all([import('remark-math'), import('rehype-katex'), import('katex/dist/katex.min.css')]).then(([rm, rk]) => (mathPlugins = { remark: [rm.default], rehype: [rk.default] })));
/** `$…$`, `\(…\)` or `\[…\]`. */
const MATH = /\$|\\\(|\\\[/;

function useMath(text: string): MathPlugins | null {
  const needed = MATH.test(text);
  const [plugins, setPlugins] = useState(mathPlugins);
  useEffect(() => {
    if (needed && !plugins) void loadMath().then(setPlugins);
  }, [needed, plugins]);
  return needed ? plugins : null;
}

export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const math = useMath(text);
  const components: Components = {
    pre: ({ children }) => <>{children}</>,
    code({ className, children }) {
      const lang = /language-([\w+-]+)/.exec(className ?? '')?.[1]?.toLowerCase();
      const code = String(children ?? '').replace(/\n$/, '');
      if (!lang && !code.includes('\n')) return <code>{children}</code>;
      if (lang === 'mermaid') return <Mermaid code={code} streaming={streaming} />;
      return <CodeBlock code={code} lang={lang ?? ''} streaming={streaming} />;
    },
    table: SortableTable,
    a: ({ href, children }) => (
      <a href={href} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    ),
  };
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm, ...(math?.remark ?? [])]} rehypePlugins={math?.rehype ?? []} components={components}>
      {text}
    </ReactMarkdown>
  );
});
