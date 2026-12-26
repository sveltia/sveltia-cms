import { createUpdateToast } from '$lib/services/app/update-toast';
import { createDeepState } from '$lib/services/utils/state.svelte';

/**
 * @import { UpdateToastState } from '$lib/types/private';
 */

/**
 * State of the content updates toast notification.
 * @type {{ current: UpdateToastState }}
 */
export const contentUpdatesToast = createDeepState(createUpdateToast());
