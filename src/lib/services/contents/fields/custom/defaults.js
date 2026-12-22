import { sleep } from '@sveltia/utils/misc';

import { loadImmutable } from '$lib/services/api/immutable';
import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { getSubtreeEntries } from '$lib/services/contents/entry/subtree';
import { getFieldConfigMap } from '$lib/services/contents/fields/custom/field-config';
import { isPlainObject, isThenable, mapValuesDeep } from '$lib/services/utils/object';

/**
 * @import { GetDefaultValueMapFuncArgs } from '$lib/types/private';
 * @import { CustomField, CustomFieldDefault, FieldKeyPath } from '$lib/types/public';
 */

/**
 * How long to wait for Immutable.js before the content is loaded, in milliseconds.
 */
const IMMUTABLE_LOAD_TIMEOUT = 5000;

/**
 * Get the default value a custom field type has been registered with. A field type reusing the
 * control of another one by name takes the default value of that type, unless it has its own, as
 * the value is what the control was written for.
 * @param {string} name Field type name.
 * @param {Set<string>} [visited] Names of the field types already looked up, used to avoid an
 * infinite loop when custom field types reference each other.
 * @returns {CustomFieldDefault | undefined} Default value or function, or `undefined` if there is
 * none.
 */
const getRegisteredDefault = (name, visited = new Set()) => {
  const { control, default: defaultValue } = customFieldTypeRegistry.get(name) ?? {};

  if (defaultValue !== undefined || typeof control !== 'string' || visited.has(name)) {
    return defaultValue;
  }

  return getRegisteredDefault(control, visited.add(name));
};

/**
 * Check whether a field type has been registered with a default value.
 * @param {string} name Field type name.
 * @returns {boolean} Result.
 */
export const hasTypeDefault = (name) => getRegisteredDefault(name) !== undefined;

/**
 * Get the default value of a field from its custom field type.
 * @param {CustomField} fieldConfig Field configuration.
 * @returns {any} Default value, or `undefined` if there is none or it can’t be determined.
 */
const getFieldTypeDefault = (fieldConfig) => {
  const { widget: fieldType } = fieldConfig;
  const defaultValue = getRegisteredDefault(fieldType);

  if (typeof defaultValue !== 'function') {
    return defaultValue;
  }

  try {
    const value = defaultValue(getFieldConfigMap(fieldConfig));

    if (isThenable(value)) {
      // Avoid an unhandled rejection
      value.then(undefined, () => undefined);

      throw new TypeError('The `default` function of a custom field type must be synchronous');
    }

    return value;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Failed to get the default value of the "${fieldType}" field type`, error);

    return undefined;
  }
};

/**
 * Copy a default value, so that fields don’t share an object or array with each other, the CMS
 * configuration or the field type. An Immutable collection, which a function can take from the
 * field configuration it receives, is converted to a plain one.
 * @param {any} value Default value.
 * @returns {any} Copy.
 */
const copyValue = (value) =>
  mapValuesDeep(
    value,
    (item) => (typeof item?.toJS === 'function' ? item.toJS() : undefined),
    isPlainObject,
  );

/**
 * Get the default value map for a custom field. The `default` option of the field comes first, even
 * if it’s `null`, which leaves the field empty, then the default value of the field type.
 * @param {GetDefaultValueMapFuncArgs} args Arguments.
 * @returns {Record<FieldKeyPath, any>} Default value map.
 * @see https://decapcms.org/docs/custom-widgets/#default-value
 */
export const getDefaultValueMap = ({ fieldConfig: _fieldConfig, keyPath, dynamicValue }) => {
  const fieldConfig = /** @type {CustomField} */ (_fieldConfig);

  if (dynamicValue !== undefined) {
    return { [keyPath]: dynamicValue };
  }

  const value = copyValue(
    Object.hasOwn(fieldConfig, 'default') ? fieldConfig.default : getFieldTypeDefault(fieldConfig),
  );

  // Store an object or array the way it’s stored when the control changes the value
  return Array.isArray(value) || isPlainObject(value)
    ? getSubtreeEntries(keyPath, value)
    : { [keyPath]: value ?? '' };
};

/**
 * Wait for Immutable.js if a custom field type has a default value function, which receives the
 * field configuration as an Immutable Map. The default values are filled in synchronously when an
 * entry is opened, so the library has to be there by then. If it can’t be loaded, or the CDN
 * doesn’t respond in time, the content is loaded anyway, and the error is reported once the
 * function is needed.
 * @returns {Promise<void>}
 */
export const prepareCustomFieldDefaults = async () => {
  if ([...customFieldTypeRegistry.values()].some((type) => typeof type.default === 'function')) {
    try {
      await Promise.race([loadImmutable(), sleep(IMMUTABLE_LOAD_TIMEOUT)]);
    } catch {
      //
    }
  }
};
