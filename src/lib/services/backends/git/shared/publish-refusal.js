/**
 * Why publishing an entry was refused.
 * @typedef {object} PublishRefusal
 * @property {'entry_changed' | 'other_changes' | 'svg_images' | 'ref_conflict'} reason
 * `entry_changed` when the branch has moved on since the entry was loaded or saved, so what would
 * be merged isn’t what was reviewed; `svg_images` when all the pull request has besides is SVG
 * images it adds or changes, which the entry displays in fields that don’t allow them, along with
 * their metadata files; `ref_conflict` when another Git reference, e.g. a tag with the same name,
 * is read instead of the configured branch, which keeps the service from telling what the pull
 * request changes; `other_changes` when the pull request changes something else the CMS doesn’t
 * show for the entry, goes somewhere other than the configured branch, or has too many files, or
 * files with unreadable names, to tell.
 * @property {string[]} paths Paths of the files the CMS doesn’t account for, if any.
 * @property {string} [ref] Full name of the reference in the way, if the reason is `ref_conflict`.
 */

/**
 * What the full name of a tag starts with.
 */
export const TAG_REF_PREFIX = 'refs/tags/';

/**
 * Message of the error thrown when publishing is refused, whose `cause` is a
 * {@link PublishRefusal}.
 */
export const PUBLISH_REFUSED = 'publish_refused';

/**
 * Create the error thrown when publishing is refused.
 * @param {PublishRefusal} refusal Refusal.
 * @returns {Error} Error.
 */
export const createRefusal = (refusal) => new Error(PUBLISH_REFUSED, { cause: refusal });

/**
 * Create the error thrown when publishing is refused because what would be merged isn’t what the
 * user has reviewed.
 * @returns {Error} Error.
 */
export const createEntryChangedRefusal = () =>
  createRefusal({ reason: 'entry_changed', paths: [] });
