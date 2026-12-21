import { beforeEach, describe, expect, test, vi } from 'vitest';

import { transformImage } from '$lib/services/utils/media/image/transform';

import { convertToFormat, getAcceptedFormats } from './format';

vi.mock('$lib/services/utils/media/image/transform', () => ({ transformImage: vi.fn() }));

const webp = new File(['webp'], 'ai-1.webp', { type: 'image/webp' });

describe('getAcceptedFormats()', () => {
  test('returns the formats the field accepts', () => {
    expect(getAcceptedFormats(undefined)).toEqual(['webp', 'png', 'jpeg']);
    expect(getAcceptedFormats('image/*')).toEqual(['webp', 'png', 'jpeg']);
    expect(getAcceptedFormats('image/jpeg,.png')).toEqual(['png', 'jpeg']);
    expect(getAcceptedFormats('.jpeg')).toEqual(['jpeg']);
  });

  test('returns all the formats if none is accepted', () => {
    expect(getAcceptedFormats('image/svg+xml')).toEqual(['webp', 'png', 'jpeg']);
  });
});

describe('convertToFormat()', () => {
  beforeEach(() => {
    vi.mocked(transformImage).mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  });

  test('leaves an image in the same format alone', async () => {
    expect(await convertToFormat(webp, 'webp')).toBe(webp);
    expect(transformImage).not.toHaveBeenCalled();
  });

  test('converts an image to another format', async () => {
    const file = await convertToFormat(webp, 'png');

    expect(transformImage).toHaveBeenCalledWith(webp, { format: 'png', quality: 92 });
    expect(file.name).toBe('ai-1.png');
    expect(file.type).toBe('image/png');
    expect(await file.text()).toBe('png');
  });

  test('keeps an image that can’t be converted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(transformImage).mockRejectedValueOnce(new Error('broken'));
    expect(await convertToFormat(webp, 'png')).toBe(webp);
  });

  test('keeps an image that comes out in another format', async () => {
    expect(await convertToFormat(webp, 'jpeg')).toBe(webp);
  });
});
