<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Dialog, Icon, Popup, TextInput, Tree } from '@sveltia/ui';
  import { stripSlashes } from '@sveltia/utils/string';
  import { untrack } from 'svelte';

  import FieldEditorGroup from '$lib/components/contents/details/editor/field-editor-group.svelte';
  import ParentFolderTreeItem from '$lib/components/contents/details/editor/parent-folder-tree-item.svelte';
  import ValidationError from '$lib/components/contents/details/editor/validation-error.svelte';
  import { getNewFolderName, validateNewFolderName } from '$lib/services/common/slug';
  import { isDraftReadonly } from '$lib/services/config/readonly';
  import { getCollectionLabel } from '$lib/services/contents/collection';
  import {
    getEntryDirPath,
    getMetaPathConfig,
    getNestedConfig,
  } from '$lib/services/contents/collection/nested';
  import { getAllEntries, localizeDirPath } from '$lib/services/contents/collection/nested/i18n';
  import {
    findNestedTreeNode,
    getChildFolderNames,
    getMaxParentFolderDepth,
    getMovableFolderName,
    getParentFolderPickerTree,
  } from '$lib/services/contents/collection/nested/tree';
  import { getMoveDestination } from '$lib/services/contents/draft/save/entry-path';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getPathValidationMessages } from '$lib/services/contents/draft/validate/messages';
  import { createPath } from '$lib/services/utils/file';

  /**
   * @import { NestedTreeNode } from '$lib/services/contents/collection/nested/tree';
   * @import { EntryDraft, InternalCollection, InternalLocaleCode } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { locale } = $props();

  const fieldId = $props.id();

  const collection = $derived(/** @type {InternalCollection} */ (entryDraft.current?.collection));
  const config = $derived(collection ? getMetaPathConfig(collection) : undefined);
  const validity = $derived(entryDraft.current?.validities[locale]._path);
  const invalid = $derived(validity?.valid === false);
  /**
   * Whether this pane is the one that decides where the entry goes. The folder is chosen once, in
   * the default locale’s pane, and the others show it without offering to change it. With localized
   * slugs the folders go by localized names, so the other panes show the folder as it’s named in
   * their own locale.
   * @see https://github.com/sveltia/sveltia-cms/issues/962
   */
  const isDefaultLocale = $derived(locale === collection?._i18n.defaultLocale);
  /** Whether the entry can be moved, which a read-only entry can’t. */
  const canMove = $derived(isDefaultLocale && !isDraftReadonly(entryDraft.current));

  /**
   * Name of the folder the entry occupies, which travels with it when the entry is filed elsewhere.
   * Only an entry that’s already saved in a collection where every entry shares one file name has
   * one: a new entry’s folder is named after its slug at save time, and in the other modes an entry
   * is a file rather than a folder.
   */
  const ownFolderName = $derived(
    getMovableFolderName({
      collection,
      subPath: entryDraft.current?.originalEntry?.subPath,
      isNew: entryDraft.current?.isNew,
    }),
  );

  /* v8 ignore next -- the editor is only rendered for nested entries, where the path is set */
  const currentPath = $derived(stripSlashes(entryDraft.current?.currentPath ?? ''));
  /** Folder the entry is filed in, which is the parent of its own folder if it has one. */
  const selectedPath = $derived(ownFolderName ? getEntryDirPath(currentPath) : currentPath);

  /**
   * Whether a folder can be created with the picker. In the `subfolders` mode a folder is an entry,
   * so the tree grows as entries are created; otherwise entries are files, which never make a
   * folder, leaving this as the only way to add one.
   */
  const canCreateFolder = $derived(
    !!collection && getNestedConfig(collection)?.subfolders === false,
  );

  /**
   * Whether the selected folder has room for another one below it. An entry filed in a folder
   * deeper than the collection’s `nested.depth` allows wouldn’t be part of the collection.
   */
  const hasRoomForFolder = $derived(
    !!collection &&
      selectedPath.split('/').filter(Boolean).length <
        getMaxParentFolderDepth({ collection, entries: [] }),
  );

  let newFolderDialogOpen = $state(false);
  let newFolderName = $state('');
  /**
   * Whether the folder name has been typed in yet. An empty name is only reported once the field
   * has been used, so the dialog doesn’t open with an error against a field nobody has touched.
   */
  let newFolderNameEdited = $state(false);
  /**
   * Folders created with the picker but not yet stored, because a folder only appears in the
   * repository once an entry is saved in it.
   * @type {string[]}
   */
  let newFolderPaths = $state([]);

  /**
   * Get the folder that will hold the entry’s own folder if the given one is picked, which has the
   * folders the collection’s `path` option needs.
   * @param {string} path Folder path.
   * @returns {string} Folder path.
   */
  const getDestination = (path) =>
    ownFolderName
      ? getMoveDestination({
          // Only an open draft has a folder to move
          draft: /** @type {EntryDraft} */ (entryDraft.current),
          dirPath: path,
          ownFolderName,
        })
      : path;

  const rootNode = $derived.by(() => {
    /* v8 ignore next 3 -- only read once the collection’s path configuration is known */
    if (!collection) {
      return /** @type {NestedTreeNode} */ ({ path: '', label: '', children: [] });
    }

    return getParentFolderPickerTree({
      collection,
      label: getCollectionLabel(collection),
      // With Editorial Workflow a section can be started and filled in one sitting: a page that
      // only exists as a draft has to be offered as a parent too, or its sub-pages couldn’t be
      // filed under it until it’s published. A pending move is reflected the same way, so the tree
      // shows the folders as they’ll be once the drafts land
      entries: getAllEntries(collection),
      // The folders added to the picked one may hold no other entry yet
      newFolderPaths: ownFolderName ? [...newFolderPaths, selectedPath] : newFolderPaths,
      getDestination,
      // An entry can’t be filed within itself
      excludePath: ownFolderName
        ? getEntryDirPath(/** @type {string} */ (entryDraft.current?.originalEntry?.subPath))
        : undefined,
      // Each pane names the folders in its own language
      locale,
    });
  });

  /**
   * Folder path as it is in this pane’s locale. The tree is keyed by the default locale’s paths,
   * which is how the entry is identified, but a localized file is stored below the localized
   * folder chain, so that’s what this pane describes the choice with.
   */
  const localizedSelectedPath = $derived.by(() => {
    if (!collection || isDefaultLocale) {
      return selectedPath;
    }

    return localizeDirPath({ collection, dirPath: selectedPath, locale });
  });

  const selectedNode = $derived(findNestedTreeNode([rootNode], selectedPath));
  const selectedLabel = $derived(selectedNode?.label ?? localizedSelectedPath);

  /** @type {HTMLButtonElement | undefined} */
  let buttonElement = $state();
  let popupOpen = $state(false);
  /**
   * Number of times the picker has been opened. The tree is made again each time, because it marks
   * the clicked folder as selected, which isn’t where the entry goes if folders are added to it,
   * and the popup keeps its content if reopened while closing.
   */
  let openCount = $state(0);
  /** Names of the folders already in the folder the new one would be created in. */
  const takenFolderNames = $derived(getChildFolderNames(selectedNode));

  const newFolderError = $derived(
    validateNewFolderName({ takenNames: takenFolderNames, name: newFolderName }),
  );

  const showNewFolderError = $derived(newFolderNameEdited && !!newFolderError);
  /**
   * Whether there’s a folder to choose. A collection whose entries all sit at the top level has
   * nothing below the collection folder, leaving the picker with a single item and nothing to do.
   */
  const hasFolderChoice = $derived(!!rootNode.children.length);

  /**
   * File the entry in the given folder. An entry that owns a folder keeps its name and takes
   * everything below it along, and gets the folders the `path` option needs, if the given folder
   * lacks them.
   * @param {string} path Chosen folder path.
   */
  const selectPath = (path) => {
    /* v8 ignore next 3 -- the picker is only offered while the draft is there */
    if (entryDraft.current) {
      entryDraft.current.currentPath = ownFolderName
        ? createPath([getDestination(path), ownFolderName])
        : path;
    }
  };

  /**
   * Take the selected folder as picked by hand, so it’s used as is, and close the picker. Called
   * for every choice, even that of the preselected folder, which leaves the selection as it was, so
   * {@link selectPath} isn’t called.
   */
  const confirmPath = () => {
    /* v8 ignore next 3 -- the picker is only offered while the draft is there */
    if (entryDraft.current) {
      entryDraft.current.pathPicked = true;
    }

    // The popup closes itself for a menu item or an option, so a tree has to say when it’s done
    popupOpen = false;
  };
