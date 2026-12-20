<!--
  @component
  Dialog to write or change a TeX equation of a rich text editor, with a live preview.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Dialog, Radio, RadioGroup, TextArea } from '@sveltia/ui';
  import { tick } from 'svelte';

  import MathStyles from '$lib/components/contents/details/fields/rich-text/math-styles.svelte';
  import {
    formatEquation,
    mathChunk,
    parseEquation,
    renderEquation,
  } from '$lib/services/contents/fields/rich-text/math';

  /**
   * @import { TextEditorMathRequest } from '@sveltia/ui';
   */

  let open = $state(false);
  /** Number of times the dialog has been opened. */
  let openCount = $state(0);
  /** @type {HTMLTextAreaElement | undefined} */
  let texBox = $state();
  let tex = $state('');
  let displayMode = $state(false);
  let isNew = $state(true);
  /** Equation as it was when the dialog was opened. */
  let original = '';
  /** Whether the equation was a block one written on a single line, like `$$x$$`. */
  let oneLine = $state(false);
  /** @type {((source: string | undefined) => void) | undefined} */
  let resolve;

  const source = $derived(formatEquation({ tex, displayMode, oneLine }));
  const preview = $derived(
    tex.trim() && mathChunk.loaded.current
      ? renderEquation(mathChunk.get(), tex, displayMode)
      : undefined,
  );

  /**
   * Open the dialog to write a new equation, or change the given one.
   * @param {TextEditorMathRequest} request Request from the editor.
   * @returns {Promise<string | undefined>} New source, or `undefined` to leave things as they are.
   */
  export const edit = ({ source: currentSource, selectedText }) => {
    isNew = !currentSource;
    ({ tex, displayMode } = isNew
      ? { tex: selectedText.trim(), displayMode: false }
      : parseEquation(currentSource));
    original = JSON.stringify([tex, displayMode]);
    oneLine = displayMode && !currentSource.includes('\n');
    open = true;
    openCount += 1;

    return new Promise((done) => {
      resolve = done;
    });
  };
</script>

<Dialog
  size="medium"
  title={isNew ? _('insert_equation') : _('edit_equation')}
  bind:open
  okLabel={isNew ? _('insert') : _('update')}
  okDisabled={!source}
  restoreFocus={false}
  onOpen={async () => {
    // The dialog only focuses a single-line field on its own. This has to happen before the modal
    // takes the focus for itself, one tick after opening
    await tick();
    texBox?.focus();
  }}
  onClose={(/** @type {CustomEvent} */ event) => {
    // Leave an equation that hasn’t been changed as it was written
    const unchanged = !isNew && JSON.stringify([tex, displayMode]) === original;

    resolve?.(event.detail.returnValue === 'ok' && !unchanged ? source : undefined);
    resolve = undefined;
  }}
>
  <div role="none" class="equation">
    <TextArea
      bind:element={texBox}
      bind:value={tex}
      flex
      autoResize
      dir="ltr"
      spellcheck="false"
      aria-label={_('equation_tex')}
      placeholder="e = mc^2"
      invalid={!!tex.trim() && !source}
    />
    <RadioGroup aria-label={_('equation_display')}>
      <Radio
        label={_('equation_inline')}
        checked={!displayMode}
        onSelect={() => {
          displayMode = false;
        }}
      />
      <Radio
        label={_('equation_block')}
        checked={displayMode}
        onSelect={() => {
          displayMode = true;
        }}
      />
    </RadioGroup>
    {#if tex.trim() && !source}
      <p role="alert">{_('equation_invalid')}</p>
    {/if}
    <div role="group" class="preview" aria-label={_('preview')}>
      {#if preview}
        <!-- eslint-disable-next-line svelte/no-at-html-tags -- Temml escapes the TeX -->
        {@html preview}
      {/if}
    </div>
    <MathStyles trigger={openCount} />
  </div>
</Dialog>

<style>
  .equation {
    display: flex;
    flex-direction: column;
    gap: 16px;

    :global(textarea) {
      font-family: var(--sui-font-family-monospace);
    }
  }

  p {
    margin: 0;
    color: var(--sui-color-error-text);
  }

  .preview {
    overflow: auto;
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    padding: 16px;
    min-height: 80px;
    text-align: center;
  }
</style>
