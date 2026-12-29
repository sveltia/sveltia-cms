/**
 * Keep the options of a collection that go by the name of a field without being given it working
 * when the field is renamed.
 */

import { isObject } from '@sveltia/utils/object';

import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import { DEFAULT_IDENTIFIER_FIELD } from '$lib/services/contents/collection/identifier';

/**
 * @import { HolderFields } from '$lib/services/config/editor/migration/reference-scopes';
 * @import { ConfigReferenceChange } from '$lib/types/private';
 */

/**
 * Name the renamed field in the options of an entry collection that are left out, or don’t name a
 * field, and stand for a field with a certain name: `title` for `identifier_field`, and `order` for
 * `reorder`. An index file isn’t concerned.
 * @param {Record<string, any>} collection Edited collection, modified in place.
 * @param {HolderFields} fields Fields of the collection.
 * @returns {ConfigReferenceChange[]} What has changed.
 */
export const nameImplicitFields = (collection, { from, to }) => {
  const label = `collections.${collection.name}`;
  /** @type {ConfigReferenceChange[]} */
  const references = [];

  /**
   * Get the new name of a field, unless another one has taken over the name.
   * @param {string} name Name.
   * @returns {string | undefined} New name, or `undefined` if the option can stay as it is.
   */
  const getNewName = (name) => {
    const field = from.find((node) => node.name === name);

    return field && !to.some((node) => node.name === name)
      ? to.find(({ origin }) => origin === field.origin)?.name
      : undefined;
  };

  if (collection.identifier_field === undefined) {
    const newName = getNewName(DEFAULT_IDENTIFIER_FIELD);

    if (newName) {
      collection.identifier_field = newName;
      references.push({
        option: `${label}.identifier_field`,
        from: DEFAULT_IDENTIFIER_FIELD,
        to: newName,
      });
    }
  }

  const { reorder } = collection;
  const orderKey = getOrderFieldKey(collection);

  if (orderKey && !(isObject(reorder) && /** @type {any} */ (reorder).key)) {
    const newName = getNewName(orderKey);

    if (newName) {
      collection.reorder = { ...(isObject(reorder) ? reorder : {}), key: newName };
      references.push({ option: `${label}.reorder.key`, from: orderKey, to: newName });
    }
  }

  return references;
};
