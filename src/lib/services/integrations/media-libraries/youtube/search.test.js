import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getRelevanceLanguage, searchYouTubeVideos, YouTubeSearchError } from './search';

const fetchMock = vi.fn();
const ARGS = { apiKey: 'secret-key', locale: 'en-US' };
/**
 * Create a response.
 * @param {any} body Body.
 * @param {number} [status] Status.
 * @returns {Response} Response.
 */
const respond = (body, status = 200) => new Response(JSON.stringify(body), { status });

const ITEM = {
  id: { videoId: 'dQw4w9WgXcQ' },
  snippet: {
    title: 'Tom &amp; Jerry &#39;cat&#39; &lt;b&gt;',
    channelTitle: 'A &quot;channel&quot;',
    publishedAt: '2026-01-02T03:04:05Z',
  },
};

describe('YouTube search', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  test('getRelevanceLanguage()', () => {
    expect(getRelevanceLanguage('en-US')).toBe('en');
    expect(getRelevanceLanguage('ja')).toBe('ja');
    expect(getRelevanceLanguage('zh-CN')).toBe('zh-Hans');
    expect(getRelevanceLanguage('zh-TW')).toBe('zh-Hant');
    expect(getRelevanceLanguage('zh_HK')).toBe('zh-Hant');
    expect(getRelevanceLanguage('zh')).toBe('zh-Hans');
    expect(getRelevanceLanguage('zh-!')).toBe('zh-Hans');
  });

  test('requests embeddable videos with the key in a header', async () => {
    fetchMock.mockResolvedValue(respond({ items: [ITEM], nextPageToken: 'next' }));

    const page = await searchYouTubeVideos({ ...ARGS, query: 'cats', pageToken: 'p2' });
    const [url, options] = fetchMock.mock.calls[0];
    const { searchParams } = new URL(url);

    expect(Object.fromEntries(searchParams)).toEqual({
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      safeSearch: 'strict',
      maxResults: '25',
      q: 'cats',
      relevanceLanguage: 'en',
      pageToken: 'p2',
    });
    expect(url).not.toContain('secret-key');
    expect(options.headers).toEqual({ 'X-Goog-Api-Key': 'secret-key' });
    expect(options.credentials).toBe('omit');
    expect(page).toEqual({
      videos: [
        {
          id: 'dQw4w9WgXcQ',
          title: "Tom & Jerry 'cat' <b>",
          channelTitle: 'A "channel"',
          publishedAt: '2026-01-02T03:04:05Z',
        },
      ],
      nextPageToken: 'next',
    });
  });

  test('skips items without a valid ID, and fills in missing details', async () => {
    fetchMock.mockResolvedValue(
      respond({
        items: [{ id: {} }, { id: { videoId: '../x' } }, null, { id: { videoId: 'abcdefghij1' } }],
      }),
    );

    expect(await searchYouTubeVideos({ ...ARGS, query: 'odd' })).toEqual({
      videos: [{ id: 'abcdefghij1', title: '', channelTitle: '', publishedAt: '' }],
    });

    fetchMock.mockResolvedValue(respond({}));
    expect(await searchYouTubeVideos({ ...ARGS, query: 'none' })).toEqual({ videos: [] });
  });

  test('remembers results for a day', async () => {
    fetchMock.mockImplementation(async () => respond({ items: [] }));

    const controller = new AbortController();

    await searchYouTubeVideos({ ...ARGS, query: 'cache', signal: controller.signal });
    await searchYouTubeVideos({ ...ARGS, apiKey: 'other', query: 'cache' });
    expect(fetchMock).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    await searchYouTubeVideos({ ...ARGS, query: 'cache' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test.each([
    [429, {}, 'quota'],
    [403, { error: { errors: [{ reason: 'quotaExceeded' }] } }, 'quota'],
    [403, { error: { errors: [{ reason: 'rateLimitExceeded' }] } }, 'quota'],
    [403, { error: { errors: [{ reason: 'accessNotConfigured' }] } }, 'not_enabled'],
    [403, { error: { details: [{ reason: 'SERVICE_DISABLED' }] } }, 'not_enabled'],
    [400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }, 'invalid_key'],
    [403, { error: { details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] } }, 'invalid_key'],
    [401, {}, 'invalid_key'],
    [500, {}, 'failed'],
    [400, { error: { errors: [null] } }, 'failed'],
  ])('tells why a %i response failed', async (status, body, reason) => {
    fetchMock.mockResolvedValue(respond(body, status));

    const query = `error ${reason}`;
    const error = await searchYouTubeVideos({ ...ARGS, query }).catch((ex) => ex);

    expect(error).toBeInstanceOf(YouTubeSearchError);
    expect(error.reason).toBe(reason);
    expect(error.message).not.toContain('secret-key');
  });

  test('reports a network error and an unreadable response', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(searchYouTubeVideos({ ...ARGS, query: 'net' })).rejects.toMatchObject({
      reason: 'network',
    });

    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    await expect(searchYouTubeVideos({ ...ARGS, query: 'html' })).rejects.toMatchObject({
      reason: 'failed',
    });

    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
    await expect(searchYouTubeVideos({ ...ARGS, query: 'html' })).rejects.toMatchObject({
      reason: 'failed',
    });
  });
});
