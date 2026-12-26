// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { removeStockCredits } from '$lib/services/integrations/media-libraries/stock/credit';
import { clearStockCache } from '$lib/services/integrations/media-libraries/stock/utils';

import service, {
  getSearchTerms,
  list,
  parseResults,
  parseVideoResults,
  search,
} from './wikimedia-commons';

vi.mock('@sveltia/i18n', () => ({ locale: { current: 'ja' } }));
vi.mock('@sveltia/utils/misc', () => ({ sleep: vi.fn() }));

// eslint-disable-next-line no-script-url
const SCRIPT_URL = 'javascript:alert(1)';
const THUMB_BASE = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ae';

/**
 * Create a search result like the ones the API returns.
 * @param {object} [args] Arguments.
 * @param {number} [args.pageid] Page ID.
 * @param {number} [args.index] Position in the results.
 * @param {string} [args.title] Page title.
 * @param {Record<string, any>} [args.info] Image information to override.
 * @param {Record<string, string | undefined>} [args.meta] Metadata to override.
 * @returns {any} Result.
 */
const createResult = ({ pageid = 1, index = 1, title, info = {}, meta = {} } = {}) => {
  const metadata = {
    Artist: '<a href="//commons.wikimedia.org/wiki/User:Jane">Jane</a>',
    LicenseShortName: 'CC BY 4.0',
    LicenseUrl: 'https://creativecommons.org/licenses/by/4.0',
    ImageDescription: 'A <b>cup</b>',
    ...meta,
  };

  return {
    pageid,
    index,
    title: title ?? 'File:Korean coffee mix Maxim.jpg',
    imageinfo: [
      {
        thumburl:
          `${THUMB_BASE}/Korean_coffee_mix_Maxim.jpg/1920px-Korean_coffee_mix_Maxim.jpg` +
          '?utm_source=commons.wikimedia.org&utm_campaign=imageinfo',
        descriptionurl: 'https://commons.wikimedia.org/wiki/File:Korean_coffee_mix_Maxim.jpg',
        extmetadata: Object.fromEntries(
          Object.entries(metadata)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, { value }]),
        ),
        ...info,
      },
    ],
  };
};

/**
 * Parse a single search result.
 * @param {Parameters<typeof createResult>[0]} [args] Arguments for {@link createResult}.
 * @returns {any} Asset, if the file is offered.
 */
const parseOne = (args) => parseResults({ query: { pages: [createResult(args)] } })[0];

/**
 * Get the query parameters of the request with the given index.
 * @param {number} [index] Index.
 * @returns {URLSearchParams} Parameters.
 */
const getRequestParams = (index = 0) =>
  new URL(/** @type {string} */ (vi.mocked(fetch).mock.calls[index][0])).searchParams;

/**
 * Make `fetch` return the given JSON.
 * @param {object} json Response body.
 */
const mockResponse = (json) => {
  vi.mocked(fetch).mockResolvedValue(
    /** @type {any} */ ({ ok: true, json: vi.fn().mockResolvedValue(json) }),
  );
};

