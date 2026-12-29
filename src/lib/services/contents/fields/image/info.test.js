// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetBlob, getAssetBlobURL } from '$lib/services/assets/info';
import { getMediaFieldSource } from '$lib/services/assets/media-field';
import { getDraftAssetMetadata } from '$lib/services/contents/draft/asset-metadata';
import { fetchYouTubeVideoInfo } from '$lib/services/integrations/media-libraries/youtube';
import { getSourceInfo } from '$lib/services/utils/media';
import { readExifData } from '$lib/services/utils/media/image/exif';
import { setSourceFile } from '$lib/services/utils/media/image/source-file';
import { getViewBoxSize } from '$lib/services/utils/media/image/svg';
import { createImageTarget } from '$lib/test/image';

import { fillImageProperties } from './fill';
import { getFileInfo, getImageInfo } from './info';

vi.mock('$lib/services/assets/info', () => ({ getAssetBlob: vi.fn(), getAssetBlobURL: vi.fn() }));
vi.mock('$lib/services/assets/media-field', () => ({ getMediaFieldSource: vi.fn() }));
vi.mock('$lib/services/contents/draft/asset-metadata', () => ({ getDraftAssetMetadata: vi.fn() }));
vi.mock('$lib/services/contents/entry/fields', async (importOriginal) => ({
  ...(await importOriginal()),
  getField: vi.fn(),
}));
vi.mock('$lib/services/integrations/media-libraries/youtube', () => ({
  fetchYouTubeVideoInfo: vi.fn(),
}));
vi.mock('$lib/services/utils/media', () => ({ getSourceInfo: vi.fn() }));
vi.mock('$lib/services/utils/media/image/exif', () => ({ readExifData: vi.fn() }));
vi.mock('$lib/services/utils/media/image/svg', () => ({ getViewBoxSize: vi.fn() }));

const asset = /** @type {any} */ ({ path: 'static/a.jpg', kind: 'image' });

