import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 * @import { LocaleCode } from '$lib/types/public';
 */

/**
 * Get the locale code to be exposed to users’ code, such as custom field controls, preview
 * templates and string transformations. The internal key used when i18n is disabled is never
 * exposed.
 * @param {InternalLocaleCode | undefined} locale Locale.
 * @returns {LocaleCode | undefined} Locale code as configured, or `undefined` if i18n is disabled.
 */
export const getPublicLocale = (locale) => (locale === DEFAULT_LOCALE_KEY ? undefined : locale);
