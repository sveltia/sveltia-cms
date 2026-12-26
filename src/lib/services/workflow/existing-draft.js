/**
 * @import { CommitAuthor, UnpublishedEntry, User } from '$lib/types/private';
 */

/**
 * Someone else’s unpublished changes to a published entry, which the user is about to add to.
 * @typedef {object} ExistingDraftNotice
 * @property {string} name Name of the person who started the draft.
 * @property {Date} date When the draft was last saved.
 */

/**
 * Normalize an identifier of an account so it can be compared.
 * @param {string | number | undefined} value Identifier.
 * @returns {string | undefined} Normalized identifier, or `undefined` if there’s none.
 */
const normalize = (value) =>
  value === undefined || value === '' ? undefined : `${value}`.toLowerCase();

/**
 * Check whether the author of a pull request is positively someone other than the signed-in user.
 * The two are compared by account ID, account name and email; one match is enough to say they are
 * the same person, as an email can be a private one while the ID still matches. Where nothing can
 * be compared, e.g. the Git service tells nothing about the author, or Sveltia CMS Additions
 * leaves its app as the author of the commits, it isn’t known who started the draft, so it’s not
 * taken to be someone else.
 * @param {CommitAuthor | undefined} author Author of the pull request.
 * @param {User | null | undefined} account Signed-in user.
 * @returns {boolean} Result.
 */
export const isOtherAuthor = (author, account) => {
  if (!author || !account || account.commitAuthor?.mode === 'bot') {
    return false;
  }

  const pairs = /** @type {[string, string][]} */ (
    [
      [author.id, account.id],
      [author.login, account.login],
      [author.email, account.commitAuthor?.email ?? account.email],
    ]
      .map(([a, b]) => [normalize(a), normalize(b)])
      .filter(([a, b]) => a !== undefined && b !== undefined)
  );

  return pairs.length > 0 && pairs.every(([a, b]) => a !== b);
};

/**
 * Get what the user should be told when they open an entry that has a published version and a draft
 * someone else has started. The editor loads the draft instead of the published version, so what
 * they save is added to it and publishing the entry publishes both, which they have no way to tell.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry | undefined} args.entry Unpublished entry being edited, if any.
 * @param {boolean} args.publishedVersionExists Whether the entry has a published version. A draft
 * of a new entry has nothing to be mixed up with.
 * @param {User | null | undefined} args.account Signed-in user.
 * @returns {ExistingDraftNotice | undefined} Notice, or `undefined` if there’s nothing to tell. A
 * pull request from a contributor’s fork is left out: reviewing it is what a maintainer is there
 * for. So is a pending deletion, which has no changes of its own to publish.
 */
export const getExistingDraftNotice = ({ entry, publishedVersionExists, account }) => {
  const pullRequest = entry?.workflow.pullRequest;

  if (
    !pullRequest ||
    !publishedVersionExists ||
    entry.workflow.status === 'pending_deletion' ||
    pullRequest.fork ||
    !pullRequest.author?.name ||
    !isOtherAuthor(pullRequest.author, account)
  ) {
    return undefined;
  }

  return { name: pullRequest.author.name, date: pullRequest.updatedDate };
};
