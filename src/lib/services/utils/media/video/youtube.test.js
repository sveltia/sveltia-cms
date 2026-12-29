import { describe, expect, test, vi } from 'vitest';

import {
  formatYouTubeVideo,
  getSourceThumbnailURL,
  getYouTubeEmbedURL,
  getYouTubeThumbnailURL,
  isYouTubeVideoURL,
  parseYouTubeVideo,
} from './youtube';

// Mock the isURL utility
vi.mock('@sveltia/utils/string', () => ({
  isURL: vi.fn(),
}));

describe('isYouTubeVideoURL', () => {
  test('should return false for non-URL strings', async () => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(false);

    expect(isYouTubeVideoURL('not-a-url')).toBe(false);
    expect(isURL).toHaveBeenCalledWith('not-a-url');
  });

  test('should return true for YouTube watch URLs', async () => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(true);

    expect(isYouTubeVideoURL('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeVideoURL('https://www.youtube-nocookie.com/watch?v=dQw4w9WgXcQ')).toBe(true);
  });

  test('should return true for YouTube playlist URLs', async () => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(true);

    expect(
      isYouTubeVideoURL('https://www.youtube.com/playlist?list=PLRqwX-V7Uu6ZiZxtDDRCi6uhfTH4FilpH'),
    ).toBe(true);
    expect(
      isYouTubeVideoURL(
        'https://www.youtube-nocookie.com/playlist?list=PLRqwX-V7Uu6ZiZxtDDRCi6uhfTH4FilpH',
      ),
    ).toBe(true);
  });

  test('should return true for YouTube embed URLs', async () => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(true);

    expect(isYouTubeVideoURL('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeVideoURL('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')).toBe(true);
  });

  test('should return true for youtu.be URLs', async () => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(true);

    expect(isYouTubeVideoURL('https://youtu.be/dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeVideoURL('https://youtu.be/dQw4w9WgXcQ?t=30')).toBe(true);
  });

  test('should return false for invalid YouTube URLs', async () => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(true);

    // Wrong domain
    expect(isYouTubeVideoURL('https://www.example.com/watch?v=dQw4w9WgXcQ')).toBe(false);

    // Missing video ID (but valid watch path)
    expect(isYouTubeVideoURL('https://www.youtube.com/watch')).toBe(false);

    // Wrong path
    expect(isYouTubeVideoURL('https://www.youtube.com/video?v=dQw4w9WgXcQ')).toBe(false);

    // Note: Empty youtu.be path will still return true due to the pathname check
    // The function checks `!!pathname` which is truthy for '/'
  });
});

