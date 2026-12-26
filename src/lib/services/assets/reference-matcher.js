/* eslint-disable no-restricted-syntax */

import { matchAssetURL } from '$lib/services/assets/reference-url';
import {
  getRichTextMediaSources,
  MARKDOWN_MEDIA_REGEX,
} from '$lib/services/contents/fields/rich-text/previews/media-sources';
import {
  GLOBAL_MEDIA_TAG_REGEX,
  MEDIA_TAG_REGEX,
} from '$lib/services/contents/fields/rich-text/previews/media-urls';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { Asset, FlattenedEntryContent, MediaFieldSource } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 * @import { MediaSource } from '$lib/services/contents/fields/rich-text/previews/media-sources';
 */

/**
 * @typedef {object} AssetReferenceTarget
 * @property {string} [url] Asset’s public, external or blob URL. A value holding the URL as is
 * refers to the asset, except for a blob URL, which a value can only refer to through the asset it
 * resolves to. Required unless {@link AssetReferenceTarget.asset} is given.
 * @property {Asset} [asset] Asset without a URL to compare values with, as in an entry-relative
 * folder. A value refers to it when it resolves to the asset, which doesn’t require the asset to
 * have been loaded, unlike a blob URL.
 * @property {string | ((src: string) => string | undefined)} [newURL] New URL to replace the
 * references with, or a function returning it from the reference being replaced, for a reference
 * whose form depends on the entry holding it, like a path relative to the entry.
 */

/**
 * @typedef {object} AssetReferenceMatcher
 * @property {AssetReferenceTarget[]} targets Targets, in the order given.
 * @property {Map<string, number[]>} byURL Indexes of the targets whose URL a value is compared
 * with as is.
 * @property {Map<string, number[]>} byBlobURL Indexes of the targets whose blob URL is compared
 * with that of the asset a value resolves to.
 * @property {Map<string, number[]>} byPath Indexes of the targets whose asset’s path is compared
 * with that of the asset a value resolves to.
 * @property {boolean} resolves Whether a value has to be resolved to an asset for any target,
 * which rules out telling a value that can’t refer to the assets from its text alone.
 */

/**
 * Index the given targets, so that a value can be compared with all of them at once.
 * @param {AssetReferenceTarget[]} targets Targets, whose URLs are already comparable, as returned
 * by `getComparableAssetURL()`.
 * @returns {AssetReferenceMatcher} Matcher.
 */
export const createMatcher = (targets) => {
  /** @type {AssetReferenceMatcher} */
  const matcher = {
    targets,
    byURL: new Map(),
    byBlobURL: new Map(),
    byPath: new Map(),
    resolves: false,
  };

  targets.forEach(({ url, asset }, index) => {
    const [map, key] = asset
      ? [matcher.byPath, asset.path]
      : /** @type {string} */ (url).startsWith('blob:')
        ? [matcher.byBlobURL, /** @type {string} */ (url)]
        : [matcher.byURL, /** @type {string} */ (url)];

    map.set(key, [...(map.get(key) ?? []), index]);
  });

  matcher.resolves = !!(matcher.byBlobURL.size || matcher.byPath.size);

  return matcher;
};

/**
 * Get the targets whose URL the given field value or media URL holds, in any of the forms
 * {@link matchAssetURL} accepts.
 * @param {AssetReferenceMatcher} matcher Matcher.
 * @param {string | MediaSource} src Field value, or media URL found in it.
 * @returns {number[] | undefined} Indexes of the targets, if any.
 */
const getURLTargets = (matcher, src) => {
  const { byURL } = matcher;
  const match = matchAssetURL(src, (key) => byURL.has(key));

  return match && byURL.get(match.url);
};

/**
 * Get the targets the given field value or media URL refers to.
 * @param {AssetReferenceMatcher} matcher Matcher.
 * @param {MediaSource} source Field value, or media URL found in it, as parsed by
 * `parseMediaSource()`.
 * @param {(src: string) => MediaFieldSource | undefined} resolve Function resolving the value to
 * an asset, as returned by `createMediaSourceResolver()`.
 * @returns {number[]} Indexes of the targets.
 */
export const getMatchingTargets = (matcher, source, resolve) => {
  const indexes = getURLTargets(matcher, source) ?? [];

  if (!matcher.resolves) {
    return indexes;
  }

  // Resolve the value to its asset without loading it. The asset’s blob URL is created once and
  // kept on the asset object, so only the asset being looked up can hold the given one — and
  // there’s no need to download every other asset the entries reference just to compare URLs
  const { url, asset } = resolve(source.url) ?? {};
  const blobURL = url ?? asset?.blobURL;

  return [
    ...indexes,
    ...((blobURL !== undefined && matcher.byBlobURL.get(blobURL)) || []),
    ...((asset && matcher.byPath.get(asset.path)) || []),
  ];
};

