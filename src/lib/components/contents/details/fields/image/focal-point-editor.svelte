<!--
  @component
  Implement the editor for the focal point of an image, saved along with it with the `fields` option
  of the Image field. The point is set by clicking on the image. Nothing is saved for the center.
  @see https://sveltiacms.app/docs/fields/image
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { untrack } from 'svelte';

  import FocalPointPicker from '$lib/components/assets/shared/focal-point-picker.svelte';
  import {
    CENTER_FOCAL_POINT,
    getStoredFocalPoint,
    parseFocalPoint,
  } from '$lib/services/assets/focal-point';
  import { getFocalPointImageURL } from '$lib/services/assets/focal-point-image';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { updateFieldValue } from '$lib/services/contents/draft/update';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import {
    getFieldEditorContext,
    isInEditorComponent,
  } from '$lib/services/contents/editor/field-context';
  import { getImageSrcKeyPath } from '$lib/services/contents/fields/image/properties';
  import { getImageFile } from '$lib/services/contents/fields/image/target';
  import { watchAsync } from '$lib/services/utils/state.svelte';

  /**
   * @import {
   * AssetFocalPoint,
   * EntryDraft,
   * FieldEditorProps,
   * ImagePropertyFieldProps,
   * } from '$lib/types/private';
   * @import { ObjectFieldWithSubFields } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {ObjectFieldWithSubFields & ImagePropertyFieldProps} fieldConfig Field configuration.
   */

  const entryDraft = getEntryDraftContext();
  const { valueStoreKey = 'currentValues', parentComponentNames = [] } = getFieldEditorContext();

  /** @type {FieldEditorProps & Props} */
  const { locale, keyPath, typedKeyPath, fieldId, fieldConfig, readonly = false } = $props();

  /** @type {string | undefined} */
  let imageURL = $state();

  const srcKeyPath = $derived(getImageSrcKeyPath(fieldConfig, keyPath));
  const valueMap = $derived(
    getFieldValueMapSnapshot(entryDraft.current, locale, keyPath, valueStoreKey),
  );
  const src = $derived(entryDraft.current?.[valueStoreKey][locale]?.[srcKeyPath]);
  const focus = $derived(
    parseFocalPoint({ x: valueMap[`${keyPath}.x`], y: valueMap[`${keyPath}.y`] }),
  );

  /**
   * Write the focal point to the draft.
   * @param {AssetFocalPoint | undefined} value New focal point.
   */
  const setFocus = (value) => {
    updateFieldValue({
      // The point can only be moved while the draft is being edited
      draft: /** @type {EntryDraft} */ (entryDraft.current),
      valueStoreKey,
      locale,
      keyPath,
      i18n: isInEditorComponent(valueStoreKey) ? undefined : fieldConfig.i18n,
      value: getStoredFocalPoint(value) ?? null,
    });
  };

  /**
   * Get the URL of the image to set the focal point on.
   * @returns {Promise<string | undefined>} URL, or `undefined` if there’s no image to show.
   */
  const getImageURL = async () => {
    const draft = entryDraft.current;

    if (!draft || !src) {
      return undefined;
    }

    // Only the source matters, not the rest of the draft, like the metadata edits
    const { asset, file, url } = untrack(() =>
      getImageFile(
        {
          draft,
          locale,
          valueStoreKey,
          keyPath: srcKeyPath,
          typedKeyPath: getImageSrcKeyPath(fieldConfig, typedKeyPath),
          componentName: parentComponentNames.at(-1),
        },
        src,
      ),
    );

    return asset || file ? getFocalPointImageURL({ asset, file, value: url }) : url;
  };

  watchAsync(getImageURL, (url) => {
    imageURL = url;
  });
</script>

{#if readonly}
  <p>{_('asset_metadata.focal_point_value', { values: focus ?? CENTER_FOCAL_POINT })}</p>
{:else if imageURL}
  <FocalPointPicker
    src={imageURL}
    bind:focus={() => focus, (value) => setFocus(value)}
    labelId="{fieldId}-label"
    onError={() => {
      // An image the browser can’t show, so the point can’t be set on it
      imageURL = undefined;
    }}
  />
{/if}
