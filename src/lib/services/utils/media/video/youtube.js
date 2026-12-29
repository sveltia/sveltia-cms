// cspell:words youtu

import { isURL } from '@sveltia/utils/string';

/**
 * @import { YouTubeOutputFormat } from '$lib/types/public';
 */

/**
 * A YouTube video, identified by its ID.
 * @typedef {object} YouTubeVideo
 * @property {string} id Video ID.
 * @property {number} [start] Start time in seconds.
 * @property {string} [list] ID of the playlist the video is played in.
 */

/**
 * A well-formed video ID, or another single path segment the embed player accepts, such as
 * `videoseries`. The length cap is well above the 11 characters of a current video ID.
 */
const VIDEO_ID_REGEX = /^[\w-]{1,64}$/;
/**
 * Path of an embed player URL: `/embed/` followed by a single segment like {@link VIDEO_ID_REGEX}.
 * A value from content can’t be allowed to reach any other page on the host, such as `/redirect`,
 * because the URL is loaded in an iframe with `allow-same-origin` and `allow-scripts`.
 */
const EMBED_PATH_REGEX = /^\/embed\/[\w-]{1,64}\/?$/;
/**
 * Path of a Shorts or live stream page.
 */
const SHORTS_PATH_REGEX = /^\/(?:shorts|live)\/([\w-]{1,64})\/?$/;
/**
 * A video ID as YouTube issues it.
 */
const EXACT_ID_REGEX = /^[\w-]{11}$/;
/**
 * A well-formed playlist ID. The length depends on the kind of the playlist.
 */
const PLAYLIST_ID_REGEX = /^[\w-]{1,64}$/;
/**
 * Embed player paths that have the length of a video ID but stand for a playlist or a channel.
 */
const RESERVED_IDS = ['videoseries', 'live_stream'];
/**
 * Hosts serving YouTube’s own pages.
 */
const YOUTUBE_HOSTS = ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com'];
/**
 * Hosts serving the embed player in privacy-enhanced mode.
 */
const NOCOOKIE_HOSTS = ['www.youtube-nocookie.com', 'youtube-nocookie.com'];
/**
 * Start time such as `90`, `90s`, `1m30s` or `1h2m3s`.
 */
const START_TIME_REGEX = /^(?:(\d{1,4})h)?(?:(\d{1,5})m)?(?:(\d{1,7})s?)?$/;

/**
 * A whole value made of one empty `<iframe>` element, with well-formed attributes and nothing else.
 */
const IFRAME_REGEX =
  /^<iframe(?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*>\s*<\/iframe\s*>$/i;

/**
 * One attribute of an element matched by {@link IFRAME_REGEX}.
 */
const ATTRIBUTE_REGEX = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
/**
 * Longest value that’s looked at, well above the size of an embed code.
 */
const MAX_VALUE_LENGTH = 4000;

/**
 * Permissions of the embed code YouTube offers.
 */
const EMBED_PERMISSIONS = [
  'accelerometer',
  'autoplay',
  'clipboard-write',
  'encrypted-media',
  'gyroscope',
  'picture-in-picture',
  'web-share',
].join('; ');

/**
 * Parse a start time.
 * @param {string | null} value Value of the `t` or `start` parameter.
 * @returns {number | undefined} Seconds, or `undefined` if there is no positive start time.
 */
const parseStartTime = (value) => {
  const [, hours = 0, minutes = 0, seconds = 0] = value?.match(START_TIME_REGEX) ?? [];
  const total = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);

  return total > 0 ? total : undefined;
};

/**
 * Get the start time of a video link, which can be in the query or the hash.
 * @param {URL} url URL.
 * @returns {number | undefined} Seconds.
 */
const getStartTime = ({ searchParams, hash }) =>
  parseStartTime(
    searchParams.get('t') ??
      searchParams.get('start') ??
      new URLSearchParams(hash.slice(1)).get('t'),
  );

/**
 * Build the embed URL for the given YouTube video URL, without validating the result.
 * @param {string} string URL-like string.
 * @returns {string} URL with privacy-enhanced mode enabled, or an empty string if the video ID is
 * malformed.
 */
