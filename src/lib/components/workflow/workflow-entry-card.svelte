<!--
  @component
  Render a draggable card for an unpublished entry on the Editorial Workflow page. Clicking the card
  opens the entry editor; dragging it to another column changes the entry’s status. The card also
  stands for an entry whose change has been published but hasn’t reached the site yet, in which case
  it only reports the build.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import PreviewLinkButton from '$lib/components/contents/details/preview-link-button.svelte';
  import EntryThumbnail from '$lib/components/contents/shared/entry-thumbnail.svelte';
  import CardLayout from '$lib/components/workflow/card-layout.svelte';
  import DeployStatusBadge from '$lib/components/workflow/deploy-status-badge.svelte';
  import ExternalReviewButton from '$lib/components/workflow/external-review-button.svelte';
  import ReviewBadge from '$lib/components/workflow/review-badge.svelte';
  import { getAdditions } from '$lib/services/app/additions';
  import { goto } from '$lib/services/app/navigation';
  import { isReadonly } from '$lib/services/config/readonly';
  import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
  import { getCollectionFile } from '$lib/services/contents/collection/files';
  import { getUnpublishedEntryEditorPath } from '$lib/services/contents/editor/route';
  import { deployments, productionSHA } from '$lib/services/deployments';
  import { checkPublishedVersion, getPublishAction } from '$lib/services/workflow';
  import { getUnpublishedEntryLabel } from '$lib/services/workflow/board';
  import { getCompanionNotes } from '$lib/services/workflow/board-page';
  import { getWorkflowStages } from '$lib/services/workflow/stages';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} entry Unpublished entry.
   * @property {boolean} [dragging] Whether this card is currently being dragged.
   * @property {boolean} [busy] Whether an action is in flight for this entry. The controls are
   * disabled meanwhile, so a second request can’t be sent against the same pull request.
   * @property {boolean} [deploying] Whether the entry’s pull request has been merged and the site
   * is being rebuilt from it. There’s nothing left to do with the entry, so the card can’t be
   * dragged and has no actions; it shows the state of the production build instead of a preview’s.
   * @property {() => void} [onDragStart] Drag start handler.
   * @property {() => void} [onDragEnd] Drag end handler.
   * @property {() => void} [onDelete] Delete button click handler.
   * @property {() => void} [onPublish] Publish button click handler.
   */

  /** @type {Props} */
  let {
    entry,
    dragging = false,
    busy = false,
    deploying = false,
    onDragStart = undefined,
    onDragEnd = undefined,
    onDelete = undefined,
    onPublish = undefined,
  } = $props();

  // Sveltia CMS Additions, which tells whether the entry is scheduled to be published
  const additions = $derived(getAdditions());

  const { collectionName, fileName, status, pullRequest } = $derived(entry.workflow);
  const deletion = $derived(status === 'pending_deletion');
  const collection = $derived(getCollection(collectionName));
  const collectionFile = $derived(getCollectionFile(collection, fileName));
  // A read-only entry can be opened and viewed, but not moved through the stages, published or
  // discarded
  const readonly = $derived(isReadonly({ collection, collectionFile }));
  // With Preview Workflow, the drafting stage is the only one, so there’s nowhere to move the entry
  const movable = $derived(
    !deletion && !deploying && !readonly && getWorkflowStages(collection).length > 1,
  );
  // A merged change goes out with the production build, which is a different commit from the pull
  // request’s, and a later one if another change has been merged since
  const deploySHA = $derived(deploying ? productionSHA.current : pullRequest.headSHA);
  const deployState = $derived(
    (deploySHA ? deployments.current[deploySHA]?.state : undefined) ?? 'unknown',
  );
  /* v8 ignore start -- the app locale is always set once the UI strings are loaded */
  // `appLocale.current` is a key, because the labels can be localized
  const summary = $derived(appLocale.current ? getUnpublishedEntryLabel(entry) : entry.slug);
  /* v8 ignore stop */
  // The entries created or edited from a Relation field of the entry are published along with it
  const companionNotes = $derived(getCompanionNotes(entry, appLocale.current));
  const collectionLabel = $derived(
    appLocale.current && collection ? getCollectionLabel(collection, { useSingular: true }) : '',
  );
  // The entry can only be published from the last column, and only by a user who can merge it. A
  // pull request reviewed and merged on the Git service is linked to from the same place instead
  const publishAction = $derived(
    !deploying && !readonly ? getPublishAction(entry, collection) : undefined,
  );
  // Deleting an entry that has a published version only throws away the pending changes.
  // The entry can be published from another view, so the check depends on `allEntries`
  const publishedVersionExists = $derived(checkPublishedVersion(entry));
  // The `delete` option only blocks taking an entry off the site. Discarding a pull request leaves
  // the published version untouched, so it stays available even when deletion is disabled
  const canDelete = $derived(
    !deploying &&
      !readonly &&
      (publishedVersionExists ||
        (collection?._type === 'entry' ? collection.delete !== false : true)),
  );
  // An entry being removed from the site has left the CMS as well, so there’s nothing to open, and
  // its page isn’t worth a link either: it’s about to return a 404
  const gone = $derived(deploying && deletion);
  // The left action does one of three things depending on the entry, and with the labels gone the
  // icon is all that says which: it reverses a pending deletion, throws away the changes a pull
  // request was about to make, or takes an unpublished entry away for good
  const deleteIcon = $derived(deletion || publishedVersionExists ? 'undo' : 'delete');