describe('getYouTubeEmbedURL', () => {
  test('should convert watch URL to embed URL', () => {
    const result = getYouTubeEmbedURL('https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    expect(result).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });

  test('should convert watch URL with playlist to embed URL', () => {
    const result = getYouTubeEmbedURL(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLRqwX-V7Uu6ZiZxtDDRCi6uhfTH4FilpH',
    );

    expect(result).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?list=PLRqwX-V7Uu6ZiZxtDDRCi6uhfTH4FilpH&listType=playlist',
    );
  });

  test('should convert watch URL with additional parameters', () => {
    const result = getYouTubeEmbedURL('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s');

    expect(result).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });

  test('should handle playlist URLs', () => {
    const result = getYouTubeEmbedURL(
      'https://www.youtube.com/playlist?list=PLRqwX-V7Uu6ZiZxtDDRCi6uhfTH4FilpH',
    );

    expect(result).toBe(
      'https://www.youtube-nocookie.com/embed/videoseries?list=PLRqwX-V7Uu6ZiZxtDDRCi6uhfTH4FilpH',
    );
  });

  test('should handle youtu.be URLs', () => {
    const result = getYouTubeEmbedURL('https://youtu.be/dQw4w9WgXcQ');

    expect(result).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });

  test('should handle embed URLs', () => {
    const result = getYouTubeEmbedURL('https://www.youtube.com/embed/dQw4w9WgXcQ');

    expect(result).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });
});

describe('YouTube embed path traversal', () => {
  const payloads = [
    'https://www.youtube.com/watch?v=..%2F..%2Fredirect%3Fq%3Dhttps%3A%2F%2Fevil.example%2F',
    'https://www.youtube-nocookie.com/watch?v=%2E%2E%2Fredirect',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=',
    `https://www.youtube.com/watch?v=${'a'.repeat(65)}`,
    'https://youtu.be/%2e%2e%2Fredirect',
    'https://youtu.be/abc/def',
    'https://youtu.be/',
    'https://www.youtube.com/embed/..%2Fredirect',
    'https://www.youtube.com/embed/%2e%2e%2f%2e%2e%2fredirect',
    'https://www.youtube.com/embed/abc/def',
  ];

  test.each(payloads)('should not embed %s', async (url) => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(true);

    expect(getYouTubeEmbedURL(url)).toBe('');
    expect(isYouTubeVideoURL(url)).toBe(false);
  });

  test('should never leave the embed player through dot segments', () => {
    // The browser resolves these before the path is used, leaving a single harmless segment
    expect(getYouTubeEmbedURL('https://youtu.be/%2e%2e/redirect')).toBe(
      'https://www.youtube-nocookie.com/embed/redirect',
    );
    expect(getYouTubeEmbedURL('https://www.youtube.com/embed/%2e%2e/redirect')).toBe(
      'https://www.youtube-nocookie.com/embed/redirect',
    );
  });

  test('should keep the parameters of normal URLs', () => {
    expect(getYouTubeEmbedURL('https://youtu.be/dQw4w9WgXcQ?t=30')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?t=30',
    );
    expect(getYouTubeEmbedURL('https://www.youtube.com/embed/a_b-C?start=5')).toBe(
      'https://www.youtube-nocookie.com/embed/a_b-C?start=5',
    );
  });
});

const ID = 'dQw4w9WgXcQ';

describe('String preview of the newer link shapes', () => {
  test.each([
    `https://youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}/`,
  ])('should embed %s', async (url) => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(true);

    expect(isYouTubeVideoURL(url)).toBe(true);
    expect(getYouTubeEmbedURL(url)).toContain(`https://www.youtube-nocookie.com/embed/${ID}`);
  });

  test('should keep the start time of a live stream link', () => {
    expect(getYouTubeEmbedURL(`https://www.youtube.com/live/${ID}?t=1m30s`)).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?start=90`,
    );
  });

  test('should not embed an http link or a look-alike host', async () => {
    const { isURL } = await import('@sveltia/utils/string');

    vi.mocked(isURL).mockReturnValue(true);

    expect(isYouTubeVideoURL(`http://www.youtube.com/watch?v=${ID}`)).toBe(false);
    expect(isYouTubeVideoURL(`https://youtube.com.evil.test/watch?v=${ID}`)).toBe(false);
  });
});

