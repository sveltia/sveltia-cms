/**
 * @import { CommitAuthor } from '$lib/types/private';
 */

/**
 * Get the name to show for the author of a commit: the displayed name, falling back to the account
 * name and then the email address.
 * @param {Partial<CommitAuthor> | undefined} author Commit author.
 * @returns {string | undefined} Name, which is empty or `undefined` if the author has none.
 */
export const getCommitAuthorName = (author) => author?.name || author?.login || author?.email;

/**
 * A `Co-authored-by` trailer line, with the name and the email.
 * @see https://docs.github.com/en/pull-requests/committing-changes-to-your-project/creating-and-editing-commits/creating-a-commit-with-multiple-authors
 */
const CO_AUTHOR_TRAILER_REGEX = /^Co-authored-by:[^\S\r\n]*([^<\r\n]+?)[^\S\r\n]*<([^<>\r\n]*)>/gim;

/**
 * Get everyone a commit made by an app credits in a `Co-authored-by` trailer: see
 * {@link getBotCoAuthor}. Part of the message can be written by a user, who could add a line that
 * looks like a trailer before the one the app appends, so where it matters who made the change,
 * check them all rather than the first.
 * @param {{ name?: string | null } | null | undefined} author Commit author.
 * @param {string | null | undefined} message Commit message, or its body.
 * @returns {{ name: string, email: string }[]} Co-authors, if the commit was authored by a bot.
 */
export const getBotCoAuthors = (author, message) =>
  author?.name?.endsWith('[bot]')
    ? [...(message ?? '').matchAll(CO_AUTHOR_TRAILER_REGEX)].map(([, name, email]) => ({
        name,
        email,
      }))
    : [];

/**
 * Get the person an app made a commit for, e.g. a Sveltia CMS Additions user whose changes are
 * committed by its GitHub App, which credits them in a `Co-authored-by` trailer. A commit an app
 * authors carries the app’s bot account name, e.g. `my-app[bot]`, which says nothing about who made
 * the change.
 * @param {{ name?: string | null } | null | undefined} author Commit author.
 * @param {string | null | undefined} message Commit message, or its body.
 * @returns {{ name: string, email: string } | undefined} The first co-author, if the commit was
 * authored by a bot and credits one.
 */
export const getBotCoAuthor = (author, message) => getBotCoAuthors(author, message)[0];
