/**
 * The editor of an entry with companion files, given with the `companion_files` option: a tab for
 * each file, with the drafts made and validated as they are by the app.
 */
import { sleep } from '@sveltia/utils/misc';
import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { createDraft, recreateDraft } from '$lib/services/contents/draft/create';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { validateAndRevealErrors } from '$lib/services/contents/draft/validate/reveal';
import {
  editorFirstPane,
  editorSecondPane,
  showContentOverlay,
} from '$lib/services/contents/editor';
import {
  fullscreenPaneId,
  togglePreviewFullscreen,
} from '$lib/services/contents/editor/preview-fullscreen.svelte';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { env } from '$lib/services/user/env.svelte';
import { prefs } from '$lib/services/user/prefs.svelte';
import { initTestConfig, setEntries } from '$lib/test/config';

import ContentDetailsOverlay from './content-details-overlay.svelte';

vi.mock('$lib/services/contents/draft/backup/storage', () => ({
  deleteBackup: vi.fn(),
  getBackup: vi.fn(),
  getBackups: vi.fn(async () => []),
  backupRevision: { current: 0 },
}));
vi.mock('$lib/services/contents/draft/backup', async () => {
  const { createDeepState } = await import('$lib/services/utils/state.svelte');

  return {
    restoreDialogState: createDeepState({ show: false }),
    cancelRestoreCheck: vi.fn(),
    backupToastState: createDeepState({ saved: false, restored: false, deleted: false }),
    cancelBackup: vi.fn(),
    saveBackup: vi.fn(),
    restoreBackupIfNeeded: vi.fn(),
    showBackupToastIfNeeded: vi.fn(),
    resetBackupToastState: vi.fn(),
    scheduleBackup: vi.fn(),
  };
});

const CONFIG = {
  i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
  collections: [
    {
      name: 'applications',
      label: 'Applications',
      label_singular: 'Application',
      folder: 'content/applications',
      create: true,
      path: '{{slug}}/index',
      i18n: true,
      fields: [{ name: 'title', label: 'Title', i18n: true }],
      companion_files: [
        {
          name: 'validity',
          label: 'Validity',
          path: '{{slug}}/validity',
          format: 'yaml',
          extension: 'yaml',
          fields: [{ name: 'office', label: 'Office' }],
        },
        {
          name: 'notes',
          label: 'Notes',
          path: '{{slug}}/notes',
          i18n: true,
          fields: [{ name: 'memo', label: 'Memo', required: false, i18n: true }],
        },
      ],
    },
  ],
};

const EDIT_ENGLISH = 'Edit \u2068English\u2069 Content';

/**
 * Open a new entry with companion files.
 * @returns {Promise<EntryDraftState>} Draft state.
 */
const renderNewEntry = async () => {
  const entryDraft = new EntryDraftState();

  createDraft({ entryDraft, collection: /** @type {any} */ (getCollection('applications')) });
  await render(ContentDetailsOverlay, { entryDraft });

  return entryDraft;
};

/**
 * Get a tab of the file tabs.
 * @param {string} name Tab name.
 * @returns {import('vitest/browser').Locator} Tab.
 */
const tab = (name) => page.getByRole('tab', { name: new RegExp(`^${name}`) });

