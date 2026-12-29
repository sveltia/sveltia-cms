import { isObject } from '@sveltia/utils/object';

/**
 * @import { Preferences } from '$lib/types/private';
 */

/**
 * Check if a value is a boolean.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
const isBoolean = (value) => typeof value === 'boolean';
/**
 * Check if a value is a string.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
const isString = (value) => typeof value === 'string';
/**
 * Check if a value is an object whose values are all strings.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
const isStringMap = (value) => isObject(value) && Object.values(value).every(isString);

/**
 * Check if a value is a list of AI providers in the format the CMS writes.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
const isProviderList = (value) =>
  Array.isArray(value) &&
  value.every(
    (provider) =>
      isObject(provider) &&
      isString(provider.vendor) &&
      Array.isArray(provider.models) &&
      provider.models.every((model) => isObject(model) && isString(model.id)),
  );

/**
 * The preferences a magic link carries to another device, each with a check of its value. The link
 * builder only puts these in a link, and only these are copied from one, since anyone can craft a
 * link. The bookkeeping about the link itself is left out, as it’s set by the device reading it.
 */
const MAGIC_LINK_PREF_VALIDATORS =
  /**
   * @satisfies {Record<Exclude<keyof Preferences, 'magicLinkAccount' | 'magicLinkPrefKeys'>,
   * (value: unknown) => boolean>}
   */ ({
    apiKeys: isStringMap,
    aiProviders: isProviderList,
    logins: isStringMap,
    theme: isString,
    locale: isString,
    useDraftBackup: isBoolean,
    closeOnSave: isBoolean,
    closeWithEscape: isBoolean,
    underlineLinks: isBoolean,
    devModeEnabled: isBoolean,
    deployHookURL: isString,
    deployHookAuthHeader: isString,
    defaultTranslationService: isString,
    defaultTranslationModel: isString,
    defaultVisionService: isString,
    defaultVisionModel: isString,
    defaultSeoService: isString,
    defaultSeoModel: isString,
    defaultAssistantService: isString,
    defaultAssistantModel: isString,
    assistantWebSearch: isBoolean,
    defaultImageService: isString,
    defaultImageModel: isString,
    localGitCommits: isBoolean,
  });

/**
 * Pick the preferences a magic link may carry, dropping any other key and any value of the wrong
 * type.
 * @param {Record<string, any>} source Preferences, e.g. those on this device or those in a link.
 * @returns {Record<string, any>} Allowed preferences.
 */
export const pickMagicLinkPrefs = (source) =>
  Object.fromEntries(
    Object.entries(MAGIC_LINK_PREF_VALIDATORS)
      .filter(([key, isValid]) => Object.hasOwn(source, key) && isValid(source[key]))
      .map(([key]) => [key, source[key]]),
  );

/**
 * Encode the data carried by a magic link, used to sign in with a mobile device, to a string that
 * can be put in the URL hash. The data is serialized to JSON, encoded as UTF-8, so that it can hold
 * any character, e.g. in a password or a deploy hook URL stored in the preferences, and then
 * encoded with the URL-safe Base64 alphabet. Unlike the standard alphabet, it has no `/`, which
 * the router would take for a path separator, and trim if it came last.
 * @param {any} data Data to encode.
 * @returns {string} Encoded data.
 */
export const encodeMagicLinkData = (data) =>
  new TextEncoder()
    .encode(JSON.stringify(data))
    .toBase64({ alphabet: 'base64url', omitPadding: true });

/**
 * Decode the data carried by a magic link, encoded with {@link encodeMagicLinkData}. Links made by
 * earlier versions of the app, which used `btoa()` and the standard Base64 alphabet, are also
 * accepted: their text was Latin-1, so a byte sequence that is not valid UTF-8 is read as Latin-1
 * like `atob()` does. ASCII text, which is all such a link usually holds, is the same either way;
 * only Latin-1 text that happens to be valid UTF-8 as well, such as `Ã©`, would read differently.
 * @param {string} encodedData Encoded data.
 * @returns {any} Decoded data.
 * @throws {Error} If the data is not valid Base64 or JSON.
 */
export const decodeMagicLinkData = (encodedData) => {
  const bytes = Uint8Array.fromBase64(encodedData.replaceAll('+', '-').replaceAll('/', '_'), {
    alphabet: 'base64url',
  });

  let text;

  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Not `TextDecoder('latin1')`, which is actually windows-1252 and maps `0x80`–`0x9F` otherwise
    text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  }

  return JSON.parse(text);
};
