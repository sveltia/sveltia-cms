/**
 * Entry point of the `ai` chunk, built separately from the main bundle and loaded on demand, as
 * only a user who has entered an API key for a translation or AI service needs it: the requests to
 * Google Cloud Translation and the AI services, and the chat of the AI Assistant panel. The
 * services themselves, which the settings and the editor list, stay in the main bundle, see
 * `aiServices`. The modules it shares with the rest of the app come from the main bundle, see
 * `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import AssistantChat from '$lib/components/contents/details/sidebar/assistant/assistant-chat.svelte';
import strings from '$lib/locales/en-US.yaml?chunk=ai';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { AssistantChat };
export { analyzeImageWithAi } from '$lib/services/integrations/ai/image-analysis-api';
export { generateImage } from '$lib/services/integrations/ai/image-api';
export { generateSeoTextWithAi } from '$lib/services/integrations/ai/seo-generation-api';
export { translateWithAi } from '$lib/services/integrations/translators/ai-translation-api';
export { translateWithGoogle } from '$lib/services/integrations/translators/google-api';

registerChunkStrings(strings);
