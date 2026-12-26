import { MODEL_PREF_KEYS } from '$lib/services/integrations/ai/model-pref-keys';
import { createModelPreference } from '$lib/services/integrations/ai/model-preference';

/**
 * Choice of the AI model that describes images: one that accepts images.
 */
export const visionModelPreference = createModelPreference({
  // eslint-disable-next-line jsdoc/require-jsdoc
  getModels: ({ models }) => models.filter(({ vision }) => vision === true),
  ...MODEL_PREF_KEYS.vision,
});
