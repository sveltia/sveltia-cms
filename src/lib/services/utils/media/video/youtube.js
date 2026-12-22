import { isURL } from '@sveltia/utils/string';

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
 * Build the embed URL for the given YouTube video URL, without validating the result.
 * @param {string} string URL-like string.
 * @returns {string} URL with privacy-enhanced mode enabled, or an empty string if the video ID is
 * malformed.
 */
const buildYouTubeEmbedURL = (string) => {
  const origin = 'https://www.youtube-nocookie.com';
  const { pathname, search, searchParams } = new URL(string);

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

  const { origin, pathname, searchParams } = new URL(string);

  if (
    (origin === 'https://www.youtube.com' || origin === 'https://www.youtube-nocookie.com') &&
    ((pathname === '/watch' && searchParams.has('v')) ||
      (pathname === '/playlist' && searchParams.has('list')) ||
      pathname.startsWith('/embed/'))
  ) {
    // A URL that can’t be turned into a safe embed URL is shown as a plain link instead
    return !!getYouTubeEmbedURL(string);
  }

  if (origin === 'https://youtu.be' && !!pathname) {
    return !!getYouTubeEmbedURL(string);
  }

  return false;
};
