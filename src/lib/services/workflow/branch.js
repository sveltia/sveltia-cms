import {
  branchSelection,
  defaultBranch,
  getConfiguredBranch,
} from '$lib/services/backends/branch-selection';
import { getRootDir } from '$lib/services/backends/root-dir';
import {
  ASSET_BRANCH_COLLECTION,
  ASSET_BRANCH_PATTERN,
  LEGACY_RESERVED_MARK,
  RESERVED_MARK,
  RESERVED_MARKS,
} from '$lib/services/workflow/asset-branch';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

/**
 * @import { RepositoryPath } from '$lib/types/private';
 */

/**
 * Prefix for Editorial Workflow branch names. Branches are named
 * `cms/[COLLECTION_NAME]/[SLUG]`, which is compatible with Netlify/Decap CMS.
 * @see https://decapcms.org/docs/editorial-workflows/
 */
const WORKFLOW_BRANCH_PREFIX = 'cms';
/**
 * Maximum length of a newly generated entry slug in UTF-8 bytes, unless the `slug.maxlength` option
 * is set. It’s the default of Decap CMS 3.17, which leaves 55 bytes of the common 255-byte file
 * name limit (`NAME_MAX`) for the rest of the file name: a locale suffix like `.zh-Hant`
 * (`multiple_files` i18n structure), an extension like `.markdown` and a prefix from a `path`
 * template like `2026-10-26-` fit in there with plenty of room.
 * @see https://github.com/decaporg/decap-cms/pull/7983
 */
const MAX_SLUG_BYTES = 200;
/**
 * Maximum length of a branch name in UTF-8 bytes. Git itself has no limit, but GitHub refuses a ref
 * longer than 255 bytes, `refs/heads/` included, as Decap CMS notes.
 */
const MAX_BRANCH_BYTES = 255 - 'refs/heads/'.length;
/**
 * Minimum length of a newly generated entry slug in UTF-8 bytes, however long the branch name
 * prefix is. Only an absurdly long collection name or `root_dir` option gets there, and a shorter
 * slug would hardly tell entries apart.
 */
const MIN_SLUG_BYTES = 32;
/**
 * Text encoder to count the UTF-8 bytes of a string.
 */
const encoder = new TextEncoder();
/**
 * Pattern matching what follows the prefix in the branch of an asset pull request, which is named
 * with the pseudo collection {@link ASSET_BRANCH_COLLECTION}, e.g. `=assets/3f2a9c1b`, or
 * `@assets/3f2a9c1b` if it’s from an earlier version.
 */
const ASSET_REST_REGEX = new RegExp(`^${ASSET_BRANCH_PATTERN}`);
/**
 * Pattern matching the ID of a change set created by Sveltia CMS 5.17.0, which ends with four
 * hexadecimal digits, e.g. `spring-launch-3f2a`, while a newer one ends with six. Its branch starts
 * with the {@link LEGACY_RESERVED_MARK}, so the ID alone, as found in a shared link, has to tell.
 */
const LEGACY_CHANGE_SET_ID_REGEX = /-[0-9a-f]{4}$/;
/**
 * Grapheme segmenter to cut a slug without breaking a character apart: neither a multi-byte UTF-8
 * sequence nor a sequence of code points shown as one character, like an emoji with a skin tone or
 * a letter with a combining accent.
 */
const segmenter = new Intl.Segmenter();
/**
 * Pattern matching the characters of an entry slug or collection name that have to be
 * percent-encoded in a branch name. Git can’t hold a branch `cms/pages/about` alongside
 * `cms/pages/about/us`, because the former would have to be both a ref and a directory, so a slash
 * is encoded, which keeps each entry to a single path segment. The other characters are those Git
 * doesn’t allow in a ref, as `git check-ref-format` documents: control characters, space, `~`, `^`,
 * `:`, `?`, `*`, `[` and `\`, a dot at the start or end or followed by another dot, the dot of a
 * `.lock` suffix, and `@` followed by `{`. In a slug, `%` is encoded as well, so the encoding can
 * be reversed exactly; a collection name keeps it, see {@link encodeCollectionName}. A slug that
 * already makes a valid branch name, with only slashes encoded, is encoded the same as before, so
 * the branch of an existing draft is still found.
 * @see https://git-scm.com/docs/git-check-ref-format
 */
