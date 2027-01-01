import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  _resetSiteThumbnailState,
  fetchSiteThumbnail,
  prioritizeSiteThumbnail,
} from '$lib/services/assets/site-thumbnail';
import { getAssetThumbnailTemplate } from '$lib/services/integrations/media-libraries/default';

/** @type {{ current: any }} */
const mockCmsConfigState = vi.hoisted(() => ({ current: undefined }));

vi.mock('$lib/services/config', () => ({ cmsConfig: mockCmsConfigState }));
vi.mock('$lib/services/integrations/media-libraries/default', () => ({
  getAssetThumbnailTemplate: vi.fn(),
}));

/**
 * @typedef {object} PendingRequest
 * @property {string} url Requested URL.
 * @property {(response: Response) => void} resolve Answer the request.
 * @property {(reason: Error) => void} reject Fail the request.
 */

const PNG_BYTES = '\x89PNG\r\n\x1a\n0000000000';

/**
 * Create a response from the site.
 * @param {object} [options] Options.
 * @param {string | null} [options.type] `Content-Type` header.
 * @param {number} [options.status] Status.
 * @returns {Response} Response.
 */
const createResponse = ({ type = 'image/png', status = 200 } = {}) =>
  new Response(Buffer.from(PNG_BYTES, 'latin1'), {
    status,
    headers: type === null ? {} : { 'Content-Type': type },
  });

/**
 * Create an asset.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} Asset.
 */
const createAsset = (props = {}) => ({ sha: 'abc123', name: 'a.jpg', ...props });

describe('assets/site-thumbnail', () => {
  /** @type {import('vitest').Mock} */
  let fetchMock;
  /** @type {import('vitest').Mock} */
  let closeMock;
  /** @type {import('vitest').Mock} */
  let decodeMock;

  beforeEach(() => {
    _resetSiteThumbnailState();
    mockCmsConfigState.current = { _baseURL: 'https://example.com' };
    vi.mocked(getAssetThumbnailTemplate).mockReturnValue('/thumbnails/{{sha}}.webp');
    fetchMock = vi.fn(async () => createResponse());
    closeMock = vi.fn();
    decodeMock = vi.fn(async () => ({ close: closeMock }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', decodeMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should get the thumbnail with the SHA filled into the URL', async () => {
    const blob = await fetchSiteThumbnail(createAsset());

    expect(blob?.type).toBe('image/png');
    expect(await blob?.text()).toContain('PNG');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://example.com/thumbnails/abc123.webp',
      { signal: expect.any(AbortSignal) },
    );
    expect(decodeMock).toHaveBeenCalledOnce();
    expect(closeMock).toHaveBeenCalledOnce();
  });

  it('should give up on a request after 5 seconds', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    await fetchSiteThumbnail(createAsset());

    expect(timeout).toHaveBeenCalledWith(5000);
    timeout.mockRestore();
  });

  it('should request an HTTPS URL as is, without a site URL', async () => {
    mockCmsConfigState.current = { _baseURL: '' };
    vi.mocked(getAssetThumbnailTemplate).mockReturnValue('https://cdn.example.net/{{ sha }}');

    await fetchSiteThumbnail(createAsset());

    expect(fetchMock.mock.calls[0][0]).toBe('https://cdn.example.net/abc123');
  });

  it('should not request a path without a site URL', async () => {
    mockCmsConfigState.current = { _baseURL: '' };

    await expect(fetchSiteThumbnail(createAsset())).resolves.toBeUndefined();
    mockCmsConfigState.current = undefined;
    await expect(fetchSiteThumbnail(createAsset())).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should not request anything without the option', async () => {
    vi.mocked(getAssetThumbnailTemplate).mockReturnValue(undefined);

    await expect(fetchSiteThumbnail(createAsset())).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['file', {}],
    ['handle', {}],
    ['blobURL', 'blob:x'],
    ['unsaved', true],
    ['workflow', { branch: 'cms/a' }],
  ])('should not request a thumbnail for an asset with `%s`', async (key, value) => {
    await expect(fetchSiteThumbnail(createAsset({ [key]: value }))).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should normalize the media type', async () => {
    fetchMock.mockResolvedValue(createResponse({ type: ' IMAGE/PNG ; charset=binary' }));

    await expect(fetchSiteThumbnail(createAsset())).resolves.toHaveProperty('type', 'image/png');
  });

  it.each([['image/svg+xml'], ['text/html'], ['application/xml'], ['image/heic'], [null]])(
    'should refuse the %s type without decoding it',
    async (type) => {
      fetchMock.mockResolvedValue(createResponse({ type }));

      await expect(fetchSiteThumbnail(createAsset())).resolves.toBeUndefined();
      expect(decodeMock).not.toHaveBeenCalled();
    },
  );

  it('should refuse an image that cannot be decoded, and keep asking for others', async () => {
    decodeMock.mockRejectedValueOnce(new Error('Invalid image'));

    await expect(fetchSiteThumbnail(createAsset())).resolves.toBeUndefined();
    await expect(fetchSiteThumbnail(createAsset({ sha: 'def' }))).resolves.toBeDefined();
  });

  it('should only give up on the asset the site doesn’t have', async () => {
    fetchMock.mockResolvedValueOnce(createResponse({ status: 404 }));

    await expect(fetchSiteThumbnail(createAsset())).resolves.toBeUndefined();
    await expect(fetchSiteThumbnail(createAsset({ sha: 'def' }))).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('should stop asking once the site cannot be reached', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(fetchSiteThumbnail(createAsset())).resolves.toBeUndefined();
    await expect(fetchSiteThumbnail(createAsset({ sha: 'def' }))).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledOnce();

    _resetSiteThumbnailState();
    await expect(fetchSiteThumbnail(createAsset())).resolves.toBeDefined();
  });

  it('should stop asking when reading a response times out', async () => {
    const response = createResponse();

    vi.spyOn(response, 'blob').mockRejectedValue(new DOMException('Timed out', 'TimeoutError'));
    fetchMock.mockResolvedValueOnce(response);

    await expect(fetchSiteThumbnail(createAsset())).resolves.toBeUndefined();
    await expect(fetchSiteThumbnail(createAsset({ sha: 'def' }))).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('should send at most 8 requests at once, the prioritized one first', async () => {
    /** @type {PendingRequest[]} */
    const pending = [];

    fetchMock.mockImplementation(
      (url) =>
        new Promise((resolve, reject) => {
          pending.push({ url, resolve, reject });
        }),
    );

    const shas = Array.from({ length: 11 }, (_, index) => `s${index}`);
    const results = shas.map((sha) => fetchSiteThumbnail(createAsset({ sha })));

    expect(pending).toHaveLength(8);
    // The latest goes first, unless another is asked for again
    prioritizeSiteThumbnail('s8');
    pending[0].resolve(createResponse({ status: 404 }));
    await vi.waitFor(() => expect(pending).toHaveLength(9));
    expect(pending[8].url).toBe('https://example.com/thumbnails/s8.webp');

    // Once the site cannot be reached, the queued requests are not sent, and those already sent
    // settle as usual
    pending[1].reject(new TypeError('Failed to fetch'));
    await expect(results[1]).resolves.toBeUndefined();
    pending.slice(2).forEach(({ resolve }) => resolve(createResponse()));

    const blobs = await Promise.all(results);

    expect(pending).toHaveLength(9);
    expect(blobs[2]).toBeDefined();
    expect(blobs[9]).toBeUndefined();
    expect(blobs[10]).toBeUndefined();
  });
});
