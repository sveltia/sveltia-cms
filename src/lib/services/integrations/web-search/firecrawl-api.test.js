import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { MAX_QUERY_LENGTH, searchWeb } from './firecrawl-api';

/**
 * Make `fetch()` answer with the given body.
 * @param {any} body Response body.
 * @param {number} [status] HTTP status.
 */
const respond = (body, status = 200) => {
  vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(body), { status }));
};

describe('searchWeb()', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('sends a query cut to the limit, without following redirects', async () => {
    respond({ success: true, data: { web: [] } });

    const { signal } = new AbortController();

    await searchWeb({ query: 'a'.repeat(MAX_QUERY_LENGTH + 10), apiKey: 'fc-key', signal });

    const [url, init] = /** @type {any} */ (vi.mocked(fetch).mock.calls[0]);

    expect(url).toBe('https://api.firecrawl.dev/v2/search');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBe(signal);
    expect(init.headers.Authorization).toBe('Bearer fc-key');
    expect(JSON.parse(init.body)).toEqual({ query: 'a'.repeat(MAX_QUERY_LENGTH), limit: 5 });
  });

  test('takes only what’s usable from the results', async () => {
    respond({
      data: {
        web: [
          { url: ' https://example.com/é ', title: ' A\n\n title ', description: 'x'.repeat(900) },
          // eslint-disable-next-line no-script-url
          { url: 'javascript:alert(1)', title: 'Bad' },
          { url: '/relative', title: 'Bad' },
          { url: `https://example.com/${'a'.repeat(3000)}` },
          { title: 'No URL' },
          null,
          'string',
          { url: 'http://example.org', title: 42, description: { text: 'no' } },
        ],
      },
    });

    expect(await searchWeb({ query: 'q', apiKey: 'k' })).toEqual([
      { url: 'https://example.com/%C3%A9', title: 'A title', description: 'x'.repeat(500) },
      { url: 'http://example.org/', title: '42', description: '' },
    ]);
  });

  test('returns no more results than asked for', async () => {
    respond({
      data: { web: Array.from({ length: 8 }, (_, i) => ({ url: `https://example.com/${i}` })) },
    });

    expect(await searchWeb({ query: 'q', apiKey: 'k' })).toHaveLength(5);
  });

  test('rejects an unexpected response', async () => {
    respond({ success: true, data: {} });
    await expect(searchWeb({ query: 'q', apiKey: 'k' })).rejects.toThrow(
      'Invalid response format from Firecrawl API.',
    );
  });

  test.each([
    [401, 'The Firecrawl API key is invalid.'],
    [402, 'The Firecrawl account is out of credits.'],
    [429, 'The Firecrawl rate limit has been exceeded. Try again later.'],
    [500, 'Firecrawl API error: 500'],
  ])('explains a %i error', async (status, message) => {
    respond({ success: false, error: 'Nope' }, status);
    await expect(searchWeb({ query: 'q', apiKey: 'k' })).rejects.toThrow(message);
  });

  test('passes on a network error', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(searchWeb({ query: 'q', apiKey: 'k' })).rejects.toThrow('Failed to fetch');
  });
});
