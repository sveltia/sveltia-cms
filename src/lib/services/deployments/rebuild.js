import { deployments, requestedRebuild } from '$lib/services/deployments';

/**
 * @import { DeployStatus, DeployTarget } from '$lib/types/private';
 */

/**
 * Put a commit that has been asked to be deployed again back into the `checking` state,
 * disregarding the runs finished so far, so their results aren’t taken for the new one.
 * @param {string} sha Commit SHA.
 * @param {string[]} finishedIds IDs of the runs finished before the request was sent.
 */
export const recordRebuild = (sha, finishedIds) => {
  const previous = requestedRebuild.current;
  const { url } = deployments.current[sha] ?? {};
  const ignoredIds = previous?.sha === sha ? previous.ignoredIds : [];

  requestedRebuild.current = {
    sha,
    ignoredIds: [...new Set([...ignoredIds, ...finishedIds])],
    time: Date.now(),
  };

  deployments.current = {
    ...deployments.current,
    [sha]: { state: 'checking', checkedTime: 0, ...(url ? { url } : {}) },
  };
};

/**
 * Keep the address of the site on a commit being deployed again, until the new run reports one of
 * its own. The previous build is still being served, and its address is what preview links use when
 * `site_url` isn’t set.
 * @param {DeployTarget} target Commit looked up.
 * @param {DeployStatus} status Result.
 * @returns {DeployStatus} Result with the address, if it applies.
 */
export const keepSiteURL = ({ sha, ignoredIds }, status) => {
  const url = deployments.current[sha]?.url;

  return ignoredIds && url && !status.url ? { ...status, url } : status;
};

/**
 * Stop ignoring the runs that have been started again under their old ID, so what they report once
 * finished counts too. An ID merely missing from an answer stays, as a source can fail for one
 * lookup.
 * @param {string} sha Commit SHA.
 * @param {string[]} [restartedIds] IDs found running again.
 */
export const stopIgnoring = (sha, restartedIds = []) => {
  const rebuild = requestedRebuild.current;

  if (rebuild?.sha !== sha || !restartedIds.length) {
    return;
  }

  requestedRebuild.current = {
    ...rebuild,
    ignoredIds: rebuild.ignoredIds.filter((id) => !restartedIds.includes(id)),
  };
};
