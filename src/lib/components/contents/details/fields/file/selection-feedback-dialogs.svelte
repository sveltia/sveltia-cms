<!--
  @component
  Follow up on the files selected for a File or Image field, or for the images of a rich text
  editor: report the files that couldn’t be used, and show the credits of stock photos, which can be
  inserted into the entry or copied.
-->
<script>
  import RejectedFilesAlertDialog from '$lib/components/assets/shared/rejected-files-alert-dialog.svelte';
  import PhotoCreditDialog from '$lib/components/contents/details/fields/file/photo-credit-dialog.svelte';

  /**
   * @import { RejectedFileNames } from '$lib/services/contents/fields/file/resources';
   * @import { DraftValueStoreKey, InternalLocaleCode } from '$lib/types/private';
   * @import { FieldKeyPath } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {number} maxSize The maximum allowed file size in bytes.
   * @property {string} [accept] File types the files are checked against.
   * @property {InternalLocaleCode} locale Locale being edited.
   * @property {FieldKeyPath} keyPath Key path of the field.
   * @property {DraftValueStoreKey} valueStoreKey Value store key of the field.
   * @property {string} [componentName] Name of the rich text editor component the field belongs
   * to, if any.
   */

  /** @type {Props} */
  let {
    maxSize,
    accept = undefined,
    locale,
    keyPath,
    valueStoreKey,
    componentName = undefined,
  } = $props();

  /** @type {ReturnType<typeof RejectedFilesAlertDialog> | undefined} */
  let rejectedFilesAlert = $state();
  let showPhotoCreditDialog = $state(false);
  let photoCredit = $state('');

  /**
   * Show the credits of the stock photos, if any, and report the rejected files, if any.
   * @param {object} args Arguments.
   * @param {RejectedFileNames} args.rejected Names of the files that couldn’t be used.
   * @param {string} args.credit Photo credits in HTML, one per line. Empty if there is none.
   */
  export const report = ({ rejected, credit }) => {
    if (credit) {
      photoCredit = credit;
      showPhotoCreditDialog = true;
    }

    // Rendered along with this component, so it’s always there
    /** @type {ReturnType<typeof RejectedFilesAlertDialog>} */ (rejectedFilesAlert).report(
      rejected,
    );
  };
</script>

<RejectedFilesAlertDialog bind:this={rejectedFilesAlert} {maxSize} {accept} />

<PhotoCreditDialog
  bind:open={showPhotoCreditDialog}
  credit={photoCredit}
  {locale}
  {keyPath}
  {valueStoreKey}
  {componentName}
/>
