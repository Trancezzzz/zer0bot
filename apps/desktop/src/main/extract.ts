import { strFromU8, unzipSync } from 'fflate';
import { MAX_FILE_TEXT } from '@zer0bot/core';

/** Text, code and config files by extension (plus well-known names without one, below). */
export const TEXT_EXT =
  /\.(txt|md|markdown|mdx|rst|adoc|tex|bib|csv|tsv|json|jsonc|json5|jsonl|ya?ml|toml|ini|cfg|conf|properties|env|xml|xsd|svg|html?|xhtml|css|scss|sass|less|styl|js|jsx|mjs|cjs|ts|tsx|mts|cts|astro|vue|svelte|py|pyi|pyw|rb|erb|go|mod|rs|java|kt|kts|scala|sc|groovy|gradle|clj|cljs|edn|ex|exs|erl|hrl|hs|ml|mli|fs|fsx|vb|swift|m|mm|c|h|cc|cxx|cpp|hpp|hh|ino|cs|csproj|sln|php|pl|pm|r|rmd|jl|lua|dart|zig|nim|v|sv|vhd|vhdl|asm|s|sol|move|cairo|sh|bash|zsh|fish|ps1|psm1|bat|cmd|sql|prisma|graphql|gql|proto|tf|tfvars|hcl|nix|dockerfile|cmake|make|mk|lock|log|diff|patch|srt|vtt|ics|tsbuildinfo|editorconfig|gitignore|gitattributes|dockerignore|npmrc|nvmrc|prettierrc|eslintrc|babelrc|htaccess)$/i;
const TEXT_NAMES = /^(dockerfile|containerfile|makefile|gnumakefile|rakefile|gemfile|procfile|vagrantfile|jenkinsfile|brewfile|license|licence|readme|changelog|authors|contributors|copying|notice|codeowners)(\.[\w-]+)?$/i;

/** Folders and files in a zip that are never worth reading (dependencies, build output, VCS data). */
const ZIP_SKIP = /(^|\/)(node_modules|\.git|\.svn|\.hg|__pycache__|\.venv|venv|\.next|\.nuxt|dist|build|out|target|bin|obj|\.idea|\.vscode|\.gradle|coverage|__MACOSX)\//i;
const ZIP_MAX_ENTRY = 1_000_000; // bytes per file
const ZIP_MAX_TOTAL = 50_000_000; // bytes uncompressed in all, so a zip bomb can't exhaust memory
const ZIP_MAX_FILES = 2000;

/** Looks like text: no NUL bytes in the first 8 KB and decodes as UTF-8. */
export function looksLikeText(data: Uint8Array): boolean {
  const head = data.subarray(0, 8192);
  // Binary formats are full of control bytes; text has almost none besides tab, newline, form feed and CR.
  let control = 0;
  for (const byte of head) if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13) control++;
  if (control > head.length * 0.01) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: head.length < data.length }); // stream: a character cut at 8 KB isn't an error
    return true;
  } catch {
    return false;
  }
}

const isTextName = (name: string) => {
  const base = name.split('/').pop() ?? name;
  return TEXT_EXT.test(base) || TEXT_NAMES.test(base) || /^\.[\w.-]+rc$/i.test(base);
};

