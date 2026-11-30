/** Worker thread: turns files into text so big PDFs never block the main process. */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parentPort } from 'node:worker_threads';
import { extractText } from './extract';

parentPort?.on('message', async ({ id, path }: { id: number; path: string }) => {
  try {
    const { text } = await extractText(basename(path), '', await readFile(path));
    parentPort?.postMessage({ id, text });
  } catch (err) {
    parentPort?.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
});
