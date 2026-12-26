import { MODEL_PREF_KEYS } from '$lib/services/integrations/ai/model-pref-keys';
import { createModelPreference } from '$lib/services/integrations/ai/model-preference';

/**
 * Choice of the AI model the AI Assistant chats with: any model.
 */
export const assistantModelPreference = createModelPreference({
  ...MODEL_PREF_KEYS.assistant,
});