// eslint-disable-next-line no-control-regex
const UNSAFE_SLUG_CHAR_REGEX = /[\x00-\x20%/:?[\\^~*\x7F]|^\.|\.(?=\.|lock$|$)|@(?=\{)/g;

/**
 * Encode an entry slug for use in a branch name. See {@link UNSAFE_SLUG_CHAR_REGEX} for the
 * characters that are percent-encoded.
 * @param {string} slug Entry slug, e.g. `about/us` or `wait..what`.
 * @param {object} [options] Options.
 * @param {boolean} [options.keepPercent] Whether to leave `%` as it is, for a collection name.
 * @returns {string} Encoded slug, e.g. `about%2Fus` or `wait%2E.what`.
 */
const encodeSlug = (slug, { keepPercent = false } = {}) =>
  slug.replaceAll(UNSAFE_SLUG_CHAR_REGEX, (char) =>
    keepPercent && char === '%'
      ? char
      : `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );

/**
 * Get the segment of the branch name prefix that names the base branch.
 * @param {string} mark Reserved mark the segment starts with.
 * @returns {string} Segment, e.g. `=staging`, or an empty string for the configured branch.
 */
const getBaseSegment = (mark) => {
  const { branch, overridden } = branchSelection.current;

  return overridden && branch ? `${mark}${encodeSlug(branch)}` : '';
};

/**
 * Join the segments of an Editorial Workflow branch name prefix.
 * @param {string} rootDir Root directory, or an empty string to leave it out.
 * @param {RepositoryPath | null} [fork] Fork whose path goes in the prefix, or `null` for none.
 * Default: the signed-in contributor’s fork with Open Authoring. When the CMS works on a branch
 * other than the configured one, a segment naming it goes last, e.g. `cms/=staging/`, so the same
 * entry can have a branch for each base branch. The configured branch needs none, which keeps the
 * existing branches working.
 * @param {string} [mark] Reserved mark the base branch segment starts with.
 * @returns {string} Prefix, including the trailing slash.
 */
const joinPrefix = (rootDir, fork = forkedRepository.current, mark = RESERVED_MARK) =>
  [WORKFLOW_BRANCH_PREFIX, fork?.owner, fork?.repo, rootDir, getBaseSegment(mark)]
    .filter(Boolean)
    .map((segment) => `${segment}/`)
    .join('');

/**
 * Get the name a branch of an Open Authoring contributor’s fork would have in the configured
 * repository, which is how the collection and the entry are read from it: the fork’s path, which
 * {@link getBranchPrefix} inserts in the contributor’s session, is taken off, so
 * `cms/alice/website/posts/hello` becomes `cms/posts/hello`. A branch named without the path is
 * taken as it is. The fork is matched regardless of case, like GitHub user and repository names.
 * @param {string} branch Branch name in the fork.
 * @param {RepositoryPath} fork Fork the branch is in.
 * @returns {string} Branch name.
 */
export const toUpstreamBranchName = (branch, fork) => {
  const forkPrefix = joinPrefix('', fork);

  return branch.toLowerCase().startsWith(forkPrefix.toLowerCase())
    ? `${joinPrefix('', null)}${branch.slice(forkPrefix.length)}`
    : branch;
};

/**
 * Get the prefix that every Editorial Workflow branch name starts with, including the trailing
 * slash. With Open Authoring the branches live in the contributor’s fork, which can hold the
 * branches of more than one project, so the fork’s path is inserted to keep them apart. That’s the
 * naming Netlify/Decap CMS uses as well, so a contributor who has used another CMS on the same fork
 * keeps their work in progress. Likewise, with the `root_dir` backend option, the directory is
 * inserted, so the sites of a monorepo don’t share a branch for collections of the same name, nor
 * list each other’s unpublished entries.
 * @param {string} [mark] Reserved mark the base branch segment starts with.
 * @param {RepositoryPath} [fork] Fork whose path goes in the prefix. Default: the signed-in
 * contributor’s fork with Open Authoring.
 * @returns {string} Branch name prefix, e.g. `cms/`, `cms/contributor/repo/` or
 * `cms/apps/blog/`.
 */
const getBranchPrefix = (mark, fork) => joinPrefix(getRootDir(), fork, mark);

/**
 * Get the prefix shared by every Editorial Workflow branch the CMS may have to read, which leaves
 * the `root_dir` backend option out. A branch created before the option was set doesn’t have the
 * directory in its name, but it’s still an entry of the site if its files are all in the
 * directory. Used to list the branches of a fork, which are checked one by one afterwards.
 * @param {string} [mark] Reserved mark the base branch segment starts with. It makes no difference
 * for a fork, as another base branch can’t be selected with Open Authoring.
 * @returns {string} Branch name prefix, e.g. `cms/` or `cms/contributor/repo/`.
 */
export const getBranchListPrefix = (mark) => joinPrefix('', undefined, mark);

/**
 * Reverse {@link encodeSlug}. A character that wasn’t encoded, like a slash in a branch created by
 * Netlify/Decap CMS or an earlier version of Sveltia CMS, is left as it is, so such a branch still
 * addresses its entry.
 * @param {string} slug Encoded slug, e.g. `about%2Fus`.
 * @param {object} [options] Options.
 * @param {boolean} [options.keepPercent] Whether `%` was left as it is, for a collection name.
 * @returns {string} Entry slug, e.g. `about/us`.
 */
const decodeSlug = (slug, { keepPercent = false } = {}) =>
  slug.replaceAll(/%(0[0-9A-F]|1[0-9A-F]|2[05AEF]|3[AF]|40|5[BCE]|7[EF])/g, (match, hex) =>
    keepPercent && hex === '25' ? match : String.fromCharCode(Number.parseInt(hex, 16)),
  );

/**
 * Encode a collection name for use in a branch name, like {@link encodeSlug}, but with `%` left as
 * it is. A collection name has always been used as it is, by Netlify/Decap CMS too, and `%` is
 * valid in a branch name, so a draft in a collection with the sign in its name keeps its branch.
 * The encoding then can’t tell a sequence like `%7E` in a name from an encoded `~`, but neither is
 * likely in a collection name.
 * @param {string} name Collection name, e.g. `a~b`.
 * @returns {string} Encoded name, e.g. `a%7Eb`.
 */
const encodeCollectionName = (name) => encodeSlug(name, { keepPercent: true });
/**
 * Reverse {@link encodeCollectionName}.
 * @param {string} name Encoded collection name, e.g. `a%7Eb`.
 * @returns {string} Collection name, e.g. `a~b`.
 */
const decodeCollectionName = (name) => decodeSlug(name, { keepPercent: true });

/**
 * Count the UTF-8 bytes the given slug takes up in an Editorial Workflow branch name, where a
 * character encoded by {@link encodeSlug}, like a slash or percent sign, takes three bytes.
 * @param {string} slug Entry slug.
 * @returns {number} Number of bytes.
 */
export const getSlugByteLength = (slug) => encoder.encode(encodeSlug(slug)).length;

/**
 * Get the default maximum length of a newly generated entry slug, in the bytes counted by
 * {@link getSlugByteLength}. It’s {@link MAX_SLUG_BYTES}, or fewer if the Editorial Workflow branch
 * name, e.g. `cms/[COLLECTION_NAME]/[SLUG]`, would otherwise be too long, like Decap CMS 3.17. The
 * cap applies whether Editorial Workflow is enabled or not, so a slug doesn’t depend on the publish
 * mode, which may be changed later. Sveltia CMS also counts the prefixes Decap CMS doesn’t have —
 * the `root_dir` backend option and the folder of an entry in a collection with nested entries —
 * and counts the fork’s owner and repository with Open Authoring instead of the upstream
 * repository, as that’s what the branch name contains.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.dirPath] Folder within the collection folder the new entry goes to, as
 * chosen with the path editor of a collection with nested entries. It becomes part of the slug.
 * @returns {number} Number of bytes.
 */
export const getMaxSlugBytes = ({ collectionName, dirPath }) => {
  const prefix = `${getBranchPrefix()}${encodeCollectionName(collectionName)}/`;
  const dirBytes = dirPath ? getSlugByteLength(`${dirPath}/`) : 0;
  const budget = MAX_BRANCH_BYTES - encoder.encode(prefix).length - dirBytes;

  return Math.max(Math.min(MAX_SLUG_BYTES, budget), MIN_SLUG_BYTES);
};

/**
 * Cut the given slug down to the given number of bytes, counted by {@link getSlugByteLength},
 * without breaking a character apart.
 * @param {string} slug Entry slug.
 * @param {number} maxBytes Maximum number of bytes.
 * @returns {string} Slug, which is the given one if it’s short enough.
 */
export const truncateSlugBytes = (slug, maxBytes) => {
  if (getSlugByteLength(slug) <= maxBytes) {
    return slug;
  }

  let prefix = '';
  let result = '';

  // Measure each prefix as a whole, as whether a character is encoded can depend on the next one,
  // e.g. `@` followed by `{`. A dot at the end of a prefix, or the dot of a `.lock` suffix, is
  // encoded, but may not be once more follows, so a longer prefix can take up to 2 bytes fewer than
  // a shorter one
  Array.from(segmenter.segment(slug)).some(({ segment }) => {
    prefix += segment;

    const bytes = getSlugByteLength(prefix);

    if (bytes <= maxBytes) {
      result = prefix;
    }

    return bytes > maxBytes + 2;
  });

  return result;
};

/**
 * Get the Editorial Workflow branch name for the given entry.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.slug Entry slug. It can be a path containing slashes.
 * @returns {string} Branch name, e.g. `cms/posts/hello-world` or `cms/pages/about%2Fus`. The
 * collection name and slug are encoded with {@link encodeCollectionName} and {@link encodeSlug},
 * so slashes and the characters Git doesn’t allow in a branch name are percent-encoded.
 */
export const getBranchName = ({ collectionName, slug }) =>
  `${getBranchPrefix()}${encodeCollectionName(collectionName)}/${encodeSlug(slug)}`;

/**
 * Get the segment naming the default branch if it’s the one being worked on, with no branch
 * configured. No branch is created with it, but Sveltia CMS up to 5.17.1 did so when the default
 * branch was chosen in the branch menu, taking it for another branch.
 * @param {string | undefined} mark Reserved mark the segment starts with.
 * @returns {string | undefined} Segment with a trailing slash, e.g. `=main/`, or `undefined`.
 */
const getDefaultBranchSegment = (mark) =>
  mark && defaultBranch.current && !branchSelection.current.overridden && !getConfiguredBranch()
    ? `${mark}${encodeSlug(defaultBranch.current)}/`
    : undefined;

/**
 * Parse an Editorial Workflow branch name to get the collection name and entry slug. The slug part
 * may contain slashes when the branch was created before they were encoded, so everything after the
 * collection name belongs to it. With the `root_dir` backend option, a branch named without the
 * directory, as before the option was set, is parsed as well, but marked as `rootDirMissing`:
 * whether it belongs to the site depends on its files, as another site in the monorepo may have
 * created it.
 * The segments reserved for the CMS can start with the {@link LEGACY_RESERVED_MARK}. One naming the
 * default branch is skipped while that’s the branch being worked on: see
 * {@link getDefaultBranchSegment}.
 * @param {string} branch Branch name.
 * @returns {{ collectionName: string, slug: string, rootDirMissing?: boolean } | undefined} Parsed
 * result, or `undefined` if the branch name is not managed by the CMS.
 */
export const parseBranchName = (branch) => {
  // The base branch comes after the root directory, so neither prefix is the start of the other
  const mark = RESERVED_MARKS.find((m) =>
    [getBranchPrefix(m), getBranchListPrefix(m)].some((p) => branch.startsWith(p)),
  );

  const prefix = getBranchPrefix(mark);
  const listPrefix = getBranchListPrefix(mark);
  const rootDirMissing = !branch.startsWith(prefix);

  if (rootDirMissing && (prefix === listPrefix || !branch.startsWith(listPrefix))) {
    return undefined;
  }

  const fullRest = branch.slice(rootDirMissing ? listPrefix.length : prefix.length);
  const segment = getDefaultBranchSegment(RESERVED_MARKS.find((m) => fullRest.startsWith(m)));

  const rest =
    segment && fullRest.startsWith(segment) && !ASSET_REST_REGEX.test(fullRest)
      ? fullRest.slice(segment.length)
      : fullRest;

  const index = rest.indexOf('/');
  const isAssetBranch = ASSET_REST_REGEX.test(rest);

  // Both parts have to be non-empty for the branch to address an entry. A branch that starts with
  // the segment of another base branch, e.g. `cms/=staging/posts/hello` seen from the configured
  // branch, doesn’t belong to this one, unless it’s the branch of an asset pull request
  if (
    index < 1 ||
    index === rest.length - 1 ||
    (RESERVED_MARKS.includes(rest[0]) && !isAssetBranch)
  ) {
    return undefined;
  }

  return {
    collectionName: isAssetBranch
      ? ASSET_BRANCH_COLLECTION
      : decodeCollectionName(rest.slice(0, index)),
    slug: decodeSlug(rest.slice(index + 1)),
    ...(rootDirMissing && { rootDirMissing }),
  };
};

/**
 * Check whether the given Editorial Workflow branch addresses the given entry. The branch name is
 * parsed rather than compared with a freshly generated one, so a branch that spells the slug
 * differently, with the slashes left as they are, is matched as well.
 * @param {object} args Arguments.
 * @param {string} args.branch Branch name.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.slug Entry slug.
 * @returns {boolean} `true` if the branch holds the entry.
 */
export const isEntryBranch = ({ branch, collectionName, slug }) => {
  const parsed = parseBranchName(branch);

  return parsed?.collectionName === collectionName && parsed.slug === slug;
};

/**
 * Get the branch name of the change set with the given ID.
 * @param {string} id Change set ID.
 * @param {RepositoryPath} [fork] Fork holding the set. Default: the signed-in contributor’s fork
 * with Open Authoring.
 * @returns {string} Branch name, e.g. `cms/=changes/spring-launch-3f2a9c`.
 */
export const getChangeSetBranchName = (id, fork) => {
  const mark = LEGACY_CHANGE_SET_ID_REGEX.test(id) ? LEGACY_RESERVED_MARK : RESERVED_MARK;

  return `${getBranchPrefix(mark, fork)}${mark}changes/${encodeSlug(id)}`;
};

/**
 * Get the ID of the change set held in the given branch.
 * @param {string} branch Branch name.
 * @returns {string | undefined} ID, or `undefined` if it isn’t the branch of a change set for the
 * site and base branch being worked on.
 */
export const getChangeSetId = (branch) => {
  const id = branch.slice(branch.lastIndexOf('/') + 1);

  return id && getChangeSetBranchName(id) === branch ? id : undefined;
};
