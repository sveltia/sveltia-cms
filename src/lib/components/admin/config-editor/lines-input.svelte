<!--
  @component
  A multi-line input for a list of strings, one per line. The list is updated as the user types,
  without blank lines, while the text typed, blank lines included, is kept until the input loses
  focus, so a line just started isn’t taken away.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { TextArea } from '@sveltia/ui';

  import { fromLinesValue, toLinesValue } from '$lib/services/config/editor/option-values';

  /**
   * @typedef {object} Props
   * @property {string} labelId ID of the element labeling the input.
   * @property {unknown} value Value of the option, a list of strings, or `undefined`.
   * @property {(value: string[] | undefined) => void} onChange Function called with the list as
   * it’s typed, or `undefined` once it’s emptied.
   */

  /** @type {Props} */
  let { labelId, value, onChange } = $props();

  /** @type {string | undefined} */
  let typed = $state();
</script>

<TextArea
  flex
  aria-labelledby={labelId}
  spellcheck="false"
  placeholder={_('config_editor.one_per_line')}
  value={typed ?? toLinesValue(value)}
  oninput={(/** @type {Event} */ event) => {
    typed = /** @type {HTMLTextAreaElement} */ (event.target).value;
    onChange(fromLinesValue(typed));
  }}
  onchange={() => {
    // Show the list as it’s saved, without blank lines
    typed = undefined;
  }}
/>
