/**
 * Firecrawl web search. It’s listed in the settings, so it stays in the main bundle: keep it a
 * leaf module.
 */

/**
 * @import { WebSearchService } from '$lib/types/private';
 */

/**
 * Firecrawl service.
 * @type {WebSearchService}
 */
export const firecrawl = {
  serviceId: 'firecrawl',
  serviceLabel: 'Firecrawl',
  apiLabel: 'Firecrawl',
  developerURL: 'https://www.firecrawl.dev/',
  apiKeyURL: 'https://www.firecrawl.dev/app/api-keys',
  apiKeyPattern: /^fc-[\w-]{16,}$/,
  apiKeyRequired: true,
};
