import { tick } from 'svelte';

import { getFileDrafts } from '$lib/services/contents/draft/file-drafts';
import { editorFirstPane, editorSecondPane } from '$lib/services/contents/editor';
import {
  getDefaultPanes,
  getPanesEditingLocale,
  getPaneStateKey,
  getRestoredPanes,
  savePaneState,
} from '$lib/services/contents/editor/panes';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { env } from '$lib/services/user/env.svelte';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { EntryDraft, EntryEditorPane, InternalLocaleCode } from '$lib/types/private';
 */

/**
 * Stores holding the two panes of a file.
 * @typedef {object} PaneStores
 * @property {{ current: ?EntryEditorPane }} first First pane.
 * @property {{ current: ?EntryEditorPane }} second Second pane.
 */

/**
 * Panes of the files of the entry open in the editor.
 * @typedef {object} FilePanes
 * @property {Record<string, PaneStores>} companionStores Stores of each companion file, keyed by
 * name. Replaced when another collection or file is opened.
 * @property {(name: string) => PaneStores} getStores Get the stores of a file.
 * @property {(name: string) => Promise<void>} setUp Set up the panes of a file: the saved ones, or
 * else the default ones. Resolves once they’re set up.
 * @property {(name: string) => void} save Save the panes of a file, to be restored the next time.
 * @property {(name: string, locale: InternalLocaleCode) => boolean} editLocale Have a pane of a
 * file edit the given locale. Returns whether the panes have been changed for that.
 */

/**
 * Create the panes of the files of an entry. Those of the main file are shared with other
 * components, while each companion file has its own. To be called while a component is initialized.
 * @param {object} args Arguments.
 * @param {() => EntryDraft | null | undefined} args.getDraft Function to get the main draft.
 * @param {() => string | undefined} args.getEditorLocale Function to get the locale given in the
 * URL.
 * @returns {FilePanes} Panes.
 */
export const createFilePanes = ({ getDraft, getEditorLocale }) => {
  // Compared as strings, so the panes stay when the draft is replaced by one with the same files
  const mainKey = $derived(getPaneStateKey(getDraft() ?? {}));

  const companionNames = $derived(
    (getDraft()?.companionFiles ?? []).map(({ name }) => name).join('\n'),
  );

  /** @type {Record<string, PaneStores>} */
  const companionStores = $derived.by(() => {
    void mainKey;

    return Object.fromEntries(
      companionNames
        .split('\n')
        .filter(Boolean)
        .map((name) => [
          name,
          {
            first: createRawState(/** @type {?EntryEditorPane} */ (null)),
            second: createRawState(/** @type {?EntryEditorPane} */ (null)),
          },
        ]),
    );
  });

  /**
   * Panes being set up, keyed by file name.
   * @type {Map<string, Promise<void>>}
   */
  // Only read by the functions below, never by the markup or an effect as a dependency
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const pending = new Map();

  /**
   * Get the draft of a file.
   * @param {string} name File name.
   * @returns {EntryDraft | undefined} Draft.
   */
  const getFileDraft = (name) => {
    const draft = getDraft();

    return draft ? getFileDrafts(draft).find((file) => file.name === name)?.draft : undefined;
  };

  /**
   * Get the stores of a file.
   * @param {string} name File name.
   * @returns {PaneStores} Stores.
   */
  const getStores = (name) =>
    companionStores[name] ?? { first: editorFirstPane, second: editorSecondPane };

  /**
   * Apply the saved panes of a file, or else the default ones.
   * @param {string} name File name.
   * @param {EntryDraft} draft Draft of the file.
   */
  const applyPanes = async (name, draft) => {
    const { first, second } = getStores(name);
    const { allLocales, defaultLocale, i18nEnabled } = getDraftI18nConfig(draft);
    const { paneStates, showPreview, showSecondPane = true } = entryEditorSettings.current ?? {};
    const singlePane = env.isSmallScreen || env.isMediumScreen;

    const options = {
      editorLocale: getEditorLocale(),
      allLocales,
      defaultLocale,
      canPreview: draft.canPreview !== false,
      showPreview,
      // The user’s choice only applies where the `editor.second_pane` option allows the second pane
      showSecondPane: draft.canShowSecondPane !== false && showSecondPane,
    };

    const restoredPanes = getRestoredPanes({
      // There’s always a key, as a draft has a collection
      savedPanes: paneStates?.[/** @type {string} */ (getPaneStateKey(draft))],
      ...options,
    });

    await tick();

    if (restoredPanes) {
      const [firstPane, secondPane] = restoredPanes;

      first.current = firstPane;
      second.current = singlePane ? null : secondPane;
      // Let the effects run before the panes can be saved again
      await tick();
    } else {
      [first.current, second.current] = getDefaultPanes({
        ...options,
        currentLocale: first.current?.locale,
        i18nEnabled,
        singlePane,
      });
    }

    // Right after the default panes are set, so the effect saving the panes saves them
    pending.delete(name);
  };

  return {
    /* eslint-disable jsdoc/require-jsdoc */
    get companionStores() {
      return companionStores;
    },
    getStores,
    setUp: (name) => {
      const running = pending.get(name);

      if (running) {
        return running;
      }

      const draft = getFileDraft(name);

      if (!draft) {
        return Promise.resolve();
      }

      const promise = applyPanes(name, draft);

      pending.set(name, promise);

      return promise;
    },
    save: (name) => {
      const { first, second } = getStores(name);
      const panes = [first.current, second.current];
      const draft = getFileDraft(name);
      const key = draft && getPaneStateKey(draft);

      // The panes are not the user’s choice while they’re being set up
      if (key && panes[0] && panes[1] && !pending.has(name)) {
        savePaneState(key, /** @type {[EntryEditorPane, EntryEditorPane]} */ (panes));
      }
    },
    editLocale: (name, locale) => {
      const { first, second } = getStores(name);

      const panes = getPanesEditingLocale({
        firstPane: first.current,
        secondPane: second.current,
        locale,
      });

      if (!panes) {
        return false;
      }

      [first.current, second.current] = panes;

      return true;
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
