import { user } from '$lib/services/user/account.svelte';

/**
 * Check whether the signed-in user of Sveltia CMS Additions can change and publish entries, which
 * an editor and an admin can, but a viewer can’t.
 * @returns {boolean} Result.
 */
export const canEdit = () => !!user.account && user.account.role !== 'viewer';
