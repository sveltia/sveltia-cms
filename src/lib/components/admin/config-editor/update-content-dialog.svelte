<!--
  @component
  The dialog shown when saving a configuration with renamed, removed or new fields. It offers to
  update the content files to match, in the same commit as the configuration, and shows what would
  change before anything is committed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, Checkbox, CheckboxGroup, Dialog } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import { tryCheckForRemoteChanges } from '$lib/services/backends/remote-check';
  import { planMigration } from '$lib/services/config/editor/migration/plan';
  import {
    ContentChangedError,
    getContentFileChanges,
  } from '$lib/services/config/editor/migration/save';
  import { ConfigFileConflictError, getSaveErrorMessage } from '$lib/services/config/editor/save';
  import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
  import {
    getBaseCollectionName,
    parseCompanionCollectionName,
  } from '$lib/services/contents/collection/companion-names';
  import { getCollectionFile } from '$lib/services/contents/collection/files';
  import { createLatestGuard } from '$lib/services/utils/scheduling';
  import { allUnpublishedEntries } from '$lib/services/workflow';

  /**
   * @import {
   * ConfigReferenceChange,
   * ContentFieldChange,
   * InternalEntryCollection,
   * MigrationPlan,
   * } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to open the dialog. Bindable.
   * @property {ContentFieldChange[]} changes Changes that can be made to the content.
   * @property {ConfigReferenceChange[]} [references] Options updated in the configuration.
   * @property {string} configPath Path of the configuration file.
   * @property {boolean} [hasComments] Whether the file has comments, which are lost on saving.
   * @property {(args: { changes: ContentFieldChange[], plan: MigrationPlan }) => Promise<void>}
   * onSaveContent Save the configuration along with the chosen changes to the content.
   * @property {() => void} onSaveConfig Save the configuration only.
   */

  /** @type {Props} */
  let {
    open = $bindable(false),
    changes,
    references = [],
    configPath,
    hasComments = false,
    onSaveContent,
    onSaveConfig,
  } = $props();

  /** Types of change, in the order they’re listed. */
  const TYPES = /** @type {const} */ (['rename', 'rename_type', 'remove', 'fill']);
  /** Number of skipped files listed for each reason, the rest being counted. */
  const MAX_SKIPPED_PATHS = 10;

  /** @type {Record<string, boolean>} */
  let selected = $state({});
  /** @type {MigrationPlan | undefined} */
  let plan = $state.raw();
  let checking = $state(false);
  let checkFailed = $state(false);
  let saving = $state(false);
  /** @type {string | undefined} */
  let saveError = $state();

  const nextCheck = createLatestGuard();
  /** @type {Promise<any>} */
  let remoteCheck = Promise.resolve();

  const formId = $props.id();

  const selectedChanges = $derived(changes.filter(({ id }) => selected[id]));
  const groups = $derived(
    TYPES.map((type) => ({ type, items: changes.filter((change) => change.type === type) })).filter(
      ({ items }) => items.length,
    ),
  );
  /* v8 ignore start -- only read while the dialog is open, with a plan or without one */
  const fileCount = $derived(plan ? getContentFileChanges(plan, configPath).length : 0);
  const configFileSkipped = $derived(!!plan && fileCount < plan.changes.length);
  /* v8 ignore stop */
  const skippedGroups = $derived(
    Object.entries(Object.groupBy(plan?.skipped ?? [], ({ reason }) => reason)),
  );
  const removing = $derived(selectedChanges.some(({ type }) => type === 'remove'));
  const hasUnpublishedEntries = $derived.by(() => {
    // Companion files are in the pull request of their entry
    const names = new Set(
      changes.map(({ collectionName }) => getBaseCollectionName(collectionName)),
    );

    return allUnpublishedEntries.current.some(
      ({ workflow: { collectionName, companions = [] } }) =>
        names.has(collectionName) || companions.some((c) => names.has(c.collectionName)),
    );
  });

  /**
   * Get the label of a change, with where it is.
   * @param {ContentFieldChange} change Change.
   * @returns {string} Label.
   */
  const getChangeLabel = ({ collectionName, fileName, isIndexFile, label, newLabel }) => {
    const collection = getCollection(collectionName);
    // The internal name of a companion file’s collection is never shown
    const companion = parseCompanionCollectionName(collectionName);

    const names = [
      collection ? getCollectionLabel(collection) : getBaseCollectionName(collectionName),
    ];

    if (companion) {
      const marker = /** @type {InternalEntryCollection | undefined} */ (collection)?._companion;

      names.push(marker?.label ?? companion.companionName);
    }

    if (fileName) {
      const collectionFile = collection ? getCollectionFile(collection, fileName) : undefined;

      names.push(collectionFile?.label || fileName);
    }

    let location = names.join(' / ');

    if (isIndexFile) {
      location = _('config_editor.content_update.index_file', { values: { name: location } });
    }

    return `${location}: ${newLabel ? `${label} → ${newLabel}` : label}`;
  };

  /**
   * Work out what the chosen changes would update, discarding the result if the choice has changed
   * or the dialog has been reopened meanwhile.
   */
  const check = async () => {
    const isLatest = nextCheck.next();
    const chosen = $state.snapshot(selected);
    const items = changes.filter(({ id }) => chosen[id]);

    plan = undefined;
    checkFailed = false;
    saveError = undefined;
    checking = !!items.length;

    if (!items.length) {
      return;
    }

    try {
      await remoteCheck;

      if (!isLatest()) {
        return;
      }

      const result = await planMigration(items);

      if (isLatest()) {
        plan = result;
        checking = false;
      }
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);

      if (isLatest()) {
        checkFailed = true;
        checking = false;
      }
    }
  };

  /**
   * Choose what is safe by default, then check the content, brought up to date once.
   */
  const start = () => {
    selected = Object.fromEntries(
      changes.map(({ id, type }) => [id, type === 'rename' || type === 'rename_type']),
    );
    remoteCheck = changes.length ? tryCheckForRemoteChanges() : Promise.resolve();
    check();
  };

  /**
   * Save the configuration and the content, keeping the dialog open if it fails.
   * @returns {Promise<boolean>} Whether the dialog can be closed.
   */
  const save = async () => {
    // With nothing to update in the content, it’s an ordinary save
    if (!changes.length) {
      onSaveConfig();

      return true;
    }

    saving = true;
    saveError = undefined;

    try {
      await onSaveContent({
        changes: selectedChanges,
        plan: /** @type {MigrationPlan} */ (plan),
      });

      return true;
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);

      if (ex instanceof ContentChangedError) {
        plan = ex.plan;
        saveError = _('config_editor.content_update.content_changed');
      } else if (ex instanceof ConfigFileConflictError) {
        saveError = getSaveErrorMessage(ex);
      } else {
        saveError = _('config_editor.content_update.save_failed');
      }

      return false;
    } finally {
      saving = false;
    }
  };

  $effect(() => {
    if (open) {
      untrack(start);
    }
  });
