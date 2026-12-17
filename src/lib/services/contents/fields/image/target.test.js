// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getMediaFieldSource } from '$lib/services/assets/media-field';
import { getDraftAssetMetadata } from '$lib/services/contents/draft/asset-metadata';
import { createImageTarget } from '$lib/test/image';

import { getImageFile } from './target';

vi.mock('$lib/services/assets/media-field', () => ({ getMediaFieldSource: vi.fn() }));
vi.mock('$lib/services/contents/draft/asset-metadata', () => ({ getDraftAssetMetadata: vi.fn() }));
vi.mock('$lib/services/contents/entry/fields', async (importOriginal) => ({
  ...(await importOriginal()),
  getField: vi.fn(),
}));

const asset = /** @type {any} */ ({ path: 'static/a.jpg', kind: 'image' });

describe('getImageFile()', () => {
  beforeEach(() => {
    vi.mocked(getMediaFieldSource).mockReturnValue(undefined);
    vi.mocked(getDraftAssetMetadata).mockReturnValue(undefined);
  });

  test('finds a file not saved yet', () => {
    const file = new File(['a'], 'a.jpg');
    const metadata = { credit: 'Jane' };
    const target = createImageTarget({ files: { 'blob:a': { file, metadata } } });

    expect(getImageFile(target, 'blob:a')).toEqual({ url: 'blob:a', file, metadata });
  });

  test('finds an asset or an external image', () => {
    const target = createImageTarget();

    vi.mocked(getMediaFieldSource).mockReturnValue({ asset });
    vi.mocked(getDraftAssetMetadata).mockReturnValue({ credit: 'Jane' });
    expect(getImageFile(target, '/a.jpg')).toEqual({ asset, metadata: { credit: 'Jane' } });

    vi.mocked(getMediaFieldSource).mockReturnValue({ url: 'https://example.com/a.jpg' });
    expect(getImageFile(target, 'https://example.com/a.jpg')).toEqual({
      url: 'https://example.com/a.jpg',
    });
  });

  test('gives nothing without an image', () => {
    expect(getImageFile(createImageTarget(), '')).toEqual({});
    expect(getImageFile(createImageTarget(), undefined)).toEqual({});
    expect(getImageFile(createImageTarget(), '/missing.jpg')).toEqual({ url: undefined });
  });
});
