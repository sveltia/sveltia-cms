/**
 * Apply the current output of the custom editor components to the Markdown of an entry.
 */

import { customComponentRegistry } from '$lib/services/api/registries';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { stripCustomComponentPrefix } from '$lib/services/contents/fields/rich-text/components/definitions';
import { rewriteComponents } from '$lib/services/contents/fields/rich-text/components/rewrite';

/**
 * @import { Entry, EntryDraft, FlattenedEntryContent } from '$lib/types/private';
 * @import { MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * Rewrite the custom component instances in all the Markdown/RichText values of an entry.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry, which is not modified.
 * @param {EntryDraft} args.draft Synthetic draft of the entry’s collection or collection file.
 * @param {(path: string, componentName: string) => void} args.onSkip Function called for an
 * instance that’s left as it is, with the file path and the component name.
 * @param {(path: string, componentName: string, words: string[]) => void} args.onDrop Function
 * called for a rewritten instance that has lost text, with the file path, the component name and
 * the words that are gone.
 * @returns {Entry} Copy of the entry with the new values, or the entry itself if nothing changes.
 */
export const rewriteEntryComponents = ({ entry, draft, onSkip, onDrop }) => {
  if (!customComponentRegistry.size) {
    return entry;
  }

  const locales = { ...entry.locales };
  let modified = false;

  Object.entries(entry.locales).forEach(([locale, localizedEntry]) => {
    const { content, path } = localizedEntry;
    /** @type {FlattenedEntryContent} */
    const changed = {};

    Object.entries(content ?? {}).forEach(([keyPath, value]) => {
      if (typeof value !== 'string' || !value) {
        return;
      }

      const field = getField(getDraftFieldArgs(draft, { keyPath, valueMap: content }));

      if (!field || !RICH_TEXT_FIELD_TYPES.includes(field.widget ?? 'string')) {
        return;
      }

      const newValue = rewriteComponents(value, {
        fieldConfig: /** @type {MarkdownField | RichTextField} */ (field),
        keyPath,
        draft,
        /**
         * Report the instance left as it is.
         * @param {{ id: string }} def Component definition.
         */
        onSkip: (def) => {
          onSkip(path, stripCustomComponentPrefix(def.id));
        },
        /**
         * Report the text dropped from an instance.
         * @param {{ id: string }} def Component definition.
         * @param {string[]} words Words that are gone.
         */
        onDrop: (def, words) => {
          onDrop(path, stripCustomComponentPrefix(def.id), words);
        },
      });

      if (newValue !== value) {
        changed[keyPath] = newValue;
      }
    });

    if (Object.keys(changed).length) {
      locales[locale] = { ...localizedEntry, content: { ...content, ...changed } };
      modified = true;
    }
  });

  return modified ? { ...entry, locales } : entry;
};