</script>

<Dialog
  bind:open
  title={_(
    changes.length ? 'config_editor.content_update.title' : 'config_editor.content_update.save',
  )}
  size="large"
  okLabel={_(
    changes.length ? 'config_editor.content_update.ok_button' : 'config_editor.content_update.save',
  )}
  okDisabled={!!changes.length && !fileCount}
  cancelDisabled={saving}
  escapeDismiss={!saving}
  onBeforeOk={save}
>
  {#if hasComments}
    <Alert status="warning">
      {_('config_editor.comments_warning', { values: { path: configPath } })}
    </Alert>
  {/if}
  {#if changes.length}
    <p>{_('config_editor.content_update.intro')}</p>
    {#each groups as { type, items } (type)}
      <h3 id="{formId}-{type}">{_(`config_editor.content_update.type.${type}`)}</h3>
      <CheckboxGroup aria-labelledby="{formId}-{type}" orientation="vertical">
        {#each items as change (change.id)}
          <Checkbox
            label={getChangeLabel(change)}
            checked={!!selected[change.id]}
            disabled={saving}
            onChange={({ detail: { checked } }) => {
              selected[change.id] = checked;
              check();
            }}
          />
        {/each}
      </CheckboxGroup>
    {/each}
  {/if}
  {#if references.length}
    <h3>{_('config_editor.content_update.references')}</h3>
    <ul>
      {#each references as { option, from, to }, index (index)}
        <li><code>{option}</code>: <code>{from}</code> → <code>{to}</code></li>
      {/each}
    </ul>
  {/if}
  {#if changes.length}
    <p role="status">
      {#if saving}
        {_('config_editor.saving')}
      {:else if checking}
        {_('config_editor.content_update.checking')}
      {:else if !selectedChanges.length}
        {_('config_editor.content_update.none_selected')}
      {:else if plan}
        {fileCount
          ? _('config_editor.content_update.summary', { values: { count: fileCount } })
          : _('config_editor.content_update.nothing')}
      {/if}
    </p>
  {/if}
  {#if checkFailed}
    <Alert status="error">{_('config_editor.content_update.check_failed')}</Alert>
  {/if}
  {#if plan?.collections.length}
    <ul>
      {#each plan.collections as { name, label, count } (name)}
        <li>{label}: {count}</li>
      {/each}
    </ul>
  {/if}
  {#if configFileSkipped}
    <p>{_('config_editor.content_update.config_file')}</p>
  {/if}
  {#if plan?.skipped.length}
    <Alert status="warning">
      {_('config_editor.content_update.skipped', { values: { count: plan.skipped.length } })}
      {#each skippedGroups as [reason, files] (reason)}
        <p>{_(`config_editor.content_update.skip_reason.${reason}`)}</p>
        <ul>
          {#each files.slice(0, MAX_SKIPPED_PATHS) as { path } (path)}
            <li><code>{path}</code></li>
          {/each}
          {#if files.length > MAX_SKIPPED_PATHS}
            <li>
              {_('config_editor.content_update.more', {
                values: { count: files.length - MAX_SKIPPED_PATHS },
              })}
            </li>
          {/if}
        </ul>
      {/each}
    </Alert>
  {/if}
  {#if removing}
    <Alert status="warning">{_('config_editor.content_update.removal_warning')}</Alert>
  {/if}
  {#if changes.length}
    <p>{_('config_editor.content_update.note')}</p>
    {#if hasUnpublishedEntries}
      <p>{_('config_editor.content_update.unpublished_note')}</p>
    {/if}
  {/if}
  {#if saveError}
    <Alert status="error">{saveError}</Alert>
  {/if}
  {#snippet footerExtra()}
    {#if changes.length}
      <Button
        variant="tertiary"
        label={_('config_editor.content_update.config_only')}
        disabled={saving}
        onclick={() => {
          open = false;
          onSaveConfig();
        }}
      />
    {/if}
  {/snippet}
</Dialog>

<style>
  p {
    margin-block: 0 8px;
  }

  h3 {
    margin-block: 16px 8px;
    font-size: inherit;
  }

  ul {
    margin-block: 0 8px;
    padding-inline-start: 20px;
    overflow-wrap: anywhere;
  }
</style>
