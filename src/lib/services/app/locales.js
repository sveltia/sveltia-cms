import { negotiateLocale } from '@sveltia/i18n';

/**
 * List of all the available application locales, injected by Vite at build time based on the file
 * names in the `$lib/locales` directory. This is a leaf module, so that the config parser can use
 * it without pulling in the i18n service.
 * @type {string[]}
 */
export const APP_LOCALES = import.meta.env.VITE_APP_LOCALES.split(',');

/**
 * Netlify/Decap CMS locale codes that aren’t BCP 47 tags for the language they stand for. Any other
 * code only differs from a tag by using `_` instead of `-`, e.g. `zh_Hans`.
 * @type {Record<string, string>}
 */
const DECAP_LOCALE_ALIASES = { gr: 'el', ua: 'uk' };

/**
 * Get the application locale for the `locale` option of the site configuration, which can be a
 * language tag like `fa` or `pt-BR`, or a Netlify/Decap CMS code like `nb_no`. It’s matched the
 * same way as the browser’s languages, so `en` gets `en-US`, and a locale written in another script
 * is never substituted.
 * @param {unknown} value Option value.
 * @returns {string | undefined} Locale code, one of {@link APP_LOCALES}, or `undefined` if the
 * value is empty, isn’t a string, or the language isn’t supported.
 * @see https://decapcms.org/docs/configuration-options/#locale
 */
export const resolveSiteLocale = (value) => {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }

  const tag = value.replaceAll('_', '-');
  const alias = tag.toLowerCase();

  const locale = negotiateLocale(
    Object.hasOwn(DECAP_LOCALE_ALIASES, alias) ? DECAP_LOCALE_ALIASES[alias] : tag,
    APP_LOCALES,
  );

  return APP_LOCALES.includes(locale) ? locale : undefined;
};

/**
 * Get the language to offer to a user who has explicitly picked one: the browser’s first language,
 * if the app has it and the user hasn’t picked it.
 * @param {object} args Arguments.
 * @param {string} args.browserLanguage The browser’s first language.
 * @param {string | undefined} args.pickedLocale Locale picked.
 * @param {string[]} args.availableLocales Locales the app has.
 * @returns {string} Locale code, or an empty string if there’s nothing to offer.
 */
export const getOfferForPickedLocale = ({ browserLanguage, pickedLocale, availableLocales }) => {
  const [shortLang] = browserLanguage.split('-');

  if (browserLanguage === pickedLocale || shortLang === pickedLocale) {
    return '';
  }

  const locale =
    availableLocales.find((code) => code === browserLanguage) ??
    availableLocales.find((code) => code.split('-')[0] === shortLang) ??
    '';

  return locale === pickedLocale ? '' : locale;
};

/**
 * Get the language to offer to a user whose UI follows the site’s locale: the one the UI would be
 * in otherwise, following the browser. A mere regional variant of the site’s locale isn’t offered,
 * unlike one written in another script, e.g. Traditional Chinese for Simplified Chinese.
 * @param {object} args Arguments.
 * @param {string | undefined} args.navigatorLocale Locale matching the browser’s languages.
 * @param {string | undefined} args.siteLocale Locale the site configuration asks for.
 * @returns {string} Locale code, or an empty string if there’s nothing to offer.
 */
export const getOfferForSiteLocale = ({ navigatorLocale, siteLocale }) => {
  if (!navigatorLocale || !siteLocale) {
    return '';
  }

  const [offered, current] = [navigatorLocale, siteLocale].map((code) => {
    const { language, script } = new Intl.Locale(code).maximize();

    return `${language}-${script}`;
  });

  return offered === current ? '' : navigatorLocale;
};
