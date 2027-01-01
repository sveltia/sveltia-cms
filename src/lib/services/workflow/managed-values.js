/*
 * The values the CMS manages itself: those of Hidden fields, Compute fields and the fields of
 * hidden field groups, which the editor doesn’t show. Saving an entry writes some of them, so a
 * value that is what the CMS would write for the content isn’t one to be listed.
 */

import { escapeRegExp } from '@sveltia/utils/string';

import { UUID_TYPES } from '$lib/services/common/template/constants';
import { splitTemplateTags } from '$lib/services/common/template/tags';
import { parseTransformations } from '$lib/services/common/transformations';
import { getComputedValue, hasVolatileTag } from '$lib/services/contents/fields/compute/helpers';
import { isInHiddenFieldGroup } from '$lib/services/contents/fields/field-groups';
import { resolvePlaceholder } from '$lib/services/contents/fields/hidden/defaults';
import { isDuplicatedField } from '$lib/services/contents/i18n/shared-values';
import { user } from '$lib/services/user/account.svelte';
import { isEmptyContainer } from '$lib/services/workflow/described-values';

/**
 * @import {
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * UnpublishedEntry,
 * User,
 * } from '$lib/types/private';
 * @import { FieldNode } from '$lib/services/contents/fields/condition';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * What a managed value is compared with.
 * @typedef {object} ManagedContext
 * @property {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} getFieldArgs Arguments to get a field.
 * @property {InternalLocaleCode} locale Locale of the value.
 * @property {InternalLocaleCode} defaultLocale Default locale, or the locale without i18n.
 * @property {FlattenedEntryContent} from Published content of the locale.
 * @property {FlattenedEntryContent} to Content of the locale in the pull request.
 * @property {FlattenedEntryContent} values Content a Compute field is resolved from: the one in the
 * pull request, with the values shared with the default locale, without hidden ones.
 * @property {FlattenedEntryContent | undefined} defaultContent Content of the default locale in the
 * pull request.
 * @property {User[]} authors Author of the pull request. See {@link getAuthors}.
 */

/**
 * Patterns of the values of the tags that can be told by their shape alone: a time truncated to the
 * minute and UUIDs, neither of which can hold any text.
 */
const SHAPE_PATTERNS = new Map([
  ['datetime', String.raw`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z`],
  ...Object.entries(UUID_TYPES).map(
    ([tag, { pattern }]) => /** @type {[string, string]} */ ([tag, pattern]),
  ),
]);

/**
 * Tags, nested in another, whose value can’t be worked out again, as it depends on the time or
 * chance.
 */
