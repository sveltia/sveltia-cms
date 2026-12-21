<!--
  @component
  Load Temml and add its styles where the component is placed, as a preview can be in a frame of its
  own.
-->
<script>
  import { mathChunk } from '$lib/services/contents/fields/rich-text/math';

  /**
   * @typedef {object} Props
   * @property {unknown} trigger Load again when this changes, if Temml couldn’t be loaded before.
   */

  /** @type {Props} */
  let { trigger } = $props();

  $effect(() => {
    void trigger;

    mathChunk.load().catch((error) => {
      // eslint-disable-next-line no-console
      console.error(error);
    });
  });
</script>

{#if mathChunk.loaded.current}
  <svelte:element this={'style'}>{mathChunk.get().styles}</svelte:element>
{/if}