describe('ContentDetailsOverlay with companion files', () => {
  beforeEach(async () => {
    await initTestConfig(/** @type {any} */ (CONFIG));
    setEntries([]);
    env.isSmallScreen = false;
    env.isMediumScreen = false;
    env.isLargeScreen = true;
    showContentOverlay.current = true;
    editorFirstPane.current = null;
    editorSecondPane.current = null;
    entryEditorSettings.current = { showPreview: true, showSecondPane: true, syncScrolling: true };
    selectedCollection.current = getCollection('applications');
    prefs.devModeEnabled = false;
    window.history.replaceState(null, '');
  });

  test('shows a tab for each file, with its own panes', async () => {
    const entryDraft = await renderNewEntry();
    const editor = page.getByRole('group', { name: 'Content Editor' });

    await expect.element(tab('Application')).toHaveAttribute('aria-selected', 'true');
    await expect.element(editor.getByRole('textbox', { name: 'Title' })).toBeVisible();

    await tab('Validity').click();

    const office = editor.getByRole('textbox', { name: 'Office' });

    await expect.element(office).toBeVisible();
    expect(editor.getByRole('textbox', { name: 'Title' }).elements()).toHaveLength(0);
    // A file that isn’t localized has a single pane, without the preview
    expect(editor.getByRole('group', { name: /Preview/ }).elements()).toHaveLength(0);
    expect(editor.getByRole('radio', { name: 'French' }).elements()).toHaveLength(0);

    await office.click();
    await userEvent.keyboard('Bern');
    await expect.element(office).toHaveValue('Bern');
    expect(entryDraft.current?.companionFiles?.[0].draft.interacted).toBe(true);
    expect(entryDraft.current?.interacted).toBe(true);
    expect(entryDraft.modified).toBe(true);

    await tab('Application').click();
    await expect.element(editor.getByRole('textbox', { name: 'Title' })).toBeVisible();
    await tab('Validity').click();
    await expect.element(office).toHaveValue('Bern');
  });

  test('ends fullscreen mode when the tab of the pane is hidden', async () => {
    const entryDraft = await renderNewEntry();

    await page.getByRole('button', { name: 'Enter Fullscreen' }).click();
    expect(fullscreenPaneId.current).toBe('second-pane-header');

    // The tabs are behind the pane, but the app can show another file
    /** @type {any} */ (entryDraft.current).activeFile = 'validity';
    await expect.poll(() => fullscreenPaneId.current).toBeUndefined();
    expect(document.querySelector('dialog:modal')).toBeNull();

    // A pane of a hidden file can’t be in the mode
    togglePreviewFullscreen('second-pane-header');
    await expect.poll(() => fullscreenPaneId.current).toBeUndefined();
  });

  test('marks and shows the file with an error, and highlights a field in it', async () => {
    const entryDraft = await renderNewEntry();
    const editor = page.getByRole('group', { name: 'Content Editor' });

    await expect.element(tab('Application')).toBeVisible();

    const draft = /** @type {any} */ (entryDraft.current);

    draft.currentValues.en.title = 'Title';
    draft.currentValues.fr.title = 'Titre';
    await validateAndRevealErrors({ draft });

    await expect.element(tab('Validity')).toHaveAttribute('aria-selected', 'true');
    await expect.element(tab('Validity')).toHaveAccessibleName('Validity (error)');

    await tab('Application').click();
    window.postMessage(
      {
        type: 'highlight-editor-field',
        payload: { locale: '_default', keyPath: 'office', file: 'validity' },
      },
      window.location.origin,
    );
    await expect.element(tab('Validity')).toHaveAttribute('aria-selected', 'true');
    await expect.element(editor.getByRole('textbox', { name: 'Office' })).toHaveFocus();

    // Back to a field of the main file
    window.postMessage(
      { type: 'highlight-editor-field', payload: { locale: 'en', keyPath: 'title' } },
      window.location.origin,
    );
    await expect.element(tab('Application')).toHaveAttribute('aria-selected', 'true');
    await expect
      .element(page.getByRole('group', { name: EDIT_ENGLISH }).getByRole('textbox'))
      .toHaveFocus();
  });

  test('has the locales and panes of a localized companion file', async () => {
    await renderNewEntry();
    await tab('Notes').click();

    const editor = page.getByRole('group', { name: 'Content Editor' });

    await expect.element(editor.getByRole('group', { name: EDIT_ENGLISH })).toBeVisible();
    await expect
      .element(editor.getByRole('group', { name: 'Edit \u2068French\u2069 Content' }))
      .toBeVisible();
    expect(editor.getByRole('radio', { name: /^Preview/ }).elements()).toHaveLength(0);
    await editor.getByRole('button', { name: 'Swap Panes' }).click();
    await expect.element(tab('Notes')).toHaveAttribute('aria-selected', 'true');
    // The main file keeps its own panes
    await tab('Application').click();
    await expect.element(editor.getByRole('radio', { name: /^Preview/ })).toBeVisible();
  });

  test('highlights a field in a file that hasn’t been shown', async () => {
    await renderNewEntry();
    await expect.element(tab('Application')).toBeVisible();

    window.postMessage(
      {
        type: 'highlight-editor-field',
        payload: { locale: '_default', keyPath: 'office', file: 'validity' },
      },
      window.location.origin,
    );

    await expect.element(tab('Validity')).toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('textbox', { name: 'Office' })).toHaveFocus();
  });

  test('lists the errors of every file', async () => {
    await renderNewEntry();

    const panel = page.getByRole('group', { name: 'Validation' });

    await page
      .getByRole('radiogroup', { name: 'Sidebar Panels' })
      .getByRole('radio', { name: 'Validation' })
      .click();
    await panel.getByRole('button', { name: 'Validate' }).click();
    await expect.element(panel.getByRole('heading', { name: 'Application' })).toBeVisible();
    await expect.element(panel.getByRole('heading', { name: 'Validity' })).toBeVisible();

    await panel.getByRole('button', { name: /Office/ }).click();
    await expect.element(page.getByRole('textbox', { name: 'Office' })).toHaveFocus();
  });

  test('shows the files of an entry opened again, keeping the tab', async () => {
    const entryDraft = await renderNewEntry();

    await tab('Validity').click();
    await expect.element(page.getByRole('textbox', { name: 'Office' })).toBeVisible();

    const draft = /** @type {any} */ (entryDraft.current);

    recreateDraft({ entryDraft, draft, originalEntry: draft.originalEntry });
    await expect.element(tab('Validity')).toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('textbox', { name: 'Office' })).toHaveValue('');
  });

  test('restores the panes of every file when they’re set up again', async () => {
    await initTestConfig(
      /** @type {any} */ ({ ...CONFIG, i18n: { ...CONFIG.i18n, locales: ['en', 'fr', 'de'] } }),
    );
    selectedCollection.current = getCollection('applications');
    entryEditorSettings.current = { showPreview: false, showSecondPane: true, syncScrolling: true };
    await renderNewEntry();
    await tab('Notes').click();

    const editor = page.getByRole('group', { name: 'Content Editor' });
    const panes = editor.getByRole('group', { name: /^Edit .* Content$/ });

    // French is shown by default
    await expect.element(panes.nth(1)).toHaveAttribute('data-locale', 'fr');
    await panes.nth(1).getByRole('radio', { name: 'German' }).click();
    await expect.element(panes.nth(1)).toHaveAttribute('data-locale', 'de');

    // The panes of the main file and this one are set up at the same time
    entryEditorSettings.current = { ...entryEditorSettings.current, showPreview: true };
    await sleep(100);
    await expect.element(panes.first()).toHaveAttribute('data-locale', 'en');
    await expect.element(panes.nth(1)).toHaveAttribute('data-locale', 'de');
  });

  test('backs up the draft when a companion file alone changes', async () => {
    const { scheduleBackup } = await import('$lib/services/contents/draft/backup');
    const entryDraft = await renderNewEntry();

    await expect.element(tab('Application')).toBeVisible();

    const draft = /** @type {any} */ (entryDraft.current);

    vi.mocked(scheduleBackup).mockClear();
    draft.companionFiles[0].draft.currentValues._default.office = 'Bern';
    flushSync();
    expect(scheduleBackup).toHaveBeenCalled();
  });

  test('works on a small screen', async () => {
    env.isSmallScreen = true;
    env.isLargeScreen = false;

    await renderNewEntry();
    await tab('Validity').click();
    await expect.element(page.getByRole('textbox', { name: 'Office' })).toBeVisible();
  });

  test('clears the fields of every file at once', async () => {
    const entryDraft = await renderNewEntry();

    await tab('Validity').click();
    await page.getByRole('textbox', { name: 'Office' }).click();
    await userEvent.keyboard('Bern');
    await expect.element(page.getByRole('textbox', { name: 'Office' })).toHaveValue('Bern');

    await page.getByRole('button', { name: 'Show Editor Options' }).click();
    await page.getByRole('menuitem', { name: 'Clear All' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Clear All' }).click();

    await expect.element(page.getByRole('textbox', { name: 'Office' })).toHaveValue('');
    expect(entryDraft.current?.companionFiles?.[0].draft.currentValues._default.office).toBe('');
  });
});
