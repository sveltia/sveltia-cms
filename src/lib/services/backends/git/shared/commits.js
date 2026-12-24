import { getAssetPathFromMetadataPath, isInAssetMetadataDir } from '$lib/services/assets/metadata';
import { changeSet } from '$lib/services/backends/branch-selection';
import {
  fillEntryTemplate,
  fillTemplateSafely,
  SKIP_CI_REGEX,
} from '$lib/services/backends/git/shared/commit-template';
import { ENTRY_COMMIT_TYPES } from '$lib/services/backends/git/shared/commit-types';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { fromRepoPath, toRepoPath } from '$lib/services/backends/root-dir';
import { getAuthorTagValues } from '$lib/services/common/template/general';
import { cmsConfig } from '$lib/services/config';
import { getCollectionLabel } from '$lib/services/contents/collection';
import { user } from '$lib/services/user/account.svelte';
import { mapConcurrently } from '$lib/services/utils/scheduling';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

/**
 * @import {
 * CommitOptions,
 * FileChange,
 * FileCommit,
 * InternalCollection,
 * User,
 * } from '$lib/types/private';
 * @import { GitBackend } from '$lib/types/public';
 */

/**
 * Default commit message templates.
 * @see https://decapcms.org/docs/configuration-options/#commit-message-templates
 * @see https://sveltiacms.app/docs/backends/commit-messages
 */
const DEFAULT_COMMIT_MESSAGES = {
  create: 'Create {{collection}} “{{slug}}”',
  update: 'Update {{collection}} “{{slug}}”',
  delete: 'Delete {{collection}} “{{slug}}”',
  uploadMedia: 'Upload “{{path}}”',
  updateMedia: 'Update “{{path}}”',
  deleteMedia: 'Delete “{{path}}”',
  saveTemplate: 'Save entry template “{{path}}”',
  deleteTemplate: 'Delete entry template “{{path}}”',
  resave: 'Re-save content with the current configuration',
  openAuthoring: '{{message}}',
  // Not one of the `commit_messages` options: the configuration editor is for developers
  updateConfig: 'Update CMS configuration',
};

/**
 * Types of the commits that change files other than entries, whose messages name the file.
 */
const FILE_COMMIT_TYPES = [
  'uploadMedia',
  'updateMedia',
  'deleteMedia',
  'saveTemplate',
  'deleteTemplate',
];

/**
 * Check if a commit message carries a marker that keeps the connected CI/CD provider from building
 * the commit. It says what the author asked for, not what the provider did: a repository with no CI
 * at all never builds an unmarked commit either.
 * @param {string} message Commit message.
 * @returns {boolean} Result.
 */
export const hasSkipCIMarker = (message) => SKIP_CI_REGEX.test(message);

/**
 * Get the backend options of the current configuration.
 * @returns {GitBackend} Options, which are empty if there is no configuration.
 */
const getBackendOptions = () => /** @type {GitBackend} */ (cmsConfig.current?.backend ?? {});
/**
 * Get the values of the author placeholders in a commit message template.
 * @returns {Record<string, string>} Values keyed by placeholder name.
 */
const getAuthorValues = () => getAuthorTagValues(/** @type {User} */ (user.account));

/**
 * Get the path of the asset the given asset metadata file describes.
 * @param {string} path Metadata file path, relative to the root directory or to the repository
 * root.
 * @returns {string} Asset path, relative to the same directory as the given path.
 */
const getDescribedPath = (path) =>
  isInAssetMetadataDir(path)
    ? getAssetPathFromMetadataPath(path)
    : toRepoPath(getAssetPathFromMetadataPath(fromRepoPath(path)));

/**
 * Check if a commit of the given type changes entries.
 * @param {string} commitType Commit type.
 * @returns {boolean} Result.
 */
const isEntryCommitType = (commitType) =>
  /** @type {string[]} */ (ENTRY_COMMIT_TYPES).includes(commitType);

/**
 * Get the template of a commit message: the collection’s own for an entry change, the backend’s or
 * the default one.
 * @param {object} args Arguments.
 * @param {string} args.commitType Commit type.
 * @param {InternalCollection} [args.collection] Collection of the entry.
 * @param {GitBackend} args.backendOptions Backend options.
 * @returns {string} Template.
 */
const getMessageTemplate = ({ commitType, collection, backendOptions }) => {
  /** @type {(Record<string, string> | undefined)[]} */
  const sources = [
    isEntryCommitType(commitType) ? collection?.commit_messages : undefined,
    backendOptions.commit_messages,
    DEFAULT_COMMIT_MESSAGES,
  ];

  return sources.map((messages) => messages?.[commitType]).find(Boolean) ?? '';
};

