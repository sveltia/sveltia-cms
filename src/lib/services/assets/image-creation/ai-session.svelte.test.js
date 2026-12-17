// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { aiServices } from '$lib/services/integrations/ai/chunk';
import { prefs } from '$lib/services/user/prefs.svelte';

import { AiImageSession } from './ai-session.svelte';

vi.mock('$lib/services/integrations/ai/chunk', () => ({ aiServices: { load: vi.fn() } }));

const generateImage = vi.fn();
const image = { blob: new Blob(['image'], { type: 'image/webp' }) };
/** @type {AiImageSession} */
let session;

describe('AiImageSession', () => {
  beforeEach(() => {
    vi.mocked(aiServices.load).mockResolvedValue(/** @type {any} */ ({ generateImage }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    prefs.apiKeys = { openai: 'sk-test' };
    session = new AiImageSession();
    session.prompt = ' A cat ';
  });

  test('generates an image', async () => {
    generateImage.mockResolvedValueOnce(image);

    const request = session.generate('webp');

    expect(session.generating).toBe(true);
    await request;
    expect(session.generating).toBe(false);
    expect(session.file?.name).toMatch(/^ai-\d{8}-\d{6}\.webp$/);
    expect(session.file?.type).toBe('image/webp');
    expect(generateImage).toHaveBeenCalledWith({
      serviceId: 'openai',
      modelId: 'gpt-image-2.6-flare',
      apiKey: 'sk-test',
      prompt: 'A cat',
      format: 'webp',
      signal: expect.any(AbortSignal),
    });
  });

  test('names the image after the format returned by the service', async () => {
    generateImage.mockResolvedValueOnce({ blob: new Blob(['image'], { type: 'image/png' }) });
    await session.generate('webp');
    expect(session.file?.name).toMatch(/\.png$/);
    expect(session.file?.type).toBe('image/png');
  });

  test('keeps the last image if another one can’t be generated', async () => {
    generateImage.mockResolvedValueOnce(image);
    await session.generate('webp');

    const file = new File(['edited'], 'ai.webp');

    session.file = file;
    generateImage.mockResolvedValueOnce({ error: 'quota', message: 'No credits.' });
    await session.generate('webp');
    expect(session.error).toEqual({ type: 'quota', message: 'No credits.' });
    expect(session.file).toBe(file);

    vi.mocked(aiServices.load).mockRejectedValueOnce(new Error('offline'));
    await session.generate('webp');
    expect(session.error).toEqual({ type: 'failed' });
    expect(session.generating).toBe(false);
  });

  test('tells if an API key is needed', async () => {
    expect(session.keyRequired).toBe(false);
    generateImage.mockResolvedValueOnce({ error: 'invalid_key' });
    await session.generate('webp');
    expect(session.keyRequired).toBe(true);
    session.error = undefined;
    prefs.apiKeys = {};
    expect(session.keyRequired).toBe(true);
  });

  test('ignores a canceled request', async () => {
    generateImage.mockImplementationOnce(async () => {
      session.cancel();

      return image;
    });
    await session.generate('webp');
    expect(session.file).toBeUndefined();

    generateImage.mockImplementationOnce(async ({ signal }) => {
      session.cancel();
      signal.throwIfAborted();
    });
    await session.generate('webp');
    expect(session.error).toBeUndefined();
    expect(session.generating).toBe(false);
  });
});
