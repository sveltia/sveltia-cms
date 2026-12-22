import { MODEL_PREF_KEYS } from '$lib/services/integrations/ai/model-pref-keys';
import { createModelPreference } from '$lib/services/integrations/ai/model-preference';

/**
 * Choice of the AI model that writes the title and description of an SEO field: any model.
 */
export const seoModelPreference = createModelPreference({
  ...MODEL_PREF_KEYS.seo,
});
