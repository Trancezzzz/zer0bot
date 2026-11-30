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
  } else if (mimeType.startsWith('text/') || mimeType === 'application/json' || TEXT_EXT.test(name)) {
    text = data.toString('utf8');
  } else {
    throw new Error(`Can't read ${name}: attach text, code, PDF, DOCX, or image files.`);
  }
  text = text.replace(/\r\n/g, '\n').trim();
  return text.length > MAX_FILE_TEXT ? { text: text.slice(0, MAX_FILE_TEXT), truncated: true } : { text, truncated: false };
}
