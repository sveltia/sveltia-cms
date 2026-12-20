<!--
  @component
  A change to a field proposed by the AI Assistant, to be reviewed: the value before and after it,
  and the buttons to apply, discard or undo it.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import { getEditState } from '$lib/services/contents/editor/assistant/edits';
  import { showFileNames } from '$lib/services/contents/editor/assistant/files';
  import { getLocaleLabel } from '$lib/services/contents/i18n';
  import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';
  import { getFieldLabel } from '$lib/services/contents/i18n/options';

  /**
   * @import { AssistantEdit } from '$lib/services/contents/editor/assistant/edits';
   * @import { AssistantChat } from '$lib/services/contents/editor/assistant/session.svelte';
   * @import { EntryDraft } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {AssistantEdit} edit Change.
   * @property {AssistantChat} chat Chat it was proposed in.
   * @property {EntryDraft} draft Entry draft.
   */

  /** @type {Props} */
  let { edit, chat, draft } = $props();

  const id = $props.id();

  const { locale, keyPath } = $derived(edit);
  const { status, field, current, value, problem, changed, canApply, canUndo } = $derived(
    getEditState(draft, edit),
  );
  const label = $derived(field ? getFieldLabel({ config: field, locale }) : keyPath);
  const localeLabel = $derived(locale === DEFAULT_LOCALE_KEY ? undefined : getLocaleLabel(locale));
  // Once the change is applied, the field holds the new value, so the one it has replaced is shown
  const before = $derived(status === 'proposed' ? current : edit.base);
  const after = $derived(status === 'applied' ? edit.applied : (value ?? edit.value));

  /**
   * Get the text to show for a value.
   * @param {any} val Value.
   * @returns {string} Text. Empty if there’s no value.
   */
  const getText = (val) => {
    if (val === undefined || val === null) {
      return '';
    }

    const text =
      Array.isArray(val) && val.every((item) => typeof item !== 'object')
        ? val.join('\n')
        : typeof val === 'object'
          ? JSON.stringify(val, null, 2)
          : String(val);

    return showFileNames(text, draft);
  };
</script>

{#snippet valueBlock(/** @type {string} */ key, /** @type {any} */ val)}
  {const text = $derived(getText(val))}
  <div role="none" class="value {key}">
    <span class="caption">{_(`entry_sidebar.assistant.edits.${key}`)}</span>
    {#if text}
      <div role="none" class="text selectable-text">{text}</div>
    {:else}
      <div role="none" class="text empty">{_('entry_sidebar.assistant.edits.empty')}</div>
    {/if}
  </div>
{/snippet}

<div role="group" class="edit" aria-labelledby="{id}-label">
  <div role="none" class="header">
    <span id="{id}-label" class="label">{label}</span>
    {#if localeLabel}
      <span class="locale">{localeLabel}</span>
    {/if}
  </div>
  {#if label !== keyPath && keyPath.includes('.')}
    <div role="none" class="path">{keyPath}</div>
  {/if}
  {#if status !== 'discarded'}
    {@render valueBlock('before', before)}
    {@render valueBlock('after', after)}
  {/if}
  {#if status === 'proposed' && problem}
    <div role="none" class="note">{_(`entry_sidebar.assistant.edits.problems.${problem}`)}</div>
  {:else if changed && (canApply || canUndo)}
    <div role="none" class="note">{_('entry_sidebar.assistant.edits.changed')}</div>
  {/if}
  <div role="none" class="footer">
    {#if status === 'proposed'}
      {#if canApply}
        <Button
          variant="primary"
          size="small"
          label={_(`entry_sidebar.assistant.edits.${changed ? 'apply_anyway' : 'apply'}`)}
          aria-describedby="{id}-label"
          onclick={() => chat.applyEdits(draft, [edit])}
        />
      {/if}
      <Button
        variant="secondary"
        size="small"
        label={_('discard')}
        aria-describedby="{id}-label"
        onclick={() => chat.discardEdit(edit)}
      />
    {:else}
      <span role="status" class="status">
        {#if status === 'applied'}
          <Icon name="check" />
        {/if}
        {_(`entry_sidebar.assistant.edits.${status}`)}
      </span>
      {#if canUndo}
        <Button
          variant="secondary"
          size="small"
          label={_(`entry_sidebar.assistant.edits.${changed ? 'undo_anyway' : 'undo'}`)}
          aria-describedby="{id}-label"
          onclick={() => chat.undoEdit(draft, edit)}
        />
      {/if}
    {/if}
  </div>
</div>

<style>
  .edit {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    padding: 12px;
  }

  .header {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .label {
    flex: auto;
    font-weight: var(--sui-font-weight-bold);
  }

  .locale,
  .path,
  .caption,
  .note,
  .status {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .path {
    margin-block-start: -4px;
    font-family: var(--sui-font-family-monospace);
  }

  .value {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .text {
    overflow: auto;
    border-inline-start: 3px solid var(--sui-color-border-secondary);
    padding-inline-start: 8px;
    max-height: 240px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .before .text {
    color: var(--sui-color-text-secondary);
  }

  .after .text {
    border-color: var(--sui-color-accent-border);
  }

  .text.empty {
    color: var(--sui-color-text-tertiary);
  }

  .footer {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .status {
    flex: auto;
    display: flex;
    align-items: center;
    gap: 4px;
  }
</style>
