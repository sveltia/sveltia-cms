<!--
  @component
  Wrapper of the items of an Image field with the `fields` option that takes multiple images, which
  is a List field internally. It adds the same control as any other multiple-image field: an area to
  drop, browse or paste images, each of which becomes an item with its properties filled in.
-->
<script>
  import FileEditor from '$lib/components/contents/details/fields/file/file-editor.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { addListImages } from '$lib/services/contents/fields/image/list';
  import { getImageProperty } from '$lib/services/contents/fields/image/properties';

  /**
   * @import { Snippet } from 'svelte';
   * @import { FieldEditorProps } from '$lib/types/private';
   * @import {
   * ComplexListField,
   * ImageField,
   * ListFieldWithSubFields,
   * } from '$lib/types/public';
   * @import { ListActions } from '$lib/services/contents/fields/list/actions.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {ComplexListField} fieldConfig Field configuration, expanded from that of an Image
   * field, so it has subfields.
   * @property {Record<string, any>[]} images Images with their properties.
   * @property {ListActions['addNewItems']} addNewItems Function to add items to the list.
   * @property {boolean} collapsed Whether the list is collapsed.
   * @property {boolean} dragging Whether an image is being dragged to reorder the images.
   * @property {Snippet} children Items of the list.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Omit<FieldEditorProps, 'currentValue'> & Props} */
  const {
    locale,
    keyPath,
    typedKeyPath,
    fieldId,
    fieldLabel,
    fieldConfig,
    required,
    readonly,
    invalid,
    images,
    addNewItems,
    collapsed,
    dragging,
    children,
  } = $props();

  const { fields, max = Infinity } = $derived(/** @type {ListFieldWithSubFields} */ (fieldConfig));
  // The source is always there, as it’s added to the field if it’s missing
  const srcField = $derived(
    /** @type {ImageField} */ (fields.find((field) => getImageProperty(field) === 'src')),
  );
</script>

<FileEditor
  {locale}
  {keyPath}
  typedKeyPath="{typedKeyPath}.*.{srcField.name}"
  {fieldId}
  {fieldLabel}
  fieldConfig={{ ...srcField, multiple: true, max }}
  currentValue={images.map((image) => image[srcField.name])}
  {required}
  {readonly}
  {invalid}
  items={children}
  itemsCollapsed={collapsed}
  dropDisabled={dragging}
  onFilesAdd={(args) =>
    addListImages({
      ...args,
      max,
      // eslint-disable-next-line jsdoc/require-jsdoc
      isCurrent: () => entryDraft.current === args.target.draft,
      addNewItems,
    })}
/>
