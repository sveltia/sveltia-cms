import { transformRawContent } from '$lib/services/contents/file/process';
import { flattenKeys } from '$lib/services/utils/object';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import { FlattenedEntryContent } from '$lib/types/private';
 * @import { Field, RawEntryContent } from '$lib/types/public';
 */

/**
 * Read the values an entry template gives a locale, converted like the content of an entry file.
 * Anything that isn’t a field of the collection is ignored.
 * @param {RawEntryContent | undefined} rawContent Content of the locale in the template, if any.
 * @param {Field[]} fields Collection fields.
 * @returns {{ names: string[], values: FlattenedEntryContent }} Names of the fields given, and
 * their flattened values.
 */
export const readTemplateValues = (rawContent, fields) => {
  // Cloned, as the template is shared, and flattening keeps references to empty objects and arrays
  const content = rawContent && transformRawContent(getSnapshot(rawContent), fields, false);

  if (!content) {
    return { names: [], values: {} };
  }

  const names = fields.map(({ name }) => name).filter((name) => Object.hasOwn(content, name));

  return {
    names,
    values: flattenKeys(Object.fromEntries(names.map((name) => [name, content[name]]))),
  };
};
