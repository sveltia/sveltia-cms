import { backend } from '$lib/services/backends';
import { isBranchOverridden } from '$lib/services/backends/branch-selection';
import { isViewer } from '$lib/services/config/readonly';
import {
  deployments,
  lastCommitPublishHint,
  productionSHA,
  setLastCommitPublishHint,
  trackSiteBuild,
} from '$lib/services/deployments';
import { recordRebuild } from '$lib/services/deployments/rebuild';
import {
  cancelDeployResolution,
  canResolveDeployments,
  fetchFinishedDeploymentIds,
} from '$lib/services/deployments/resolve';
import { getDeployHook } from '$lib/services/user/api-keys';
import { isSecureURL } from '$lib/services/utils/networking';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * Whether the last commit on the production branch has been deployed. It decides whether the
 * Publish Changes button in the global toolbar offers to trigger a deployment.
 *
 * What the CI/CD provider reports for the commit is preferred, as long as it was read after the
 * expectation recorded by {@link setLastCommitPublishHint} was formed. A build that ran — whether
 * it’s still running or has finished — means the commit went out, and one that failed means it
 * didn’t, so the site is stale and worth deploying again.
 *
 * Everything else falls back to the expectation. Nothing reported is ambiguous: the provider may
 * have skipped the commit, or the repository may have no CI connected to the Git service at all,
 * and the two are indistinguishable from a single commit.
 */
export const isLastCommitPublished = createDerivedState(() => {
  const { published, time } = lastCommitPublishHint.current;
  const { current: sha } = productionSHA;
  const status = sha ? deployments.current[sha] : undefined;

  // A commit still being looked up reports no time, so it falls back here as well
  if (!status || status.checkedTime <= time) {
    return published;
  }

  if (status.state === 'ready' || status.state === 'pending') {
    return true;
  }

  if (status.state === 'error') {
    return false;
  }

  return published;
});

/**
 * Get the deploy hook to call. A hook builds the site from the configured branch, so it’s left out
 * while the CMS works on another branch, whose commits it wouldn’t deploy; the backend’s own API
 * deploys the selected branch instead.
 * @returns {ReturnType<typeof getDeployHook>} Deploy hook, if any.
 */
const getActiveDeployHook = () => (isBranchOverridden() ? undefined : getDeployHook());

/**
 * Whether a deployment can be triggered by hand: there has to be a way to do it — a deploy hook
 * URL configured by the user or shared by an admin, or a backend that can trigger a build itself —
 * and the last commit has to be out of date. A viewer can’t change the site, which includes
 * publishing it.
 */
export const canTriggerDeployment = createDerivedState(
  () =>
    (!!getActiveDeployHook() || typeof backend.current?.triggerDeployment === 'function') &&
    !isLastCommitPublished.current &&
    !isViewer(),
);

/**
 * Trigger a manual deployment on the CI/CD provider, by calling the deploy hook if there is one,
 * or the backend’s own API otherwise. Once the request has been accepted, the last commit is
 * expected to have started a deployment, and the toolbar follows its build.
 * @throws {Error} When the deploy hook URL is not secure, or the request has failed.
 */
export const triggerDeployment = async () => {
  const { url: deployHookURL, authHeader: deployHookAuthHeader } = getActiveDeployHook() ?? {};

  if (deployHookURL && !isSecureURL(deployHookURL)) {
    throw new Error('Deploy hook URL must use HTTPS or localhost');
  }

  const { current: sha } = productionSHA;
  // Asked before the request is sent, so the run it starts can’t be among the finished ones
  const finishedIds = sha && canResolveDeployments() ? await fetchFinishedDeploymentIds(sha) : [];

  const { ok, status } = deployHookURL
    ? await fetch(deployHookURL, {
        method: 'POST',
        mode: deployHookAuthHeader ? 'cors' : 'no-cors',
        headers: deployHookAuthHeader ? { Authorization: deployHookAuthHeader } : {},
      })
    : ((await backend.current?.triggerDeployment?.()) ?? {});

  // If the `mode` is `no-cors`, the regular response status will be `0`
  if (!ok && (deployHookAuthHeader || status !== 0)) {
    throw new Error(`Webhook returned ${status} error`);
  }

  // The head may have moved while the request was out, in which case the old commit no longer
  // matters, though the build is still worth following
  if (sha && sha === productionSHA.current) {
    // A lookup made before the request was accepted describes the state being replaced
    cancelDeployResolution();
    recordRebuild(sha, finishedIds);
  }

  // The provider hasn’t been asked about the new run yet, so record that one was requested.
  // Anything it reported about the commit before this point describes the state being replaced
  setLastCommitPublishHint(true);
  trackSiteBuild(true);
};