/**
 * Create the part of a Git commit message that comes from the `commit_messages` template: the
 * template filled in, followed by the number of the other files changed, if any. It’s what the
 * user is shown when asked for a commit message. The asset metadata files moved or deleted along
 * with their assets aren’t counted, as they’re not what the user has changed. A change to the
 * metadata alone is named after the assets it describes.
 *
 * For an entry change, the collection’s `commit_messages` option takes precedence over the
 * backend’s, key by key, and the template can have field tags like `{{fields.title}}`, filled from
 * the `entry` commit option.
 * @param {FileChange[]} changes File changes to be saved.
 * @param {CommitOptions} options Commit options.
 * @param {GitBackend} [backendOptions] Backend options. Default: those of the current
 * configuration.
 * @returns {string} Formatted message.
 */
export const createBaseCommitMessage = (
  changes,
  { commitType = 'update', collection, entry, fileName },
  backendOptions = getBackendOptions(),
) => {
  const [firstSlug = ''] = changes.map((item) => item.slug).filter(Boolean);
  const paths = changes.map(({ path }) => path);

  // The paths may be relative to the repository root rather than the root directory
  const mainPaths = paths.filter(
    (path) => !isInAssetMetadataDir(path) && !isInAssetMetadataDir(fromRepoPath(path)),
  );

  const [firstPath, ...remainingPaths] = mainPaths.length ? mainPaths : paths.map(getDescribedPath);
  const collectionLabel = collection ? getCollectionLabel(collection, { useSingular: true }) : '';
  const authorValues = getAuthorValues();
  let message = getMessageTemplate({ commitType, collection, backendOptions });

  if (isEntryCommitType(commitType)) {
    // The slug and path have to be those of the entry the field values come from. The change to an
    // asset or another entry can precede it, e.g. when the changes to one file are combined
    const entryPaths = Object.values(entry?.locales ?? {}).map(({ path }) => path);

    const entryChange = changes.find(
      ({ slug, path }) =>
        !!slug && (entryPaths.includes(path) || entryPaths.includes(fromRepoPath(path))),
    );

    message = fillEntryTemplate({
      template: message,
      values: {
        slug: entryChange?.slug ?? firstSlug,
        collection: collectionLabel,
        path: entryChange?.path ?? firstPath,
        ...authorValues,
      },
      collection,
      entry,
      fileName,
    });
  }

  if (commitType === 'resave') {
    // The author values come from the Git host profile
    message = fillTemplateSafely(message, authorValues);
  }

  if (FILE_COMMIT_TYPES.includes(commitType)) {
    // The path holds a file name, which mustn’t add a line or skip CI
    message = fillTemplateSafely(message, { path: firstPath, ...authorValues });
  }

  if (remainingPaths.length) {
    message += ` +${remainingPaths.length}`;
  }

  return message;
};

/**
 * Combine the message made from the template with the text the user has entered when asked for a
 * commit message, as the `prompt_commit_messages` backend option says.
 * @param {string} message Message made from the template.
 * @param {string | undefined} userMessage Text the user has entered.
 * @param {GitBackend['prompt_commit_messages']} mode Value of the `prompt_commit_messages` option.
 * @returns {string} Combined message.
 */
const applyUserMessage = (message, userMessage, mode) => {
  const text = userMessage?.trim();

  if (!text) {
    return message;
  }

  if (mode === true) {
    return text;
  }

  if (mode === 'prefix') {
    return `${text} ${message}`;
  }

  if (mode === 'suffix') {
    return `${message} ${text}`;
  }

  return message;
};

/**
 * Check whether a commit is expected to start a deployment, which is when its message goes without
 * the skip-CI marker added by {@link createCommitMessage}. The commit’s own `skipCI` option takes
 * precedence over the `skip_ci` backend option. To avoid unexpected data retention, deletions are
 * always deployed, and so is a change to the CMS configuration, which the CMS reads from the site.
 * @param {Partial<CommitOptions>} options Commit options.
 * @returns {boolean} Result.
 */
export const isDeployingCommit = ({ commitType, skipCI }) => {
  // Read the option rather than `skipCIEnabled`, whose module imports the backends using this one
  const { skip_ci: skipCIEnabled } = getBackendOptions();

  return (
    // Every commit of a change set is built, for its preview
    !!changeSet.current ||
    commitType === 'delete' ||
    commitType === 'deleteMedia' ||
    commitType === 'updateConfig' ||
    !(skipCI ?? skipCIEnabled === true)
  );
};

