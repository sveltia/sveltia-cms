import { locale as appLocale } from '@sveltia/i18n';

import { getLocaleLabel } from '$lib/services/contents/i18n';
import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 */

/**
 * Get the English name of the language of a locale, which an AI model understands. A site without
 * i18n doesn’t tell its language, so it’s taken to be that of the user interface.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {string} Name, e.g. `French`.
 */
export const getLanguageName = (locale) => {
  const code = locale === DEFAULT_LOCALE_KEY ? appLocale.current : locale;

  return getLocaleLabel(code, { displayLocale: 'en' }) ?? code;
};