const buildYouTubeEmbedURL = (string) => {
  const origin = 'https://www.youtube-nocookie.com';
  const url = new URL(string);
  const { pathname, search, searchParams } = url;
  const shortsId = pathname.match(SHORTS_PATH_REGEX)?.[1];

  if (shortsId) {
    const start = getStartTime(url);

    return `${origin}/embed/${shortsId}${start ? `?start=${start}` : ''}`;
  }

  if (pathname === '/watch') {
    const params = new URLSearchParams(searchParams);
    const videoId = params.get('v') ?? '';

    // The parameter is decoded, so it could hold `../` that the browser resolves as a path
    if (!VIDEO_ID_REGEX.test(videoId)) {
      return '';
    }

    let src = `${origin}/embed/${videoId}`;

    if (params.get('list')) {
      params.delete('v');
      params.set('listType', 'playlist');
      src += `?${params}`;
    }

    return src;
  }

  if (pathname === '/playlist') {
    return `${origin}/embed/videoseries${search}`;
  }

  if (pathname.startsWith('/embed/')) {
    return `${origin}${pathname}${search}`;
  }

  // https://youtu.be
  return `${origin}/embed${pathname}${search}`;
};

/**
 * Get an embeddable YouTube video URL from the given string.
 * @param {string} string URL-like string.
 * @returns {string} URL with privacy-enhanced mode enabled, or an empty string if the URL can’t be
 * embedded safely, in which case it must not be loaded in a frame.
 */
export const getYouTubeEmbedURL = (string) => {
  const src = buildYouTubeEmbedURL(string);

  // Check the URL as the browser normalizes it, so no branch can leave the embed player
  return src && EMBED_PATH_REGEX.test(new URL(src).pathname) ? src : '';
};

/**
 * Check if the given string is a YouTube video URL that can be embedded.
 * @param {string} string URL-like string.
 * @returns {boolean} Result.
 */
export const isYouTubeVideoURL = (string) => {
  if (!isURL(string)) {
    return false;
  }

  const { protocol, host, origin, pathname, searchParams } = new URL(string);

  if (
    protocol === 'https:' &&
    (YOUTUBE_HOSTS.includes(host) || NOCOOKIE_HOSTS.includes(host)) &&
    ((pathname === '/watch' && searchParams.has('v')) ||
      (pathname === '/playlist' && searchParams.has('list')) ||
      pathname.startsWith('/embed/') ||
      SHORTS_PATH_REGEX.test(pathname))
  ) {
    // A URL that can’t be turned into a safe embed URL is shown as a plain link instead
    return !!getYouTubeEmbedURL(string);
  }

  if (origin === 'https://youtu.be' && !!pathname) {
    return !!getYouTubeEmbedURL(string);
  }

  return false;
};

/**
 * Find the video ID in a parsed URL.
 * @param {URL} url URL.
 * @returns {string | undefined} ID candidate, yet to be validated.
 */
const findVideoId = ({ hostname, pathname, searchParams }) => {
  if (hostname === 'youtu.be') {
    return pathname.match(/^\/([^/]+)\/?$/)?.[1];
  }

  const isYouTube = YOUTUBE_HOSTS.includes(hostname);

  if (!isYouTube && !NOCOOKIE_HOSTS.includes(hostname)) {
    return undefined;
  }

  if (pathname === '/watch' || pathname === '/watch/') {
    return searchParams.get('v') ?? undefined;
  }

  const paths = isYouTube ? /^\/(?:embed|shorts|live)\/([^/]+)\/?$/ : /^\/embed\/([^/]+)\/?$/;

  return pathname.match(paths)?.[1];
};

/**
 * Parse a link to a video.
 * @param {string} string URL.
 * @returns {YouTubeVideo | undefined} Video.
 */
const parseLink = (string) => {
  // The URL parser drops line breaks and tabs, so a value holding any space is not a single link
  if (!/^https?:\/\/\S+$/i.test(string) || !URL.canParse(string)) {
    return undefined;
  }

  const url = new URL(string);
  const { username, password, port } = url;

  if (username || password || port) {
    return undefined;
  }

  const id = findVideoId(url);

  if (!id || !EXACT_ID_REGEX.test(id) || RESERVED_IDS.includes(id)) {
    return undefined;
  }

  const start = getStartTime(url);
  const list = url.searchParams.get('list');

  return {
    id,
    ...(start ? { start } : {}),
    ...(list && PLAYLIST_ID_REGEX.test(list) ? { list } : {}),
  };
};