describe('integrations/media-libraries/stock/wikimedia-commons', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    clearStockCache();
  });

  it('is configured as a service without an API key, license or hotlinking', () => {
    expect(service).toMatchObject({
      serviceType: 'stock_assets',
      serviceId: 'wikimedia_commons',
      serviceLabel: 'Wikimedia Commons',
      serviceURL: 'https://commons.wikimedia.org/',
      showServiceLink: true,
      hotlinking: false,
      authType: 'none',
      list,
      search,
    });
    expect(service.license).toBeUndefined();
  });

  describe('getSearchTerms()', () => {
    it('removes what could act as anything but words', () => {
      expect(getSearchTerms('  cat  haslicense:restricted ')).toBe('cat haslicense restricted');
      expect(getSearchTerms('a \\" b')).toBe('a b');
      expect(getSearchTerms('"red barn" sunset')).toBe('"red barn" sunset');
      expect(getSearchTerms('12" record')).toBe('12 record');
    });
  });

  describe('parseResults()', () => {
    it('converts a result', () => {
      const url = `${THUMB_BASE}/Korean_coffee_mix_Maxim.jpg`;

      expect(parseOne({ pageid: 42 })).toEqual({
        id: '42',
        description: 'A cup',
        previewURL: `${url}/500px-Korean_coffee_mix_Maxim.jpg`,
        downloadURL: `${url}/1920px-Korean_coffee_mix_Maxim.jpg`,
        fileName: 'Korean coffee mix Maxim.jpg',
        kind: 'image',
        credit:
          'Photo by Jane via <a href="https://commons.wikimedia.org/wiki/' +
          'File:Korean_coffee_mix_Maxim.jpg">Wikimedia Commons</a>, ' +
          '<a href="https://creativecommons.org/licenses/by/4.0">CC BY 4.0</a>',
        pageURL: 'https://commons.wikimedia.org/wiki/File:Korean_coffee_mix_Maxim.jpg',
        license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0' },
      });
    });

    it('takes the extension of the served thumbnail, and finds its other sizes', () => {
      const asset = parseOne({
        title: 'File:Old map.tiff',
        info: {
          thumburl: `${THUMB_BASE}/Old_map.tiff/lossy-page1-1920px-Old_map.tiff.JPG?x=1`,
        },
      });

      expect(asset.fileName).toBe('Old map.jpg');
      expect(asset.previewURL).toBe(
        `${THUMB_BASE}/Old_map.tiff/lossy-page1-500px-Old_map.tiff.JPG?x=1`,
      );
    });

    it('keeps a URL without a sized thumbnail or extension', () => {
      const asset = parseOne({ info: { thumburl: 'https://upload.wikimedia.org/a/b' } });

      expect(asset.previewURL).toBe('https://upload.wikimedia.org/a/b');
      expect(asset.fileName).toBe('Korean coffee mix Maxim.jpg');
    });

    it('makes the file name safe and short', () => {
      expect(parseOne({ title: 'File:What? A/B: "C".jpg' }).fileName).toBe('What AB C.jpg');
      expect(parseOne({ title: `File:${'あ'.repeat(200)}.jpg` }).fileName).toBe(
        `${'あ'.repeat(60)}.jpg`,
      );
      expect(parseOne({ pageid: 7, title: 'File:???.jpg' }).fileName).toBe(
        'wikimedia-commons-7.jpg',
      );
    });

    it('reduces HTML metadata to plain text, without hidden text', () => {
      const asset = parseOne({
        meta: {
          Artist: 'Unknown author<span style="display: none;">Unknown author</span>',
          ImageDescription:
            '<style>p{}</style><p>One</p><p>Two<br>Three</p><script>x()</script> &amp; 1 &lt; 2',
        },
      });

      expect(asset.description).toBe('One Two Three & 1 < 2');
      expect(asset.credit).toContain('Photo by Unknown author via ');
    });

    it('falls back to the file name and an unknown author', () => {
      const asset = parseOne({ meta: { Artist: undefined, ImageDescription: ' <br> ' } });

      expect(asset.description).toBe('Korean coffee mix Maxim');
      expect(asset.credit).toContain('Photo by an unknown author via ');
    });

    it('only offers files under CC0, the public domain or CC BY', () => {
      const offered = ['CC0', 'CC0 1.0', 'Public domain', 'CC BY 2.0', 'CC BY 3.0 de'];

      const rejected = [
        'CC BY-SA 4.0',
        'CC BY-SA 3.0 de',
        'CC BY-NC 2.0',
        'CC BY-ND 2.0',
        'GFDL',
        'Attribution',
        'CC BY',
        '',
      ];

      offered.forEach((name) => {
        expect(parseOne({ meta: { LicenseShortName: name } })?.license?.name).toBe(name);
      });
      rejected.forEach((name) => {
        expect(parseOne({ meta: { LicenseShortName: name } })).toBeUndefined();
      });
      expect(parseOne({ meta: { LicenseShortName: undefined } })).toBeUndefined();
    });

    it('uses the standard URL of a CC license that comes without one', () => {
      /**
       * Get the license URL of a result without one.
       * @param {string} name License name.
       * @param {string} [url] License URL.
       * @returns {string | undefined} URL.
       */
      const getURL = (name, url) =>
        parseOne({ meta: { LicenseShortName: name, LicenseUrl: url } }).license.url;

      expect(getURL('CC BY 4.0')).toBe('https://creativecommons.org/licenses/by/4.0/');
      expect(getURL('CC BY 3.0 de', SCRIPT_URL)).toBe(
        'https://creativecommons.org/licenses/by/3.0/de/',
      );
      expect(getURL('CC0')).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
      expect(getURL('Public domain')).toBeUndefined();
      expect(getURL('CC0', '//creativecommons.org/x')).toBe('https://creativecommons.org/x');
    });

    it('leaves out files that lack a thumbnail or page', () => {
      expect(parseOne({ info: { thumburl: undefined } })).toBeUndefined();
      expect(parseOne({ info: { descriptionurl: undefined } })).toBeUndefined();
      expect(parseOne({ info: { descriptionurl: SCRIPT_URL } })).toBeUndefined();
      expect(parseOne({ info: { extmetadata: undefined } })).toBeUndefined();
      expect(
        parseResults({
          query: { pages: [{ pageid: 1, title: 'File:A.jpg', index: 1 }] },
        }),
      ).toEqual([]);
    });

    it('creates a credit that can be removed again', () => {
      const { credit } = parseOne({ meta: { Artist: 'Photo by: <b>A & B</b>' } });

      expect(credit).toContain('Photo by A &amp; B via ');
      expect(removeStockCredits(`Before. ${credit} After.`)).toBe('Before. After.');
    });

    it('returns the results in the order of the search, or none', () => {
      const pages = [createResult({ pageid: 2, index: 2 }), createResult({ pageid: 1, index: 1 })];

      expect(parseResults({ query: { pages } }).map(({ id }) => id)).toEqual(['1', '2']);
      expect(parseResults({})).toEqual([]);
      expect(parseResults({ query: {} })).toEqual([]);
    });

    it('throws on an API error', () => {
      expect(() => parseResults({ error: { code: 'x', info: 'Bad' } })).toThrow(
        'Wikimedia Commons API error: x: Bad',
      );
    });
  });

  describe('list() and search()', () => {
    it('lists featured pictures', async () => {
      mockResponse({ query: { pages: [createResult()] } });

      await expect(list(/** @type {any} */ ({}))).resolves.toHaveLength(1);

      const params = getRequestParams();

      expect(Object.fromEntries(params)).toMatchObject({
        action: 'query',
        format: 'json',
        formatversion: '2',
        origin: '*',
        generator: 'search',
        gsrnamespace: '6',
        gsrlimit: '50',
        iiurlwidth: '1920',
      });
      // The API takes many seconds to prepare the metadata in another language
      expect(params.has('iiextmetadatalanguage')).toBe(false);
      expect(params.get('gsrsearch')).toBe(
        'incategory:"Featured pictures on Wikimedia Commons" filetype:bitmap filew:>1920 ' +
          'haslicense:unrestricted|attribution',
      );
    });

    it('searches with the filters after the terms', async () => {
      mockResponse({ batchcomplete: true });

      await expect(search('red "barn', /** @type {any} */ ({}))).resolves.toEqual([]);
      expect(getRequestParams().get('gsrsearch')).toBe(
        'red barn filetype:bitmap filew:>1920 haslicense:unrestricted|attribution',
      );
    });

    it('lists featured pictures if there is nothing to search for', async () => {
      const queries = [':', '\\', '"', '""', ' - '];

      // The same request is cached
      mockResponse({ batchcomplete: true });
      await Promise.all(queries.map((query) => search(query, /** @type {any} */ ({}))));

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(getRequestParams().get('gsrsearch')).toBe(
        'incategory:"Featured pictures on Wikimedia Commons" ' +
          'filetype:bitmap filew:>1920 haslicense:unrestricted|attribution',
      );
    });

    it('caches results, but not errors', async () => {
      mockResponse({ error: { code: 'x', info: 'Bad' } });

      await expect(search('cat', /** @type {any} */ ({}))).rejects.toThrow('Bad');

      mockResponse({ query: { pages: [createResult()] } });

      await expect(search('cat', /** @type {any} */ ({}))).resolves.toHaveLength(1);
      await expect(search('cat', /** @type {any} */ ({}))).resolves.toHaveLength(1);
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });
});

