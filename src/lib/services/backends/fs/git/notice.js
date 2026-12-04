import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { LocalGitNotice } from '$lib/types/private';
 */

/**
 * Notice for the user when their changes have been saved but not committed. A new object is
 * assigned every time, so the same notice is shown again for the next save. It’s kept apart from
 * the rest of the local Git support, which is loaded from the `fs` chunk, as the toast showing it
 * is part of the app.
 * @type {{ current: LocalGitNotice | undefined }}
 */
export const localGitNotice = createRawState();
