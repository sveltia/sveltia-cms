import { createModelPreference } from '$lib/services/integrations/ai/model-preference';

/**
 * Choice of the AI model that writes the title and description of an SEO field: any model.
 */
export const seoModelPreference = createModelPreference({
  serviceKey: 'defaultSeoService',
  modelKey: 'defaultSeoModel',
});