</script>

<!-- A pending deletion has no stages to move through, so its card doesn’t drag, and neither does
a merged or read-only one, or one with no other stage to move to -->
<CardLayout {pullRequest} {movable} {busy} {dragging} {onDragStart} {onDragEnd}>
  <button
    type="button"
    class="summary"
    aria-label={summary}
    disabled={gone}
    onclick={() => {
      goto(getUnpublishedEntryEditorPath(entry), { transitionType: 'forwards' });
    }}
  >
    {#if collection?._type === 'entry'}
      <EntryThumbnail {collection} {entry} variant="icon" />
    {/if}
    <span role="none" class="text">
      <span role="none" class="collection"><bdi>{collectionLabel}</bdi></span>
      <span role="none" class="title"><bdi>{summary}</bdi></span>
    </span>
  </button>
  {#each companionNotes as note (note)}
    <p class="companions">{note}</p>
  {/each}
  <!-- A merged change has nothing left to review -->
  {#if !deploying}
    <ReviewBadge {pullRequest} />
  {/if}
  {#snippet meta()}
    {#if pullRequest.fork}
      <span role="none" class="note">{_('workflow.from_fork')}</span>
    {/if}
    {#if gone}
      <span role="none" class="note">{_('workflow.deploying_deletion')}</span>
    {/if}
    <DeployStatusBadge state={deployState} />
    {#if additions && !gone}
      <additions.ScheduleBadge {entry} />
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if collection && !gone}
      <!-- A merged change is on the live site, or on its way there, rather than on a preview -->
      <PreviewLinkButton
        {entry}
        {collection}
        {collectionFile}
        pullRequest={deploying ? undefined : pullRequest}
        size="small"
        iconic
      />
    {/if}
    {#if canDelete}
      <Button
        variant="ghost"
        size="small"
        iconic
        disabled={busy}
        aria-label={deletion
          ? _('workflow.cancel_deletion')
          : publishedVersionExists
            ? _('workflow.discard_changes')
            : _('delete_entries', { values: { count: 1 } })}
        onclick={() => {
          onDelete?.();
        }}
      >
        {#snippet startIcon()}
          <Icon name={deleteIcon} />
        {/snippet}
      </Button>
    {/if}
    {#if publishAction === 'publish'}
      <Button
        variant="primary"
        size="small"
        iconic
        disabled={busy}
        aria-label={deletion
          ? _('delete_entries', { values: { count: 1 } })
          : _('workflow.publish_entry')}
        onclick={() => {
          onPublish?.();
        }}
      >
        {#snippet startIcon()}
          <Icon name={deletion ? 'delete' : 'publish'} />
        {/snippet}
      </Button>
    {:else if publishAction === 'review'}
      <ExternalReviewButton {pullRequest} size="small" iconic disabled={busy} />
    {/if}
  {/snippet}
</CardLayout>

<style>
  .summary {
    display: flex;
    align-items: center;
    gap: 8px;
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font-family: inherit;
    text-align: left;
    cursor: pointer;

    &:disabled {
      cursor: default;
    }

    /* Let the label column shrink instead of pushing the thumbnail out of the card */
    .text {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
  }

  .collection {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .title {
    font-size: var(--sui-font-size-md);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .companions {
    margin: 0;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
    overflow-wrap: anywhere;
  }

  .note {
    flex: none;
  }

  /* The date is rendered by the card layout */
  :global(.date) + .note::before {
    margin-inline-end: 6px;
    content: '\00B7'; /* middle dot */
  }
</style>
