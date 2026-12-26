import { getImmutable } from '$lib/services/api/immutable';
import { getMetaDataPath } from '$lib/services/api/preview-references';
import { isReactComponent } from '$lib/services/api/react';
import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { getFieldConfigMap } from '$lib/services/contents/fields/custom/field-config';
import { getPreviewData } from '$lib/services/contents/fields/custom/helpers';
import { getPublicLocale } from '$lib/services/contents/i18n/public-locale';

/**
 * @import { MapOf } from 'immutable';
 * @import { EntryDraft } from '$lib/types/private';
 * @import {
 * CustomField,
 * CustomFieldPreviewProps,
 * CustomFieldSummary,
 * Field,
 * FieldKeyPath,
 * } from '$lib/types/public';
 */

/**
 * Get the summary component of a custom field type, which draws a collapsed List field item when
 * the List field has a single subfield of the type.
 * @param {Field | undefined} fieldConfig Configuration of the single subfield.
 * @returns {CustomFieldSummary | undefined} React component, or `undefined` if the subfield isn’t
 * of a custom field type registered with a summary component.
 */
export const getCustomFieldSummary = (fieldConfig) => {
  const { widget } = fieldConfig ?? {};

  return widget ? customFieldTypeRegistry.get(widget)?.summary : undefined;
};

/**
 * Build props for a custom field preview React component.
 * @param {object} args Arguments.
 * @param {string} args.locale Current locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field, e.g. `authors.0.name`.
 * @param {CustomField} args.fieldConfig Field configuration.
 * @param {any} args.currentValue Current field value.
 * @param {EntryDraft | null | undefined} args.draft Draft entry state.
 * @param {any} args.preview Preview component.
 * @param {(value: any) => void} [args.onChange] Change handler. Left out for a summary component,
 * which is read-only.
 * @returns {CustomFieldPreviewProps | undefined} Props object or `undefined` if prerequisites are
 * not met.
 */
export const buildPreviewProps = ({
  locale,
  keyPath,
  fieldConfig,
  currentValue,
  draft,
  preview,
  onChange,
}) => {
  if (!isReactComponent(preview) || !draft) {
    return undefined;
  }

  const { entryMap, getFieldArgs, fieldsMetaData, getAsset } = getPreviewData({ draft, locale });

  /** @type {CustomFieldPreviewProps} */
  return {
    value: currentValue,
    field: getFieldConfigMap(fieldConfig),
    metadata: /** @type {MapOf<any>} */ (
      fieldsMetaData.getIn(getMetaDataPath({ getFieldArgs, keyPath })) ?? getImmutable().fromJS({})
    ),
    getAsset,
    entry: entryMap,
    fieldsMetaData,
    locale: getPublicLocale(locale),
    ...(onChange ? { onChange } : {}),
  };
};
