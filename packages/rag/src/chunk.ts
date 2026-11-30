export interface Chunk {
  text: string;
  /** Where it came from, for citations: "page 3", "Introduction", … */
  location: string | null;
}

export interface ChunkOptions {
  /** Target chunk size in characters (≈ 250 tokens at 1000). */
  size?: number;
  /** Characters repeated from the end of the previous chunk, so facts aren't cut in half. */
  overlap?: number;
}

const PAGE = /^\[Page (\d+)\]$/;
const HEADING = /^#{1,6}\s+(.+)$/;

/**
 * Semantic + size-based chunking: splits on page markers and headings first (so a chunk never
 * mixes two pages or sections), then packs paragraphs up to `size`, splitting oversized
 * paragraphs on sentence boundaries, with a small overlap between consecutive chunks.
 */
export function chunkText(text: string, { size = 1000, overlap = 150 }: ChunkOptions = {}): Chunk[] {
  // 1. Sections: runs of paragraphs sharing one location.
  const sections: { location: string | null; paras: string[] }[] = [];
  let location: string | null = null;
  let current: string[] = [];
  const flush = () => {
    if (current.length) sections.push({ location, paras: current });
    current = [];
  };
  for (const block of text.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const para = block.trim();
    if (!para) continue;
    const firstLine = para.split('\n')[0]!.trim();
    const page = PAGE.exec(firstLine);
    if (page) {
      flush();
      location = `page ${page[1]}`;
      const rest = para.split('\n').slice(1).join('\n').trim();
      if (rest) current.push(rest);
      continue;
    }
    const heading = HEADING.exec(firstLine);
    if (heading && !location?.startsWith('page')) {
      flush();
      location = heading[1]!.trim().slice(0, 80);
    }
    current.push(para);
  }
  flush();

  // 2. Pack each section into size-limited chunks.
  const out: Chunk[] = [];
  for (const sec of sections) {
    const pieces = sec.paras.flatMap((p) => (p.length <= size ? [p] : splitLong(p, size)));
    let buf = '';
    for (const piece of pieces) {
      if (buf && buf.length + piece.length + 2 > size) {
        out.push({ text: buf, location: sec.location });
        // Only carry as much overlap as still fits next to the incoming piece.
        buf = tail(buf, Math.min(overlap, size - piece.length - 2));
      }
      buf = buf ? `${buf}\n\n${piece}` : piece;
    }
    if (buf.trim()) out.push({ text: buf, location: sec.location });
  }
  return out.filter((c) => c.text.trim().length > 20 || out.length === 1);
}

/** Splits an oversized paragraph on sentence ends, falling back to hard cuts. */
function splitLong(p: string, size: number): string[] {
  const sentences = p.match(/[^.!?\n]+[.!?]*\s*/g) ?? [p];
  const out: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf && buf.length + s.length > size) {
      out.push(buf.trim());
      buf = '';
    }
    if (s.length > size) {
      for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
      continue;
    }
    buf += s;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

/** The last `n` characters, starting at a word boundary. */
function tail(s: string, n: number): string {
  if (n <= 0 || s.length <= n) return n > 0 ? s : '';
  const cut = s.slice(-n);
  const space = cut.search(/\s/);
  return (space >= 0 ? cut.slice(space + 1) : cut).trimStart();
}
