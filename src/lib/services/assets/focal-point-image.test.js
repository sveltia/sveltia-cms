import { describe, expect, test, vi } from 'vitest';

import { getFocalPointImageURL } from '$lib/services/assets/focal-point-image';
import { getAssetBlobURL } from '$lib/services/assets/info';

vi.mock('$lib/services/assets/info', () => ({ getAssetBlobURL: vi.fn() }));

describe('getFocalPointImageURL()', () => {
  const image = /** @type {any} */ ({ path: 'a.jpg', kind: 'image' });

  test('gets the URL of an image asset', async () => {
    vi.mocked(getAssetBlobURL).mockResolvedValueOnce('blob:a');
    expect(await getFocalPointImageURL({ asset: image })).toBe('blob:a');
  });

  test('gets the blob URL of an unsaved image file', async () => {
    const file = new File([''], 'new.png', { type: 'image/png' });

    expect(await getFocalPointImageURL({ file, value: 'blob:new' })).toBe('blob:new');
  });

  test('gets nothing for another kind of file, or an image that can’t be retrieved', async () => {
    expect(await getFocalPointImageURL({ asset: /** @type {any} */ ({ kind: 'document' }) })).toBe(
      undefined,
    );
    expect(
      await getFocalPointImageURL({
        file: new File([''], 'a.pdf', { type: 'application/pdf' }),
        value: 'blob:pdf',
      }),
    ).toBe(undefined);
    expect(await getFocalPointImageURL({ value: 'https://cdn.example.com/a.png' })).toBe(undefined);
    vi.mocked(getAssetBlobURL).mockRejectedValueOnce(new Error('Offline'));
    expect(await getFocalPointImageURL({ asset: image })).toBe(undefined);
  });
});
