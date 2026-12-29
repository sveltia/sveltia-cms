import { isDraftFieldHidden } from '$lib/services/contents/draft/conditions';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import { MEDIA_FIELD_TYPES, RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import {
  findComponentTextField,
  findNestedTextField,
  setTextFieldValue,
} from '$lib/services/contents/fields/file/adjacent';
import { getFlatSubFields } from '$lib/services/contents/fields/list/subfields';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import { isMultiple } from '$lib/services/integrations/media-libraries/multiple';
import { removeStockCredits } from '$lib/services/integrations/media-libraries/stock/credit';

/**
 * @import { DraftValueStoreKey, EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * MarkdownField,
 * MediaField,
 * RichTextField,
 * RichTextValueFormat,
 * StringField,
 * TextField,
 * } from '$lib/types/public';
 */

/**
 * @typedef {object} CreditTargetField
 * @property {FieldKeyPath} keyPath Key path of the field, which is its name.
 * @property {MarkdownField | RichTextField} fieldConfig Field configuration.
 * @property {RichTextValueFormat} format Format of the field value.
 */

/**
 * Find the field a photo credit can be inserted into: the first top-level Markdown or RichText
 * field that takes multiple paragraphs and can be edited in the given locale. A field nested in a
 * List or Object field is left out, as there’s no telling which item the credit would belong to,
 * and so is one hidden by its `condition` option, whose value isn’t saved.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @returns {CreditTargetField | undefined} Field, if any.
 */
export const getCreditTargetField = ({ draft, locale }) => {
  if (!draft) {
    return undefined;
  }

  const valueMap = draft.currentValues[locale] ?? {};

  const fieldConfig = /** @type {MarkdownField | RichTextField | undefined} */ (
    draft.fields.find((field) => {
      const { name, widget = 'string' } = field;

      if (!RICH_TEXT_FIELD_TYPES.includes(widget)) {
        return false;
      }

      const { readonly, multiline } = /** @type {MarkdownField | RichTextField} */ (field);

      if (readonly === true || multiline === false) {
        return false;
      }

      const { isShown, isDuplicated } = getFieldLocaleAccess({
        draft,
        fieldConfig: field,
        keyPath: name,
        locale,
        valueMap,
      });

      return (
        isShown &&
        !isDuplicated &&
        !isDraftFieldHidden({ draft, locale, keyPath: name, reactive: true })
      );
    })
  );

  if (!fieldConfig) {
    return undefined;
  }

  return { keyPath: fieldConfig.name, fieldConfig, format: getValueFormat(fieldConfig) };
};

/**
 * Split photo credits into lines, trimmed, leaving out empty ones.
 * @param {string} credit Photo credits in HTML, one per line.
 * @returns {string[]} Credits.
 */
const splitCredits = (credit) =>
  credit
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/**
 * Escape the characters that have a meaning in Markdown inline text. `!` is escaped too, as it
 * would make a link right after it an image.
 * @param {string} text Plain text.
 * @returns {string} Escaped text.
 */
const escapeMarkdown = (text) => text.replace(/[\\`*_[\]<>!]/g, '\\$&');

/**
 * Convert a single photo credit from HTML to Markdown. A credit is sanitized to contain only text
 * and links, so the links become Markdown links and everything else becomes text.
 * @param {string} html Photo credit HTML, e.g. `Photo by <a href="…">Name</a> on <a…>Unsplash</a>`.
 * @returns {string} Markdown.
 */
const convertCreditLine = (html) => {
  const { body } = new DOMParser().parseFromString(html, 'text/html');

  // The text content of an element or a text node is never `null`, only that of a document
  return [...body.childNodes]
    .map((node) => {
      const text = escapeMarkdown(/** @type {string} */ (node.textContent));

      if (node instanceof HTMLAnchorElement) {
        // These would end the link early or make it read otherwise. `encodeURIComponent()` can’t be
        // used, as it leaves the parentheses alone and encodes the rest of the URL as well
        const href = (node.getAttribute('href') ?? '').replace(
          /[ ()<>]/g,
          (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
        );

        return `[${text}](${href})`;
      }

      return text;
    })
    .join('')
    .trim();
};

/**
 * Convert photo credits from HTML to Markdown.
 * @param {string} credit Photo credits in HTML, one per line.
 * @returns {string} Markdown, one paragraph per credit.
 */
export const convertCreditToMarkdown = (credit) =>
  splitCredits(credit).map(convertCreditLine).filter(Boolean).join('\n\n');

/**
 * Format photo credits for a field value in the given format.
 * @param {string} credit Photo credits in HTML, one per line.
 * @param {RichTextValueFormat} format Field value format.
 * @returns {string} Formatted credits.
 */
export const formatCredit = (credit, format) =>
  format === 'html'
    ? splitCredits(credit)
        .map((line) => `<p>${line}</p>`)
        .join('\n')
    : convertCreditToMarkdown(credit);

/**
 * Append photo credits to the end of the given field’s value, as a new paragraph.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {CreditTargetField} args.target Field to insert the credits into.
 * @param {string} args.credit Photo credits in HTML, one per line.
 */
export const insertCredit = ({ draft, locale, target, credit }) => {
  const { keyPath, fieldConfig, format } = target;
  const formatted = formatCredit(credit, format);

  if (!formatted) {
    return;
  }

  const currentValue = draft.currentValues[locale]?.[keyPath];
  const existing = typeof currentValue === 'string' ? currentValue.trimEnd() : '';

  updateFieldValue({
    draft,
    valueStoreKey: 'currentValues',
    locale,
    keyPath,
    i18n: fieldConfig.i18n,
    value: existing ? `${existing}\n\n${formatted}` : formatted,
  });
};

/**
 * Check whether the photo credits already in a field next to the given file field can be replaced,
 * because they can only belong to the photo the file field held before. That’s the case when the
 * file field takes a single file and is the only File, Image or Video field there. Otherwise the
 * credits are kept, as they may belong to the photos still in the field, or in another file field.
 * @param {Field[]} fields Fields the file field belongs to, along with the field taking credits.
 * @param {string} fileFieldName Name of the file field.
 * @returns {boolean} Result.
 */
const canReplaceCredits = (fields, fileFieldName) => {
  const fileFields = /** @type {MediaField[]} */ (
    fields.filter(({ widget }) => MEDIA_FIELD_TYPES.includes(widget ?? ''))
  );

  const fileField = fileFields.find(({ name }) => name === fileFieldName);

  return fileFields.length === 1 && !!fileField && !isMultiple(fileField);
};

/**
 * @typedef {object} CreditAdjacentField
 * @property {DraftValueStoreKey} valueStoreKey Value store key of the field.
 * @property {FieldKeyPath} keyPath Key path of the field.
 * @property {StringField | TextField} [fieldConfig] Field configuration, for a field outside a
 * rich text editor component.
 * @property {boolean} replace Whether the credits already in the field are replaced. See
 * {@link canReplaceCredits}.
 */

/**
 * Get the fields of the Object field or the List item at the given key path, taking the variable
 * type of an Object field into account. The type of a List item is resolved by {@link getField}.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FieldKeyPath} args.keyPath Key path of the Object field or the List item.
 * @param {Record<string, any>} args.valueMap Values in the locale being edited.
 * @returns {Field[]} Fields.
 */
const getSubFields = ({ draft, keyPath, valueMap }) => {
  const parent = getField(getDraftFieldArgs(draft, { keyPath, valueMap }));

  return (parent && getFlatSubFields(parent, valueMap, keyPath)) ?? [];
};

/**
 * Names of the fields next to a File or Image field in an Object field or a List item that can take
 * its photo credits, in order of preference.
 */
const SIBLING_FIELD_NAMES = ['credit', 'caption'];

/**
 * Find the field next to a File or Image field that its photo credits can be inserted into. That’s
 * the Caption field of the rich text editor component the file field belongs to, e.g.
 * `body:c12:caption` for `body:c12:src`, which needs no draft to look up. The built-in image
 * components have one, and so can a custom component: a String or Text field named `caption` next
 * to the file field, which can be edited. A file field nested in another field of the component
 * has none. Otherwise, it’s a String or Text field named `credit`, or else `caption`, in the same
 * Object field or List item, which can be edited in the given locale. A top-level field is left
 * out, as an entry can have several images with the body field taking the credits, and so is a List
 * item holding the file itself.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {DraftValueStoreKey} args.valueStoreKey Value store key of the file field.
 * @param {string} [args.componentName] Name of the component the field belongs to, if any.
 * @param {FieldKeyPath} args.keyPath Key path of the file field.
 * @returns {CreditAdjacentField | undefined} Field, if any.
 */
export const getCreditAdjacentField = ({
  draft,
  locale,
  valueStoreKey,
  componentName,
  keyPath,
}) => {
  const componentField = findComponentTextField({
    valueStoreKey,
    componentName,
    keyPath,
    name: 'caption',
  });

  if (componentField) {
    return {
      valueStoreKey,
      keyPath: componentField.keyPath,
      replace: canReplaceCredits(componentField.fields, componentField.fileFieldName),
    };
  }

  const nestedField = findNestedTextField({
    draft,
    locale,
    valueStoreKey,
    keyPath,
    names: SIBLING_FIELD_NAMES,
  });

  if (!draft || !nestedField) {
    return undefined;
  }

  const { parentKeyPath, fileFieldName } = nestedField;
  const valueMap = draft.currentValues[locale] ?? {};

  return {
    valueStoreKey,
    keyPath: nestedField.keyPath,
    fieldConfig: nestedField.fieldConfig,
    replace: canReplaceCredits(
      getSubFields({ draft, keyPath: parentKeyPath, valueMap }),
      fileFieldName,
    ),
  };
};

/**
 * Add photo credits to the given text, joined with a space, as a caption or credit is usually
 * written on a single line, e.g. by the built-in image components, and after any text already
 * there. A credit already in the text is removed when it’s replaced, as it belongs to the image the
 * file field held before.
 * @param {any} currentValue Current value of the field taking the credits.
 * @param {string} credit Photo credits in HTML, one per line.
 * @param {object} options Options.
 * @param {boolean} options.replace Whether to remove the credits already in the text.
 * @returns {string | undefined} New value, or `undefined` if there are no credits to add.
 */
const appendCreditText = (currentValue, credit, { replace }) => {
  const formatted = splitCredits(credit).join(' ');

  if (!formatted) {
    return undefined;
  }

  const text = typeof currentValue === 'string' ? currentValue : '';
  const existing = replace ? removeStockCredits(text) : text.trim();

  return existing ? `${existing} ${formatted}` : formatted;
};

/**
 * Add photo credits to the field found with {@link getCreditAdjacentField}. See
 * {@link appendCreditText} for how they’re added.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {CreditAdjacentField} args.target Field to insert the credits into.
 * @param {string} args.credit Photo credits in HTML, one per line.
 */
export const insertCreditAdjacent = ({ draft, locale, target, credit }) => {
  const { valueStoreKey, keyPath, fieldConfig, replace } = target;
  const value = appendCreditText(draft[valueStoreKey][locale]?.[keyPath], credit, { replace });

  if (value !== undefined) {
    setTextFieldValue({ draft, locale, valueStoreKey, keyPath, fieldConfig, value });
  }
};
