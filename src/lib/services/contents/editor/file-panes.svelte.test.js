// @vitest-environment happy-dom
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { editorFirstPane, editorSecondPane } from '$lib/services/contents/editor';
import { createFilePanes } from '$lib/services/contents/editor/file-panes.svelte';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { env } from '$lib/services/user/env.svelte';
import { createRawState } from '$lib/services/utils/state.svelte';

vi.mock('$lib/services/contents/editor/settings', async () => {
  const { createRawState: create } = await import('$lib/services/utils/state.svelte');

  return { entryEditorSettings: create({}) };
});
vi.mock('$lib/services/user/env.svelte', () => ({ env: {} }));

/**
 * Create a draft.
 * @param {string} name Collection name.
 * @param {Record<string, any>} [props] Other properties.
 * @returns {any} Draft.
 */
const createDraft = (name, props = {}) => ({
  collection: {
    name,
    _i18n: { i18nEnabled: true, allLocales: ['en', 'fr', 'de'], defaultLocale: 'en' },
  },
  ...props,
});

/**
 * Create the draft of an entry with a companion file.
 * @param {string} name Collection name.
 * @returns {any} Draft.
 */
const createHostDraft = (name) =>
  createDraft(name, {
    companionFiles: [{ name: 'notes', draft: createDraft(`${name}>notes`, { canPreview: false }) }],
  });

/** @type {{ current: any }} */
const draft = createRawState(null);
/** @type {string | undefined} */
let editorLocale;
/** @type {import('./file-panes.svelte').FilePanes} */
let panes;
/** @type {() => void} */
let destroy;
const editEnglish = { mode: 'edit', locale: 'en' };
const editFrench = { mode: 'edit', locale: 'fr' };
const editGerman = { mode: 'edit', locale: 'de' };
const previewEnglish = { mode: 'preview', locale: 'en' };

/**
 * Get the panes of a file.
 * @param {string} name File name.
 * @returns {any[]} Panes.
 */
const get = (name) => {
  const { first, second } = panes.getStores(name);

  return [first.current, second.current];
};

beforeEach(() => {
  draft.current = createHostDraft('posts');
  editorLocale = undefined;
  Object.assign(env, { isSmallScreen: false, isMediumScreen: false });
  entryEditorSettings.current = /** @type {any} */ ({ showPreview: true });
  editorFirstPane.current = null;
  editorSecondPane.current = null;
  destroy = $effect.root(() => {
    panes = createFilePanes({
      // eslint-disable-next-line jsdoc/require-jsdoc
      getDraft: () => draft.current,
      // eslint-disable-next-line jsdoc/require-jsdoc
      getEditorLocale: () => editorLocale,
    });
  });
});

afterEach(() => {
  destroy();
});

describe('getStores()', () => {
  test('shares the panes of the main file, and keeps those of a companion file apart', () => {
    expect(panes.getStores('')).toEqual({ first: editorFirstPane, second: editorSecondPane });
    expect(panes.getStores('notes').first).not.toBe(editorFirstPane);
  });

  test('keeps the panes for another entry of the collection, but not of another one', () => {
    const { companionStores } = panes;

    draft.current = createHostDraft('posts');
    expect(panes.companionStores).toBe(companionStores);
    draft.current = createHostDraft('pages');
    expect(panes.companionStores).not.toBe(companionStores);
    draft.current = null;
    expect(panes.companionStores).toEqual({});
  });
});

describe('setUp()', () => {
  test('shows the default panes, as each file allows', async () => {
    await Promise.all([panes.setUp(''), panes.setUp('notes')]);
    expect(get('')).toEqual([editEnglish, previewEnglish]);
    expect(get('notes')).toEqual([editEnglish, editFrench]);
  });

  test('restores the saved panes of every file at the same time', async () => {
    entryEditorSettings.current = /** @type {any} */ ({
      showPreview: true,
      paneStates: { posts: [editFrench, editEnglish], 'posts>notes': [editGerman, editFrench] },
    });
    await Promise.all([panes.setUp(''), panes.setUp('notes')]);
    expect(get('')).toEqual([editFrench, editEnglish]);
    expect(get('notes')).toEqual([editGerman, editFrench]);
  });

  test('restores one pane where there’s no room for two', async () => {
    env.isSmallScreen = true;
    entryEditorSettings.current = /** @type {any} */ ({
      showPreview: true,
      paneStates: { posts: [editFrench, editEnglish] },
    });
    await panes.setUp('');
    expect(get('')).toEqual([editFrench, null]);
  });

  test('shows the locale given in the URL', async () => {
    editorLocale = 'fr';
    await panes.setUp('');
    expect(get('')).toEqual([editFrench, { mode: 'preview', locale: 'fr' }]);
  });

  test('shows one pane if the user or the collection doesn’t want the second one', async () => {
    entryEditorSettings.current = /** @type {any} */ ({ showPreview: true, showSecondPane: false });
    await panes.setUp('');
    expect(get('')).toEqual([editEnglish, null]);

    entryEditorSettings.current = /** @type {any} */ ({ showPreview: true });
    draft.current = createDraft('posts', { canShowSecondPane: false });
    await panes.setUp('');
    expect(get('')).toEqual([editEnglish, null]);
  });

  test('shows the default panes before the settings are loaded', async () => {
    entryEditorSettings.current = undefined;
    await panes.setUp('');
    expect(get('')).toEqual([editEnglish, editFrench]);
  });

  test('runs once at a time for a file', async () => {
    const promise = panes.setUp('');

    expect(panes.setUp('')).toBe(promise);
    expect(panes.setUp('notes')).not.toBe(promise);
    await promise;
    expect(panes.setUp('')).not.toBe(promise);
  });

  test('does nothing without a draft', async () => {
    await panes.setUp('other');
    draft.current = undefined;
    await panes.setUp('');
    expect(get('')).toEqual([null, null]);
  });
});

describe('save()', () => {
  test('saves the default panes once they’re set, but not those being restored', async () => {
    const stop = $effect.root(() => {
      $effect(() => {
        void get('');
        panes.save('');
      });
    });

    flushSync();
    await panes.setUp('');
    flushSync();
    expect(entryEditorSettings.current?.paneStates).toEqual({
      posts: [editEnglish, previewEnglish],
    });

    const settings = /** @type {any} */ ({
      showPreview: true,
      paneStates: { posts: [editFrench, editEnglish] },
    });

    entryEditorSettings.current = settings;
    await panes.setUp('');
    expect(get('')).toEqual([editFrench, editEnglish]);
    expect(entryEditorSettings.current).toBe(settings);
    stop();
  });

  test('saves the panes of a file under its own key, if there are two', async () => {
    await panes.setUp('notes');
    panes.save('notes');
    // Nothing has been set up for the main file
    panes.save('');
    expect(Object.keys(entryEditorSettings.current?.paneStates ?? {})).toEqual(['posts>notes']);
  });

  test('saves nothing once the draft is gone', async () => {
    await panes.setUp('');
    draft.current = null;
    panes.save('');
    expect(entryEditorSettings.current?.paneStates).toBeUndefined();
  });
});

describe('editLocale()', () => {
  test('changes the panes of the file unless it’s edited already', async () => {
    await Promise.all([panes.setUp(''), panes.setUp('notes')]);
    expect(panes.editLocale('notes', 'fr')).toBe(false);
    expect(panes.editLocale('notes', 'de')).toBe(true);
    expect(get('notes')).toEqual([editEnglish, editGerman]);
    expect(get('')).toEqual([editEnglish, previewEnglish]);
  });
});