/**
 * Parse an embed code. It’s only read as text and never turned into elements, and only counts if
 * it’s a single `<iframe>` loading the embed player, without scripts of its own.
 * @param {string} string Embed code.
 * @returns {YouTubeVideo | undefined} Video.
 */
const parseEmbedCode = (string) => {
  if (!IFRAME_REGEX.test(string)) {
    return undefined;
  }

  /** @type {Map<string, string>} */
  const attributes = new Map();

  [...string.slice('<iframe'.length).matchAll(ATTRIBUTE_REGEX)].forEach((match) => {
    const [, name, doubleQuoted, singleQuoted, bare] = match;
    const key = name.toLowerCase();

    // The first of repeated attributes wins in HTML
    if (!attributes.has(key)) {
      attributes.set(key, doubleQuoted ?? singleQuoted ?? bare ?? '');
    }
  });

  if ([...attributes.keys()].some((key) => key === 'srcdoc' || key.startsWith('on'))) {
    return undefined;
  }

  const src = (attributes.get('src') ?? '').replace(/&amp;/g, '&').replace(/^\/\//, 'https://');

  return /^https?:\/\/[^/?#]+\/embed\//i.test(src) ? parseLink(src) : undefined;
};

/**
 * Parse a YouTube video link, embed code or, if allowed, ID. A link to a video within a playlist
 * counts, but a playlist itself isn’t a video.
 * @param {unknown} value Value.
 * @param {object} [options] Options.
 * @param {boolean} [options.allowId] Whether a bare video ID counts.
 * @returns {YouTubeVideo | undefined} Video, or `undefined` if the value isn’t one.
 */
export const parseYouTubeVideo = (value, { allowId = false } = {}) => {
  if (typeof value !== 'string' || value.length > MAX_VALUE_LENGTH) {
    return undefined;
  }

  const string = value.trim();

  if (allowId && EXACT_ID_REGEX.test(string)) {
    return RESERVED_IDS.includes(string) ? undefined : { id: string };
  }

  return string.startsWith('<') ? parseEmbedCode(string) : parseLink(string);
};

/**
 * Format a video as a field value. The output is made of the ID, playlist ID and start time only.
 * @param {YouTubeVideo} video Video.
 * @param {YouTubeOutputFormat} [format] Format. An unknown one means `url`.
 * @returns {string} Value, or an empty string if the ID is invalid.
 */
export const formatYouTubeVideo = ({ id, start, list }, format = 'url') => {
  if (!EXACT_ID_REGEX.test(id)) {
    return '';
  }

  if (format === 'id') {
    return id;
  }

  const seconds = Number.isSafeInteger(start) && Number(start) > 0 ? Number(start) : 0;
  const playlist = list && PLAYLIST_ID_REGEX.test(list) ? [`list=${list}`] : [];

  if (format !== 'embed_url' && format !== 'embed_code') {
    const params = [`v=${id}`, ...playlist, ...(seconds ? [`t=${seconds}s`] : [])];

    return `https://www.youtube.com/watch?${params.join('&')}`;
  }

  const params = [...playlist, ...(seconds ? [`start=${seconds}`] : [])];
  const query = params.length ? `?${params.join('&')}` : '';
  const src = `https://www.youtube-nocookie.com/embed/${id}${query}`;

  if (format === 'embed_url') {
    return src;
  }

  return (
    `<iframe width="560" height="315" src="${src.replace('&', '&amp;')}" title="YouTube video player" ` +
    `allow="${EMBED_PERMISSIONS}" referrerpolicy="strict-origin-when-cross-origin" ` +
    'allowfullscreen></iframe>'
  );
};

/**
 * Get the URL of a video’s thumbnail.
 * @param {string} id Video ID.
 * @returns {string} URL, or an empty string if the ID is invalid.
 */
export const getYouTubeThumbnailURL = (id) =>
  EXACT_ID_REGEX.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';

/**
 * Get the URL of the thumbnail of the YouTube video a media field value refers to.
 * @param {{ youtube?: YouTubeVideo }} [source] Source of the value.
 * @returns {string | undefined} URL, or `undefined` if the value isn’t a YouTube video.
 */
export const getSourceThumbnailURL = (source) =>
  source?.youtube ? getYouTubeThumbnailURL(source.youtube.id) : undefined;
