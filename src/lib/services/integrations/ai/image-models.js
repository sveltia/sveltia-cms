import { MODEL_PREF_KEYS } from '$lib/services/integrations/ai/model-pref-keys';
import { createModelPreference } from '$lib/services/integrations/ai/model-preference';

/**
 * Choice of the AI model that generates an image, which is the one picked last.
 */
export const imageModelPreference = createModelPreference({
  // eslint-disable-next-line jsdoc/require-jsdoc
  getModels: ({ imageModels = [] }) => imageModels,
  ...MODEL_PREF_KEYS.image,
});
