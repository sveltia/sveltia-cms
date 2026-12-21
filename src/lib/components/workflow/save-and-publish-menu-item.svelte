<!--
  @component
  Menu item of the editor toolbar’s Save button to save the entry and publish it right away, with
  the `direct_publish` publish mode option.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { MenuItem } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {boolean} [blocked] Whether it’s disabled, because an entry that would be published
   * along with this one has to be reviewed.
   * @property {(options: { publish: boolean, skipCI: boolean }) => Promise<boolean>} save Function
   * that saves the draft.
   */

  /** @type {Props} */
  let { blocked = false, save } = $props();
</script>

<MenuItem
  label={_(blocked ? 'save_and_publish_needs_review' : 'save_and_publish')}
  disabled={blocked}
  onclick={() => {
    // A change published directly has to be deployed, whatever the `skip_ci` option says
    save({ publish: true, skipCI: false });
  }}
/>
