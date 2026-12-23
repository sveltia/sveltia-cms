import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearStockCache } from '$lib/services/integrations/media-libraries/stock/utils';

import unsplashService, { getLocale, list, parseResults, search, trackDownload } from './unsplash';

const mockLocale = vi.hoisted(() => ({ current: 'en', set: vi.fn() }));

// Mock dependencies
vi.mock('@sveltia/i18n', () => ({
  locale: mockLocale,
}));

vi.mock('@sveltia/utils/misc', () => ({
  sleep: vi.fn(),
}));

// Setup global fetch mock
global.fetch = vi.fn();

describe('integrations/media-libraries/stock/unsplash', () => {
  const mockApiKey = 'test-api-key-12345678901234567890';

  beforeEach(async () => {
    vi.clearAllMocks();
    clearStockCache();

    // Set the default locale
    mockLocale.current = 'en';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('service configuration', () => {
    it('should have correct service configuration', () => {
      expect(unsplashService.serviceType).toBe('stock_assets');
      expect(unsplashService.serviceId).toBe('unsplash');
      expect(unsplashService.serviceLabel).toBe('Unsplash');
      expect(unsplashService.serviceURL).toBe('https://unsplash.com/');
      expect(unsplashService.showServiceLink).toBe(true);
      expect(unsplashService.hotlinking).toBe(true);
      expect(unsplashService.authType).toBe('api_key');
      expect(unsplashService.developerURL).toBe('https://unsplash.com/developers');
      expect(unsplashService.apiKeyURL).toBe('https://unsplash.com/oauth/applications');
      expect(unsplashService.apiKeyPattern).toBeInstanceOf(RegExp);
      // eslint-disable-next-line import-x/no-named-as-default-member
      expect(unsplashService.list).toBeDefined();
      // eslint-disable-next-line import-x/no-named-as-default-member
      expect(unsplashService.search).toBeDefined();
    });

    it('should have named exports available', () => {
      expect(typeof parseResults).toBe('function');
      expect(typeof getLocale).toBe('function');
      expect(typeof list).toBe('function');
      expect(typeof search).toBe('function');
    });

    it('should validate API key pattern', () => {
      const { apiKeyPattern } = unsplashService;

      if (apiKeyPattern) {
        // Valid API keys
        expect(apiKeyPattern.test('abcd1234-efgh5678-ijkl9012-mnop3456-qrst7890')).toBe(true);
        expect(apiKeyPattern.test('1234567890abcdef1234567890abcdef12345678')).toBe(true);
        expect(apiKeyPattern.test('1234567890abcdef_234567890abcdef12345678')).toBe(true);

        // Invalid API keys
        expect(apiKeyPattern.test('short')).toBe(false);
        expect(apiKeyPattern.test('contains@special#chars')).toBe(false);
        expect(apiKeyPattern.test('')).toBe(false);
      }
    });
  });

  describe('utility functions', () => {
    describe('getLocale', () => {
      it('should return "en" by default', () => {
        expect(getLocale()).toBe('en');
      });

      it('should find exact locale match (case-insensitive)', () => {
        mockLocale.current = 'zh-Hans';
        expect(getLocale()).toBe('zh-Hans');

        mockLocale.current = 'PT-PT';
        expect(getLocale()).toBe('pt-pt');
      });

      it('should find language match when exact locale not available', () => {
        mockLocale.current = 'ja-JP';
        expect(getLocale()).toBe('ja');

        mockLocale.current = 'es-MX';
        expect(getLocale()).toBe('es');
      });

      it('should fallback to English for unsupported locales', () => {
        mockLocale.current = 'unsupported-locale';
        expect(getLocale()).toBe('en');

        mockLocale.current = 'xyz-ABC';
        expect(getLocale()).toBe('en');
      });
    });

    describe('parseResults', () => {
      it('should parse API results correctly', () => {
        const mockApiResults = /** @type {any} */ ([
          {
            id: '12345',
            description: 'Beautiful sunset over mountains',
            alt_description: 'Mountain landscape at sunset',
            urls: {
              regular: 'https://images.unsplash.com/photo-12345?w=1080',
              thumb: 'https://images.unsplash.com/photo-12345?w=200',
            },
            user: {
              username: 'johndoe',
              name: 'John Doe',
            },
          },
          {
            id: '67890',
            description: '',
            alt_description: 'Ocean waves crashing on shore',
            urls: {
              regular: 'https://images.unsplash.com/photo-67890?w=1080',
              thumb: 'https://images.unsplash.com/photo-67890?w=200',
            },
            user: {
              username: 'janesmith',
              name: 'Jane Smith',
            },
          },
        ]);

        const results = parseResults(mockApiResults);

        expect(results).toHaveLength(2);
        expect(results[0]).toMatchObject({
          id: '12345',
          description: 'Beautiful sunset over mountains — Mountain landscape at sunset',
          previewURL: expect.stringContaining('photo-12345'),
          downloadURL: expect.stringContaining('photo-12345'),
          fileName: 'john-doe-12345-unsplash.jpg',
          kind: 'image',
          credit: expect.stringContaining('John Doe'),
        });

        expect(results[1]).toMatchObject({
          id: '67890',
          description: 'Ocean waves crashing on shore',
          fileName: 'jane-smith-67890-unsplash.jpg',
          kind: 'image',
        });
      });

      it('should handle photos without description', () => {
        const mockApiResults = /** @type {any} */ ([
          {
            id: '99999',
            description: '',
            alt_description: '',
            urls: {
              regular: 'https://images.unsplash.com/photo-99999',
              thumb: 'https://images.unsplash.com/photo-99999-thumb',
            },
            user: {
              username: 'noname',
              name: 'No Name',
            },
          },
        ]);

        const results = parseResults(mockApiResults);

        expect(results[0].description).toBe('');
        expect(results[0].fileName).toBe('no-name-99999-unsplash.jpg');
      });

      it('should escape the user name and the link in the credit', () => {
        const [result] = parseResults(
          /** @type {any} */ ([
            {
              id: '1',
              description: 'Test photo',
              alt_description: '',
              urls: { regular: 'https://example.com/r.jpg', thumb: 'https://example.com/t.jpg' },
              user: { username: 'smith"&', name: 'Smith & <Jones>' },
            },
          ]),
        );

        expect(result.credit).toContain('href="https://unsplash.com/@smith&quot;&amp;?');
        expect(result.credit).toContain('>Smith &amp; &lt;Jones&gt;</a>');
      });

      it('should properly format credit links', () => {
        const mockApiResults = /** @type {any} */ ([
          {
            id: '11111',
            description: 'Test photo',
            alt_description: '',
            urls: {
              regular: 'https://images.unsplash.com/photo-11111',
              thumb: 'https://images.unsplash.com/photo-11111-thumb',
            },
            user: {
              username: 'testuser',
              name: 'Test User',
            },
          },
        ]);

        const results = parseResults(mockApiResults);

        expect(results[0].credit).toContain('utm_source=sveltia-cms&amp;utm_medium=referral');
        expect(results[0].credit).toContain(
          'href="https://unsplash.com/@testuser?utm_source=sveltia-cms&amp;utm_medium=referral"',
        );
        expect(results[0].credit).toContain(
          'href="https://unsplash.com/?utm_source=sveltia-cms&amp;utm_medium=referral"',
        );
      });
    });
  });

  describe('download tracking', () => {
    it('should keep the download location of a photo', () => {
      const [asset] = parseResults(
        /** @type {any} */ ([
          {
            id: '12345',
            description: 'Sunset',
            alt_description: '',
            urls: {
              regular: 'https://images.unsplash.com/a',
              thumb: 'https://images.unsplash.com/b',
            },
            user: { username: 'johndoe', name: 'John Doe' },
            links: { download_location: 'https://api.unsplash.com/photos/12345/download?ixid=x' },
          },
        ]),
      );

      expect(asset.downloadTrackingURL).toBe(
        'https://api.unsplash.com/photos/12345/download?ixid=x',
      );
      // No photo page
      expect(asset.pageURL).toBeUndefined();

      const [withPage] = parseResults(
        /** @type {any} */ ([
          {
            id: '12345',
            description: 'Sunset',
            alt_description: '',
            urls: {
              regular: 'https://images.unsplash.com/a',
              thumb: 'https://images.unsplash.com/b',
            },
            user: { username: 'johndoe', name: 'John Doe' },
            links: { html: 'https://unsplash.com/photos/sunset-12345' },
          },
        ]),
      );

      expect(withPage.pageURL).toBe(
        'https://unsplash.com/photos/sunset-12345?utm_source=sveltia-cms&utm_medium=referral',
      );
      // eslint-disable-next-line import-x/no-named-as-default-member
      expect(unsplashService.trackDownload).toBe(trackDownload);
    });

    it('should request the download location with the API key', async () => {
      vi.mocked(fetch).mockResolvedValue(
        /** @type {any} */ ({ ok: true, json: vi.fn().mockResolvedValue({}) }),
      );

      await trackDownload(
        /** @type {any} */ ({ downloadTrackingURL: 'https://api.unsplash.com/photos/1/download' }),
        /** @type {any} */ ({ apiKey: mockApiKey }),
      );

      expect(fetch).toHaveBeenCalledWith('https://api.unsplash.com/photos/1/download', {
        headers: { Authorization: `Client-ID ${mockApiKey}` },
      });
    });

    it('should do nothing without a download location', async () => {
      await trackDownload(/** @type {any} */ ({}), /** @type {any} */ ({ apiKey: mockApiKey }));

      expect(fetch).not.toHaveBeenCalled();
    });

    it.each([
      'https://example.com/photos/1/download',
      'http://api.unsplash.com/photos/1/download',
      '/photos/1/download',
    ])('should not send the API key to %s', async (downloadTrackingURL) => {
      await trackDownload(
        /** @type {any} */ ({ downloadTrackingURL }),
        /** @type {any} */ ({ apiKey: mockApiKey }),
      );

      expect(fetch).not.toHaveBeenCalled();
    });

    it('should only log a failed request, without rejecting', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const asset = /** @type {any} */ ({ downloadTrackingURL: 'https://api.unsplash.com/x' });
      const options = /** @type {any} */ ({ apiKey: mockApiKey });

      vi.mocked(fetch).mockResolvedValueOnce(/** @type {any} */ ({ ok: false, status: 403 }));
      await expect(trackDownload(asset, options)).resolves.toBeUndefined();
      vi.mocked(fetch).mockRejectedValueOnce(new Error('Network error'));
      await expect(trackDownload(asset, options)).resolves.toBeUndefined();

      expect(consoleError).toHaveBeenCalledTimes(2);
    });
  });

  describe('list function', () => {
    const mockListResponse = [
      {
        id: '11111',
        description: 'City skyline at night',
        alt_description: 'Urban landscape with lights',
        urls: {
          regular:
            'https://images.unsplash.com/photo-11111?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w1MDcxMzJ8MHwxfHJhbmRvbXx8fHx8fHx8fDE2OTk1NzM2MDA&ixlib=rb-4.0.3&q=80&w=1080',
          thumb:
            'https://images.unsplash.com/photo-11111?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w1MDcxMzJ8MHwxfHJhbmRvbXx8fHx8fHx8fDE2OTk1NzM2MDA&ixlib=rb-4.0.3&q=80&w=200',
        },
        user: {
          username: 'photographer',
          name: 'Pro Photographer',
        },
      },
      {
        id: '22222',
        description: null,
        alt_description: 'Beautiful nature scene',
        urls: {
          regular:
            'https://images.unsplash.com/photo-22222?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w1MDcxMzJ8MHwxfHJhbmRvbXx8fHx8fHx8fDE2OTk1NzM2MDA&ixlib=rb-4.0.3&q=80&w=1080',
          thumb:
            'https://images.unsplash.com/photo-22222?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w1MDcxMzJ8MHwxfHJhbmRvbXx8fHx8fHx8fDE2OTk1NzM2MDA&ixlib=rb-4.0.3&q=80&w=200',
        },
        user: {
          username: 'naturelover',
          name: 'Nature Lover',
        },
      },
    ];

    it('should fetch curated pictures', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue(mockListResponse),
        }),
      );

      const results = await list({ apiKey: mockApiKey });

      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('https://api.unsplash.com/photos?per_page=30'),
        expect.objectContaining({
          headers: { Authorization: `Client-ID ${mockApiKey}` },
        }),
      );

      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({
        id: '11111',
        description: 'City skyline at night — Urban landscape with lights',
        previewURL: expect.stringContaining('photo-11111'),
        downloadURL: expect.stringContaining('photo-11111'),
        fileName: 'pro-photographer-11111-unsplash.jpg',
        kind: 'image',
        credit: expect.stringContaining('Pro Photographer'),
      });

      expect(results[1]).toMatchObject({
        id: '22222',
        description: 'Beautiful nature scene',
        fileName: 'nature-lover-22222-unsplash.jpg',
        kind: 'image',
      });
    });

    it('should handle API errors in list', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: false,
          status: 401,
        }),
      );

      await expect(list({ apiKey: mockApiKey })).rejects.toThrow();
    });

    it('should include required list parameters', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue([]),
        }),
      );

      await list({ apiKey: mockApiKey });

      const fetchCall = fetchMock.mock.calls[0];
      const url = new URL(/** @type {string} */ (fetchCall?.[0]));

      expect(url.searchParams.get('per_page')).toBe('30');
      expect(fetchCall?.[1]?.headers).toEqual({ Authorization: `Client-ID ${mockApiKey}` });
    });

    it('should properly format credit links in list results', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue(mockListResponse),
        }),
      );

      const results = await list({ apiKey: mockApiKey });

      expect(results[0].credit).toContain('utm_source=sveltia-cms&amp;utm_medium=referral');
      expect(results[0].credit).toContain(
        'href="https://unsplash.com/@photographer?utm_source=sveltia-cms&amp;utm_medium=referral"',
      );
      expect(results[0].credit).toContain(
        'href="https://unsplash.com/?utm_source=sveltia-cms&amp;utm_medium=referral"',
      );
    });
  });

  describe('search function', () => {
    const mockSearchResponse = {
      results: [
        {
          id: '12345',
          description: 'Beautiful sunset over mountains',
          alt_description: 'Mountain landscape at sunset',
          urls: {
            regular:
              'https://images.unsplash.com/photo-12345?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w1MDcxMzJ8MHwxfHNlYXJjaHwxfHxzdW5zZXR8ZW58MHx8fHwxNjk5NTczNjAw&ixlib=rb-4.0.3&q=80&w=1080',
            thumb:
              'https://images.unsplash.com/photo-12345?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w1MDcxMzJ8MHwxfHNlYXJjaHwxfHxzdW5zZXR8ZW58MHx8fHwxNjk5NTczNjAw&ixlib=rb-4.0.3&q=80&w=200',
          },
          user: {
            username: 'johndoe',
            name: 'John Doe',
          },
        },
        {
          id: '67890',
          description: null,
          alt_description: 'Ocean waves crashing on shore',
          urls: {
            regular:
              'https://images.unsplash.com/photo-67890?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w1MDcxMzJ8MHwxfHNlYXJjaHwyfHxzdW5zZXR8ZW58MHx8fHwxNjk5NTczNjAw&ixlib=rb-4.0.3&q=80&w=1080',
            thumb:
              'https://images.unsplash.com/photo-67890?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w1MDcxMzJ8MHwxfHNlYXJjaHwyfHxzdW5zZXR8ZW58MHx8fHwxNjk5NTczNjAw&ixlib=rb-4.0.3&q=80&w=200',
          },
          user: {
            username: 'janesmith',
            name: 'Jane Smith',
          },
        },
      ],
      total_pages: 1,
    };

    it('should search for images with query', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue(mockSearchResponse),
        }),
      );

      const results = await search('sunset', { apiKey: mockApiKey });

      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('https://api.unsplash.com/search/photos'),
        expect.objectContaining({
          headers: { Authorization: `Client-ID ${mockApiKey}` },
        }),
      );

      const fetchCall = fetchMock.mock.calls[0];
      const url = new URL(/** @type {string} */ (fetchCall?.[0]));

      expect(url.searchParams.get('query')).toBe('sunset');
      expect(url.searchParams.get('per_page')).toBe('30');
      expect(url.searchParams.get('lang')).toBe('en');
      expect(url.searchParams.get('page')).toBe('1');

      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({
        id: '12345',
        description: 'Beautiful sunset over mountains — Mountain landscape at sunset',
        previewURL: expect.stringContaining('photo-12345'),
        downloadURL: expect.stringContaining('photo-12345'),
        fileName: 'john-doe-12345-unsplash.jpg',
        kind: 'image',
        credit: expect.stringContaining('John Doe'),
      });

      expect(results[1]).toMatchObject({
        id: '67890',
        description: 'Ocean waves crashing on shore',
        fileName: 'jane-smith-67890-unsplash.jpg',
        kind: 'image',
      });
    });

    it('should search with empty query', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue({ results: [], total_pages: 1 }),
        }),
      );

      const results = await search('', { apiKey: mockApiKey });
      const fetchCall = fetchMock.mock.calls[0];
      const url = new URL(/** @type {string} */ (fetchCall?.[0]));

      expect(url.searchParams.get('query')).toBe('');
      expect(results).toHaveLength(0);
    });

    it('should fetch only one page when there are no results', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValue(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue({ results: [], total_pages: 0 }),
        }),
      );

      const results = await search('nothing', { apiKey: mockApiKey });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(results).toHaveLength(0);
    });

    it('should handle multiple pages of search results', async () => {
      const { sleep } = await import('@sveltia/utils/misc');
      const sleepMock = vi.mocked(sleep);
      const fetchMock = vi.mocked(fetch);

      // Mock first page response
      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue({
            results: [mockSearchResponse.results[0]],
            total_pages: 2,
          }),
        }),
      );

      // Mock second page response
      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue({
            results: [mockSearchResponse.results[1]],
            total_pages: 2,
          }),
        }),
      );

      const results = await search('nature', { apiKey: mockApiKey });

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(sleepMock).toHaveBeenCalledWith(50);
      expect(results).toHaveLength(2);
    });

    it('should handle API errors', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: false,
          status: 401,
        }),
      );

      await expect(search('test', { apiKey: mockApiKey })).rejects.toThrow();
    });

    it('should use supported locale in search parameters', async () => {
      mockLocale.current = 'ja-JP'; // Japanese locale

      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue(mockSearchResponse),
        }),
      );

      await search('test', { apiKey: mockApiKey });

      const fetchCall = fetchMock.mock.calls[0];
      const url = new URL(/** @type {string} */ (fetchCall?.[0]));

      expect(url.searchParams.get('lang')).toBe('ja');
    });

    it('should fallback to English for unsupported locales', async () => {
      mockLocale.current = 'unsupported-locale';

      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue(mockSearchResponse),
        }),
      );

      await search('test', { apiKey: mockApiKey });

      const fetchCall = fetchMock.mock.calls[0];
      const url = new URL(/** @type {string} */ (fetchCall?.[0]));

      expect(url.searchParams.get('lang')).toBe('en');
    });

    it('should handle photos without description', async () => {
      const responseWithoutDesc = {
        results: [
          {
            id: '99999',
            description: null,
            alt_description: null,
            urls: {
              regular: 'https://images.unsplash.com/photo-99999',
              thumb: 'https://images.unsplash.com/photo-99999-thumb',
            },
            user: {
              username: 'noname',
              name: 'No Name',
            },
          },
        ],
        total_pages: 1,
      };

      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue(responseWithoutDesc),
        }),
      );

      const results = await search('test', { apiKey: mockApiKey });

      expect(results[0].description).toBe('');
      expect(results[0].fileName).toBe('no-name-99999-unsplash.jpg');
    });

    it('should properly format credit links', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          json: vi.fn().mockResolvedValue(mockSearchResponse),
        }),
      );

      const results = await search('test', { apiKey: mockApiKey });

      expect(results[0].credit).toContain('utm_source=sveltia-cms&amp;utm_medium=referral');
      expect(results[0].credit).toContain(
        'href="https://unsplash.com/@johndoe?utm_source=sveltia-cms&amp;utm_medium=referral"',
      );
      expect(results[0].credit).toContain(
        'href="https://unsplash.com/?utm_source=sveltia-cms&amp;utm_medium=referral"',
      );
    });

    it('should limit to maximum 5 pages for search results', async () => {
      const { sleep } = await import('@sveltia/utils/misc');
      const sleepMock = vi.mocked(sleep);
      const fetchMock = vi.mocked(fetch);

      // Mock responses for 5 pages
      for (let i = 1; i <= 5; i += 1) {
        fetchMock.mockResolvedValueOnce(
          /** @type {any} */ ({
            ok: true,
            json: vi.fn().mockResolvedValue({
              results: [
                {
                  id: `photo${i}`,
                  description: `Photo ${i}`,
                  alt_description: null,
                  urls: { regular: `url${i}`, thumb: `thumb${i}` },
                  user: { username: `user${i}`, name: `User ${i}` },
                },
              ],
              total_pages: 5, // Set consistent total_pages
            }),
          }),
        );
      }

      await search('nature', { apiKey: mockApiKey });

      expect(fetchMock).toHaveBeenCalledTimes(5);
      expect(sleepMock).toHaveBeenCalledTimes(4); // Called between pages
    });
  });
});
