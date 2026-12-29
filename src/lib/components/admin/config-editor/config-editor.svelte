<!--
  @component
  The CMS Configuration section of the Administration page: an editor of the configuration file,
  found in the repository, or the configuration as loaded when it can’t be edited. Saving commits
  the file and reloads the CMS, which then uses the new configuration.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import {
    Alert,
    Button,
    ConfirmationDialog,
    Tab,
    TabList,
    TabPanel,
    TextInput,
  } from '@sveltia/ui';
  import equal from 'fast-deep-equal';
  import { onMount } from 'svelte';

  import AssetSettings from '$lib/components/admin/config-editor/asset-settings.svelte';
  import BackendSettings from '$lib/components/admin/config-editor/backend-settings.svelte';
  import CollectionList from '$lib/components/admin/config-editor/collection-list.svelte';
  import ConfigViewer from '$lib/components/admin/config-editor/config-viewer.svelte';
  import FieldsetList from '$lib/components/admin/config-editor/fieldset-list.svelte';
  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import UpdateContentDialog from '$lib/components/admin/config-editor/update-content-dialog.svelte';
  import MainArea from '$lib/components/admin/main-area.svelte';
  import { backend } from '$lib/services/backends';
  import { ASSET_OPTIONS } from '$lib/services/config/editor/assets';
  import { getKeptDraft, keepDraft } from '$lib/services/config/editor/draft';
  import { getContentChanges } from '$lib/services/config/editor/migration/changes';
  import { markOrigins } from '$lib/services/config/editor/migration/origins';
  import { updateFieldReferences } from '$lib/services/config/editor/migration/references';
  import { saveMigration } from '$lib/services/config/editor/migration/save';
  import {
    checkConfigBeforeSave,
    getSaveErrorMessage,
    saveConfig,
  } from '$lib/services/config/editor/save';
  import {
    cloneConfig,
    openConfigFile,
    openConfigFileAt,
  } from '$lib/services/config/editor/session';
  import { normalizeEnteredPath } from '$lib/services/utils/file';

  /**
   * @import { ConfigEditorSession } from '$lib/services/config/editor/session';
   * @import {
   * ConfigReferenceChange,
   * ContentFieldChange,
   * MigrationPlan,
   * } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {string} title Title of the section.
   */

  /** @type {Props} */
  let { title } = $props();

  /**
   * Options that aren’t in the Global Settings tab: those only `CMS.init()` takes, the schema URL,
   * `logo_url`, which `logo.src` replaces, the backend, which could point the CMS and its sign-in
   * at another repository or host, and the asset options. The last two have tabs of their own.
   */
  const GLOBAL_EXCLUDED_OPTIONS = [
    'load_config_file',
    '$schema',
    'logo_url',
    'backend',
    ...ASSET_OPTIONS,
    'media_libraries',
  ];

  /**
   * Tabs of the editor, with the keys of their labels. Each has a panel in the markup below.
   */
  const TABS = [
    { id: 'global', labelKey: 'config_editor.global_settings' },
    { id: 'assets', labelKey: 'assets' },
    { id: 'collections', labelKey: 'config_editor.collections' },
    { id: 'fieldsets', labelKey: 'config_editor.fieldsets' },
    { id: 'backend', labelKey: 'config_editor.backend' },
  ];

  /**
   * What has been found. It’s kept raw, as the configuration in it is copied for the draft.
   * @type {ConfigEditorSession | undefined}
   */
  let session = $state.raw();
  /** @type {Record<string, any>} */
  let draft = $state({});
  let mismatchConfirmed = $state(false);
  let enteredPath = $state('');
  let selectedTab = $state(TABS[0].id);
  /** @type {string | undefined} */
  let selectedFieldset = $state();
  let saving = $state(false);
  /** @type {string | undefined} */
  let saveError = $state();
  /** @type {{ errors: string[] } | undefined} */
  let validation = $state();
  let showCommentsDialog = $state(false);
  let showDiscardDialog = $state(false);
  let showUpdateDialog = $state(false);
  /**
   * What saving would change in the content and in the configuration, shown in the dialog.
   * @type {{ changes: ContentFieldChange[], references: ConfigReferenceChange[] }}
   */
  let update = $state.raw({ changes: [], references: [] });
  /**
   * The configuration checked last, which is the one saved, so nothing unchecked can be.
   * @type {Record<string, any>}
   */
  let checkedConfig = {};
  /** Whether the draft holds changes kept from an earlier visit to the section. */
  let restored = $state(false);

  const ready = $derived(session?.status === 'ready' ? session : undefined);
  const editable = $derived(!!ready && (ready.file.matched || mismatchConfirmed));
  // The draft is compared as it is, without a copy per change: a TOML date in it isn’t proxied, so
  // it’s still the object from the configuration, which `cloneConfig()` keeps as well
  const dirty = $derived(!!ready && !equal(draft, ready.config));
  /* v8 ignore start -- only read in the dialog asking to save, which takes a file */
  const readyPath = $derived(ready?.file.path ?? '');
  /* v8 ignore stop */
  const formId = $props.id();

  /**
   * Start editing with what has been found.
   * @param {ConfigEditorSession} newSession Session.
   */
  const start = (newSession) => {
    session = newSession;

    // Remember where each field was in the file, so a rename made in the editor can be told apart
    // from a deletion and an addition
    if (newSession.status === 'ready') {
      markOrigins(newSession.config);
    }

    const keptDraft = newSession.status === 'ready' ? getKeptDraft(newSession.file) : undefined;

    draft = newSession.status === 'ready' ? cloneConfig(keptDraft ?? newSession.config) : {};
    restored = !!keptDraft;
    // Kept changes were made after the user chose to edit a file that differs from the served one
    mismatchConfirmed = restored;
    validation = undefined;
    saveError = undefined;
  };

  /**
   * Write the configuration to its file, then reload the CMS to use it.
   */
  const save = async () => {
    /* v8 ignore next 3 -- only called while a file is ready: from the Save button and dialog */
    if (!ready) {
      return;
    }

    saving = true;
    saveError = undefined;

    try {
      await saveConfig({ source: ready.source, file: ready.file, config: checkedConfig });

      /* v8 ignore next -- reloading the page would tear the test down */
      window.location.reload();
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      saveError = getSaveErrorMessage(ex);
      saving = false;
    }
  };

  /**
   * Write the configuration and update the content files to match, then reload the CMS.
   * @param {object} args Arguments.
   * @param {ContentFieldChange[]} args.changes Changes to the content the user has chosen.
   * @param {MigrationPlan} args.plan What the user has been shown would be updated.
   * @throws {Error} When it can’t be saved, which the dialog reports.
   */
  const saveContent = async ({ changes, plan }) => {
    /* v8 ignore next 3 -- only called while a file is ready: from the dialog */
    if (!ready) {
      return;
    }

    saving = true;
    saveError = undefined;

    try {
      await saveMigration({
        source: ready.source,
        file: ready.file,
        config: checkedConfig,
        changes,
        plan,
      });

      /* v8 ignore next -- reloading the page would tear the test down */
      window.location.reload();
    } catch (ex) {
      saving = false;

      throw ex;
    }
  };

  /**
   * Check the configuration, and save it unless it has errors. Options referring to renamed fields
   * are updated first. If the content can be updated too, or options have been, the user is asked
   * what to do; otherwise, only about the comments in the file, which will be lost.
   */
  const requestSave = async () => {
    /* v8 ignore next 3 -- only called while a file is ready: from the Save button */
    if (!ready) {
      return;
    }

    const { config, references } = updateFieldReferences({
      original: ready.config,
      config: cloneConfig(draft),
    });

    checkedConfig = config;

    const { next, ...messages } = await checkConfigBeforeSave({
      config,
      hasComments: ready.hasComments,
    });

    validation = messages;

    if (next === 'none') {
      return;
    }

    const changes = getContentChanges({ original: ready.config, config });

    if (changes.length || references.length) {
      update = { changes, references };
      showUpdateDialog = true;
    } else if (next === 'confirm') {
      showCommentsDialog = true;
    } else {
      save();
    }
  };

  /**
   * Go back to the configuration in the file.
   */
  const discard = () => {
    /* v8 ignore next 3 -- only called while a file is ready: from the Discard dialog */
    if (!ready) {
      return;
    }

    draft = cloneConfig(ready.config);
    restored = false;
    validation = undefined;
    saveError = undefined;
  };

  onMount(() => {
    openConfigFile().then(start);

    // Keep the changes when the user leaves the section, so they’re there on coming back. The
    // draft is copied only then, and compared here rather than through `dirty`, which a teardown
    // shouldn’t read
    return () => {
      if (session?.status === 'ready') {
        keepDraft(session.file, equal(draft, session.config) ? undefined : cloneConfig(draft));
      }
    };
  });

  // Ask before the page with changes is closed or reloaded, except by the reload after saving
  $effect(() => {
    if (!dirty || saving) {
      return undefined;
    }

    /**
     * Ask the browser to confirm leaving the page.
     * @param {BeforeUnloadEvent} event `beforeunload` event.
     */
    const onBeforeUnload = (event) => {
      event.preventDefault();
    };

    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  });
