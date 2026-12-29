import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createVideoDownloads } from '$lib/services/assets/browser/video-downloads.svelte';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import { getStockAssetMediaLibraryOptions } from '$lib/services/integrations/media-libraries/stock';
import {
  DEFAULT_MAX_VIDEO_SIZE,
  downloadStockVideo,
} from '$lib/services/integrations/media-libraries/stock/video';

/**
 * @import { ExternalVideoRendition } from '$lib/types/private';
 */

vi.mock('$lib/services/integrations/media-libraries/default', () => ({
  getDefaultMediaLibraryOptions: vi.fn(),
}));
vi.mock('$lib/services/integrations/media-libraries/stock', () => ({
  getStockAssetMediaLibraryOptions: vi.fn(),
}));
vi.mock('$lib/services/integrations/media-libraries/stock/video', () => ({
  DEFAULT_MAX_VIDEO_SIZE: 100,
  downloadStockVideo: vi.fn(),
}));

const license = { name: 'Pexels License', url: 'https://www.pexels.com/license/' };
/** @type {ExternalVideoRendition} */
const rendition = { url: 'https://example.com/a-hd', width: 1920, height: 1080, type: 'video/mp4' };

/**
 * Create a stock video.
 * @param {string} name Name, used in the download URL.
 * @param {object} [props] Other properties.
 * @returns {any} Asset.
 */
const createAsset = (name, props) => ({
  id: name,
  downloadURL: `https://example.com/${name}`,
  fileName: `${name}.mp4`,
  credit: `Credit for ${name}`,
  pageURL: `https://example.com/page/${name}`,
  renditions: [rendition],
  ...props,
});

/**
 * Hold the downloads until they’re settled by the test.
 * @returns {any[]} Arguments and `Promise` resolvers of each download, in order.
 */
const holdDownloads = () => {
  /** @type {any[]} */
  const calls = [];

  vi.mocked(downloadStockVideo).mockImplementation((args) => {
    const resolvers = Promise.withResolvers();

    calls.push({ ...args, ...resolvers });

    return /** @type {Promise<any>} */ (resolvers.promise);
  });

  return calls;
};

