import { isBranchOverridden } from '$lib/services/backends/branch-selection';
import { cmsConfig } from '$lib/services/config';
import { canShowPreviewLinks } from '$lib/services/config/preview-links';
import {
  deployments,
  deployPollTimedOut,
  isDeploySettled,
  productionSHA,
  siteBuildTracked,
} from '$lib/services/deployments';
import { canResolveDeployments } from '$lib/services/deployments/resolve';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import { DeployStatus, SiteBuildStatus } from '$lib/types/private';
 */

/**
 * Whether the toolbar has a production build to follow at all. Preview links turned off everywhere
 * hide it even if `skip_ci` makes the deployments worth looking up for other purposes, and so does
 * working on another branch, which the production site isn’t built from.
 * @returns {boolean} Result.
 */
const isFollowingSiteBuild = () =>
  siteBuildTracked.current &&
  !!productionSHA.current &&
  !isBranchOverridden() &&
  canShowPreviewLinks({ config: cmsConfig.current }) &&
  canResolveDeployments() &&
  !deployPollTimedOut.current;

/**
 * Get the deployment status of the current production commit.
 * @returns {DeployStatus | undefined} Status, `undefined` if nothing is recorded yet.
 */
const getProductionStatus = () => deployments.current[productionSHA.current];

/**
 * What the toolbar reports about the build of the production site, or `undefined` when it has
 * nothing to report. It follows the current head of the branch rather than the commit made here: a
 * colleague’s later commit supersedes ours, and its build carries our change.
 *
 * A status not named like a deployment is ignored, because a finished linter must not claim that
 * the site has been updated or that it has failed.
 * @type {{ readonly current: SiteBuildStatus | undefined }}
 */
export const siteBuildStatus = createDerivedState(() => {
  if (!isFollowingSiteBuild()) {
    return undefined;
  }

  const status = getProductionStatus();

  if (!status?.recognized) {
    return undefined;
  }

  // One of several deployments being done doesn’t mean that the site is up to date
  if ((status.state === 'pending' && !status.productionWaiting) || status.othersPending) {
    return 'building';
  }

  if (status.state === 'error' || status.productionFailed) {
    return 'failed';
  }

  // A deployment waiting for approval may never run, and the site isn’t updated until it does
  return status.state === 'ready' && !status.productionWaiting ? 'updated' : undefined;
});

/**
 * Whether the production commit being followed still needs to be checked, so the toolbar should
 * hold the re-check loop. A job that isn’t recognized as a deployment counts while it’s running and
 * for a while after that, as the deployment may not have been reported yet.
 *
 * It’s a plain boolean, so an effect holding the loop isn’t re-run by every answer. It also has to
 * turn `false` once the loop gives up: the loop only restarts when the number of holders goes from
 * zero to one, so a hold kept for good would stop reopening an entry from restarting it.
 */
export const siteBuildUnsettled = createDerivedState(
  () => isFollowingSiteBuild() && !isDeploySettled(getProductionStatus()),
);
