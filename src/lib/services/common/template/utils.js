import { escapeRegExp } from '@sveltia/utils/string';

import { FIELD_TAG_PREFIX_REGEX } from '$lib/services/common/template/constants';
import { splitTemplateTags } from '$lib/services/common/template/tags';
import { getBaseName } from '$lib/services/utils/file';

/**
 * @import { InternalCollection, InternalCollectionFile } from '$lib/types/private';
 */

/**
 * Remove the `fields.` prefix from a template tag, e.g. `fields.title` becomes `title`. A tag
 * without the prefix is returned as is.
 * @param {string} tag Template tag, without the surrounding braces.
 * @returns {string} Tag without the prefix, which is a field key path.
 */
export const stripFieldTagPrefix = (tag) => tag.replace(FIELD_TAG_PREFIX_REGEX, '');

/**
 * Split the name of a file at its last dot into the `{{filename}}` and `{{extension}}` template tag
 * values, as Netlify/Decap CMS does with `basename(path, extname(path))`. A name with several dots
 * like `my.post.md` keeps everything but the last extension, and a name without a dot has no
 * extension. Unlike `getPathInfo()`, any characters can follow the last dot, and `.tar.gz` is not
 * treated as a single extension.
 * @param {string} path File path or name.
 * @param {string[]} [localeSuffixes] Locale codes that can follow the file name, as the
 * `multiple_files` i18n structure names a file like `my-post.en.md`. A matching one is removed
 * from the file name, so it’s the same for every locale.
 * @returns {{ filename: string, extension: string }} File name without the extension, and the
 * extension without the leading dot.
 */
export const getFileNameParts = (path, localeSuffixes = []) => {
  const fileName = getBaseName(path);
  const dotIndex = fileName.lastIndexOf('.');
  const extension = dotIndex === -1 ? '' : fileName.slice(dotIndex + 1);
  let filename = dotIndex === -1 ? fileName : fileName.slice(0, dotIndex);
  const locale = localeSuffixes.find((code) => filename.endsWith(`.${code}`));

  if (locale) {
    filename = filename.slice(0, -(locale.length + 1));
  }

  return { filename, extension };
};

/**
 * Get the locale codes that can follow an entry file name in the given collection or collection
 * file, which are only there with the `multiple_files` i18n structure.
 * @param {InternalCollection | InternalCollectionFile} collection Collection or collection
 * file. Its i18n configuration can be missing from a partial collection object, which is then
 * treated as not localized.
 * @returns {string[]} Locale codes.
 */
export const getFileNameLocaleSuffixes = ({ _i18n }) =>
  _i18n?.structureMap?.i18nMultiFile ? _i18n.allLocales : [];

/**
 * Get a regular expression pattern matching the given path template, with each template tag, e.g.
 * `{{slug}}`, replaced with the given wildcard and anything else matched literally. The tags are
 * found like `fillTemplate()` finds them, so a tag with a nested template in a transformation
 * argument, e.g. `{{fields.slug | default('{{title}}')}}`, is replaced as a whole, and an escaped
 * tag, e.g. `\{{title}}`, is matched literally without the backslash.
 * @param {string} template Path template, e.g. `images/{{slug}}`.
 * @param {string} wildcard Pattern to match a template tag with, e.g. `[^/]+` for one path segment
 * or `.+?` for any number of them.
 * @returns {string} Pattern.
 */
export const getTemplatePattern = (template, wildcard) =>
  splitTemplateTags(template).literals.map(escapeRegExp).join(wildcard);
