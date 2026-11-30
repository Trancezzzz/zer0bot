import { Worker } from 'node:worker_threads';
import workerPath from './knowledge-worker?modulePath';

/** Client for the extraction worker; one worker, requests matched by id. */
export function createExtractPool() {
  let worker: Worker | null = null;
  let nextId = 0;
  const pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
  const get = () => {
    if (worker) return worker;
    worker = new Worker(workerPath);
    worker.on('message', ({ id, text, error }: { id: number; text?: string; error?: string }) => {
      const p = pending.get(id);
      pending.delete(id);
      if (error !== undefined) p?.reject(new Error(error));
      else p?.resolve(text ?? '');
    });
    worker.on('error', (err) => {
      for (const p of pending.values()) p.reject(err);
      pending.clear();
      worker = null; // a crash restarts on the next request
    });
    return worker;
  };
  return {
    extract: (path: string) =>
      new Promise<string>((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        get().postMessage({ id, path });
      }),
    dispose: () => void worker?.terminate(),
  };
}