describe('getImageInfo()', () => {
  const createdDate = new Date(2026, 3, 5, 14, 30, 15);

  beforeEach(() => {
    vi.mocked(getMediaFieldSource).mockReturnValue({ asset });
    vi.mocked(getDraftAssetMetadata).mockReturnValue(undefined);
    vi.mocked(getAssetBlob).mockResolvedValue(new Blob(['a'], { type: 'image/jpeg' }));
    vi.mocked(getAssetBlobURL).mockResolvedValue('blob:asset');
    vi.mocked(getSourceInfo).mockResolvedValue({ dimensions: { width: 40, height: 30 } });
    vi.mocked(getViewBoxSize).mockResolvedValue(undefined);
    vi.mocked(readExifData).mockResolvedValue({ createdDate, coordinates: undefined });
  });

  test('only looks up what’s needed', async () => {
    const info = await getImageInfo(createImageTarget(), { value: '/a.jpg', credit: 'Jane' });

    expect(info).toEqual({ credit: 'Jane' });
    expect(getSourceInfo).not.toHaveBeenCalled();
    expect(readExifData).not.toHaveBeenCalled();
    expect(getAssetBlob).not.toHaveBeenCalled();
  });

  test('remembers the credit of a stock photo replaced later', async () => {
    const target = createImageTarget({ fields: ['src', 'credit'] });

    await getImageInfo(target, { value: 'blob:a', credit: 'Jane' });

    const info = await getImageInfo(target, { value: '/b.jpg', previousValue: 'blob:a' });

    expect(info.previousCredit).toBe('Jane');
    target.draft.currentValues.en = { 'cover.src': '/b.jpg', 'cover.credit': 'Jane' };
    fillImageProperties(target, info);
    expect(target.draft.currentValues.en['cover.credit']).toBe('');
  });

  test('keeps the credit of a stock photo selected again, or edited', async () => {
    const file = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
    const edited = new File(['b'], 'a.jpg', { type: 'image/jpeg' });

    const target = createImageTarget({
      fields: ['src', 'credit'],
      values: { en: { 'cover.src': 'blob:a', 'cover.credit': 'Jane' } },
      files: { 'blob:a': { file }, 'blob:b': { file: edited } },
    });

    setSourceFile(edited, file);
    await getImageInfo(target, { value: 'blob:a', originalFile: file, credit: 'Jane' });

    const again = await getImageInfo(target, { value: 'blob:a', previousValue: 'blob:a' });

    expect(fillImageProperties(target, again)).toBe(true);
    expect(target.draft.currentValues.en['cover.credit']).toBe('Jane');

    const copy = await getImageInfo(target, {
      value: 'blob:b',
      previousValue: 'blob:a',
      originalFile: edited,
    });

    expect(fillImageProperties(target, copy)).toBe(true);
    expect(target.draft.currentValues.en['cover.credit']).toBe('Jane');
  });

  test('reads an asset', async () => {
    const info = await getImageInfo(
      createImageTarget({ fields: ['src', 'height', 'created_date'] }),
      {
        value: '/a.jpg',
      },
    );

    expect(info).toMatchObject({ dimensions: { width: 40, height: 30 }, createdDate });
    expect(getSourceInfo).toHaveBeenCalledWith('blob:asset', 'image');
  });

  test('reads the coordinates, along with the date', async () => {
    const coordinates = { latitude: 45.5, longitude: -73.6 };

    vi.mocked(readExifData).mockResolvedValue({ createdDate, coordinates });

    expect(
      await getImageInfo(createImageTarget({ fields: ['src', 'longitude'] }), { value: '/a.jpg' }),
    ).toMatchObject({ coordinates });

    vi.mocked(readExifData).mockClear();

    expect(
      await getImageInfo(
        createImageTarget({ fields: ['src', 'created_date', 'latitude', 'longitude'] }),
        { value: '/a.jpg' },
      ),
    ).toMatchObject({ createdDate, coordinates });
    expect(readExifData).toHaveBeenCalledOnce();
  });

  test('reads the date from the original file, and the size from the processed one', async () => {
    const file = new File(['a'], 'a.webp', { type: 'image/webp' });
    const originalFile = new File(['b'], 'a.jpg', { type: 'image/jpeg' });

    const target = createImageTarget({
      fields: ['src', 'width', 'created_date'],
      files: { 'blob:a': { file } },
    });

    await getImageInfo(target, { value: 'blob:a', originalFile });
    expect(getSourceInfo).toHaveBeenCalledWith('blob:a', 'image');
    expect(readExifData).toHaveBeenLastCalledWith(originalFile);

    await getImageInfo(target, { value: 'blob:a' });
    expect(readExifData).toHaveBeenLastCalledWith(file);

    // Picked again for another field, after being converted or edited
    setSourceFile(file, originalFile);
    await getImageInfo(target, { value: 'blob:a' });
    expect(readExifData).toHaveBeenLastCalledWith(originalFile);
  });

  test('takes the size of an SVG image from its `viewBox`', async () => {
    const file = new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' });

    vi.mocked(getViewBoxSize).mockResolvedValue({ width: 24.4, height: 12 });

    const { dimensions } = await getImageInfo(
      createImageTarget({ fields: ['src', 'width'], files: { 'blob:a': { file } } }),
      { value: 'blob:a' },
    );

    expect(dimensions).toEqual({ width: 24, height: 12 });
    expect(getSourceInfo).not.toHaveBeenCalled();
  });

  test('can’t read the date of an external image', async () => {
    vi.mocked(getMediaFieldSource).mockReturnValue({ url: 'https://example.com/a.jpg' });

    const info = await getImageInfo(
      createImageTarget({ fields: ['src', 'width', 'created_date'] }),
      {
        value: 'https://example.com/a.jpg',
      },
    );

    expect(info.dimensions).toEqual({ width: 40, height: 30 });
    expect(info.createdDate).toBeUndefined();
    expect(readExifData).not.toHaveBeenCalled();
  });

  test('gives up on an image that never finishes loading', async () => {
    vi.useFakeTimers();

    try {
      vi.mocked(getSourceInfo).mockReturnValue(new Promise(() => {}));

      const promise = getImageInfo(createImageTarget({ fields: ['src', 'width'] }), {
        value: '/a.jpg',
      });

      await vi.advanceTimersByTimeAsync(10_000);
      expect((await promise).dimensions).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  test('leaves out what can’t be retrieved', async () => {
    const target = createImageTarget({ fields: ['src', 'width', 'created_date'] });

    vi.mocked(getSourceInfo).mockResolvedValue({});
    vi.mocked(readExifData).mockRejectedValue(new Error('Failed'));
    expect(await getImageInfo(target, { value: '/a.jpg' })).toEqual({});

    vi.mocked(getMediaFieldSource).mockReturnValue(undefined);
    expect(await getImageInfo(target, { value: '/missing.jpg' })).toEqual({});
  });
});

describe('getImageInfo() for a video', () => {
  const fields = ['src', 'title', 'width', 'height', 'duration'];
  const youtube = { id: 'dQw4w9WgXcQ' };
  const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

  beforeEach(() => {
    vi.mocked(getMediaFieldSource).mockReturnValue({ asset });
    vi.mocked(getAssetBlobURL).mockResolvedValue('blob:asset');
  });

  test('reads the size and length, and nothing else', async () => {
    vi.mocked(getSourceInfo).mockResolvedValue({
      dimensions: { width: 1920, height: 1080 },
      duration: 12.6,
    });

    const target = createImageTarget({ widget: 'video', fields, values: { en: {} } });
    const info = await getImageInfo(target, { value: '/a.mp4' });

    expect(info).toEqual({ dimensions: { width: 1920, height: 1080 }, duration: 13 });
    expect(getSourceInfo).toHaveBeenCalledExactlyOnceWith('blob:asset', 'video');
    expect(readExifData).not.toHaveBeenCalled();
    expect(fetchYouTubeVideoInfo).not.toHaveBeenCalled();

    fillImageProperties(target, info);
    expect(target.draft.currentValues.en).toEqual({
      'cover.width': 1920,
      'cover.height': 1080,
      'cover.duration': 13,
    });
  });

  test('reads a file on an external location', async () => {
    vi.mocked(getMediaFieldSource).mockReturnValue({ url: 'https://example.com/a.mp4' });
    // A file with only sound, or a recording without its length
    vi.mocked(getSourceInfo).mockResolvedValue({
      dimensions: { width: 0, height: 0 },
      duration: Infinity,
    });

    const target = createImageTarget({ widget: 'video', fields: ['src', 'duration'] });

    expect(await getImageInfo(target, { value: 'https://example.com/a.mp4' })).toEqual({});
    expect(getSourceInfo).toHaveBeenCalledWith('https://example.com/a.mp4', 'video');

    // A file that can’t be decoded
    vi.mocked(getSourceInfo).mockResolvedValue({});
    expect(await getImageInfo(target, { value: 'https://example.com/a.mp4' })).toEqual({});
  });

  test.each(/** @type {const} */ (['image', 'video']))(
    'gives up on a file that never loads: %s',
    async (kind) => {
      vi.useFakeTimers();

      try {
        vi.mocked(getSourceInfo).mockReturnValue(new Promise(() => {}));

        const promise = getFileInfo({ url: 'blob:a' }, kind);

        await vi.advanceTimersByTimeAsync(10_000);
        expect(await promise).toEqual({});
      } finally {
        vi.useRealTimers();
      }
    },
  );

  test('has nothing to read if the file is missing', async () => {
    vi.mocked(getMediaFieldSource).mockReturnValue(undefined);

    const target = createImageTarget({ widget: 'video', fields });

    expect(await getImageInfo(target, { value: '/missing.mp4' })).toEqual({});
    expect(getSourceInfo).not.toHaveBeenCalled();
  });

  test('takes the title of a YouTube video, unless the user has written one', async () => {
    vi.mocked(getMediaFieldSource).mockReturnValue({ url, youtube });
    vi.mocked(fetchYouTubeVideoInfo).mockResolvedValue({
      title: 'First',
      authorName: '',
      thumbnailURL: '',
    });

    const target = createImageTarget({
      widget: 'video',
      fields,
      values: { en: { 'cover.width': 640, 'cover.duration': 5 } },
    });

    const { en } = target.draft.currentValues;

    fillImageProperties(target, await getImageInfo(target, { value: url }));
    // The size and length are unknown
    expect(en).toEqual({
      'cover.title': 'First',
      'cover.width': null,
      'cover.height': null,
      'cover.duration': null,
    });
    expect(getSourceInfo).not.toHaveBeenCalled();

    // The title that came with the previous video is replaced
    vi.mocked(fetchYouTubeVideoInfo)
      .mockResolvedValueOnce({ title: 'Second', authorName: '', thumbnailURL: '' })
      .mockResolvedValueOnce({ title: 'First', authorName: '', thumbnailURL: '' });
    fillImageProperties(target, await getImageInfo(target, { value: 'b', previousValue: 'a' }));
    expect(en['cover.title']).toBe('Second');

    en['cover.title'] = 'Mine';
    fillImageProperties(target, await getImageInfo(target, { value: 'a', previousValue: 'b' }));
    expect(en['cover.title']).toBe('Mine');
  });

  test('goes without the title if it can’t be looked up, or isn’t needed', async () => {
    vi.mocked(getMediaFieldSource).mockReturnValue({ url, youtube });
    vi.mocked(fetchYouTubeVideoInfo).mockRejectedValueOnce(new Error('Network'));

    expect(
      await getImageInfo(createImageTarget({ widget: 'video', fields }), { value: url }),
    ).toEqual({});

    vi.mocked(fetchYouTubeVideoInfo).mockClear();
    await getImageInfo(createImageTarget({ widget: 'video', fields: ['src'] }), { value: url });
    expect(fetchYouTubeVideoInfo).not.toHaveBeenCalled();
  });
});
