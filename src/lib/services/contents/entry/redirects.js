import { UUID_TYPES } from '$lib/services/common/template/constants';
import { getTemplateTags } from '$lib/services/common/template/tags';
import { allEntries } from '$lib/services/contents';
import {
  getAliasesKey,
  getAliasKeyPaths,
  removeAliases,
} from '$lib/services/contents/entry/aliases';
import { mapEntryContent } from '$lib/services/contents/entry/locales';
import { getSitePath } from '$lib/services/contents/entry/site-path';
import { isValueEmpty } from '$lib/services/utils/object';
import { isNonEmptyString } from '$lib/services/utils/string';
import {
  getCompanionEntries,
  getEditedCompanionEntries,
  getPublishedVersion,
} from '$lib/services/workflow';

/**
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 */

/**
 * Check whether a path template has a tag filled with a random value, such as `{{uuid}}`, including
 * one nested in a transformation argument, as in `{{fields.slug | default('{{uuid}}')}}`.
 * @param {string} template Path template.
 * @returns {boolean} Result.
 */
export const hasRandomTemplateTag = (template) =>
  getTemplateTags(template).some(
    ({ name, content }) => Object.hasOwn(UUID_TYPES, name) || hasRandomTemplateTag(content),
  );

/**
 * Get the version of an entry that is on the configured branch, and therefore on the live site.
 * With Editorial Workflow, the entry being edited can be a version that only exists in a pull
 * request.
 * @param {Entry} originalEntry Entry being edited, before the changes.
 * @param {string} collectionName Collection name.
 * @returns {Entry | undefined} Published version, or `undefined` if the entry has never been
 * published.
 */
const getLiveEntry = (originalEntry, collectionName) => {
  if (/** @type {UnpublishedEntry} */ (originalEntry).workflow) {
    return getPublishedVersion(originalEntry);
  }

  const { id } = originalEntry;

  // An entry riding along in the pull request of another entry has no `workflow` property. A new
  // one isn’t on the site, while an edited one keeps the ID of its published version
  if (getCompanionEntries(collectionName).some((entry) => entry.id === id)) {
    return undefined;
  }

  if (getEditedCompanionEntries(collectionName).some((entry) => entry.id === id)) {
    return allEntries.current.find((entry) => entry.id === id);
  }

  return originalEntry;
};

/**
 * Normalize a site path for a comparison, so the whitespace a save trims off a value isn’t seen as
 * a change of the path.
 * @param {string | undefined} path Path.
 * @returns {string | undefined} Normalized path.
 */
const normalizePath = (path) =>
  path
    ?.split('/')
    .map((segment) => segment.trim())
    .join('/');

/**
 * Replace the alias list in the given content.
 * @param {FlattenedEntryContent} content Content.
 * @param {string} aliasesKey Property name used to store URL aliases.
 * @param {string[]} aliases New list.
 * @returns {FlattenedEntryContent} Copy of the content with the new list.
 */
const replaceAliases = (content, aliasesKey, aliases) => {
  const copiedContent = { ...content };

  removeAliases(copiedContent, aliasesKey);

  aliases.forEach((alias, index) => {
    copiedContent[`${aliasesKey}.${index}`] = alias;
  });

  return copiedContent;
};

/**
 * Keep the links to an entry’s page working after its path on the live site has changed, by adding
 * the previous path to the `aliases` list in every locale where the path differs. This covers any
 * change that affects the `preview_path` option: the slug, the folder of a nested entry, or a field
 * the template refers to. The previous path is that of the published version of the entry, so the
 * paths a draft only had in a pull request aren’t recorded. If the property doesn’t exist yet, it’s
 * created as a list with a single item; if it already exists as a list, the previous path is
 * appended to it. A property with any other shape, such as a plain string, is left untouched so a
 * user-defined value is never lost. The property name can be customized with the `aliases_field`
 * option, which can also be set to `false` to skip the processing entirely.
 *
 * Nothing is done without the `preview_path` option, which is what tells the CMS an entry’s path,
 * or when the template has a random tag, which would give a new path on every save.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file.
 * @param {Entry} [args.originalEntry] Entry before the changes. `undefined` for a new entry.
 * @param {Entry} args.entry Entry about to be saved.
 * @param {FlattenedEntryContent} [args.defaultContent] Content of the default locale to fill the
 * values shared with the other locales from, if the entry has none, e.g. when the locale is
 * disabled.
 * @returns {Entry} Entry with the aliases added. The given entry is returned as is when there’s
 * nothing to do.
 * @see https://github.com/sveltia/sveltia-cms/discussions/731
 */
