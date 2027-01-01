import { lockedBranch, mergeLockedBranch } from '$lib/services/backends/branch-access';
import { dataGeneration, repositoryHead } from '$lib/services/backends/git/shared/head';
import { clearLoadedFiles } from '$lib/services/backends/git/shared/loaded-files';
import { unbornSetBranch } from '$lib/services/backends/git/shared/working-repository';
import { endOfflineSession } from '$lib/services/backends/offline-session';
import { stopRemoteChangePolling } from '$lib/services/backends/poll';
import { dataLoaded } from '$lib/services/contents';
import { arrayFileItems } from '$lib/services/contents/file/process';
import { resetDeployments } from '$lib/services/deployments';
import { resetPageLiveness } from '$lib/services/deployments/ping';
import {
  allUnpublishedEntries,
  publishingBranches,
  unpublishedEntriesLoaded,
} from '$lib/services/workflow';
import { changeSetRequests, resetSeenHeads } from '$lib/services/workflow/change-set-state';
import { resetDeployingEntries } from '$lib/services/workflow/deploy';
import {
  forkedRepository,
  forkPermissionRequest,
  openAuthoringInitialized,
} from '$lib/services/workflow/open-authoring';
import { resetReviews } from '$lib/services/workflow/reviews/state';

/**
 * End the loading of the site data for the signed-in user. A check for remote changes, or a load,
 * still on its way belongs to this session, so it mustn’t put its results back into the stores once
 * they have been reset with {@link discardSiteData}.
 */
export const stopLoadingSiteData = () => {
  stopRemoteChangePolling();
  dataGeneration.current += 1;
};

/**
 * Discard the site data loaded for the signed-in user, so it isn’t shown to whoever signs in next.
 */
export const discardSiteData = () => {
  endOfflineSession();
  dataLoaded.current = false;
  // The items of the files storing all the entries of a collection belong to this repository
  arrayFileItems.clear();
  repositoryHead.current = '';
  clearLoadedFiles();
  lockedBranch.current = undefined;
  mergeLockedBranch.current = undefined;
  allUnpublishedEntries.current = [];
  changeSetRequests.current = [];
  resetSeenHeads();
  resetReviews();
  unpublishedEntriesLoaded.current = false;
  publishingBranches.current = [];
  // The fork belongs to the signed-out user, so the next user needs Open Authoring set up again
  forkPermissionRequest.current?.respond(false);
  forkedRepository.current = undefined;
  openAuthoringInitialized.current = false;
  unbornSetBranch.current = false;
  resetDeployingEntries();
  resetDeployments();
  resetPageLiveness();
};
