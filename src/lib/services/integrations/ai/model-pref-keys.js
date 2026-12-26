/**
 * @import { Preferences } from '$lib/types/private';
 */

/**
 * Names of the preferences holding the service ID and model ID picked for each AI task. They’re
 * stored in users’ browsers, so they must not change. Add a new task here so its preferences follow
 * a user’s provider as it’s renamed or deleted. This module must not import anything, so it can be
 * shared without pulling other code into the main bundle.
 */
export const MODEL_PREF_KEYS =
  /**
   * @satisfies {Record<string, { serviceKey: keyof Preferences, modelKey: keyof Preferences }>}
   */ (
    /** @type {const} */ ({
      translation: { serviceKey: 'defaultTranslationService', modelKey: 'defaultTranslationModel' },
      vision: { serviceKey: 'defaultVisionService', modelKey: 'defaultVisionModel' },
      seo: { serviceKey: 'defaultSeoService', modelKey: 'defaultSeoModel' },
      assistant: { serviceKey: 'defaultAssistantService', modelKey: 'defaultAssistantModel' },
      image: { serviceKey: 'defaultImageService', modelKey: 'defaultImageModel' },
    })
  );