</script>

<!-- A collection whose entries all sit at the top level has no folder to choose and, in the
`subfolders` mode, no way to make one, which leaves nothing for the field to do -->
{#if entryDraft.current && config && (hasFolderChoice || canCreateFolder)}
  <FieldEditorGroup data-validation-key="_path">
    <header role="none">
      <h4 role="none" id="{fieldId}-label">{_('entry_parent_folder')}</h4>
    </header>
    {#if invalid}
      <ValidationError id="{fieldId}-error">
        {getPathValidationMessages(validity).join(' ')}
      </ValidationError>
    {/if}
    <div role="none" class="field-wrapper">
      <Button
        bind:element={buttonElement}
        class="parent-folder-button"
        variant="tertiary"
        disabled={!hasFolderChoice || !canMove}
        aria-haspopup="tree"
        aria-invalid={invalid}
        aria-labelledby="{fieldId}-label"
        aria-errormessage="{fieldId}-error"
        aria-description={localizedSelectedPath || undefined}
      >
        {#snippet startIcon()}
          <Icon name={selectedPath ? 'folder' : 'bookmark_manager'} />
        {/snippet}
        {#snippet endIcon()}
          <Icon name="expand_more" />
        {/snippet}
        <span role="none" class="label">{selectedLabel}</span>
      </Button>
      <Popup
        bind:open={
          () => popupOpen,
          (value) => {
            // The popup writes this in an effect, which mustn’t depend on the state read here, or
            // it would run again and undo the closing once a folder is picked
            untrack(() => {
              openCount += Number(value && !popupOpen);
            });
            popupOpen = value;
          }
        }
        anchor={buttonElement}
        position="bottom-left"
      >
        <!-- Choosing a folder closes the popup, so it has to be a deliberate action rather than
        something that happens while arrowing through the tree -->
        {#key openCount}
          <Tree
            ariaLabel={_('entry_parent_folder')}
            class="parent-folder-tree"
            selectionFollowsFocus={false}
            onChange={confirmPath}
          >
            <ParentFolderTreeItem node={rootNode} {selectedPath} onSelectPath={selectPath} />
          </Tree>
        {/key}
      </Popup>
      {#if canCreateFolder}
        <!-- A folder that holds no entry can’t be in the tree, so it has to be created here. It
        sits outside the picker, which is disabled when there’s nothing in the tree to choose -->
        <Button
          variant="ghost"
          iconic
          class="new-parent-folder-button"
          disabled={!canMove || !hasRoomForFolder}
          aria-label={_('new_parent_folder')}
          onclick={() => {
            newFolderName = '';
            newFolderNameEdited = false;
            newFolderDialogOpen = true;
          }}
        >
          {#snippet startIcon()}
            <Icon name="create_new_folder" />
          {/snippet}
        </Button>
      {/if}
    </div>
  </FieldEditorGroup>
  <Dialog
    bind:open={newFolderDialogOpen}
    title={_('new_parent_folder')}
    okLabel={_('new_parent_folder_create')}
    okDisabled={!!newFolderError}
    onOk={() => {
      const path = createPath([selectedPath, getNewFolderName(newFolderName)]);

      newFolderPaths = [...newFolderPaths, path];
      selectPath(path);
      confirmPath();
    }}
  >
    <div role="none" class="new-parent-folder">
      <div role="none">
        <TextInput
          dir="auto"
          flex
          ariaLabel={_('new_parent_folder_name')}
          aria-errormessage="{fieldId}-new-folder-error"
          invalid={showNewFolderError}
          bind:value={newFolderName}
          oninput={() => {
            newFolderNameEdited = true;
          }}
        />
        {#if showNewFolderError}
          <ValidationError id="{fieldId}-new-folder-error">
            {_(`new_parent_folder_error.${newFolderError}`)}
          </ValidationError>
        {/if}
      </div>
      <p role="none">
        {_('new_parent_folder_description', {
          values: { folder: selectedLabel },
        })}
      </p>
    </div>
  </Dialog>
{/if}

<style>
  .field-wrapper {
    display: flex;
    align-items: center;

    :global {
      /* Look like the `<Select>` trigger, which is a styled div rather than a button */
      .parent-folder-button {
        justify-content: flex-start;
        border-color: var(--sui-control-border-color);
        border-radius: var(--sui-textbox-border-radius);
        padding-inline: calc(var(--sui-textbox-height) / 4);
        flex: auto;
        min-width: 0;
        height: var(--sui-textbox-height);
        color: var(--sui-control-color);
        background-color: var(--sui-color-background-disabled);
        font-family: var(--sui-control-font-family);
        font-size: var(--sui-control-font-size);
        font-weight: var(--sui-font-weight-normal, normal);
        line-height: var(--sui-control-line-height);

        &:is(:hover, :focus-visible, [aria-expanded='true']) {
          color: var(--sui-control-color);
          background-color: var(--sui-color-background-hover);
        }

        &[aria-invalid='true'] {
          border-color: var(--sui-color-error-border);
        }

        .icon {
          font-size: var(--sui-font-size-2xl);
          opacity: 0.5;
        }

        .label {
          flex: auto;
          overflow: hidden;
          text-align: start;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      }

      .parent-folder-tree {
        min-width: 240px;
        max-height: 50vh;
      }

      /* Stand beside the picker without stretching, so the folder name gets the room */
      .new-parent-folder-button {
        flex: none;
        height: var(--sui-textbox-height);
        white-space: nowrap;
      }
    }
  }

  /* A disabled element dims everything in it and turns its pointer events off, but a folder that
  can’t be picked can still hold ones that can, so only its own row is meant to be disabled */

  :global(.parent-folder-tree [role='treeitem'][aria-disabled='true']) {
    filter: none;

    & > :global(.row) {
      filter: grayscale(1) opacity(var(--sui-opacity-disabled));
    }

    & :global([role='treeitem']:not([aria-disabled='true']) > .row),
    & :global([role='treeitem']:not([aria-disabled='true']) > .row *) {
      cursor: pointer;
      pointer-events: auto;
    }
  }

  .new-parent-folder {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 320px;

    p {
      margin: 0;
      color: var(--sui-color-text-secondary);
      font-size: var(--sui-font-size-sm);
    }
  }
</style>