describe('parseYouTubeVideo', () => {
  test.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `http://youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch/?v=${ID}&index=2`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://www.youtube-nocookie.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/embed/${ID}/`,
    `https://youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `  HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}\n`,
  ])('should parse %s', (value) => {
    expect(parseYouTubeVideo(value)).toEqual({ id: ID });
  });

  test.each([
    ['t=90', 90],
    ['t=90s', 90],
    ['t=1m30s', 90],
    ['t=1h2m3s', 3723],
    ['start=90', 90],
    ['t=2m', 120],
  ])('should read the start time from %s', (query, start) => {
    expect(parseYouTubeVideo(`https://youtu.be/${ID}?${query}`)).toEqual({ id: ID, start });
  });

  test('should read the playlist the video is in', () => {
    [
      `https://www.youtube.com/watch?v=${ID}&list=PL12-3_4&index=2`,
      `https://youtu.be/${ID}?list=PL12-3_4`,
      `https://www.youtube.com/embed/${ID}?list=PL12-3_4`,
    ].forEach((value) => {
      expect(parseYouTubeVideo(value)).toEqual({ id: ID, list: 'PL12-3_4' });
    });

    expect(parseYouTubeVideo(`https://youtu.be/${ID}?list=PL123&t=90`)).toEqual({
      id: ID,
      start: 90,
      list: 'PL123',
    });
  });

  test.each(['', 'a%26b', '%22%3E%3Cscript%3E', 'a/b', 'a'.repeat(65)])(
    'should ignore the playlist ID %s',
    (list) => {
      expect(parseYouTubeVideo(`https://youtu.be/${ID}?list=${list}`)).toEqual({ id: ID });
    },
  );

  test('should read the start time from the hash', () => {
    expect(parseYouTubeVideo(`https://www.youtube.com/watch?v=${ID}#t=90`)).toEqual({
      id: ID,
      start: 90,
    });
  });

  test.each(['t=0', 't=abc', 't=', 't=-5', 't=1.5', 'start=%3Cscript%3E', `t=${'9'.repeat(20)}`])(
    'should ignore the start time %s',
    (query) => {
      expect(parseYouTubeVideo(`https://youtu.be/${ID}?${query}`)).toEqual({ id: ID });
    },
  );

  test('should only take a bare ID if allowed', () => {
    expect(parseYouTubeVideo(ID)).toBeUndefined();
    expect(parseYouTubeVideo(ID, { allowId: true })).toEqual({ id: ID });
    expect(parseYouTubeVideo('a_b-C_d-E_f', { allowId: true })).toEqual({ id: 'a_b-C_d-E_f' });
  });

  test.each([
    '',
    'abc',
    `${ID}x`,
    'videoseries',
    'live_stream',
    '../../../etc',
    '/uploads/a.mp4',
    'javascript:alert(1)', // eslint-disable-line no-script-url
    `javascript://www.youtube.com/watch?v=${ID}`,
    `data:text/html,${ID}`,
    `//www.youtube.com/watch?v=${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `https://youtube.com.evil.test/watch?v=${ID}`,
    `https://evilyoutube.com/watch?v=${ID}`,
    `https://www.youtube.com./watch?v=${ID}`,
    `https://www.youtube.com@evil.test/watch?v=${ID}`,
    `https://evil.test@www.youtube.com/watch?v=${ID}`,
    `https://user:pw@www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com:8080/watch?v=${ID}`,
    `https://evil.test/?u=https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?v=${ID} extra`,
    'https://www.youtube.com/watch?v=..%2F..%2Fabc',
    'https://www.youtube.com/watch?v=..%2Fredirect',
    'https://youtu.be/%2e%2e%2Fredirec',
    'https://www.youtube.com/embed/..%2Fredirec',
    `https://youtu.be/${ID}/more`,
    'https://youtu.be/',
    'https://www.youtube.com/watch',
    `https://www.youtube.com/v/${ID}`,
    `https://youtube-nocookie.com/shorts/${ID}`,
    'https://www.youtube.com/playlist?list=PLRqwX-V7Uu6Z',
    'https://www.youtube.com/embed/videoseries?list=PLRqwX-V7Uu6Z',
    'https://www.youtube.com/embed/live_stream?channel=abc',
    'https://[bad',
    `https://youtu.be/${ID}?x=${'a'.repeat(4000)}`,
  ])('should reject %s', (value) => {
    expect(parseYouTubeVideo(value, { allowId: true })).toBeUndefined();
  });

  test('should reject non-strings', () => {
    [undefined, null, 12345678901, {}, []].forEach((value) => {
      expect(parseYouTubeVideo(value, { allowId: true })).toBeUndefined();
    });
  });
});

describe('parseYouTubeVideo with embed code', () => {
  const src = `https://www.youtube.com/embed/${ID}`;

  test.each([
    `<iframe src="${src}"></iframe>`,
    `<IFRAME SRC='${src}'></IFRAME>`,
    `<iframe src=${src}></iframe>`,
    `<iframe width="560" height="315" src="${src}" title="A > B" allowfullscreen>\n</iframe>`,
    `<iframe src="//www.youtube-nocookie.com/embed/${ID}"></iframe>`,
    `<iframe src="${src}" src="https://evil.test/"></iframe>`,
  ])('should parse %s', (value) => {
    expect(parseYouTubeVideo(value)).toEqual({ id: ID });
  });

  test('should decode the ampersands of the URL', () => {
    expect(parseYouTubeVideo(`<iframe src="${src}?si=a&amp;start=30"></iframe>`)).toEqual({
      id: ID,
      start: 30,
    });
  });

  test.each([
    '<iframe></iframe>',
    '<iframe src></iframe>',
    `<iframe src="https://evil.test/embed/${ID}"></iframe>`,
    `<iframe src="https://youtube.com.evil.test/embed/${ID}"></iframe>`,
    `<iframe src="https://youtu.be/embed/${ID}"></iframe>`,
    `<iframe src="https://www.youtube.com/watch?v=${ID}"></iframe>`,
    '<iframe src="javascript:alert(1)"></iframe>',
    `<iframe src="https://evil.test/" src="${src}"></iframe>`,
    `<iframe src="${src}" onload="alert(1)"></iframe>`,
    `<iframe src="${src}" ONERROR=alert(1)></iframe>`,
    `<iframe src="${src}" srcdoc="<script>alert(1)</script>"></iframe>`,
    `<iframe src="${src}"></iframe><script>alert(1)</script>`,
    `<p><iframe src="${src}"></iframe></p>`,
    `<iframe src="${src}"><img src=x onerror=alert(1)></iframe>`,
    `<iframe src="${src}">text</iframe>`,
    `<iframe src="${src}"></iframe><iframe src="${src}"></iframe>`,
    `<iframe src="${src}">`,
    `<iframe src="${src}"/>`,
    `<iframe/onload=alert(1) src="${src}"></iframe>`,
    `<script src="${src}"></script>`,
    `<iframe src="${src}></iframe>`,
  ])('should reject %s', (value) => {
    expect(parseYouTubeVideo(value)).toBeUndefined();
  });
});