</script>

<MainArea {title}>
  {#snippet actions()}
    {#if editable}
      <Button
        variant="secondary"
        label={_('discard')}
        disabled={!dirty || saving}
        onclick={() => {
          showDiscardDialog = true;
        }}
      />
      <Button
        variant="primary"
        label={_('save')}
        disabled={!dirty || saving}
        onclick={requestSave}
      />
    {/if}
  {/snippet}
  {#if !session}
    <p role="status">{_('config_editor.locating')}</p>
  {:else if session.status === 'blocked'}
    <Alert status="info">{_(`config_editor.blocked.${session.blocker}`)}</Alert>
    <ConfigViewer />
  {:else if session.status === 'not_found'}
    {const { source } = $derived(session)}
    <Alert status="warning">
      {_('config_editor.not_found', { values: { url: session.source.url } })}
      {#if session.path}
        {_('config_editor.path_not_found', { values: { path: session.path } })}
      {/if}
    </Alert>
    <form
      class="path-form"
      onsubmit={async (event) => {
        event.preventDefault();

        const path = normalizeEnteredPath(enteredPath);

        if (path) {
          start(await openConfigFileAt(source, path));
        }
      }}
    >
      <label for="{formId}-path">{_('config_editor.file_path')}</label>
      <TextInput id="{formId}-path" bind:value={enteredPath} flex spellcheck="false" />
      <Button
        type="submit"
        variant="secondary"
        label={_('config_editor.open_file')}
        disabled={!normalizeEnteredPath(enteredPath)}
      />
    </form>
    <ConfigViewer />
  {:else if session.status !== 'ready'}
    <Alert status="warning">
      {_(`config_editor.${session.status}`, { values: { path: session.file.path } })}
    </Alert>
    <ConfigViewer />
  {:else}
    {const { file } = $derived(session)}
    {#if !file.matched}
      <Alert status="warning">
        {_(backend.current?.isGit ? 'config_editor.mismatch_git' : 'config_editor.mismatch_local', {
          values: { path: file.path },
        })}
      </Alert>
      {#if !mismatchConfirmed}
        <div role="none">
          <Button
            variant="secondary"
            label={_('edit')}
            onclick={() => {
              mismatchConfirmed = true;
            }}
          />
        </div>
      {/if}
    {/if}
    {#if editable}
      <p class="file">{_('config_editor.editing_file', { values: { path: file.path } })}</p>
      {#if saving}
        <p role="status">{_('config_editor.saving')}</p>
      {/if}
      {#if restored && dirty}
        <Alert status="info">{_('config_editor.restored')}</Alert>
      {/if}
      {#if saveError}
        <Alert status="error">{saveError}</Alert>
      {/if}
      {#if validation?.errors.length}
        <Alert status="error">
          {_('config_editor.errors')}
          <ul>
            {#each validation.errors as error (error)}
              <li>{error}</li>
            {/each}
          </ul>
        </Alert>
      {/if}
      <TabList ariaLabel={title}>
        {#each TABS as { id, labelKey } (id)}
          <Tab
            label={_(labelKey)}
            selected={selectedTab === id}
            aria-controls="{formId}-{id}"
            onSelect={() => {
              selectedTab = id;
            }}
          />
        {/each}
      </TabList>
      <TabPanel id="{formId}-global">
        <!-- Start afresh when the draft is replaced, e.g. when the changes are discarded -->
        {#key draft}
          <SchemaForm definitionName="CmsConfig" target={draft} exclude={GLOBAL_EXCLUDED_OPTIONS} />
        {/key}
      </TabPanel>
      <TabPanel id="{formId}-assets">
        {#key draft}
          <AssetSettings config={draft} />
        {/key}
      </TabPanel>
      <TabPanel id="{formId}-collections">
        {#key draft}
          <CollectionList
            config={draft}
            onOpenFieldset={(name) => {
              selectedFieldset = name;
              selectedTab = 'fieldsets';
            }}
          />
        {/key}
      </TabPanel>
      <TabPanel id="{formId}-fieldsets">
        {#key draft}
          <FieldsetList config={draft} bind:selectedName={selectedFieldset} />
        {/key}
      </TabPanel>
      <TabPanel id="{formId}-backend">
        {#key draft}
          <BackendSettings config={draft} />
        {/key}
      </TabPanel>
    {/if}
  {/if}
</MainArea>

<ConfirmationDialog
  bind:open={showCommentsDialog}
  title={_('save')}
  okLabel={_('save')}
  onOk={save}
>
  {_('config_editor.comments_warning', { values: { path: readyPath } })}
</ConfirmationDialog>

<UpdateContentDialog
  bind:open={showUpdateDialog}
  changes={update.changes}
  references={update.references}
  configPath={readyPath}
  hasComments={!!ready?.hasComments}
  onSaveContent={saveContent}
  onSaveConfig={save}
/>

<ConfirmationDialog
  bind:open={showDiscardDialog}
  title={_('discard')}
  okLabel={_('discard')}
  onOk={discard}
>
  {_('config_editor.discard_confirm')}
</ConfirmationDialog>

<style>
  /* The drop indicator of the items dragged in the lists and the field tree, see
     `createListDrag()` */

  :global([role='option'][data-drop='before']),
  :global([role='treeitem'][data-drop='before'] > .row) {
    box-shadow: inset 0 2px 0 var(--sui-color-accent-border);
  }

  :global([role='option'][data-drop='after']),
  :global([role='treeitem'][data-drop='after'] > .row) {
    box-shadow: inset 0 -2px 0 var(--sui-color-accent-border);
  }

  .path-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    max-width: 960px;
  }

  .file {
    margin: 0;
    color: var(--sui-color-text-secondary);
  }

  ul {
    margin: 8px 0 0;
    padding-inline-start: 20px;
  }
</style>
