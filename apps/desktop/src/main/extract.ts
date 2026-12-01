import { strFromU8, unzipSync } from 'fflate';
import { MAX_FILE_TEXT } from '@zer0bot/core';

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|ya?ml|toml|ini|xml|html?|css|scss|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|swift|c|h|cpp|hpp|cs|php|sh|ps1|bat|sql|r|lua|dart|vue|svelte|log|env\.example)$/i;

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
  } else if (mimeType.startsWith('text/') || mimeType === 'application/json' || TEXT_EXT.test(name)) {
    text = data.toString('utf8');
  } else {
    throw new Error(`Can't read ${name}: attach text, code, PDF, Word, PowerPoint, Excel or image files.`);
  }
  text = text.replace(/\r\n/g, '\n').trim();
  return text.length > MAX_FILE_TEXT ? { text: text.slice(0, MAX_FILE_TEXT), truncated: true } : { text, truncated: false };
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
