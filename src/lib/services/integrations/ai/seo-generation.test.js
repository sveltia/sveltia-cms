import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getSelectedSeoModel, requestSeoApiKey } from '$lib/services/integrations/ai/seo-model';

import { generateSeoText } from './seo-generation';

const { generateSeoTextWithAi, load } = vi.hoisted(() => ({
  generateSeoTextWithAi: vi.fn(),
  load: vi.fn(),
}));

vi.mock('$lib/services/integrations/ai/seo-model', () => ({
  getSelectedSeoModel: vi.fn(),
  requestSeoApiKey: vi.fn(),
}));
vi.mock('$lib/services/integrations/ai/chunk', () => ({ aiServices: { load } }));

const request = /** @type {const} */ ({
  property: 'title',
  locale: 'fr',
  title: 'Hello',
  body: 'x'.repeat(10000),
});

describe('generateSeoText()', () => {
  beforeEach(() => {
    load.mockResolvedValue({ generateSeoTextWithAi });
    generateSeoTextWithAi.mockResolvedValue('Bonjour');
    vi.mocked(requestSeoApiKey).mockResolvedValue('key');
    vi.mocked(getSelectedSeoModel).mockReturnValue(
      /** @type {any} */ ({ service: 'service', model: 'model' }),
    );
  });

  it('should send the beginning of the body to the selected model', async () => {
    expect(await generateSeoText(request)).toBe('Bonjour');
    expect(generateSeoTextWithAi).toHaveBeenCalledExactlyOnceWith({
      service: 'service',
      model: 'model',
      apiKey: 'key',
      request: { ...request, body: 'x'.repeat(8000) },
      language: 'French',
    });
  });

  it('should do nothing when no API key is given', async () => {
    vi.mocked(requestSeoApiKey).mockResolvedValue(undefined);

    expect(await generateSeoText(request)).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
    expect(generateSeoTextWithAi).not.toHaveBeenCalled();
  });
});
