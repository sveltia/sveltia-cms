/**
 * The template tags that don’t depend on the content, shared by the Hidden and Compute fields,
 * slugs and commit messages. Keep this a leaf module: it’s imported by the backends.
 */

import { generateUUID } from '@sveltia/utils/crypto';

import { AUTHOR_TAGS, UUID_TYPES } from '$lib/services/common/template/constants';

/**
 * @import { InternalLocaleCode, User } from '$lib/types/private';
 */

/**
 * Get the values of the author tags.
 * @param {User} account User account.
 * @returns {Record<string, string>} Values keyed by tag name.
 */
export const getAuthorTagValues = (account) => {
  const { email = '', login = '', name = '' } = account;

  return { 'author-email': email, 'author-login': login, 'author-name': name };
};

/**
 * Get the value of a general template tag: `locale`, `datetime` or an author tag.
 * @param {string} tagName Tag name.
 * @param {object} context Context.
 * @param {InternalLocaleCode} context.locale Locale of the content.
 * @param {User} context.account User account. Only read for an author tag.
 * @param {Date} context.date Current time.
 * @returns {string | undefined} Value, or `undefined` if the tag isn’t a general one.
 */
export const getGeneralTagValue = (tagName, { locale, account, date }) => {
  if (tagName === 'locale') {
    return locale;
  }

  // The time is truncated to the minute
  if (tagName === 'datetime') {
    return date.toJSON().replace(/\d+\.\d+Z$/, '00.000Z');
  }

  if (AUTHOR_TAGS.includes(tagName)) {
    return getAuthorTagValues(account)[tagName];
  }

  return undefined;
};

/**
 * Handles UUID-related template tags.
 * @param {string} tag The template tag.
 * @returns {string | undefined} The UUID value or undefined if not a UUID tag.
 */
export const handleUuidTag = (tag) =>
  Object.hasOwn(UUID_TYPES, tag) ? generateUUID(UUID_TYPES[tag].length) : undefined;
