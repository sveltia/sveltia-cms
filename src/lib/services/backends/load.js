import { changeSet } from '$lib/services/backends/branch-selection';
import { createStaleCheck, repositoryHead } from '$lib/services/backends/git/shared/head';
import { startRemoteChangePolling } from '$lib/services/backends/poll';
import { checkLocalConfigFile } from '$lib/services/config/editor-availability';
import { loadPrivateConfig } from '$lib/services/config/private';
import { prepareCustomFieldDefaults } from '$lib/services/contents/fields/custom/defaults';
import { initDeployments } from '$lib/services/deployments/resolve';
import { loadUnpublishedEntries } from '$lib/services/workflow/operations';
import { startLoadingPullRequests } from '$lib/services/workflow/ready';

/**
 * @import { BackendService } from '$lib/types/private';
 */

/**
 * Load the files and unpublished entries from the backend the user has just signed in to, then
 * start keeping them up to date.
 * @param {BackendService} backend Backend.
 * @throws {Error} When the data can’t be loaded, e.g. with an expired token.
 */
export const loadRepositoryData = async (backend) => {
  // Signing out while the data is being loaded discards it, and stops the polling started below
  const isStale = createStaleCheck();

  // The collections in the private configuration file, if any, tell which files to fetch. A file
  // with errors leaves them on screen instead of the content. Whether the CMS Configuration section
  // is offered has to be known before the content is shown, as the URL may point to it
  const [configLoaded] = await Promise.all([
    loadPrivateConfig(backend, { isStale }),
    checkLocalConfigFile(backend, { isStale }),
    // An entry can be opened as soon as the content is there
    prepareCustomFieldDefaults(),
  ]);

  if (!configLoaded || isStale()) {
    return;
  }

  // The pull requests don’t depend on the files, so they’re requested at the same time. That needs
  // the branch they target, though: without one configured, the default branch is only known once
  // the files are being fetched, and every pull request would be dropped as targeting another
  // branch. They’re then requested once the files are there. That goes for a change set too, whose
  // pull request goes to the default branch when none is configured, though the set’s own is known
  const branchKnown =
    !backend.repository ||
    (!!backend.repository.branch && !(changeSet.current && !backend.repository.baseBranch));

  const pullRequests = branchKnown ? startLoadingPullRequests() : undefined;

  await backend.fetchFiles();

  // The pull requests requested early belong to the previous session as well, and are dropped
  if (isStale()) {
    return;
  }

  await loadUnpublishedEntries(pullRequests);

  if (isStale()) {
    return;
  }

  // The deploy state is a nicety, so it’s resolved in the background rather than delaying the UI.
  // The files were loaded from the branch head, which is the commit the production site is built
  // from, so it isn’t fetched again
  initDeployments({ head: repositoryHead.current });
  // From here on, someone else’s commits are picked up as they land
  startRemoteChangePolling();
};