describe('createVideoDownloads()', () => {
  const fieldConfig = /** @type {any} */ ({ name: 'video', widget: 'video' });
  /**
   * Create the downloads under test.
   * @returns {ReturnType<typeof createVideoDownloads>} Downloads.
   */
  const create = () => createVideoDownloads(() => ({ serviceId: 'pexels', license, fieldConfig }));

  beforeEach(() => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({ video_output: 'file' });
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { max_file_size: 50 } }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.mocked(downloadStockVideo).mockReset();
    vi.restoreAllMocks();
  });

  test('downloads a video, with its source and license', async () => {
    vi.mocked(downloadStockVideo).mockResolvedValue({ blob: new Blob(['abc']), rendition });

    const downloads = create();
    const { file, ...rest } = /** @type {any} */ (await downloads.getResource(createAsset('a')));

    expect(rest).toEqual({
      url: 'https://example.com/a',
      credit: 'Credit for a',
      source: { service: 'pexels', id: 'a', url: 'https://example.com/page/a' },
      license,
    });
    expect(file).toMatchObject({ name: 'a.mp4', type: 'video/mp4', size: 3 });
    expect(downloadStockVideo).toHaveBeenCalledWith(
      expect.objectContaining({ renditions: [rendition], maxSize: 50 }),
    );
    expect(downloads.busy).toBe(false);
    expect(downloads.error).toBeUndefined();
    expect(downloads.getFailureCount('https://example.com/a')).toBe(0);
  });

  test('names the file after the type downloaded, and prefers the license of the video', async () => {
    const own = { name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' };

    vi.mocked(downloadStockVideo).mockResolvedValue({
      blob: new Blob(['abc'], { type: 'audio/webm' }),
      rendition: { ...rendition, type: 'video/webm' },
    });

    const resource = await create().getResource(
      createAsset('a', { fileName: 'My.Clip.ogv', license: own }),
    );

    expect(resource).toMatchObject({ license: own });
    expect(resource?.file).toMatchObject({ name: 'My.Clip.webm', type: 'video/webm' });
  });

  test('only links to the video if the option says so', async () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({ video_output: 'url' });

    expect(await create().getResource(createAsset('a'))).toEqual({
      url: 'https://example.com/a',
      credit: 'Credit for a',
    });
    expect(downloadStockVideo).not.toHaveBeenCalled();
  });

  test('always has a size limit', () => {
    expect(create().maxSize).toBe(50);

    [Infinity, undefined].forEach((size) => {
      vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
        /** @type {any} */ ({ config: { max_file_size: size } }),
      );
      expect(create().maxSize).toBe(DEFAULT_MAX_VIDEO_SIZE);
    });
  });

  test('tells when no file fits the limit, until another video is picked', async () => {
    vi.mocked(downloadStockVideo).mockResolvedValueOnce(undefined);

    const downloads = create();

    // A video without a file to download is the same
    expect(
      await downloads.getResource(createAsset('a', { renditions: undefined })),
    ).toBeUndefined();
    expect(downloadStockVideo).toHaveBeenCalledWith(expect.objectContaining({ renditions: [] }));
    expect(downloads.error).toBe('video_too_large');
    expect(downloads.getFailureCount('https://example.com/a')).toBe(1);
    expect(downloads.busy).toBe(false);

    const calls = holdDownloads();
    const promise = downloads.getResource(createAsset('b'));

    expect(downloads.error).toBeUndefined();
    calls[0].resolve({ blob: new Blob(), rendition });
    await promise;
  });

  test('counts the failures of each video, and can forget the error', async () => {
    const downloads = create();

    vi.mocked(downloadStockVideo).mockRejectedValue(new Error('Network'));
    expect(await downloads.getResource(createAsset('a'))).toBeUndefined();
    expect(await downloads.getResource(createAsset('a'))).toBeUndefined();
    expect(downloads.error).toBe('video_fetch_failed');
    expect(downloads.getFailureCount('https://example.com/a')).toBe(2);
    expect(downloads.getFailureCount('https://example.com/b')).toBe(0);
    // eslint-disable-next-line no-console
    expect(console.error).toHaveBeenCalledTimes(2);

    downloads.clearError();
    expect(downloads.error).toBeUndefined();
  });

  test('averages the progress once the size of every video is known', async () => {
    const calls = holdDownloads();
    const downloads = create();

    expect(downloads.ratio).toBeUndefined();

    const promises = ['a', 'b'].map((name) => downloads.getResource(createAsset(name)));

    expect(downloads.busy).toBe(true);
    calls[0].onProgress(0.5);
    expect(downloads.ratio).toBeUndefined();
    calls[1].onProgress(0.1);
    expect(downloads.ratio).toBeCloseTo(0.3);

    calls.forEach(({ resolve }) => resolve({ blob: new Blob(), rendition }));
    await Promise.all(promises);
    expect(downloads.busy).toBe(false);
  });

  test('aborts a download without calling it a failure', async () => {
    const calls = holdDownloads();
    const downloads = create();
    const promise = downloads.getResource(createAsset('a'));

    downloads.abort('https://example.com/a');
    // Nothing to abort
    downloads.abort('https://example.com/b');
    expect(calls[0].signal.aborted).toBe(true);
    expect(downloads.busy).toBe(false);

    // Late progress doesn’t bring the download back
    calls[0].onProgress(0.9);
    expect(downloads.busy).toBe(false);

    calls[0].reject(new DOMException('Aborted', 'AbortError'));
    expect(await promise).toBeUndefined();
    expect(downloads.error).toBeUndefined();
    expect(downloads.getFailureCount('https://example.com/a')).toBe(0);
    // eslint-disable-next-line no-console
    expect(console.error).not.toHaveBeenCalled();
  });

  test('lets a newer download of the same video take over', async () => {
    const calls = holdDownloads();
    const downloads = create();
    const first = downloads.getResource(createAsset('a'));
    const second = downloads.getResource(createAsset('a'));

    expect(calls[0].signal.aborted).toBe(true);
    calls[1].onProgress(0.4);

    // The first one had finished when it was aborted
    calls[0].resolve({ blob: new Blob(), rendition });
    expect(await first).toBeUndefined();
    expect(downloads.ratio).toBe(0.4);

    calls[1].resolve({ blob: new Blob(), rendition });
    expect(await second).toBeDefined();
    expect(downloads.busy).toBe(false);
  });

  test('aborts all the downloads', () => {
    const calls = holdDownloads();
    const downloads = create();

    downloads.getResource(createAsset('a'));
    downloads.getResource(createAsset('b'));
    downloads.abortAll();

    expect(calls.map(({ signal }) => signal.aborted)).toEqual([true, true]);
    expect(downloads.busy).toBe(false);
  });
});
