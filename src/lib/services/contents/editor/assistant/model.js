import { createModelPreference } from '$lib/services/integrations/ai/model-preference';

/**
 * Choice of the AI model the AI Assistant chats with: any model.
 */
export const assistantModelPreference = createModelPreference({
  serviceKey: 'defaultAssistantService',
  modelKey: 'defaultAssistantModel',
});