/**
 * Create a Git commit message.
 * @param {FileChange[]} changes File changes to be saved.
 * @param {CommitOptions} options Commit options.
 * @returns {string} Formatted message.
 */
export const createCommitMessage = (changes, options) => {
  const { userMessage } = options;
  const backendOptions = getBackendOptions();

  const { commit_messages: customCommitMessages = {}, prompt_commit_messages: promptMode } =
    backendOptions;

  let message = applyUserMessage(
    createBaseCommitMessage(changes, options, backendOptions),
    userMessage,
    promptMode,
  );

  // With Open Authoring the commit is made by an outside contributor, so the message can be wrapped
  // to record who wrote it. The default template is the message on its own, which changes nothing
  if (openAuthoring.current) {
    // The message has been made already, but the contributor’s profile values are untrusted
    message = fillTemplateSafely(
      customCommitMessages.openAuthoring || DEFAULT_COMMIT_MESSAGES.openAuthoring,
      getAuthorValues(),
      { message },
    );
  }

  // If requested, disable automatic deployments by using the standard `[skip ci]` prefix supported
  // by major CI/CD providers, including GitHub Actions and Cloudflare Pages
  // https://docs.github.com/en/actions/managing-workflow-runs/skipping-workflow-runs
  // https://docs.gitlab.com/ee/ci/pipelines/#skip-a-pipeline
  // https://developers.cloudflare.com/pages/platform/branch-build-controls/#skip-builds
  if (!isDeployingCommit(options)) {
    message = `[skip ci] ${message}`;
  }

  return message;
};

/**
 * A Git trailer line: a token of letters, digits and hyphens, a colon and a value.
 * @see https://git-scm.com/docs/git-interpret-trailers
 */
const TRAILER_LINE_REGEX = /^[A-Za-z0-9-]+:\s*\S/;
/**
 * Clean up a user profile value for a commit trailer. Line breaks and angle brackets would break
 * the trailer, though a Git host doesn’t allow them in a name or an email.
 * @param {string | null | undefined} value Value. A field the host leaves empty can be `null`.
 * @returns {string} Cleaned value.
 */
const cleanTrailerValue = (value) => (value ?? '').replace(/[\s<>]+/g, ' ').trim();

/**
 * Format a trailer that credits a person, e.g. `Co-authored-by: Name <email>`. Their name and email
 * are kept on the line, whatever they hold.
 * @param {string} token Trailer token, e.g. `Co-authored-by`.
 * @param {{ name: string, email: string }} person Person.
 * @returns {string} Trailer line.
 */
export const formatPersonTrailer = (token, { name, email }) =>
  `${token}: ${cleanTrailerValue(name)} <${cleanTrailerValue(email)}>`;

/**
 * Add a trailer line to a commit message. It joins the trailer block the message already ends with,
 * if any, and otherwise follows a blank line.
 * @param {string} message Commit message.
 * @param {string} trailer Trailer line, e.g. `Co-authored-by: Name <email>`.
 * @returns {string} Message with the trailer.
 */
export const addCommitTrailer = (message, trailer) => {
  const text = message.trimEnd();
  const paragraphs = text.split(/\r?\n\s*\r?\n/);
  const lastParagraph = /** @type {string} */ (paragraphs.at(-1));

  const endsWithTrailers =
    paragraphs.length > 1 &&
    lastParagraph.split(/\r?\n/).every((line) => TRAILER_LINE_REGEX.test(line));

  return `${text}${endsWithTrailers ? '\n' : '\n\n'}${trailer}`;
};

/**
 * Signed-in user accounts that have been warned about their missing email, so the warning is only
 * shown once per sign-in rather than for every commit.
 * @type {WeakSet<User>}
 */
const accountsWarnedAboutEmail = new WeakSet();

/**
 * Add a `Signed-off-by` trailer with the signed-in user’s name and email to the given commit
 * message, if the `signoff_commits` backend option is enabled. The trailer joins the trailer block
 * the message already ends with, if any, and otherwise follows a blank line. A message that already
 * carries a sign-off with the user’s email, e.g. from a custom `commit_messages` template, is left
 * as it is. When the Git host doesn’t share the user’s email, as GitHub does for a user without a
 * public email, the trailer is left out with a warning, shown once per sign-in.
 * @param {string} message Commit message.
 * @returns {string} Message, possibly with the trailer.
 * @see https://github.com/decaporg/decap-cms/pull/7766
 */