export const addRedirectAliases = ({
  collection,
  isIndexFile = false,
  originalEntry,
  entry,
  defaultContent,
}) => {
  // The index file’s path is fixed, as is a new entry’s
  if (isIndexFile || !originalEntry) {
    return entry;
  }

  const { preview_path: pathTemplate, fields } = /** @type {InternalEntryCollection} */ (
    collection
  );

  // This is `undefined` for anything but an entry collection
  const aliasesKey = getAliasesKey({ collection, fields });

  if (!pathTemplate || !aliasesKey || hasRandomTemplateTag(pathTemplate)) {
    return entry;
  }

  const liveEntry = getLiveEntry(originalEntry, collection.name);

  if (!liveEntry) {
    return entry;
  }

  const { defaultLocale } = collection._i18n;

  /**
   * Get the site path an entry has in a locale.
   * @param {Entry} source Entry.
   * @param {InternalLocaleCode} locale Locale.
   * @param {FlattenedEntryContent | undefined} fallbackContent Default locale content to use if the
   * entry has none.
   * @returns {string | undefined} Path.
   */
  const getPath = (source, locale, fallbackContent) => {
    const { slug, path, content } = source.locales[locale] ?? {};

    return getSitePath({
      collection,
      locale,
      slug,
      path,
      content,
      defaultContent: source.locales[defaultLocale]?.content ?? fallbackContent,
    });
  };

  return mapEntryContent(entry, ({ locale, localizedEntry: { path, content: rawContent } }) => {
    const content = /** @type {FlattenedEntryContent} */ (rawContent);
    const { slug: liveSlug, path: liveFilePath } = liveEntry.locales[locale] ?? {};

    // The locale has just been enabled
    if (liveSlug === undefined) {
      return content;
    }

    const previousPath = getPath(liveEntry, locale, undefined);
    const currentPath = getPath(entry, locale, defaultContent);

    // A path that can’t be worked out for the new content only counts if the file has moved too
    const changed =
      previousPath !== undefined &&
      normalizePath(previousPath) !== normalizePath(currentPath) &&
      (currentPath !== undefined || liveFilePath !== path);

    // A draft that has gone back to the published path must not keep an alias for it
    const returned =
      !changed &&
      liveEntry !== originalEntry &&
      currentPath !== undefined &&
      normalizePath(getPath(originalEntry, locale, undefined)) !== normalizePath(currentPath);

    if (!changed && !returned) {
      return content;
    }

    const keyPaths = getAliasKeyPaths(content, aliasesKey);

    // Leave an unsupported shape, such as a plain string, untouched
    if (!keyPaths.length && !isValueEmpty(content[aliasesKey])) {
      return content;
    }

    const aliases = keyPaths.map((keyPath) => content[keyPath]).filter(isNonEmptyString);

    if (returned) {
      return aliases.includes(currentPath)
        ? replaceAliases(
            content,
            aliasesKey,
            aliases.filter((alias) => alias !== currentPath),
          )
        : content;
    }

    return replaceAliases(content, aliasesKey, [
      // Avoid a duplicate as well as an alias pointing at the entry’s own current path, which both
      // Hugo and Zola report as a conflict
      ...aliases.filter((alias) => alias !== previousPath && alias !== currentPath),
      /** @type {string} */ (previousPath),
    ]);
  });
};
