import { locale } from '@sveltia/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getSelectedVisionModel, requestVisionApiKey } from '$lib/services/integrations/ai/vision';
import { transformImage } from '$lib/services/utils/media/image/transform';

import { analyzeImage } from './image-analysis';

const { analyzeImageWithAi, load } = vi.hoisted(() => ({
  analyzeImageWithAi: vi.fn(),
  load: vi.fn(),
}));

vi.mock('$lib/services/integrations/ai/vision', () => ({
  getSelectedVisionModel: vi.fn(),
  requestVisionApiKey: vi.fn(),
}));
vi.mock('$lib/services/integrations/ai/chunk', () => ({
  aiServices: { load },
}));
vi.mock('$lib/services/utils/media/image/transform', () => ({ transformImage: vi.fn() }));
vi.mock('@sveltia/utils/file', () => ({ encodeBase64: vi.fn(async () => 'AAAA') }));

const blob = new Blob(['a'], { type: 'image/png' });
const getImage = vi.fn();

describe('analyzeImage()', () => {
  beforeEach(() => {
    load.mockResolvedValue({ analyzeImageWithAi });
    locale.set('fr');
    getImage.mockResolvedValue(blob);
    vi.mocked(requestVisionApiKey).mockResolvedValue('key');
    vi.mocked(getSelectedVisionModel).mockReturnValue(
      /** @type {any} */ ({ service: 'service', model: 'model' }),
    );
    vi.mocked(transformImage).mockResolvedValue(new Blob(['b'], { type: 'image/webp' }));
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 1024, height: 512, close: vi.fn() })),
    );
  });

  it('should send a smaller copy of the image', async () => {
    analyzeImageWithAi.mockResolvedValue({ x: 10, y: 20 });

    expect(await analyzeImage(getImage, { property: 'focus' })).toEqual({ x: 10, y: 20 });
    expect(transformImage).toHaveBeenCalledWith(
      blob,
      expect.objectContaining({ format: 'webp', width: 1024, height: 1024 }),
    );
    expect(analyzeImageWithAi).toHaveBeenCalledWith({
      service: 'service',
      model: 'model',
      apiKey: 'key',
      image: { type: 'image/webp', data: 'AAAA', width: 1024, height: 512 },
      request: { property: 'focus' },
      languages: {},
    });
  });

  it('should give the languages of all the requests made at once', async () => {
    const request = {
      property: /** @type {const} */ ('all'),
      requests: [
        { property: /** @type {const} */ ('alt'), locales: ['en'] },
        { property: /** @type {const} */ ('description'), locales: ['en', 'fr'] },
        { property: /** @type {const} */ ('focus') },
      ],
    };

    await analyzeImage(getImage, request);

    expect(analyzeImageWithAi).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ request, languages: { en: 'English', fr: 'French' } }),
    );
  });

  it('should tell the languages to write in', async () => {
    await analyzeImage(getImage, { property: 'alt', locales: ['ja', 'x-unknown', '_default'] });

    const { languages } = analyzeImageWithAi.mock.calls[0][0];

    expect(languages.ja).toBe('Japanese');
    // The language of a site without i18n is taken to be that of the user interface
    expect(languages._default).toBe('French');
    expect(languages['x-unknown']).toEqual(expect.any(String));
  });

  it('should do nothing when no API key is given', async () => {
    vi.mocked(requestVisionApiKey).mockResolvedValue(undefined);

    expect(await analyzeImage(getImage, { property: 'focus' })).toBeUndefined();
    expect(getImage).not.toHaveBeenCalled();
    expect(analyzeImageWithAi).not.toHaveBeenCalled();
  });
});
