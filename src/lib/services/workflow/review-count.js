/*
 * The number of items waiting for review, shown on the Editorial Workflow button in the header.
 * This is in the main bundle, so it must not import anything that only the `workflow` chunk has.
 */

import { changeSet, isChangeSetsEnabled } from '$lib/services/backends/branch-selection';
import { isReadonly } from '$lib/services/config/readonly';
import { createDerivedState } from '$lib/services/utils/state.svelte';
import { allUnpublishedEntries, workflowDataReady, workflowEnabled } from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { getAssetRequestStage } from '$lib/services/workflow/asset-stages';
import { getBoardEntries } from '$lib/services/workflow/board-entries';
import { getChangeSetStage } from '$lib/services/workflow/change-set-stages';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { boardStages, getStageOfEntry } from '$lib/services/workflow/stages';

/**
 * @import { WorkflowStatus } from '$lib/types/private';
 */

/**
 * Number of items in a review stage.
 * @typedef {object} ReviewCount
 * @property {WorkflowStatus | undefined} stage Stage counted: In Review, or Ready if the board has
 * no In Review stage. `undefined` if nothing is counted.
 * @property {number} count Number of items in the stage.
 */

/**
 * Get the stage whose items are waiting for someone to act on them.
 * @returns {WorkflowStatus | undefined} Stage, or `undefined` if the user has nothing to review:
 * the workflow is off or still loading, the board only has drafts, the user can’t review, or a
 * change set is open.
 */
const getReviewStage = () => {
  if (
    !workflowEnabled.current ||
    !workflowDataReady.current ||
    openAuthoring.current ||
    isReadonly() ||
    changeSet.current
  ) {
    return undefined;
  }

  return /** @type {WorkflowStatus[]} */ (['pending_review', 'pending_publish']).find((stage) =>
    boardStages.current.includes(stage),
  );
};

/**
 * Number of entries, Asset Library requests and change sets in the review stage, as the Editorial
 * Workflow board lists them. The user’s own items are included.
 */
export const reviewCount = createDerivedState(() => {
  const stage = getReviewStage();

  if (!stage) {
    return /** @type {ReviewCount} */ ({ stage, count: 0 });
  }

  const stages = [
    ...getBoardEntries(allUnpublishedEntries.current).map(getStageOfEntry),
    ...assetRequests.current.map((request) => getAssetRequestStage(request)),
    ...(isChangeSetsEnabled() ? changeSetRequests.current.map(getChangeSetStage) : []),
  ];

  return /** @type {ReviewCount} */ ({ stage, count: stages.filter((s) => s === stage).length });
});