/** Extracts plain text from an attached document so any model can read it. */
export async function extractText(name: string, mimeType: string, data: Buffer): Promise<{ text: string; truncated: boolean }> {
  let text: string;
  if (mimeType === 'application/pdf' || /\.pdf$/i.test(name)) {
    const { extractText: pdf, getDocumentProxy } = await import('unpdf');
    const doc = await getDocumentProxy(new Uint8Array(data));
    const { text: pages } = await pdf(doc, { mergePages: false });
    text = pages.map((t, i) => `[Page ${i + 1}]\n${t}`).join('\n\n');
  } else if (mimeType.includes('wordprocessingml') || /\.docx$/i.test(name)) {
    const mammoth = await import('mammoth');
    text = (await mammoth.extractRawText({ buffer: data })).value;
  } else if (mimeType.includes('presentationml') || /\.pptx$/i.test(name)) {
    text = pptxText(data);
  } else if (mimeType.includes('spreadsheetml') || /\.xlsx$/i.test(name)) {
    text = xlsxText(data);
  } else if (/\.ipynb$/i.test(name)) {
    text = notebookText(data.toString('utf8'));
  } else if (/zip/.test(mimeType) || /\.zip$/i.test(name)) {
    text = zipText(data);
  } else if (mimeType.startsWith('text/') || mimeType === 'application/json' || isTextName(name) || (!/^(audio|video|image|font)\//.test(mimeType) && looksLikeText(data))) {
    text = data.toString('utf8');
  } else {
    throw new Error(`Can't read ${name}: it looks like a binary file. Attach text, code, zip, PDF, Word, PowerPoint, Excel or image files.`);
  }
  text = text.replace(/\r\n/g, '\n').trim();
  return text.length > MAX_FILE_TEXT ? { text: text.slice(0, MAX_FILE_TEXT), truncated: true } : { text, truncated: false };
}

/** Jupyter notebook: cells in order, code in fenced blocks, outputs left out. */
export function notebookText(json: string): string {
  const nb = JSON.parse(json) as { cells?: { cell_type: string; source: string | string[] }[]; metadata?: { kernelspec?: { language?: string } } };
  const lang = nb.metadata?.kernelspec?.language ?? 'python';
  return (nb.cells ?? [])
    .map((c) => {
      const src = Array.isArray(c.source) ? c.source.join('') : c.source;
      return c.cell_type === 'code' ? '```' + lang + '\n' + src + '\n```' : src;
    })
    .join('\n\n');
}

/**
 * A zip (a project, a folder of documents): the file tree, then each readable file's text. Office
 * files and PDFs inside are noted but not opened; dependencies and build output are skipped.
 */
export function zipText(data: Uint8Array): string {
  let total = 0;
  let files = 0;
  const skipped: string[] = [];
  const zip = unzipSync(new Uint8Array(data), {
    filter: (f) => {
      if (f.name.endsWith('/') || ZIP_SKIP.test(f.name)) return false;
      files++;
      if (files > ZIP_MAX_FILES || f.originalSize > ZIP_MAX_ENTRY || total + f.originalSize > ZIP_MAX_TOTAL) {
        skipped.push(f.name);
        return false;
      }
      total += f.originalSize;
      return true;
    },
  });
  const names = Object.keys(zip).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const parts: string[] = [];
  const other: string[] = [];
  for (const n of names) {
    const bytes = zip[n]!;
    if (/\.ipynb$/i.test(n)) {
      try {
        parts.push(`=== ${n} ===\n${notebookText(strFromU8(bytes))}`);
        continue;
      } catch {
        /* fall through to plain text */
      }
    }
    if ((isTextName(n) || looksLikeText(bytes)) && !/\.(lock|min\.js|min\.css|map)$|package-lock\.json$/i.test(n)) parts.push(`=== ${n} ===\n${strFromU8(bytes)}`);
    else other.push(n);
  }
  const tree = [...names, ...skipped].sort().join('\n');
  return [
    `Zip archive: ${names.length + skipped.length} files (${parts.length} read as text${other.length ? `, ${other.length} binary or lock files listed only` : ''}${skipped.length ? `, ${skipped.length} too large or too many to read` : ''}).`,
    `Files:\n${tree}`,
    ...parts,
  ].join('\n\n');
}

const xmlText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const num = (path: string) => Number(/(\d+)\.xml$/.exec(path)?.[1] ?? 0);

/** Slide text in order, one block per slide (text runs live in <a:t>, paragraphs in <a:p>). */
export function pptxText(data: Uint8Array): string {
  const zip = unzipSync(new Uint8Array(data), { filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) });
  return Object.keys(zip)
    .sort((a, b) => num(a) - num(b))
    .map((k) => {
      const paras = strFromU8(zip[k]!)
        .split('</a:p>')
        .map((p) => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => xmlText(m[1]!)).join(''))
        .filter(Boolean);
      return `[Slide ${num(k)}]\n${paras.join('\n')}`;
    })
    .join('\n\n');
}

/** Each sheet as tab-separated rows (shared strings resolved; formulas show their cached values). */
export function xlsxText(data: Uint8Array): string {
  const zip = unzipSync(new Uint8Array(data), { filter: (f) => f.name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name) });
  const sharedXml = zip['xl/sharedStrings.xml'];
  const shared = sharedXml
    ? [...strFromU8(sharedXml).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText([...m[1]!.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join('')))
    : [];
  return Object.keys(zip)
    .filter((k) => k.startsWith('xl/worksheets/'))
    .sort((a, b) => num(a) - num(b))
    .map((k) => {
      const rows = [...strFromU8(zip[k]!).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) =>
        [...r[1]!.matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
          .map((c) => {
            const body = c[2] ?? '';
            const v = /<v>([^<]*)<\/v>/.exec(body)?.[1] ?? /<t[^>]*>([^<]*)<\/t>/.exec(body)?.[1] ?? '';
            return / t="s"/.test(c[1]!) ? (shared[Number(v)] ?? '') : xmlText(v);
          })
          .join('\t'),
      );
      return `[Sheet ${num(k)}]\n${rows.join('\n')}`;
    })
    .join('\n\n');
}
