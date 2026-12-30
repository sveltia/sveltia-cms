import { getPreviewPath } from '$lib/services/contents/entry';

/**
 * @import { InternalEntryCollection } from '$lib/types/private';
 */

/**
 * Normalize a site path for a comparison, so the whitespace a save trims off a value isn’t seen as
 * a change of the path.
 * @template {string | undefined} T
 * @param {T} path Path.
 * @returns {T} Normalized path.
 */
export const normalizeSitePath = (path) =>
  /** @type {T} */ (
    path
      ?.split('/')
      .map((segment) => segment.trim())
      .join('/')
  );

/**
 * Get the given entry’s site-relative path on the live site, based on the `preview_path` option.
 * Unlike {@link getPreviewPath}, the result always has a leading slash, as Hugo and Zola resolve an
 * alias relative to the current page without one.
 * @param {Parameters<typeof getPreviewPath>[0]} args Arguments.
 * @returns {string | undefined} Path, or `undefined` if it cannot be determined.
 */
export const getSitePath = (args) => {
  const path = getPreviewPath(args);

  return path === undefined ? undefined : `/${path.replace(/^\//, '')}`;
};

/**
 * Get the given entry’s path to suggest as a link in a rich text editor. It’s filled from the
 * `link_path` option and used as it is, so it can be a Hugo path without the locale or a Zola
 * internal link like `@/blog/post.md`. Without the option, it’s the site path from `preview_path`.
 * @param {Parameters<typeof getPreviewPath>[0]} args Arguments.
 * @returns {string | undefined} Path, or `undefined` if it cannot be determined.
 */
export const getLinkPath = (args) => {
  const { collection, collectionFile } = args;
  const config = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  return config.link_path ? getPreviewPath({ ...args, option: 'link_path' }) : getSitePath(args);
};