describe('integrations/media-libraries/stock/wikimedia-commons videos', () => {
  const base = 'https://upload.wikimedia.org/wikipedia/commons';
  const transcoded = `${base}/transcoded/a/ae/Cat.webm/Cat.webm`;

  const info = {
    url: `${base}/a/ae/Cat.webm?utm_source=commons`,
    thumburl: 'https://thumb.wikimedia.org/x/500px-Cat.webm.jpg?utm_source=commons',
    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Cat.webm',
    size: 9000,
    width: 1280,
    height: 720,
    duration: 16,
    mime: 'video/webm',
    derivatives: [
      { src: `${transcoded}.480p.vp9.webm?utm_source=a`, width: 854, height: 480, bandwidth: 800 },
      { src: `${transcoded}.360p.mpeg4.mov`, width: 640, height: 360, bandwidth: 900 },
      { src: `${transcoded}.m3u8`, width: 640, height: 360, bandwidth: -1 },
      { src: `${transcoded}.240p.vp9.webm`, width: 426, height: 240, bandwidth: -1 },
      { src: `${transcoded}.2160p.vp9.webm`, width: 3840, height: 2160, bandwidth: 9 },
      {},
    ],
    extmetadata: {
      LicenseShortName: { value: 'CC BY 4.0' },
      Artist: { value: '<a>Jane</a>' },
      ImageDescription: { value: 'A <b>cat</b>' },
    },
  };

  /**
   * Parse a single video.
   * @param {Record<string, any>} [override] File information to override.
   * @returns {any} Asset.
   */
  const parse = (override = {}) =>
    parseVideoResults({
      query: {
        pages: [
          { pageid: 5, title: 'File:Cat.webm', index: 1, videoinfo: [{ ...info, ...override }] },
        ],
      },
    })[0];

  beforeEach(() => {
    vi.clearAllMocks();
    clearStockCache();
    global.fetch = vi.fn().mockImplementation(async () => new Response('{}'));
  });

  it('parses a video with its WebM files', () => {
    const asset = parse();

    expect(asset).toMatchObject({
      id: '5',
      kind: 'video',
      description: 'A cat',
      previewURL: 'https://thumb.wikimedia.org/x/500px-Cat.webm.jpg',
      downloadURL: `${base}/a/ae/Cat.webm`,
      fileName: 'Cat.webm',
      duration: 16,
      license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    });
    expect(asset.credit).toContain('Video by Jane via ');
    expect(
      asset.renditions.map((/** @type {any} */ { url, size }) => [url.split('/').at(-1), size]),
    ).toEqual([
      ['Cat.webm', 9000],
      ['Cat.webm.480p.vp9.webm', 1600],
      ['Cat.webm.240p.vp9.webm', undefined],
    ]);
  });

  it('never offers an Ogg original, nor one larger than 1080p', () => {
    const ogg = parse({ mime: 'application/ogg', url: `${base}/a/ae/Cat.ogv` });

    expect(ogg.downloadURL).toBe(`${transcoded}.480p.vp9.webm`);
    expect(parse({ width: 3840, height: 2160 }).renditions).toHaveLength(2);
    expect(parse({ url: undefined }).renditions).toHaveLength(2);
    expect(parse({ url: `${base}/a/ae/Cat.ogg` }).renditions).toHaveLength(2);
  });

  it('leaves out videos that can’t be offered', () => {
    expect(parse({ mime: 'application/ogg', derivatives: undefined })).toBeUndefined();
    expect(parse({ thumburl: undefined })).toBeUndefined();
    expect(parse({ descriptionurl: undefined })).toBeUndefined();
    expect(parse({ extmetadata: undefined })).toBeUndefined();
    expect(parse({ extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' } } })).toBeUndefined();
    expect(
      parseVideoResults({ query: { pages: [{ pageid: 1, title: 'File:A.webm', index: 1 }] } }),
    ).toEqual([]);
    expect(parseVideoResults({})).toEqual([]);
    expect(() => parseVideoResults({ error: { code: 'x', info: 'y' } })).toThrow('x: y');
  });

  it('falls back to the file name, and has no size without a duration', () => {
    const asset = parse({
      duration: undefined,
      extmetadata: { LicenseShortName: { value: 'CC0' } },
    });

    expect(asset.description).toBe('Cat');
    expect(asset).not.toHaveProperty('duration');
    expect(asset.renditions[1]).not.toHaveProperty('size');
  });

  it('asks for video information only for the video kind', async () => {
    const options = { apiKey: '', kind: /** @type {const} */ ('video') };

    await list(options);
    await search('cat', options);
    await search('!!', options);

    const [featured, searched, fallback] = vi
      .mocked(fetch)
      .mock.calls.map(([url]) => new URL(String(url)).searchParams);

    expect(featured.get('prop')).toBe('videoinfo');
    expect(featured.get('iiprop')).toBeNull();
    expect(featured.get('viprop')).toBe('url|size|mime|extmetadata|derivatives');
    expect(featured.get('viurlwidth')).toBe('500');
    expect(featured.has('viextmetadatalanguage')).toBe(false);
    expect(featured.get('gsrsearch')).toBe(
      'incategory:"Featured media" filetype:video haslicense:unrestricted|attribution',
    );
    expect(searched.get('gsrsearch')).toBe(
      'cat filetype:video haslicense:unrestricted|attribution',
    );
    // A query with nothing to search for lists the featured videos
    expect(fallback.get('gsrsearch')).toBe(featured.get('gsrsearch'));
  });
});
