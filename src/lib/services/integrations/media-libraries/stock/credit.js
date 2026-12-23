import { escapeAttr, escapeHTML } from '$lib/services/utils/string';

/**
 * @import { AssetMetadataLicense } from '$lib/types/private';
 */

/**
 * Escape a photographer name for a credit. Curly brackets are replaced with parentheses: a credit
 * can end up in an MDX file, where `{…}` is an expression that’s run when the site is built, and
 * anyone can choose the name.
 * @param {string} name Name in plain text.
 * @returns {string} Name in HTML.
 */
const escapeName = (name) => escapeHTML(name.replaceAll('{', '(').replaceAll('}', ')'));

/**
 * Create a photo credit for a stock photo, linking the whole text to the photo page, e.g. `<a
 * href="…">Photo by Jane on Pexels</a>`.
 * @param {object} args Arguments.
 * @param {string} args.name Photographer name.
 * @param {string} args.serviceLabel Service name, e.g. `Pexels`.
 * @param {string} args.url Photo page URL.
 * @returns {string} Credit HTML.
 */
export const createLinkedCredit = ({ name, serviceLabel, url }) =>
  `<a href="${escapeAttr(url)}">Photo by ${escapeName(name)} on ${serviceLabel}</a>`;

/**
 * Create a photo credit for a stock photo, linking the photographer and the service separately,
 * e.g. `Photo by <a href="…">Jane</a> on <a href="…">Unsplash</a>`.
 * @param {object} args Arguments.
 * @param {string} args.name Photographer name.
 * @param {string} args.profileURL Photographer profile URL.
 * @param {string} args.serviceLabel Service name, e.g. `Unsplash`.
 * @param {string} args.serviceURL Service URL.
 * @returns {string} Credit HTML.
 */
export const createAttributedCredit = ({ name, profileURL, serviceLabel, serviceURL }) =>
  `Photo by <a href="${escapeAttr(profileURL)}">${escapeName(name)}</a> on ` +
  `<a href="${escapeAttr(serviceURL)}">${serviceLabel}</a>`;

/**
 * Create a photo credit for a stock photo released under a license of its own, linking the photo
 * page and the license, e.g. `Photo by Jane via <a href="…">Wikimedia Commons</a>, <a
 * href="…">CC BY 4.0</a>`. A license without a URL, like the public domain, is not linked.
 * @param {object} args Arguments.
 * @param {string} args.name Photographer name in plain text. It can be empty if unknown.
 * @param {string} args.serviceLabel Service name, e.g. `Wikimedia Commons`.
 * @param {string} args.url Photo page URL.
 * @param {AssetMetadataLicense} args.license License of the photo.
 * @returns {string} Credit HTML.
 */
export const createLicensedCredit = ({ name, serviceLabel, url, license }) => {
  // A name can start with a credit of its own, e.g. `Photo by: Jane`. Any other `Photo by` is
  // lowercased, as `STOCK_CREDIT_REGEX` doesn’t let a name hold it
  const author = name
    .replace(/^photo(?:graph)?\s+by\b:?/i, '')
    .replaceAll('Photo by', 'photo by')
    .trim();

  const licenseText = license.url
    ? `<a href="${escapeAttr(license.url)}">${escapeHTML(license.name)}</a>`
    : escapeHTML(license.name);

  return (
    `Photo by ${escapeName(author || 'an unknown author')} via ` +
    `<a href="${escapeAttr(url)}">${serviceLabel}</a>, ${licenseText}`
  );
};

/**
 * Regular expression matching a photo credit created with {@link createLinkedCredit},
 * {@link createAttributedCredit} or {@link createLicensedCredit}, also once sanitized, which may
 * add or reorder attributes. The name is escaped there, so it can’t contain `<`. The name of a
 * licensed photo is not linked, so it must not contain `Photo by` either, which keeps any text
 * written before the credit out of the match and the matching linear. The whitespace around the
 * credit is matched as well, so the text on both sides can be joined with a single space when it’s
 * removed.
 */
const STOCK_CREDIT_REGEX = new RegExp(
  [
    String.raw`\s*(?:`,
    String.raw`Photo by <a\s[^>]*>[^<]*<\/a> on <a\s[^>]*>[^<]*<\/a>`,
    String.raw`|<a\s[^>]*>Photo by [^<]* on [^<]*<\/a>`,
    String.raw`|Photo by (?:(?!Photo by )[^<])* via <a\s[^>]*>[^<]*<\/a>`,
    String.raw`, (?:<a\s[^>]*>[^<]*<\/a>|Public domain)`,
    String.raw`)\s*`,
  ].join(''),
  'g',
);

/**
 * Remove the photo credits created with {@link createLinkedCredit}, {@link createAttributedCredit}
 * or {@link createLicensedCredit} from the given HTML, e.g. a caption, joining the text around each
 * with a single space.
 * @param {string} html HTML.
 * @returns {string} HTML without the credits, trimmed.
 */
export const removeStockCredits = (html) => html.replace(STOCK_CREDIT_REGEX, ' ').trim();
