import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './db';
import { createMedia } from './media';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';

const providers = () => {
  const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
  return createProviderService(db, createSecretStore(db, { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() }));
};

describe('media', () => {
  it('needs a key for voice input', async () => {
    await expect(createMedia(providers(), () => 'http://127.0.0.1:1').transcribe(Buffer.from('x'), 'audio/webm')).rejects.toThrow(/OpenAI or Groq/);
  });

  it('falls back to a local Automatic1111 server, and explains when none is running', async () => {
    let body = '';
    const server = createServer((req, res) => {
      req.on('data', (c: Buffer) => (body += c));
      req.on('end', () => res.end(JSON.stringify({ images: ['AAAA'] })));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const img = await createMedia(providers(), () => url).generateImage('a cat', true);
    expect(img).toMatchObject({ base64: 'AAAA', providerId: 'automatic1111' });
    expect(JSON.parse(body).prompt).toBe('a cat');
    server.close();
    await expect(createMedia(providers(), () => 'http://127.0.0.1:1').generateImage('x', true)).rejects.toThrow(/local-only/);
  });

  it('edits an image with Automatic1111 img2img', async () => {
    let path = '';
    let body = '';
    const server = createServer((req, res) => {
      path = req.url ?? '';
      req.on('data', (c: Buffer) => (body += c));
      req.on('end', () => res.end(JSON.stringify({ images: ['BBBB'] })));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const img = await createMedia(providers(), () => url).editImage('make it purple', Buffer.from('png-bytes'), 'image/png', true);
    expect(img).toMatchObject({ base64: 'BBBB', providerId: 'automatic1111' });
    expect(path).toBe('/sdapi/v1/img2img');
    expect(JSON.parse(body)).toMatchObject({ prompt: 'make it purple', init_images: [Buffer.from('png-bytes').toString('base64')] });
    server.close();
  });

});
