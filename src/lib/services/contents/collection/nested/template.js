import { escapeRegExp } from '@sveltia/utils/string';

import { DATE_TIME_FIELDS } from '$lib/services/common/template/constants';
import { splitTemplateTags } from '$lib/services/common/template/tags';
import { getTemplatePattern } from '$lib/services/common/template/utils';
import { getNestedConfig, getSharedEntryFileName } from '$lib/services/contents/collection/nested';

/**
 * @import { InternalCollection, InternalEntryCollection } from '$lib/types/private';
 * @import { Collection } from '$lib/types/public';
 */

/**
 * Get the collection’s `path` option, if it can lay out the folders of a new entry where every
 * entry shares one file name. The template says where an entry sits within the folder holding it,
 * which is the folder chosen with the path editor, so it’s only usable if it has at least one
 * folder and ends with the shared file name. Otherwise a new entry gets a folder named after its
 * slug.
 * @param {Collection | InternalCollection} collection Collection.
 * @returns {{ template: string, folderCount: number } | undefined} Normalized template and the
 * number of folders it has, or `undefined` if there’s no usable template.
 * @see https://decapcms.org/docs/collection-nested/
 */
export const getNestedPathTemplate = (collection) => {
  const indexFileName = getSharedEntryFileName(collection);
  const template = /** @type {InternalEntryCollection} */ (collection)._file?.subPath;

  if (!indexFileName || !template) {
    return undefined;
  }

  const segments = template.split('/');

  return segments.length > 1 && segments.at(-1) === indexFileName
    ? { template, folderCount: segments.length - 1 }
    : undefined;
};

/**
 * Get the folders a `path` template, filled or not, has above the entry’s own one.
 * @param {string} path Template or filled template, which ends with the entry’s own folder and the
 * file name.
 * @returns {string[]} Folders. An empty array if the entry’s own folder is the only one.
 */
const getLeadingFolders = (path) => path.split('/').slice(0, -2);

/**
 * Get a regular expression matching the folders that a folder in a `path` template can stand for,
 * if it’s made of date and time tags and literal text, like `{{year}}`, with at least one tag. Such
 * a folder is recognized by its shape rather than its value, because it’s the same kind of folder
 * whatever date the entry has.
 * @param {string} templateSegment Folder in the template.
 * @returns {RegExp | undefined} Regular expression, or `undefined` for any other folder.
 */
const getDateFolderRegEx = (templateSegment) => {
  const { tags, literals } = splitTemplateTags(templateSegment);
  const names = tags.map((tag) => tag.trim());

  if (!names.length || !names.every((name) => DATE_TIME_FIELDS.includes(name))) {
    return undefined;
  }

  const pattern = literals
    .map((literal, index) => {
      const digits = index < names.length ? `\\d{${names[index] === 'year' ? 4 : 2}}` : '';

      return `${escapeRegExp(literal)}${digits}`;
    })
    .join('');

  return new RegExp(`^${pattern}$`);
};

/**
 * Check whether a folder in a `path` template stands for the given folder. A date folder is
 * compared by its shape; any other folder has to be the one the template is filled with.
 * @param {object} args Arguments.
 * @param {string} args.templateSegment Folder in the template.
 * @param {string} args.filledSegment The same folder in the filled template.
 * @param {string} args.folderName Folder to compare.
 * @returns {boolean} Result.
 */
const matchesTemplateFolder = ({ templateSegment, filledSegment, folderName }) =>
  getDateFolderRegEx(templateSegment)?.test(folderName) ?? folderName === filledSegment;

/**
 * Count the folders at the end of the given folders that a `path` template starts with, so they are
 * the folders the template stands for rather than ones it goes in.
 * @param {object} args Arguments.
 * @param {string[]} args.folders Folders, from the collection folder down.
 * @param {string[]} args.templateFolders Folders of the template, without the entry’s own.
 * @param {string[]} args.filledFolders The same folders in the filled template.
 * @returns {number} Largest number of folders overlapping, `0` if none does.
 */
const countOverlappingFolders = ({ folders, templateFolders, filledFolders }) => {
  for (let count = Math.min(folders.length, templateFolders.length); count > 0; count -= 1) {
    const matches = folders.slice(-count).every((folderName, index) =>
      matchesTemplateFolder({
        templateSegment: templateFolders[index],
        filledSegment: filledFolders[index],
        folderName,
      }),
    );

    if (matches) {
      return count;
    }
  }

  return 0;
};

/**
 * Remove the folders at the end of the browsed folder that the `path` template is going to add
 * itself, so a new entry created while browsing `2077` with a `{{year}}/{{slug}}/index` template
 * isn’t filed under `2077/2077`. The last folder of the template is the entry’s own, so it never
 * counts.
 * @param {object} args Arguments.
 * @param {string} args.dirPath Browsed folder, without leading and trailing slashes.
 * @param {string} args.template Normalized `path` collection option.
 * @param {string} args.filledPath Template filled for the entry.
 * @returns {string} Folder the template goes in. The given folder as is if nothing overlaps, or if
 * a filled tag has added or removed a folder, so the two can’t be compared.
 */
const trimBrowsedPath = ({ dirPath, template, filledPath }) => {
  const templateFolders = getLeadingFolders(template);
  const filledFolders = getLeadingFolders(filledPath);

  if (!dirPath || templateFolders.length !== filledFolders.length) {
    return dirPath;
  }

  const folders = dirPath.split('/');
  const count = countOverlappingFolders({ folders, templateFolders, filledFolders });

  return count ? folders.slice(0, -count).join('/') : dirPath;
};