export const signOffCommitMessage = (message) => {
  if (!getBackendOptions().signoff_commits) {
    return message;
  }

  const { account } = /** @type {{ account: User }} */ (user);
  const { email, login, name } = account;
  const cleanEmail = cleanTrailerValue(email);

  if (!cleanEmail) {
    if (!accountsWarnedAboutEmail.has(account)) {
      accountsWarnedAboutEmail.add(account);
      // eslint-disable-next-line no-console
      console.warn(
        'The `signoff_commits` option is enabled, but the Git host doesn’t share your email ' +
          'address, so commits are made without a `Signed-off-by` trailer.',
      );
    }

    return message;
  }

  const author = cleanTrailerValue(name) || cleanTrailerValue(login) || cleanEmail;
  const text = message.trimEnd();
  const emailSuffix = `<${cleanEmail}>`.toLowerCase();

  // The user has already signed off if a trailer has their email, whichever name it goes with
  if (
    text.split(/\r?\n/).some((line) => {
      const normalized = line.trim().toLowerCase();

      return normalized.startsWith('signed-off-by:') && normalized.endsWith(emailSuffix);
    })
  ) {
    return message;
  }

  return addCommitTrailer(
    message,
    formatPersonTrailer('Signed-off-by', { name: author, email: cleanEmail }),
  );
};

/**
 * Merge the commit histories of several files into one list. A commit touching more than one of the
 * files appears in each history, so only its first occurrence is kept.
 * @param {FileCommit[]} commits Commits, possibly with duplicates.
 * @returns {FileCommit[]} Unique commits, newest first.
 */
export const dedupeFileCommits = (commits) => {
  /** @type {Map<string, FileCommit>} */
  const commitMap = new Map();

  commits.forEach((commit) => {
    if (!commitMap.has(commit.sha)) {
      commitMap.set(commit.sha, commit);
    }
  });

  return [...commitMap.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
};

/**
 * Throw an error telling the user that the branch has moved, if its head is no longer the one a
 * refused commit was based on. This tells a commit refused over a moved head from any other
 * failure, so the user is told what happened and to try again, which picks up the other change
 * first. The head is looked up rather than the wording of the error relied upon. A failed lookup
 * returns quietly, leaving the original error to be reported.
 * @param {string} expectedHead SHA of the head commit the refused commit was based on.
 * @param {() => Promise<{ hash: string }>} fetchLastCommit Function to fetch the branch’s head.
 * @throws {Error} When the branch has moved.
 */
export const assertBranchNotMoved = async (expectedHead, fetchLastCommit) => {
  const head = await fetchLastCommit().catch(() => undefined);

  if (head && head.hash !== expectedHead) {
    throw createLocalizedError(
      'The branch has moved since the site data was loaded.',
      'save_conflict.branch_moved',
    );
  }
};

/**
 * Maximum number of commits to fetch for a file’s history, the same on every service.
 */
export const MAX_FILE_COMMITS = 100;

/**
 * Fetch the commit history of each of the given files with a separate request, keeping only a few
 * requests in flight at a time so a long list doesn’t trigger a Too Many Requests error, then merge
 * the histories into one list.
 * @param {string[]} paths File paths to fetch commit history for.
 * @param {(path: string) => Promise<any[]>} fetchHistory Function to fetch the raw commit list of a
 * file from the backend’s API.
 * @param {(commit: any) => FileCommit} parseCommit Function to convert a raw commit to a
 * {@link FileCommit}.
 * @returns {Promise<FileCommit[]>} Unique commits, newest first.
 */
export const fetchPerPathCommits = async (paths, fetchHistory, parseCommit) => {
  const results = await mapConcurrently(paths, fetchHistory);

  return dedupeFileCommits(results.flat().map(parseCommit));
};

/**
 * Regular expression matching a commit message trailer line, e.g. `Co-authored-by: Name <email>`.
 */
const TRAILER_REGEX = /^[A-Za-z][\w-]*: .+$/;

/**
 * Get the part of a commit message to show below its headline: the body without the trailers that
 * end it, such as `Co-authored-by` and `Signed-off-by`, which are shown as the author instead.
 * @param {string | undefined} message Full commit message, headline included.
 * @returns {string | undefined} Body, or `undefined` if there is nothing but the headline.
 * @see https://git-scm.com/docs/git-interpret-trailers
 */
export const getCommitBody = (message) => {
  // Everything after the headline, which is the first line. A message written on Windows can have
  // CRLF line breaks
  const paragraphs = (message ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .split('\n')
    .slice(1)
    .join('\n')
    .trim()
    .split(/\n{2,}/);

  const last = paragraphs.at(-1);

  if (last !== undefined && last.split('\n').every((line) => TRAILER_REGEX.test(line))) {
    paragraphs.pop();
  }

  return paragraphs.join('\n\n').trim() || undefined;
};