describe('formatYouTubeVideo', () => {
  test('should format without a start time', () => {
    expect(formatYouTubeVideo({ id: ID })).toBe(`https://www.youtube.com/watch?v=${ID}`);
    expect(formatYouTubeVideo({ id: ID }, 'url')).toBe(`https://www.youtube.com/watch?v=${ID}`);
    expect(formatYouTubeVideo({ id: ID }, 'embed_url')).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}`,
    );
    expect(formatYouTubeVideo({ id: ID, start: 90 }, 'id')).toBe(ID);
  });

  test('should format with a start time', () => {
    expect(formatYouTubeVideo({ id: ID, start: 90 })).toBe(
      `https://www.youtube.com/watch?v=${ID}&t=90s`,
    );
    expect(formatYouTubeVideo({ id: ID, start: 90 }, 'embed_url')).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?start=90`,
    );
  });

  test('should format with a playlist', () => {
    const video = { id: ID, list: 'PL123' };

    expect(formatYouTubeVideo(video)).toBe(`https://www.youtube.com/watch?v=${ID}&list=PL123`);
    expect(formatYouTubeVideo(video, 'embed_url')).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?list=PL123`,
    );
    expect(formatYouTubeVideo(video, 'id')).toBe(ID);
    expect(formatYouTubeVideo({ ...video, list: '"><x>' })).toBe(
      `https://www.youtube.com/watch?v=${ID}`,
    );
  });

  test('should format with a playlist and a start time, and read them back', () => {
    const video = { id: ID, start: 90, list: 'PL123' };
    const url = formatYouTubeVideo(video);
    const embedURL = formatYouTubeVideo(video, 'embed_url');
    const code = formatYouTubeVideo(video, 'embed_code');

    expect(url).toBe(`https://www.youtube.com/watch?v=${ID}&list=PL123&t=90s`);
    expect(embedURL).toBe(`https://www.youtube-nocookie.com/embed/${ID}?list=PL123&start=90`);
    // The ampersand is escaped in the attribute
    expect(code).toContain(
      `src="https://www.youtube-nocookie.com/embed/${ID}?list=PL123&amp;start=90"`,
    );

    [url, embedURL, code].forEach((value) => {
      expect(parseYouTubeVideo(value)).toEqual(video);
    });
  });

  test('should make an embed code that can be read back', () => {
    const code = formatYouTubeVideo({ id: ID, start: 90 }, 'embed_code');

    expect(code).toBe(
      `<iframe width="560" height="315" src="https://www.youtube-nocookie.com/embed/${ID}?start=90" ` +
        'title="YouTube video player" allow="accelerometer; autoplay; clipboard-write; ' +
        'encrypted-media; gyroscope; picture-in-picture; web-share" ' +
        'referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>',
    );
    expect(parseYouTubeVideo(code)).toEqual({ id: ID, start: 90 });
  });

  test('should fall back to the URL for an unknown format', () => {
    expect(formatYouTubeVideo({ id: ID }, /** @type {any} */ ('other'))).toBe(
      `https://www.youtube.com/watch?v=${ID}`,
    );
  });

  test('should only use a valid ID and integer start time', () => {
    expect(formatYouTubeVideo({ id: '"><script>' }, 'embed_code')).toBe('');

    [-1, 1.5, Number.NaN, Infinity, /** @type {any} */ ('9"><x>')].forEach((start) => {
      expect(formatYouTubeVideo({ id: ID, start }, 'embed_url')).toBe(
        `https://www.youtube-nocookie.com/embed/${ID}`,
      );
    });
  });
});

describe('getYouTubeThumbnailURL', () => {
  test('should build the URL from a valid ID only', () => {
    expect(getYouTubeThumbnailURL(ID)).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`);
    expect(getYouTubeThumbnailURL('../x')).toBe('');
  });
});

describe('getSourceThumbnailURL', () => {
  test('should only return the URL for a YouTube video', () => {
    expect(getSourceThumbnailURL({ youtube: { id: ID } })).toBe(getYouTubeThumbnailURL(ID));
    expect(getSourceThumbnailURL({})).toBeUndefined();
    expect(getSourceThumbnailURL(undefined)).toBeUndefined();
  });
});
