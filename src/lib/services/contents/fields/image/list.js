import { countObjectListItems } from '$lib/services/contents/entry/key-paths';
import { getCredits, toFieldValue } from '$lib/services/contents/fields/file/resources';
import { applySelection } from '$lib/services/contents/fields/file/selection';
import { getImageInfo } from '$lib/services/contents/fields/image/info';

/**
 * @import { SelectedResource } from '$lib/types/private';
 * @import { ProcessResourceResult } from '$lib/services/contents/fields/file/process';
 * @import { ImageTarget } from '$lib/services/contents/fields/image/target';
 * @import { ListActions } from '$lib/services/contents/fields/list/actions.svelte';
 * @import { ListItemMarker } from '$lib/services/contents/fields/list/marker';
 */

/**
 * Add the selected images to an Image field with the `fields` option that takes multiple images, as
 * a new item each, with the properties filled in. The images are loaded for their properties before
 * anything is written to the draft, so they’re added all at once.
 * @param {object} args Arguments.
 * @param {ImageTarget} args.target Field. The key path is that of the list when the images were
 * selected, while the configuration is that of the image source.
 * @param {ListItemMarker['locate']} args.locate Function to get the current key path of the list,
 * which changes when it’s in another list that is edited in the meantime.
 * @param {SelectedResource[]} args.selectedResources Resources the user has selected.
 * @param {ProcessResourceResult[]} args.resources Results of processing them, in the same order.
 * @param {number} args.max Maximum number of images. Any beyond it are left out.
 * @param {() => boolean} args.isCurrent Function to check whether the draft is still being edited.
 * @param {ListActions['addNewItems']} args.addNewItems Function to add items to the list.
 * @returns {Promise<string | undefined>} Photo credits still to be shown to the user, in HTML, one
 * per line. Empty if there are none, or if they’ve been saved as a property. `undefined` if the
 * list or the draft is gone, so nothing has been added.
 */
export const addListImages = async ({
  target: listTarget,
  locate,
  selectedResources,
  resources,
  max,
  isCurrent,
  addNewItems,
}) => {
  const { draft, locale, valueStoreKey, fieldConfig } = listTarget;
  const { name: srcName } = /** @type {{ name: string }} */ (fieldConfig);

  /**
   * Get where the source of an image is held.
   * @param {string} keyPath Key path of the list.
   * @param {number} index Index of the image.
   * @returns {ImageTarget} Target.
   */
  const getTarget = (keyPath, index) => ({
    ...listTarget,
    keyPath: `${keyPath}.${index}.${srcName}`,
  });

  // The list may have been moved or removed while the files were processed
  const originalKeyPath = locate();

  if (originalKeyPath === undefined || !isCurrent()) {
    return undefined;
  }

  const images = await Promise.all(
    resources.flatMap((resource, i) => {
      if (!resource.value) {
        return [];
      }

      const value = toFieldValue(resource.value, valueStoreKey === 'extraValues');

      return [
        getImageInfo(getTarget(originalKeyPath, 0), {
          value,
          originalFile: selectedResources[i].file,
          credit: resource.credit,
        }).then((imageInfo) => ({ value, resource, imageInfo })),
      ];
    }),
  );

  // Loading the images can take a while as well
  const keyPath = locate();

  if (keyPath === undefined || !isCurrent()) {
    return undefined;
  }

  const valueMap = draft[valueStoreKey][locale];
  const index = countObjectListItems(valueMap, keyPath);
  const newImages = images.slice(0, Math.max(0, max - index));

  addNewItems({ locale, keyPath, index, count: newImages.length });

  const remaining = newImages.filter(({ value, resource: { credit = '' }, imageInfo }, i) => {
    const target = getTarget(keyPath, index + i);
    const result = { value, values: [value], credit, alt: undefined };

    return !!applySelection({ target, result: /** @type {any} */ (result), imageInfo }, () => {
      valueMap[target.keyPath] = value;
    });
  });

  return getCredits(remaining.map(({ resource }) => resource));
};
