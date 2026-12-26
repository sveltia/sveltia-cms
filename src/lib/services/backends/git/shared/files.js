import {
  branchSelection,
  changeSet,
  getGoverningBranch,
  getKnownBaseBranch,
} from '$lib/services/backends/branch-selection';
import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import {
  lookUpBaseBranch,
  lookUpDefaultBranch,
  resolveBaseBranch,
  setWorkingBranch,
} from '$lib/services/backends/git/shared/repository';
import { getChangeSetBranchName } from '$lib/services/workflow/branch';
import {
  forkedRepository,
  getForkURL,
  openAuthoringInitialized,
} from '$lib/services/workflow/open-authoring';

/**
 * @import { RepositoryBaseURLs, RepositoryInfo } from '$lib/types/private';
 */

/**
 * Arguments {@link fetchRepositoryFiles} and {@link fetchRepositoryFileText} share: the repository,
 * the functions telling its branch, and the check of the user’s access to it.
 * @typedef {object} RepositoryArgs
 * @property {RepositoryInfo} repository Repository info.
 * @property {() => Promise<string>} fetchDefaultBranchName Function to fetch the repository’s
 * default branch name.
 * @property {() => Promise<{ hash: string, message: string }>} fetchLastCommit Function to fetch
 * the last commit on the configured branch, which throws if the branch doesn’t exist.
 * @property {() => Promise<void>} [checkAccess] Function to check the user’s access to the
 * repository, if it applies.
 * @property {() => boolean} isOpenAuthoringConfigured Function telling whether Open Authoring is
 * turned on, in which case a user without write access is a contributor, not a stranger.
 */

/**
 * Arguments for {@link fetchRepositoryFiles}.
 * @typedef {Parameters<typeof fetchAndParseFiles>[0] & {
 * isOpenAuthoringConfigured: () => boolean,
 * initOpenAuthoring: () => Promise<void>,
 * getBaseURLs: (repoURL: string, branch?: string) => RepositoryBaseURLs,
 * }} FetchRepositoryFilesArgs
 */

/**
 * Point the change set being worked on at the branch it has in the contributor’s fork. The CMS
 * names the branch at startup, before it’s known whether the user works on a fork, whose path is
 * part of the name.
 * @param {Pick<RepositoryArgs, 'repository' | 'fetchDefaultBranchName'> & {
 * getBaseURLs: FetchRepositoryFilesArgs['getBaseURLs'],
 * }} args Arguments.
 */
const locateChangeSet = async ({ repository, fetchDefaultBranchName, getBaseURLs }) => {
  const { id, branch: current } = /** @type {{ id: string, branch: string }} */ (changeSet.current);
  const branch = getChangeSetBranchName(id);

  // The set may be on record with the fork’s path while the repository isn’t pointed at it, as when
  // a session started offline is resumed
  if (branch === current && repository.branch === branch) {
    return;
  }

  // The base branch is looked up while the branch on record is still the one set at startup
  await resolveBaseBranch(repository, fetchDefaultBranchName);
  changeSet.current = { id, branch };
  setWorkingBranch(repository, {
    branch,
    repoURL: getForkURL(repository, forkedRepository.current),
    getBaseURLs,
  });
};

/**
 * Fetch file list from a backend service, download/parse all the entry files, then cache them in
 * the {@link allEntries} and {@link allAssets} stores, setting the contributor’s fork up first with
 * Open Authoring. A user without write access is then a contributor rather than a stranger, so
 * they’re given a fork to work in instead of being turned away. Setting the fork up may involve the
 * user, so it has to finish before the data is fetched, unlike a plain access check.
 * @param {FetchRepositoryFilesArgs} args Arguments for {@link fetchAndParseFiles}, along with the
 * service’s functions to tell whether Open Authoring is turned on and to set it up. The access
 * checks are only run when they apply.
 */
export const fetchRepositoryFiles = async ({
  isOpenAuthoringConfigured,
  initOpenAuthoring,
  checkAccess,
  checkBranchAccess,
  getBaseURLs,
  ...args
}) => {
  const openAuthoring = isOpenAuthoringConfigured();

  // Once only: a later call brings the stores up to date with the repository, and setting the fork
  // up again would reset the fork state while a workflow commit may be relying on it
  if (openAuthoring && !openAuthoringInitialized.current) {
    await initOpenAuthoring();
  }

  // Whether the user works on a fork is now known, which the branch of a change set depends on
  if (openAuthoring && changeSet.current) {
    await locateChangeSet({ ...args, getBaseURLs });
  }

  await fetchAndParseFiles({
    ...args,
    checkAccess: openAuthoring ? undefined : checkAccess,
    // A contributor’s changes go to their fork, so the branch they can’t push to doesn’t matter
    checkBranchAccess: forkedRepository.current ? undefined : checkBranchAccess,
  });
};

/**
 * Read the text of a single file on the configured branch, e.g. the private configuration file,
 * before the other files are fetched. The default branch is looked up first if none is configured.
 * A branch chosen with the URL parameter isn’t read from, see {@link getGoverningBranch}. A
 * repository the user can’t read can look like a missing file, or a missing repository, so the
 * access check {@link fetchRepositoryFiles} would run is run then, and its error, which signs a
 * user who isn’t a collaborator out, is the one reported. So does a configured branch that doesn’t
 * exist, whose last commit is then fetched to report that instead.
 *
 * With the `working` option, the file is one of the site’s own rather than one governing the CMS,
 * e.g. an entry file to be saved again, so it’s read from the branch chosen with the URL parameter
 * if there is one. The branch of a change set still isn’t read from, as it can be in a fork.
 * @param {RepositoryArgs & {
 * fetchText: (branch: string) => Promise<string | undefined>,
 * working?: boolean,
 * }} args Arguments shared with {@link fetchRepositoryFiles}, along with the function to read the
 * file on the given branch, returning `undefined` if it doesn’t exist, and whether to read the
 * branch being worked on.
 * @returns {Promise<string | undefined>} File content, or `undefined` if the file doesn’t exist.
 */
export const fetchRepositoryFileText = async ({
  repository,
  fetchDefaultBranchName,
  fetchLastCommit,
  checkAccess,
  isOpenAuthoringConfigured,
  fetchText,
  working = false,
}) => {
  const check = isOpenAuthoringConfigured() ? undefined : checkAccess;

  // Neither the branch of a change set nor one chosen with the URL parameter has been reviewed, so
  // a file governing the CMS, like the private configuration file, is read from the configured
  // branch, or else the default one
  const configuredBranch = working
    ? getKnownBaseBranch(repository)
    : getGoverningBranch(repository);

  // With another branch chosen, the default one is only looked up, as the CMS keeps working on the
  // chosen one
  const lookUp =
    !working && branchSelection.current.overridden ? lookUpDefaultBranch : lookUpBaseBranch;

  const branchConfigured = !!configuredBranch;
  /** @type {string | undefined} */
  let text;

  try {
    text = await fetchText(configuredBranch || (await lookUp(repository, fetchDefaultBranchName)));
  } catch (ex) {
    await check?.();

    throw ex;
  }

  if (text === undefined) {
    await check?.();

    // A default branch that has just been looked up exists. A contributor’s change set has no
    // branch in the configured repository to check
    if (branchConfigured && !(changeSet.current && isOpenAuthoringConfigured())) {
      await fetchLastCommit();
    }
  }

  return text;
};