/**
 * Get the folder the `path` template goes in for a new entry. The entry would vanish from the CMS
 * once saved if it were deeper than the collection’s `nested.depth`, so it goes in a folder further
 * up if the given one has no room for the template. That’s never the case for a folder picked by
 * hand, as the picker only offers those with enough room.
 * @param {object} args Arguments.
 * @param {Collection | InternalCollection} args.collection Collection with nested entries.
 * @param {string} args.dirPath Folder to start from, without leading and trailing slashes.
 * @param {string} args.template Normalized `path` collection option.
 * @param {string} args.filledPath Template filled for the entry.
 * @param {boolean} [args.picked] Whether to use the folder as is, rather than remove the folders
 * the template is going to add. See {@link trimBrowsedPath}.
 * @returns {string} Folder path.
 */
export const getTemplateParentPath = ({
  collection,
  dirPath,
  template,
  filledPath,
  picked = false,
}) => {
  const { depth } = /** @type {{ depth: number }} */ (getNestedConfig(collection));
  const maxDepth = Math.max(0, depth - filledPath.split('/').length);
  const parentPath = picked ? dirPath : trimBrowsedPath({ dirPath, template, filledPath });
  const folders = parentPath.split('/');

  if (!parentPath || folders.length <= maxDepth) {
    return parentPath;
  }

  // The folder further up can be one the template is going to add
  return trimBrowsedPath({
    dirPath: folders.slice(0, maxDepth).join('/'),
    template,
    filledPath,
  });
};

/**
 * Add the folders of the `path` template that are missing from the folder an entry is moved to, so
 * that it’s still part of the collection. The entry’s path has to have at least as many folders
 * above its own one as the template does, e.g. a year with `{{year}}/{{slug}}/index`, so an entry
 * moved to the collection folder goes to its year’s folder there. Any fixed text in the template’s
 * folders has to be in place too, e.g. `blog` with `blog/{{slug}}/index`. The added folders are
 * those the entry is in now, except where one stands for a date and the current one doesn’t look
 * like it.
 * @param {object} args Arguments.
 * @param {string} args.dirPath Folder picked, without leading and trailing slashes.
 * @param {string} args.template Normalized `path` collection option.
 * @param {string} args.originalDirPath Folder holding the entry’s own folder now.
 * @param {() => string} args.fill Fill the template for the entry. Only called if a folder is
 * missing.
 * @returns {string} Folder to hold the entry’s own folder. The picked folder as is if it has the
 * folders the template needs.
 */
export const addTemplateFolders = ({ dirPath, template, originalDirPath, fill }) => {
  const templateFolders = getLeadingFolders(template);
  const folders = dirPath ? dirPath.split('/') : [];
  const lastFolders = folders.slice(-templateFolders.length);

  // Match the folders the way the collection finds its entries
  const complete = templateFolders.every((templateSegment, index) =>
    new RegExp(`^${getTemplatePattern(templateSegment, '[^/]+?')}$`).test(lastFolders[index] ?? ''),
  );

  if (complete) {
    return dirPath;
  }

  const filledFolders = getLeadingFolders(fill());
  // A filled tag can add or remove a folder, which leaves nothing to compare the folders with
  const comparable = filledFolders.length === templateFolders.length;

  const originalFolders = originalDirPath
    ? originalDirPath.split('/').slice(-templateFolders.length)
    : [];

  const addedFolders = templateFolders.map((templateSegment, index) => {
    const folderName = originalFolders[index];

    const usable =
      folderName !== undefined &&
      (!comparable || (getDateFolderRegEx(templateSegment)?.test(folderName) ?? true));

    return usable ? folderName : filledFolders[index];
  });

  const count = comparable
    ? countOverlappingFolders({ folders, templateFolders, filledFolders })
    : 0;

  return [...folders, ...addedFolders.slice(count)].filter(Boolean).join('/');
};

/**
 * Get the folder a copy of an entry starts from, so it’s filed alongside the original. That’s the
 * folder the `path` template went in, which is as many levels up as the template has folders. If
 * the original isn’t laid out by the template, e.g. because it was moved from `2077/hello` to
 * `docs/hello`, it’s the folder holding the original’s own one.
 * @param {object} args Arguments.
 * @param {Collection | InternalCollection} args.collection Collection.
 * @param {string} args.dirPath The original’s own folder, without leading and trailing slashes.
 * @returns {string} Folder path. An empty string for the collection folder, also if the original is
 * filed less deep than the template has folders.
 */
export const getDuplicateParentPath = ({ collection, dirPath }) => {
  const { template = '', folderCount = 1 } = getNestedPathTemplate(collection) ?? {};
  const folders = dirPath.split('/');
  const templateFolders = getLeadingFolders(template);
  const parentFolders = folders.slice(-folderCount, -1);

  // Only a date folder can be recognized, as the value another one was filled with isn’t known
  const matches = templateFolders.every(
    (templateSegment, index) =>
      getDateFolderRegEx(templateSegment)?.test(parentFolders[index] ?? '') ?? true,
  );

  return folders.slice(0, matches || folders.length < folderCount ? -folderCount : -1).join('/');
};
