import BooleanEditor from '$lib/components/contents/details/fields/boolean/boolean-editor.svelte';
import BooleanPreview from '$lib/components/contents/details/fields/boolean/boolean-preview.svelte';
import CodeEditor from '$lib/components/contents/details/fields/code/code-editor.svelte';
import CodePreview from '$lib/components/contents/details/fields/code/code-preview.svelte';
import ColorEditor from '$lib/components/contents/details/fields/color/color-editor.svelte';
import ColorPreview from '$lib/components/contents/details/fields/color/color-preview.svelte';
import ComputeEditor from '$lib/components/contents/details/fields/compute/compute-editor.svelte';
import ComputePreview from '$lib/components/contents/details/fields/compute/compute-preview.svelte';
import CustomEditor from '$lib/components/contents/details/fields/custom/custom-editor.svelte';
import CustomPreview from '$lib/components/contents/details/fields/custom/custom-preview.svelte';
import DateTimeEditor from '$lib/components/contents/details/fields/date-time/date-time-editor.svelte';
import DateTimePreview from '$lib/components/contents/details/fields/date-time/date-time-preview.svelte';
import ZonedDateTimeEditor from '$lib/components/contents/details/fields/date-time/zoned-date-time-editor.svelte';
import ZonedDateTimePreview from '$lib/components/contents/details/fields/date-time/zoned-date-time-preview.svelte';
import FileEditor from '$lib/components/contents/details/fields/file/file-editor.svelte';
import FilePreview from '$lib/components/contents/details/fields/file/file-preview.svelte';
import FocalPointEditor from '$lib/components/contents/details/fields/image/focal-point-editor.svelte';
import ImageEditor from '$lib/components/contents/details/fields/image/image-editor.svelte';
import KeyValueEditor from '$lib/components/contents/details/fields/key-value/key-value-editor.svelte';
import KeyValuePreview from '$lib/components/contents/details/fields/key-value/key-value-preview.svelte';
import ListEditor from '$lib/components/contents/details/fields/list/list-editor.svelte';
import ListPreview from '$lib/components/contents/details/fields/list/list-preview.svelte';
import MapEditor from '$lib/components/contents/details/fields/map/map-editor.svelte';
import MapPreview from '$lib/components/contents/details/fields/map/map-preview.svelte';
import NumberEditor from '$lib/components/contents/details/fields/number/number-editor.svelte';
import NumberPreview from '$lib/components/contents/details/fields/number/number-preview.svelte';
import ObjectEditor from '$lib/components/contents/details/fields/object/object-editor.svelte';
import ObjectPreview from '$lib/components/contents/details/fields/object/object-preview.svelte';
import RelationEditor from '$lib/components/contents/details/fields/relation/relation-editor.svelte';
import RelationPreview from '$lib/components/contents/details/fields/relation/relation-preview.svelte';
import RichTextEditor from '$lib/components/contents/details/fields/rich-text/rich-text-editor.svelte';
import RichTextPreview from '$lib/components/contents/details/fields/rich-text/rich-text-preview.svelte';
import SelectEditor from '$lib/components/contents/details/fields/select/select-editor.svelte';
import SelectPreview from '$lib/components/contents/details/fields/select/select-preview.svelte';
import SeoPreview from '$lib/components/contents/details/fields/seo/seo-preview.svelte';
import StringEditor from '$lib/components/contents/details/fields/string/string-editor.svelte';
import StringPreview from '$lib/components/contents/details/fields/string/string-preview.svelte';
import TextEditor from '$lib/components/contents/details/fields/text/text-editor.svelte';
import TextPreview from '$lib/components/contents/details/fields/text/text-preview.svelte';
import UuidEditor from '$lib/components/contents/details/fields/uuid/uuid-editor.svelte';
import UuidPreview from '$lib/components/contents/details/fields/uuid/uuid-preview.svelte';
import { isExpandedDateTimeField } from '$lib/services/contents/fields/date-time/properties';
import {
  getImageProperty,
  isExpandedImageField,
} from '$lib/services/contents/fields/image/properties';
import { isExpandedSeoField } from '$lib/services/contents/fields/seo/properties';

/**
 * @import { Component } from 'svelte';
 * @import { Field } from '$lib/types/public';
 */

/**
 * @type {Record<string, Component>}
 */
export const editors = {
  boolean: BooleanEditor,
  code: CodeEditor,
  color: ColorEditor,
  compute: ComputeEditor,
  datetime: DateTimeEditor,
  file: FileEditor,
  image: FileEditor, // alias
  keyvalue: KeyValueEditor,
  list: ListEditor,
  map: MapEditor,
  markdown: RichTextEditor, // alias
  number: NumberEditor,
  object: ObjectEditor,
  relation: RelationEditor,
  richtext: RichTextEditor,
  select: SelectEditor,
  string: StringEditor,
  text: TextEditor,
  uuid: UuidEditor,
  video: FileEditor, // alias
};

/**
 * @type {Record<string, Component>}
 */
export const previews = {
  boolean: BooleanPreview,
  code: CodePreview,
  color: ColorPreview,
  compute: ComputePreview,
  datetime: DateTimePreview,
  file: FilePreview,
  image: FilePreview, // alias
  keyvalue: KeyValuePreview,
  list: ListPreview,
  map: MapPreview,
  markdown: RichTextPreview, // alias
  number: NumberPreview,
  object: ObjectPreview,
  relation: RelationPreview,
  richtext: RichTextPreview,
  select: SelectPreview,
  string: StringPreview,
  text: TextPreview,
  uuid: UuidPreview,
  video: FilePreview, // alias
};

/**
 * Get the editor of a built-in field type. An Image or DateTime field with the `fields` option is
 * an Object field internally, with editors of its own: for the image and the focal point, or for
 * the date and its time zone. An Image field taking multiple images uses the List field editor.
 * @param {Field} fieldConfig Field configuration.
 * @returns {Component<any>} Editor component.
 */
export const getEditor = (fieldConfig) => {
  const { widget: fieldType = 'string' } = fieldConfig;

  if (fieldType === 'object') {
    if (isExpandedImageField(fieldConfig)) {
      return ImageEditor;
    }

    if (getImageProperty(fieldConfig) === 'focus') {
      return FocalPointEditor;
    }

    if (isExpandedDateTimeField(fieldConfig)) {
      return ZonedDateTimeEditor;
    }
  }

  return editors[fieldType];
};

/**
 * Get the preview of a built-in field type. An SEO field is an Object field internally, but shows
 * what a search result would look like rather than its subfields, while a DateTime field with a
 * time zone shows the date in it.
 * @param {Field} fieldConfig Field configuration.
 * @returns {Component<any> | undefined} Preview component, or `undefined` if the field type has
 * none.
 */
export const getPreview = (fieldConfig) => {
  if (isExpandedSeoField(fieldConfig)) {
    return SeoPreview;
  }

  return isExpandedDateTimeField(fieldConfig)
    ? ZonedDateTimePreview
    : previews[fieldConfig.widget ?? 'string'];
};

// Export custom field components for use in field editor
export { CustomEditor, CustomPreview };