const NESTED_VOLATILE_TAG_REGEX = /\{\{\s*(datetime|uuid)/;
/**
 * Tags of the author, nested in another or not.
 */
const AUTHOR_TAG_REGEX = /(^|\{\{)\s*author-/;

/**
 * Get what the author tags are resolved from: the author of the pull request, as told by the Git
 * service and displayed on the board. For the user’s own, the account is included as well, as the
 * service can leave out the name or email address. The account isn’t considered for anyone else’s
 * pull request, as someone could then pass their content off as the user’s own unnoticed.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {User[]} The same person as known in each place. Empty if the author is unknown.
 */
export const getAuthors = (entry) => {
  const { author } = entry.workflow.pullRequest;
  const { account } = user;

  if (!author) {
    return [];
  }

  const isOwn = !!author.login && author.login.toLowerCase() === account?.login?.toLowerCase();

  return /** @type {User[]} */ (isOwn ? [author, account] : [author]);
};

/**
 * Get the field whose value the CMS manages along a key path.
 * @param {FieldNode[]} nodes Fields along the key path.
 * @returns {FieldNode | undefined} Field.
 */
export const findManagedNode = (nodes) =>
  nodes.find(({ field }) => {
    const { widget } = /** @type {any} */ (field);

    return widget === 'hidden' || widget === 'compute' || isInHiddenFieldGroup(field);
  });

/**
 * Check whether a value is one a template can produce. A tag worked out from the locale alone, and
 * any other the template engine doesn’t know, is resolved again. A time or UUID tag with no
 * transformation is matched by its shape, and an author tag has to give the author of the pull
 * request. Any other could be any text, so the value doesn’t match.
 * @param {object} args Arguments.
 * @param {string} args.template Template.
 * @param {any} args.value Value.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {boolean} args.byShape Whether a time or UUID can be matched by its shape.
 * @param {User[]} args.authors See {@link getAuthors}.
 * @param {(name: string) => boolean} [args.isResolvable] Whether the tag can be resolved again.
 * @returns {boolean} Result.
 */
export const matchesTemplate = ({
  template,
  value,
  locale,
  byShape,
  authors,
  isResolvable = () => true,
}) => {
  const { tags, literals } = splitTemplateTags(template);

  const parts = tags.map((content) => {
    const { value: name, transformations } = parseTransformations(content);
    const pattern = SHAPE_PATTERNS.get(name);

    if (pattern !== undefined || NESTED_VOLATILE_TAG_REGEX.test(content)) {
      return byShape && !transformations.length ? pattern : undefined;
    }

    const isAuthorTag = AUTHOR_TAG_REGEX.test(content);

    if (isAuthorTag ? !authors.length : !isResolvable(name)) {
      return undefined;
    }

    // Neither the account nor the time is used by the other tags
    const accounts = isAuthorTag ? authors : [/** @type {User} */ ({})];

    const results = accounts.map((account) =>
      escapeRegExp(resolvePlaceholder(content, { locale, account, date: new Date(0) })),
    );

    return `(?:${results.join('|')})`;
  });

  if (typeof value !== 'string' || parts.includes(undefined)) {
    return false;
  }

  const source = literals.map((literal, i) => escapeRegExp(literal) + (parts[i] ?? '')).join('');

  return new RegExp(`^${source}$`).test(value);
};

/**
 * Get the value of a default value at a key path below its field.
 * @param {any} defaultValue Default value.
 * @param {string[]} segments Segments below the field.
 * @returns {any} Value.
 */
const getDefaultAt = (defaultValue, segments) =>
  segments.reduce(
    (value, segment) =>
      value && typeof value === 'object' && Object.hasOwn(value, segment)
        ? value[segment]
        : undefined,
    defaultValue,
  );

/**
 * Check whether the present value at a key path of a managed field is one the CMS writes.
 * @param {ManagedContext} context Context.
 * @param {FieldNode} node Managed field.
 * @param {FieldKeyPath} keyPath Key path of the value.
 * @returns {boolean} Result.
 */
export const isManagedValue = (context, node, keyPath) => {
  const { getFieldArgs, locale, defaultLocale, from, to, values, defaultContent, authors } =
    context;

  const { field } = /** @type {any} */ (node);
  const { [keyPath]: value } = to;
  const rest = keyPath === node.keyPath ? [] : keyPath.slice(node.keyPath.length + 1).split('.');

  // Copied from the default locale, where it’s checked itself
  if (
    locale !== defaultLocale &&
    defaultContent &&
    Object.hasOwn(defaultContent, keyPath) &&
    defaultContent[keyPath] === value &&
    isDuplicatedField({
      fieldConfig: field,
      getFieldArgs: { ...getFieldArgs, keyPath: node.keyPath, valueMap: to },
    })
  ) {
    return true;
  }

  // A default value is written when adding the entry, language or list item holding it, and items
  // move as others are added or removed. A published value isn’t set back to the default by a save,
  // so that’s listed, e.g. a flag being turned off
  const isNew = !Object.hasOwn(from, keyPath) || /\.\d+(\.|$)/.test(node.keyPath);

  if (field.widget !== 'compute' && !isNew) {
    return false;
  }

  if (field.widget === 'hidden') {
    const expected = getDefaultAt(field.default, rest);

    if (typeof expected === 'string') {
      return matchesTemplate({ template: expected, value, locale, byShape: true, authors });
    }

    return expected === value || (isEmptyContainer(value) && isEmptyContainer(expected));
  }

  if (field.widget === 'compute') {
    const { value: template = '' } = field;

    if (rest.length) {
      return false;
    }

    // Only a value made of tags that can be checked without the content, along with literal text
    if (hasVolatileTag(template)) {
      return matchesTemplate({
        template,
        value,
        locale,
        byShape: isNew,
        authors,
        /**
         * Check whether the tag only depends on the locale.
         * @param {string} name Tag name.
         * @returns {boolean} Result.
         */
        isResolvable: (name) => name === 'locale',
      });
    }

    return (
      value ===
      getComputedValue({
        fieldConfig: field,
        keyPath,
        locale,
        valueMap: values,
        ...getFieldArgs,
        uuidCacheKey: values,
        date: new Date(),
      })
    );
  }

  // A field in a hidden group is filled with its default value, or nothing
  const expected = getDefaultAt(field.default, rest);

  if (value === null || value === '' || value === false || isEmptyContainer(value)) {
    return true;
  }

  return field.widget === 'uuid'
    ? Object.keys(UUID_TYPES).some((tag) =>
        matchesTemplate({ template: `{{${tag}}}`, value, locale, byShape: true, authors }),
      )
    : expected === value;
};
