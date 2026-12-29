/**
 * Web search in the AI Assistant: whether it’s on, and the API key of the search service.
 */

import { assistantModelPreference } from '$lib/services/contents/editor/assistant/model';
import { firecrawl } from '$lib/services/integrations/web-search/firecrawl';
import { getApiKey } from '$lib/services/user/api-keys';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createRawState, requestAnswer } from '$lib/services/utils/state.svelte';

/**
 * @import { ApiKeyRequest } from '$lib/services/integrations/ai/model-preference';
 * @import { EntryDraft } from '$lib/types/private';
 */

/**
 * The pending request for the API key of the search service, which the UI turns into a dialog.
 * @type {{ current: ApiKeyRequest | undefined }}
 */
export const webSearchKeyRequest = createRawState();

/**
 * Check whether the AI Assistant is to search the web: the configuration allows it, and the user
 * has turned it on.
 * @param {Pick<EntryDraft, 'canSearchWeb'>} draft Entry draft.
 * @returns {boolean} Result.
 */
export const isWebSearchOn = ({ canSearchWeb }) => !!canSearchWeb && !!prefs.assistantWebSearch;

/**
 * Check whether web search is on but the selected model can’t call tools.
 * @param {Pick<EntryDraft, 'canSearchWeb'>} draft Entry draft.
 * @returns {boolean} Result.
 */
export const isWebSearchUnsupported = (draft) =>
  isWebSearchOn(draft) && assistantModelPreference.getSelected().model.toolCalling === false;

/**
 * Get the API key of the search service, asking the user for it if there’s none.
 * @returns {Promise<string | undefined>} API key, or `undefined` if the user has cancelled.
 */
export const requestWebSearchKey = async () =>
  getApiKey(firecrawl.serviceId) || requestAnswer(webSearchKeyRequest, {}, undefined);
