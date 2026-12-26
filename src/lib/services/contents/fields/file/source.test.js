import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetByPath } from '$lib/services/assets';
import { getMediaFieldSource } from '$lib/services/assets/media-field';
import { getMediaFieldPreview } from '$lib/services/contents/fields/file/preview';
import { convertFileItemToAsset } from '$lib/services/contents/fields/file/process';

import { getFileSource, getThumbnailSource } from './source';

vi.mock('$lib/services/assets', () => ({ getAssetByPath: vi.fn() }));
vi.mock('$lib/services/assets/media-field', () => ({ getMediaFieldSource: vi.fn() }));
vi.mock('$lib/services/contents/fields/file/preview', () => ({ getMediaFieldPreview: vi.fn() }));
vi.mock('$lib/services/contents/fields/file/process', () => ({ convertFileItemToAsset: vi.fn() }));

/**
 * Get the source of a value.
 * @param {any} value Field value.
 * @param {Record<string, any>} [args] Arguments to override.
 * @returns {any} Source.
 */
const getSource = (value, args = {}) =>
  getFileSource({ value, draft: undefined, collectionName: 'posts', ...args });

/**
 * Get the thumbnail source of a value.
 * @param {string} value Field value.
 * @param {Record<string, any>} [args] Arguments to override.
 * @param {'file' | 'image'} [widget] Field type.
 * @returns {Promise<any>} Thumbnail source.
 */
const getThumbnail = (value, args = {}, widget = 'file') =>
  getThumbnailSource({
    source: undefined,
    urlArgs: { value, collectionName: 'posts', fieldConfig: { name: 'a', widget } },
    ...args,
  });

describe('getFileSource', () => {
  beforeEach(() => {
    vi.mocked(getMediaFieldSource).mockReturnValue(undefined);
  });

  test('takes a file held in the draft', () => {
    const file = new File(['a'], 'a.txt');

    expect(getSource('blob:a', { draft: { files: { 'blob:a': { file } } } })).toEqual({
      file,
      url: 'blob:a',
    });
    expect(getSource('blob:b', { draft: { files: {} } })).toBeUndefined();
    expect(getSource('blob:b')).toBeUndefined();
  });

  test('ignores an empty or non-string value', () => {
    expect(getSource('')).toBeUndefined();
    expect(getSource(1)).toBeUndefined();
  });

  test('takes a repository asset over a URL', () => {
    const asset = /** @type {any} */ ({ name: 'a.png' });

    vi.mocked(getAssetByPath).mockReturnValueOnce(asset);

    expect(getSource('a.png')).toEqual({ asset });
    expect(getMediaFieldSource).not.toHaveBeenCalled();
  });

  test('doesn’t look up an asset for an Image field with a URL', () => {
    vi.mocked(getMediaFieldSource).mockReturnValue({ url: 'https://example.com/a.png' });

    getSource('https://example.com/a.png', { fieldConfig: { widget: 'image' } });

    expect(getAssetByPath).not.toHaveBeenCalled();
  });
});

describe('getThumbnailSource', () => {
  test('gives none for a folder or an empty value', async () => {
    await expect(getThumbnail('/uploads', { isFolder: true })).resolves.toEqual({});
    await expect(getThumbnail('')).resolves.toEqual({});
    expect(getMediaFieldPreview).not.toHaveBeenCalled();
  });

  test('takes an asset as is', async () => {
    const asset = { name: 'a.pdf' };

    await expect(getThumbnail('a.pdf', { source: { asset } })).resolves.toEqual({ asset });
  });

  test('takes a URL of an Image field as an image', async () => {
    const value = 'https://example.com/photo';

    await expect(getThumbnail(value, {}, 'image')).resolves.toEqual({ kind: 'image', src: value });
  });

  test('makes an asset from an unsaved PDF file', async () => {
    const file = new File(['%PDF'], 'a.pdf');
    const asset = /** @type {any} */ ({ name: 'a.pdf' });

    vi.mocked(convertFileItemToAsset).mockResolvedValue(asset);

    await expect(getThumbnail('blob:a', { source: { file, url: 'blob:a' } })).resolves.toEqual({
      asset,
    });
    expect(convertFileItemToAsset).toHaveBeenCalledWith({
      file,
      blobURL: 'blob:a',
      folder: undefined,
    });
  });

  test('looks up the preview of any other file', async () => {
    const preview = { kind: /** @type {const} */ ('video'), src: 'blob:v' };

    vi.mocked(getMediaFieldPreview).mockResolvedValue(preview);

    await expect(getThumbnail('/uploads/a.mp4')).resolves.toBe(preview);
    expect(getMediaFieldPreview).toHaveBeenCalledWith(
      expect.objectContaining({ value: '/uploads/a.mp4', thumbnail: true }),
    );
  });
});

describe('a Video field with a URL', () => {
  const fieldConfig = { widget: 'video' };
  const value = 'https://example.com/watch/123';

  test('should not look the URL up among the assets', () => {
    getSource(value, { fieldConfig });

    expect(getAssetByPath).not.toHaveBeenCalled();
  });

  test('should show a URL without an extension as a video', async () => {
    expect(
      await getThumbnailSource({
        source: undefined,
        urlArgs: /** @type {any} */ ({
          value,
          fieldConfig,
          collectionName: 'posts',
        }),
      }),
    ).toEqual({ kind: 'video', src: value });
  });
});

describe('getThumbnailSource with a YouTube video', () => {
  test('takes the thumbnail image', async () => {
    const source = { url: 'https://youtu.be/dQw4w9WgXcQ', youtube: { id: 'dQw4w9WgXcQ' } };

    const urlArgs = {
      value: 'https://youtu.be/dQw4w9WgXcQ',
      collectionName: 'posts',
      fieldConfig: /** @type {any} */ ({ name: 'a', widget: 'video' }),
    };

    await expect(getThumbnailSource({ source, urlArgs })).resolves.toEqual({
      kind: 'image',
      src: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    });
  });
});
