import { beforeEach, describe, expect, test, vi } from 'vitest';

import { transformImage } from '$lib/services/utils/media/image/transform';

import { convertToAcceptedFormat } from './format';

vi.mock('$lib/services/utils/media/image/transform', () => ({ transformImage: vi.fn() }));

const webp = new Blob(['webp'], { type: 'image/webp' });
const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' });
const converted = new Blob(['converted'], { type: 'image/png' });

describe('convertToAcceptedFormat()', () => {
  beforeEach(() => {
    vi.mocked(transformImage).mockResolvedValue(converted);
  });

  test('leaves an accepted image alone', async () => {
    expect(await convertToAcceptedFormat(webp, undefined)).toBe(webp);
    expect(await convertToAcceptedFormat(webp, 'image/*')).toBe(webp);
    expect(await convertToAcceptedFormat(webp, 'image/png,image/webp')).toBe(webp);
    expect(await convertToAcceptedFormat(jpeg, '.jpeg')).toBe(jpeg);
    expect(transformImage).not.toHaveBeenCalled();
  });

  test('converts an image to a format the field accepts', async () => {
    expect(await convertToAcceptedFormat(webp, 'image/png')).toBe(converted);
    expect(transformImage).toHaveBeenLastCalledWith(webp, { format: 'png', quality: 92 });
    await convertToAcceptedFormat(webp, 'image/jpeg,.png');
    expect(transformImage).toHaveBeenLastCalledWith(webp, { format: 'png', quality: 92 });
    await convertToAcceptedFormat(jpeg, 'image/webp');
    expect(transformImage).toHaveBeenLastCalledWith(jpeg, { format: 'webp', quality: 92 });
  });

  test('keeps an image that can’t be converted', async () => {
    expect(await convertToAcceptedFormat(webp, 'image/svg+xml')).toBe(webp);
    expect(transformImage).not.toHaveBeenCalled();

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(transformImage).mockRejectedValueOnce(new Error('broken'));
    expect(await convertToAcceptedFormat(webp, 'image/png')).toBe(webp);
  });
});
