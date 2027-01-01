<!--
  @component
  The changes to one file of the entry under review, or to an entry of another collection published
  along with it, with a comment on each changed field. Shown in the Review dialog.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import ReviewCommentField from '$lib/components/workflow/reviews/review-comment-field.svelte';
  import { getFieldName, getLocalePath, getWholePath } from '$lib/services/workflow/reviews/view';

  /**
   * @import { Component } from 'svelte';
   * @import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
   * @import { ReviewFile } from '$lib/services/workflow/reviews/files';
   */

  /**
   * @typedef {object} Props
   * @property {ReviewFile} file File.
   * @property {ReviewDraft} review Review being written.
   * @property {Component<any>} RevisionDiff Component showing the changes, which is in a chunk.
   * @property {boolean} [showHeading] Whether to name the file, as there are others.
   */

  /** @type {Props} */
  let { file, review, RevisionDiff, showHeading = false } = $props();

  const id = $props.id();
  const { name, label, draft, from, to, deleted, entry, paths } = $derived(file);
</script>

<div
  role={showHeading ? 'group' : 'none'}
  class="file"
  aria-labelledby={showHeading ? `${id}-heading` : undefined}
>
  {#if showHeading}
    <h2 id="{id}-heading"><bdi>{label}</bdi></h2>
  {/if}
  {#if paths}
    <!-- The title is up to whoever pushed the changes, so the files are named as well -->
    <ul>
      {#each paths as path (path)}
        <li><bdi>{path}</bdi></li>
      {/each}
    </ul>
  {/if}
  {#if deleted}
    <p class="message">{_('workflow.review.deleted_file')}</p>
  {/if}
  <RevisionDiff
    {draft}
    {from}
    {to}
    newMessage={name && !paths ? _('workflow.review.new_file') : _('workflow.review.new_entry')}
  >
    {#snippet fieldActions(/** @type {{ locale: string, keyPath: string, label: string }} */ field)}
      {const fieldLabel = $derived(name ? `${label} › ${field.label}` : field.label)}
      {const fieldName = $derived(
        getFieldName(fieldLabel, field.locale, Object.keys(entry.locales)),
      )}
      {const commentLabel = $derived(
        _('workflow.review.comment_on_field', { values: { label: fieldName } }),
      )}
      <ReviewCommentField
        draft={review}
        target={{
          path: getLocalePath(entry, field.locale, getWholePath(entry, draft.defaultLocale)),
          locale: field.locale,
          field: field.keyPath,
          file: name,
          label: fieldLabel,
        }}
        buttonLabel={_('workflow.review.comment')}
        buttonName={commentLabel}
        textLabel={commentLabel}
      />
    {/snippet}
  </RevisionDiff>
</div>

<style>
  h2 {
    margin: 32px 0 12px;
    font-size: var(--sui-font-size-xl);
    overflow-wrap: anywhere;
  }

  .file:first-child h2 {
    margin-top: 0;
  }

  ul {
    margin: 0 0 12px;
    padding: 0;
    list-style: none;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
    overflow-wrap: anywhere;
  }

  .message {
    color: var(--sui-color-text-secondary);
  }
</style>