/**
 * Get the new URL to replace a reference to the given targets with, in the form of the reference.
 * A fragment the reference was matched without, like `#center`, is kept. A space in the new URL is
 * encoded as `%20` in a Markdown image source, as the CMS writes it when inserting a file there,
 * see `toFieldValue()`, because the source can’t hold a space unless wrapped in angle brackets —
 * so not in a source wrapped as such. In an HTML attribute, it’s encoded unless the URL replaced
 * already holds a space. In a media field, it’s encoded if the reference holds the URL encoded.
 * @param {AssetReferenceMatcher} matcher Matcher.
 * @param {number[]} indexes Indexes of the targets referred to.
 * @param {MediaSource} source Reference being replaced, as parsed by `parseMediaSource()`.
 * @returns {string | undefined} New URL, if any.
 */
export const getNewURL = (matcher, indexes, source) => {
  const { url: src, path, fragment, syntax, bracketed } = source;

  /**
   * Put the new URL in the form of the reference.
   * @param {string} newURL New URL.
   * @param {string} rest Fragment of the reference the new URL doesn’t replace, if any.
   * @param {boolean} [decoded] Whether the reference holds the URL percent-encoded.
   * @returns {string} New reference.
   */
  const format = (newURL, rest, decoded = false) => {
    const encode =
      syntax === 'markdown'
        ? !bracketed
        : syntax === 'html'
          ? !(rest ? path : src).includes(' ')
          : decoded;

    return `${encode ? newURL.replaceAll(' ', '%20') : newURL}${rest}`;
  };

  return indexes
    .map((index) => {
      const { url, newURL } = matcher.targets[index];

      if (typeof newURL === 'function') {
        // The whole reference first, as an unencoded file name can contain `#`
        const whole = newURL(src);

        if (whole) {
          return format(whole, '');
        }

        const partial = fragment ? newURL(path) : undefined;

        return partial ? format(partial, fragment) : undefined;
      }

      if (!newURL) {
        return undefined;
      }

      // A target matched by URL may have been matched without the reference’s fragment, while one
      // matched by resolution replaces the whole reference
      const match = url === undefined ? undefined : matchAssetURL(source, (key) => key === url);

      return format(newURL, match?.fragment ?? '', match?.decoded);
    })
    .find(Boolean);
};

/**
 * Media URLs found in the field values of each entry, keyed by the value map, then by key path. The
 * URLs don’t depend on the targets, so a value is only parsed once however many assets are looked
 * up, e.g. as the user goes from asset to asset in the details panel. The value is kept along with
 * the URLs, because a value map is modified in place when a reference is replaced.
 * @type {WeakMap<FlattenedEntryContent, Map<FieldKeyPath, { value: string, sources: string[] }>>}
 */
const mediaSourceCache = new WeakMap();

/**
 * Get the media URLs in the given value, read as a Markdown body, which finds the media tags of
 * HTML as well, and also as HTML if a tag is missed, e.g. with `<` in an attribute value. The
 * format of a body isn’t known until its field is, which is a costly lookup, so both are taken.
 * @param {string} value Field value.
 * @returns {string[]} URLs.
 */
const getCandidateMediaSources = (value) => {
  if (!value.includes('![') && !MEDIA_TAG_REGEX.test(value)) {
    return [];
  }

  const sources = getRichTextMediaSources(value, 'markdown');
  let tagCount = 0;

  for (const { groups } of value.matchAll(MARKDOWN_MEDIA_REGEX)) {
    if (groups?.tag) {
      tagCount += 1;
    }
  }

  return (value.match(GLOBAL_MEDIA_TAG_REGEX)?.length ?? 0) > tagCount
    ? [...new Set([...sources, ...getRichTextMediaSources(value, 'html')])]
    : sources;
};

/**
 * Check if the given value may refer to any of the targets, from its text alone. A value refers to
 * a target either as a whole, in a media field, or as a media URL in a Markdown or HTML body, so a
 * value that’s neither can be skipped before the costly field lookup.
 * @param {AssetReferenceMatcher} matcher Matcher, which must not need to resolve values.
 * @param {FlattenedEntryContent} content Value map holding the value.
 * @param {FieldKeyPath} keyPath Key path of the value.
 * @param {string} value Field value.
 * @returns {boolean} Result.
 */
export const mayReferToTargets = (matcher, content, keyPath, value) => {
  if (getURLTargets(matcher, value)) {
    return true;
  }

  const cache = getOrCreate(mediaSourceCache, content, () => new Map());
  let cached = cache.get(keyPath);

  if (cached?.value !== value) {
    cached = { value, sources: getCandidateMediaSources(value) };
    cache.set(keyPath, cached);
  }

  return cached.sources.some((/** @type {string} */ src) => !!getURLTargets(matcher, src));
};
