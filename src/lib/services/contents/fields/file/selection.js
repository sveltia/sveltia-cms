import { fillAltText, getAltTextField } from '$lib/services/contents/fields/file/alt';
import { addImageProperties, fillImageProperties } from '$lib/services/contents/fields/image/fill';
import { getImageInfo } from '$lib/services/contents/fields/image/info';
import { getImageProperty } from '$lib/services/contents/fields/image/properties';

/**
 * @import { SelectedResource } from '$lib/types/private';
 * @import { ProcessResourceResult } from '$lib/services/contents/fields/file/process';
 * @import { resolveSelectionResult } from '$lib/services/contents/fields/file/resources';
 * @import { ImageInfo } from '$lib/services/contents/fields/image/info';
 * @import { ImageTarget } from '$lib/services/contents/fields/image/target';
 * @import { ListItemMarker } from '$lib/services/contents/fields/list/marker';
 */

/**
 * Files selected for a File or Image field, ready to be written to the draft.
 * @typedef {object} PreparedSelection
 * @property {ImageTarget} target Where the value of the field is held.
 * @property {ReturnType<typeof resolveSelectionResult>} result What the field takes.
 * @property {ImageInfo} [imageInfo] What the other properties of the image are filled in with, if
 * they’re saved along with it. Left out if none of the files can be used, which keeps the previous
 * image.
 */

/**
 * Prepare the files selected for a File or Image field, once they have been processed: with the
 * `fields` option of the Image field, the image is loaded for its properties, which can take a
 * moment. Nothing is written to the draft yet.
 * @param {object} args Arguments.
 * @param {ImageTarget} args.target Where the value of the field was held before the files were
 * processed.
 * @param {ListItemMarker['locate']} args.locate Function to get the current key path of the field,
 * which changes when the list it’s in is edited in the meantime.
 * @param {SelectedResource[]} args.selectedResources Resources the user has selected.
 * @param {ProcessResourceResult[]} args.resources Results of processing them, in the same order.
 * @param {PreparedSelection['result']} args.result What the field takes from them.
 * @param {unknown} args.previousValue Value before the selection.
 * @returns {Promise<PreparedSelection | undefined>} Selection, to be written with
 * {@link applySelection}. `undefined` if the list item the field was in has been removed.
 */
export const prepareSelection = async ({
  target: originalTarget,
  locate,
  selectedResources,
  resources,
  result,
  previousValue,
}) => {
  const { value, values, credit } = result;

  /**
   * Get where the value of the field is held now.
   * @returns {ImageTarget | undefined} Target, if the field is still there.
   */
  const getTarget = () => {
    const keyPath = locate();

    return keyPath === undefined ? undefined : { ...originalTarget, keyPath };
  };

  const target = getTarget();

  if (!target || getImageProperty(target.fieldConfig) !== 'src' || !values.length) {
    return target && { target, result };
  }

  const imageInfo = await getImageInfo(target, {
    value,
    previousValue,
    // A single-value field takes the last file that can be used
    originalFile: selectedResources[resources.findLastIndex((r) => !!r.value)].file,
    credit,
  });

  // Loading the image can take a while as well
  const newTarget = getTarget();

  return newTarget && { target: newTarget, result, imageInfo };
};

/**
 * Write the selected files to the draft, along with what goes to the fields next to it: the other
 * properties of the image, or the alternative text an existing asset may come with, which goes to
 * an empty Alt field.
 * @param {PreparedSelection} selection Selection.
 * @param {() => void} writeValue Function writing the value of the field itself.
 * @returns {string} Photo credit still to be shown to the user, in HTML. Empty if there’s none, or
 * if it’s been saved as one of the properties.
 */
export const applySelection = ({ target, result, imageInfo }, writeValue) => {
  const { alt, credit } = result;

  if (imageInfo) {
    // The properties have to be there first, as an optional field without an image holds `null`
    addImageProperties(target);
    writeValue();

    return fillImageProperties(target, imageInfo) ? '' : credit;
  }

  writeValue();

  const altField = alt ? getAltTextField(target) : undefined;

  if (alt && altField) {
    fillAltText({ draft: target.draft, locale: target.locale, target: altField, alt });
  }

  return credit;
};
