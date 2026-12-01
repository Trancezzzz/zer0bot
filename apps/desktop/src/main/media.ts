import OpenAI, { toFile } from 'openai';
import type { ProviderService } from './providers-service';

/** Providers with an OpenAI-style audio transcription endpoint, in preference order. */
const STT = [
  { id: 'openai', baseURL: undefined, model: 'gpt-4o-mini-transcribe' },
  { id: 'groq', baseURL: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo' },
] as const;

const keyOf = (providers: ProviderService, id: string) => {
  try {
    return providers.get(id).creds.apiKey ?? null;
  } catch {
    return null;
  }
};

export function createMedia(providers: ProviderService, a1111Url: () => string) {
  return {
    /** Speech → text. Cloud only for now (local Whisper is a later optional download). */
    async transcribe(audio: Buffer, mimeType: string): Promise<string> {
      const p = STT.find((s) => keyOf(providers, s.id));
      if (!p) throw new Error('Voice input needs an OpenAI or Groq key (Settings → Providers).');
      const client = new OpenAI({ apiKey: keyOf(providers, p.id)!, baseURL: p.baseURL, maxRetries: 2, timeout: 60_000 });
      const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm';
      const r = await client.audio.transcriptions.create({ file: await toFile(audio, `speech.${ext}`, { type: mimeType }), model: p.model });
      return r.text.trim();
    },

    /**
     * Text → image. OpenAI when allowed and connected, otherwise a local Automatic1111 server.
     * `localOnly` chats never use the cloud.
     */
    async generateImage(prompt: string, localOnly: boolean): Promise<{ base64: string; mimeType: string; model: string; providerId: string }> {
      const key = localOnly ? null : keyOf(providers, 'openai');
      if (key) {
        const client = new OpenAI({ apiKey: key, maxRetries: 2, timeout: 180_000 });
        const r = await client.images.generate({ model: 'gpt-image-1', prompt, size: '1024x1024', n: 1 });
        const b64 = r.data?.[0]?.b64_json;
        if (!b64) throw new Error('The image service returned no image.');
        return { base64: b64, mimeType: 'image/png', model: 'gpt-image-1', providerId: 'openai' };
      }
      const base = a1111Url().replace(/\/+$/, '');
      let res: Response;
      try {
        res = await fetch(`${base}/sdapi/v1/txt2img`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt, steps: 25, width: 768, height: 768 }),
          signal: AbortSignal.timeout(300_000),
        });
      } catch {
        throw new Error(
          localOnly
            ? `This chat is local-only. Start Automatic1111 with --api at ${base} to generate images.`
            : `Connect OpenAI (Settings → Providers) or run Automatic1111 with --api at ${base} to generate images.`,
        );
      }
      if (!res.ok) throw new Error(`Automatic1111 returned ${res.status}.`);
      const j = (await res.json()) as { images?: string[] };
      if (!j.images?.[0]) throw new Error('Automatic1111 returned no image.');
      return { base64: j.images[0], mimeType: 'image/png', model: 'stable-diffusion', providerId: 'automatic1111' };
    },

    /** Image + instruction → edited image. Same provider rules as generateImage. */
    async editImage(prompt: string, image: Buffer, mimeType: string, localOnly: boolean): Promise<{ base64: string; mimeType: string; model: string; providerId: string }> {
      const key = localOnly ? null : keyOf(providers, 'openai');
      if (key) {
        const client = new OpenAI({ apiKey: key, maxRetries: 2, timeout: 180_000 });
        const r = await client.images.edit({ model: 'gpt-image-1', prompt, image: await toFile(image, `image.${mimeType.split('/')[1] ?? 'png'}`, { type: mimeType }) });
        const b64 = r.data?.[0]?.b64_json;
        if (!b64) throw new Error('The image service returned no image.');
        return { base64: b64, mimeType: 'image/png', model: 'gpt-image-1', providerId: 'openai' };
      }
      const base = a1111Url().replace(/\/+$/, '');
      let res: Response;
      try {
        res = await fetch(`${base}/sdapi/v1/img2img`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt, init_images: [image.toString('base64')], denoising_strength: 0.55, steps: 25 }),
          signal: AbortSignal.timeout(300_000),
        });
      } catch {
        throw new Error(
          localOnly
            ? `This chat is local-only. Start Automatic1111 with --api at ${base} to edit images.`
            : `Connect OpenAI (Settings → Providers) or run Automatic1111 with --api at ${base} to edit images.`,
        );
      }
      if (!res.ok) throw new Error(`Automatic1111 returned ${res.status}.`);
      const j = (await res.json()) as { images?: string[] };
      if (!j.images?.[0]) throw new Error('Automatic1111 returned no image.');
      return { base64: j.images[0], mimeType: 'image/png', model: 'stable-diffusion', providerId: 'automatic1111' };
    },
  };
}
