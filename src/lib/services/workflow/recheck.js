import { getUnpublishedEntryById } from '$lib/services/workflow';

/**
 * @import { UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Read an unpublished entry from the store again after checking it, before acting on it. A check
 * can take a while, as a custom validator may go over the network, during which the entry may have
 * been published, discarded or moved to another stage. The action the check was for is then
 * outdated.
 * @param {UnpublishedEntry} entry Entry as it was when the check started.
 * @returns {UnpublishedEntry | undefined} Current entry, or `undefined` if it’s gone or has changed
 * stage.
 */
export const getUnmovedEntry = ({ id, workflow: { status } }) => {
  const current = getUnpublishedEntryById(id);

  return current?.workflow.status === status ? current : undefined;
};
