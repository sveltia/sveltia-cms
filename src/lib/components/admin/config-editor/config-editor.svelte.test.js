import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { rawCmsConfig } from '$lib/services/config';
import { keepDraft } from '$lib/services/config/editor/draft';
import { getContentChanges } from '$lib/services/config/editor/migration/changes';
import { markOrigins } from '$lib/services/config/editor/migration/origins';
import { planMigration } from '$lib/services/config/editor/migration/plan';
import { updateFieldReferences } from '$lib/services/config/editor/migration/references';
import { saveMigration } from '$lib/services/config/editor/migration/save';
import { ConfigFileConflictError, saveConfig } from '$lib/services/config/editor/save';
import { openConfigFile, openConfigFileAt } from '$lib/services/config/editor/session';
import { validateConfig } from '$lib/services/config/editor/validate';
import { getRawConfigSchema } from '$lib/services/config/schema/loader';

import ConfigEditor from './config-editor.svelte';

/**
 * @import { ConfigEditorSession } from '$lib/services/config/editor/session';
 */

const { backend } = vi.hoisted(() => ({
  backend: /** @type {{ current: { isGit: boolean } | undefined }} */ ({ current: undefined }),
}));

vi.mock('$lib/services/backends', async (importOriginal) => ({
  ...(await importOriginal()),
  backend,
}));
vi.mock('$lib/services/config/editor/session', async (importOriginal) => ({
  ...(await importOriginal()),
  openConfigFile: vi.fn(),
  openConfigFileAt: vi.fn(),
}));
vi.mock('$lib/services/config/editor/save', async (importOriginal) => ({
  ...(await importOriginal()),
  saveConfig: vi.fn(),
}));
vi.mock('$lib/services/config/editor/validate', () => ({ validateConfig: vi.fn() }));
vi.mock('$lib/services/config/editor/migration/origins', async (importOriginal) => ({
  ...(await importOriginal()),
  markOrigins: vi.fn(),
}));
vi.mock('$lib/services/config/editor/migration/changes', () => ({ getContentChanges: vi.fn() }));
vi.mock('$lib/services/config/editor/migration/references', () => ({
  updateFieldReferences: vi.fn(),
}));
vi.mock('$lib/services/config/editor/migration/plan', () => ({
  planMigration: vi.fn(),
  isSamePlan: vi.fn(),
}));
vi.mock('$lib/services/config/editor/migration/save', async (importOriginal) => ({
  ...(await importOriginal()),
  saveMigration: vi.fn(),
}));
vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

/**
 * A schema with a few global options and the definition of an entry collection.
 */
const SCHEMA = {
  definitions: {
    CmsConfig: {
      properties: {
        site_url: { type: 'string' },
        load_config_file: { type: 'boolean' },
        logo_url: { type: 'string' },
        media_folder: { type: 'string' },
      },
    },
    EntryCollection: { properties: { name: { type: 'string' } } },
  },
};

const source = {
  url: 'https://example.com/admin/config.yml',
  type: 'application/yaml',
  text: 'site_url: https://example.com\n',
};

const FILE_TEXT = 'site_url: https://example.com\ncollections: []\n';

/**
 * Create a session ready for editing.
 * @param {object} [options] Options.
 * @param {boolean} [options.matched] Whether the file matches the served configuration.
 * @param {boolean} [options.hasComments] Whether the file has comments.
 * @param {string} [options.text] Content of the file.
 * @returns {ConfigEditorSession} Session.
 */
const createReadySession = ({ matched = true, hasComments = false, text = FILE_TEXT } = {}) => ({
  status: 'ready',
  source,
  file: { path: 'static/admin/config.yml', text, matched },
  config: {
    site_url: 'https://example.com',
    collections: [{ name: 'posts', folder: 'content/posts', fields: [] }],
  },
  hasComments,
});

/**
 * Render the editor once the given session is found.
 * @param {ConfigEditorSession} session Session.
 * @returns {Promise<import('vitest-browser-svelte').RenderResult<any>>} Rendered editor.
 */
const renderEditor = async (session) => {
  vi.mocked(openConfigFile).mockResolvedValue(session);

  return render(ConfigEditor, { title: 'CMS Configuration' });
};

const saveButton = page.getByRole('button', { name: 'Save', exact: true });
const discardButton = page.getByRole('button', { name: 'Discard', exact: true });
const siteURL = page.getByRole('textbox', { name: 'site_url' });

/**
 * Dispatch a `beforeunload` event, as closing the page would.
 * @returns {boolean} Whether the browser would ask before leaving the page.
 */
const tryToLeave = () => {
  const event = new Event('beforeunload', { cancelable: true });

  window.dispatchEvent(event);

  return event.defaultPrevented;
};

describe('ConfigEditor', () => {
  beforeEach(() => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    vi.mocked(validateConfig).mockResolvedValue({ errors: [], warnings: [] });
    vi.mocked(getContentChanges).mockReturnValue([]);
    vi.mocked(updateFieldReferences).mockImplementation(({ config }) => ({
      config,
      references: [],
    }));
    vi.mocked(planMigration).mockResolvedValue({
      changes: [{ action: 'update', path: 'content/a.md', data: 'a' }],
      collections: [],
      fileCount: 1,
      skipped: [],
    });
    vi.mocked(saveMigration).mockReset();
    Object.assign(rawCmsConfig, { site_url: 'https://example.com' });
  });

  afterEach(() => {
    // Forget the changes a test leaves, which the next one would get back
    keepDraft({ path: 'static/admin/config.yml', text: FILE_TEXT, matched: true }, undefined);
    backend.current = undefined;
    delete (/** @type {Record<string, any>} */ (rawCmsConfig).site_url);
  });

  test('tells that the file is being looked for', async () => {
    vi.mocked(openConfigFile).mockReturnValue(new Promise(() => {}));
    await render(ConfigEditor, { title: 'CMS Configuration' });

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('Looking for the configuration file in the repository…');
    expect(saveButton.elements()).toHaveLength(0);
  });

  test('shows the configuration as loaded when it can’t be edited', async () => {
    await renderEditor({ status: 'blocked', blocker: 'read_only' });

    await expect
      .element(page.getByText(/You can’t edit the configuration, as you can’t make changes/))
      .toBeVisible();
    await expect
      .element(page.getByRole('blockquote', { name: 'CMS Configuration' }))
      .toHaveTextContent('site_url: https://example.com');
    expect(saveButton.elements()).toHaveLength(0);
  });

  test('asks for the path of a file that can’t be found', async () => {
    await renderEditor({ status: 'not_found', source });

    await expect
      .element(page.getByText(/The configuration file served at/))
      .toMatchTextContent(
        'The configuration file served at \u2068https://example.com/admin/config.yml\u2069 couldn’t be found in the repository.',
      );
    await expect.element(page.getByText(/There is no file at/)).not.toBeInTheDocument();
    await expect.element(page.getByRole('blockquote', { name: 'CMS Configuration' })).toBeVisible();

    const path = page.getByRole('textbox', { name: 'File Path' });
    const open = page.getByRole('button', { name: 'Open' });

    await expect.element(open).toBeDisabled();
    await path.fill('../config.yml');
    await expect.element(open).toBeDisabled();
    // Nor can the form be submitted otherwise
    /** @type {HTMLFormElement} */ (open.element().closest('form')).requestSubmit();
    expect(openConfigFileAt).not.toHaveBeenCalled();

    // There is no file at the path entered
    vi.mocked(openConfigFileAt).mockResolvedValueOnce({
      status: 'not_found',
      source,
      path: 'admin/config.yml',
    });
    await path.fill(' /admin/config.yml ');
    await open.click();
    expect(openConfigFileAt).toHaveBeenCalledExactlyOnceWith(source, 'admin/config.yml');
    await expect
      .element(page.getByText(/There is no file at/))
      .toMatchTextContent('There is no file at \u2068admin/config.yml\u2069.');

    // The file is found
    vi.mocked(openConfigFileAt).mockResolvedValueOnce(createReadySession());
    await path.fill('static/admin/config.yml');
    await open.click();
    await expect
      .element(page.getByText(/Editing/))
      .toHaveTextContent('Editing “\u2068static/admin/config.yml\u2069”');
  });

  test('refuses a file with YAML aliases', async () => {
    const { file } = /** @type {any} */ (createReadySession());

    await renderEditor({ status: 'aliases', source, file });

    await expect
      .element(page.getByText(/uses YAML aliases/))
      .toMatchTextContent('“\u2068static/admin/config.yml\u2069” uses YAML aliases');
    await expect.element(page.getByRole('blockquote', { name: 'CMS Configuration' })).toBeVisible();
  });

  test('refuses a file that can’t be read', async () => {
    const { file } = /** @type {any} */ (createReadySession());

    await renderEditor({ status: 'invalid', source, file });

    await expect.element(page.getByText(/can’t be read as a configuration file/)).toBeVisible();
    expect(saveButton.elements()).toHaveLength(0);
  });

  test('edits the global settings and the collections in tabs', async () => {
    await renderEditor(createReadySession());

    await expect
      .element(page.getByText(/Editing/))
      .toHaveTextContent('Editing “\u2068static/admin/config.yml\u2069”');
    await expect.element(saveButton).toBeDisabled();
    await expect.element(discardButton).toBeDisabled();

    const globalTab = page.getByRole('tab', { name: 'Global Settings' });
    const assetsTab = page.getByRole('tab', { name: 'Assets' });
    const collectionsTab = page.getByRole('tab', { name: 'Collections' });

    await expect.element(globalTab).toHaveAttribute('aria-selected', 'true');
    await expect.element(siteURL).toHaveValue('https://example.com');
    // The options only `CMS.init()` takes, and the replaced ones, are left out
    await expect
      .element(page.getByRole('combobox', { name: 'load_config_file' }))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole('textbox', { name: 'logo_url' })).not.toBeInTheDocument();

    // The asset options have a tab of their own
    await expect
      .element(page.getByRole('textbox', { name: 'media_folder' }))
      .not.toBeInTheDocument();
    await assetsTab.click();
    await expect.element(assetsTab).toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('textbox', { name: 'media_folder' })).toBeVisible();

    await collectionsTab.click();
    await expect.element(collectionsTab).toHaveAttribute('aria-selected', 'true');
    await expect.element(globalTab).toHaveAttribute('aria-selected', 'false');
    await expect
      .element(
        page.getByRole('listbox', { name: 'Collections' }).getByRole('option', { name: 'posts' }),
      )
      .toBeVisible();

    // The backend options are behind a warning
    const backendTab = page.getByRole('tab', { name: 'Backend' });

    await backendTab.click();
    await expect.element(backendTab).toHaveAttribute('aria-selected', 'true');
    await expect
      .element(page.getByRole('tabpanel', { name: 'Backend' }))
      .toMatchTextContent(/which repository to use and how to sign in/);

    await globalTab.click();
    await expect.element(globalTab).toHaveAttribute('aria-selected', 'true');
  });

  test('opens a fieldset included in a collection', async () => {
    const session = /** @type {any} */ (createReadySession());

    session.config.fieldsets = { link: [{ name: 'url' }], seo: [{ name: 'description' }] };
    session.config.collections[0].fields = [{ include: 'seo' }];
    await renderEditor(session);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await page.getByRole('treeitem', { name: 'seo Fieldset' }).click();
    await page.getByRole('button', { name: 'Edit Fieldset' }).click();

    await expect
      .element(page.getByRole('tab', { name: 'Fieldsets' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect
      .element(page.getByRole('option', { name: 'seo' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('treeitem', { name: 'description string' })).toBeVisible();

    // Another one can be selected from there
    await page.getByRole('option', { name: 'link' }).click();
    await expect.element(page.getByRole('treeitem', { name: 'url string' })).toBeVisible();
    await expect.element(saveButton).toBeDisabled();
  });

  test('asks before editing a file that differs from the served configuration, in Git', async () => {
    backend.current = { isGit: true };
    await renderEditor(createReadySession({ matched: false }));

    await expect
      .element(page.getByText(/is different from the configuration the site serves/))
      .toMatchTextContent(/maybe because a change hasn’t been deployed yet/);
    await expect.element(siteURL).not.toBeInTheDocument();
    expect(saveButton.elements()).toHaveLength(0);

    await page.getByRole('button', { name: 'Edit' }).click();
    await expect.element(siteURL).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    await expect.element(saveButton).toBeDisabled();
  });

  test('asks before editing a file that differs from the served configuration, locally', async () => {
    await renderEditor(createReadySession({ matched: false }));

    await expect
      .element(page.getByText(/is different from the configuration the site serves/))
      .toMatchTextContent(/Make sure it’s the right file before you edit it/);
  });

  test('saves the configuration, unless it has errors', async () => {
    await renderEditor(createReadySession());
    await siteURL.fill('https://example.org');
    await expect.element(saveButton).toBeEnabled();

    vi.mocked(validateConfig).mockResolvedValueOnce({ errors: ['Bad thing.'], warnings: [] });
    await saveButton.click();
    await expect
      .element(page.getByRole('alert').filter({ hasText: 'has errors' }))
      .toMatchTextContent('The configuration can’t be saved, as it has errors. Bad thing.');
    expect(validateConfig).toHaveBeenCalledExactlyOnceWith({
      site_url: 'https://example.org',
      collections: [{ name: 'posts', folder: 'content/posts', fields: [] }],
    });
    expect(saveConfig).not.toHaveBeenCalled();

    // Saving reloads the CMS once it’s done, so it’s left pending
    vi.mocked(saveConfig).mockReturnValueOnce(new Promise(() => {}));
    await saveButton.click();
    await expect.element(page.getByRole('status')).toHaveTextContent('Saving the configuration…');
    await expect.element(page.getByText('Bad thing.')).not.toBeInTheDocument();
    await expect.element(saveButton).toBeDisabled();
    await expect.element(discardButton).toBeDisabled();
    expect(saveConfig).toHaveBeenCalledExactlyOnceWith({
      source,
      file: expect.objectContaining({ path: 'static/admin/config.yml', text: FILE_TEXT }),
      config: {
        site_url: 'https://example.org',
        collections: [{ name: 'posts', folder: 'content/posts', fields: [] }],
      },
    });
  });

  test('warns that the comments in the file will be lost', async () => {
    await renderEditor(createReadySession({ hasComments: true }));
    await siteURL.fill('https://example.org');
    await saveButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Save' });

    await expect
      .element(dialog)
      .toMatchTextContent(
        '“\u2068static/admin/config.yml\u2069” has comments, which will be lost when it’s saved. Save anyway?',
      );
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(saveConfig).not.toHaveBeenCalled();

    vi.mocked(saveConfig).mockReturnValueOnce(new Promise(() => {}));
    await saveButton.click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => saveConfig).toHaveBeenCalledOnce();
  });

  test('tells when the file has changed in the meantime', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(saveConfig).mockRejectedValueOnce(new ConfigFileConflictError());
    await renderEditor(createReadySession());
    await siteURL.fill('https://example.org');
    await saveButton.click();

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/has changed in the repository since you opened it/);
    expect(consoleError).toHaveBeenCalledOnce();
    // The user can try again
    await expect.element(saveButton).toBeEnabled();
    consoleError.mockRestore();
  });

  test('tells when the file can’t be saved', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(saveConfig).mockRejectedValueOnce(new Error('Network error'));
    await renderEditor(createReadySession());
    await siteURL.fill('https://example.org');
    await saveButton.click();

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('The configuration couldn’t be saved.');

    // The error goes along with the changes
    await discardButton.click();
    await page
      .getByRole('alertdialog', { name: 'Discard' })
      .getByRole('button', { name: 'Discard' })
      .click();
    await expect.element(siteURL).toHaveValue('https://example.com');
    await expect
      .element(page.getByText('The configuration couldn’t be saved.'))
      .not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  test('discards the changes once confirmed', async () => {
    await renderEditor(createReadySession());
    await siteURL.fill('https://example.org');

    vi.mocked(validateConfig).mockResolvedValueOnce({ errors: ['Bad thing.'], warnings: [] });
    await saveButton.click();
    await expect.element(page.getByText('Bad thing.')).toBeVisible();

    await discardButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Discard' });

    await expect
      .element(dialog)
      .toMatchTextContent('Discard the changes made to the configuration?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(siteURL).toHaveValue('https://example.org');

    await discardButton.click();
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect.element(siteURL).toHaveValue('https://example.com');
    await expect.element(page.getByText('Bad thing.')).not.toBeInTheDocument();
    await expect.element(saveButton).toBeDisabled();
  });

  test('starts the global settings afresh once the changes are discarded', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue({
      definitions: {
        ...SCHEMA.definitions,
        CmsConfig: {
          properties: { site_url: { type: 'string' }, note: { type: ['string', 'boolean'] } },
        },
      },
    });
    await renderEditor(createReadySession());

    const note = page.getByRole('combobox', { name: 'note' });

    // A choice kept by its input, not by the configuration
    await siteURL.fill('https://example.org');
    await note.click();
    await page.getByRole('option', { name: 'Text' }).click();
    await expect.element(page.getByRole('textbox', { name: 'note' })).toBeVisible();

    await discardButton.click();
    await page
      .getByRole('alertdialog', { name: 'Discard' })
      .getByRole('button', { name: 'Discard' })
      .click();
    await expect.element(note).toHaveTextContent('Default');
    await expect.element(page.getByRole('textbox', { name: 'note' })).not.toBeInTheDocument();
  });

  test('asks before the page with changes is closed', async () => {
    await renderEditor(createReadySession());
    expect(tryToLeave()).toBe(false);

    await siteURL.fill('https://example.org');
    await expect.poll(tryToLeave).toBe(true);

    await discardButton.click();
    await page
      .getByRole('alertdialog', { name: 'Discard' })
      .getByRole('button', { name: 'Discard' })
      .click();
    await expect.poll(tryToLeave).toBe(false);
  });

  test('compares a date in the configuration as it is, without changes', async () => {
    const session = createReadySession();

    // A TOML date is a `Date` subclass, which the draft keeps rather than proxies
    Object.assign(/** @type {any} */ (session).config, { date: new Date('2026-01-01') });
    await renderEditor(session);
    await expect.element(siteURL).toHaveValue('https://example.com');
    await expect.element(saveButton).toBeDisabled();
    expect(tryToLeave()).toBe(false);

    await siteURL.fill('https://example.org');
    await expect.element(saveButton).toBeEnabled();
  });

  test('forgets the kept changes once they’re discarded', async () => {
    vi.mocked(openConfigFile).mockResolvedValue(createReadySession());

    const first = await render(ConfigEditor, { title: 'CMS Configuration' });

    await siteURL.fill('https://example.org');
    first.unmount();

    const second = await render(ConfigEditor, { title: 'CMS Configuration' });

    await expect.element(siteURL).toHaveValue('https://example.org');
    await discardButton.click();
    await page
      .getByRole('alertdialog', { name: 'Discard' })
      .getByRole('button', { name: 'Discard' })
      .click();
    await expect.element(siteURL).toHaveValue('https://example.com');
    second.unmount();

    await render(ConfigEditor, { title: 'CMS Configuration' });
    await expect.element(siteURL).toHaveValue('https://example.com');
  });

  test('keeps the changes when the section is left, for as long as the file is the same', async () => {
    vi.mocked(openConfigFile).mockResolvedValue(createReadySession());

    const { unmount } = await render(ConfigEditor, { title: 'CMS Configuration' });

    await siteURL.fill('https://example.org');
    unmount();

    // The changes are back once the section is opened again
    const second = await render(ConfigEditor, { title: 'CMS Configuration' });

    await expect.element(siteURL).toHaveValue('https://example.org');
    await expect
      .element(page.getByRole('main'))
      .toMatchTextContent('The changes you made earlier and haven’t saved yet have been restored.');
    second.unmount();

    // Including for a file that differs from the served configuration, which needn’t be confirmed
    // again
    const third = await renderEditor(createReadySession({ matched: false }));

    await expect.element(siteURL).toHaveValue('https://example.org');
    await expect.element(page.getByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    third.unmount();

    // But not for a file changed since
    await renderEditor(createReadySession({ text: 'site_url: x\n' }));
    await expect.element(siteURL).toHaveValue('https://example.com');
  });

  test('offers to update the content files along with the configuration', async () => {
    const change = {
      id: 'a',
      type: /** @type {const} */ ('rename'),
      collectionName: 'posts',
      path: [],
      key: 'a',
      newKey: 'b',
      label: 'a',
      newLabel: 'b',
    };

    vi.mocked(getContentChanges).mockReturnValue([change]);
    vi.mocked(updateFieldReferences).mockImplementation(({ config }) => ({
      config: { ...config, app_title: 'Updated' },
      references: [{ option: 'collections.posts.summary', from: '{{a}}', to: '{{b}}' }],
    }));
    await renderEditor(createReadySession({ hasComments: true }));
    expect(markOrigins).toHaveBeenCalledOnce();
    await siteURL.fill('https://example.org');
    await saveButton.click();

    const dialog = page.getByRole('dialog', { name: 'Update Content' });

    await expect.element(dialog.getByText(/has comments, which will be lost/)).toBeVisible();
    await expect.element(dialog.getByText('collections.posts.summary')).toBeVisible();
    // The configuration checked and saved is the updated one
    expect(validateConfig).toHaveBeenCalledWith(expect.objectContaining({ app_title: 'Updated' }));

    // Saving reloads the CMS once it’s done, so it’s left pending
    vi.mocked(saveMigration).mockReturnValueOnce(new Promise(() => {}));
    await dialog.getByRole('button', { name: 'Save and Update Content' }).click();
    await expect.poll(() => saveMigration).toHaveBeenCalledOnce();
    expect(vi.mocked(saveMigration).mock.calls[0][0]).toMatchObject({
      config: { app_title: 'Updated' },
      changes: [change],
    });
    await expect.element(page.getByText('Saving the configuration…').first()).toBeInTheDocument();
    expect(tryToLeave()).toBe(false);
    expect(saveConfig).not.toHaveBeenCalled();
  });

  test('stays editable when the content can’t be saved, or saves the configuration only', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(getContentChanges).mockReturnValue([
      { id: 'a', type: 'rename', collectionName: 'posts', path: [], key: 'a', label: 'a' },
    ]);
    vi.mocked(saveMigration).mockRejectedValueOnce(new Error('No'));
    await renderEditor(createReadySession());
    await siteURL.fill('https://example.org');
    await saveButton.click();

    const dialog = page.getByRole('dialog', { name: 'Update Content' });

    await dialog.getByRole('button', { name: 'Save and Update Content' }).click();
    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent('The configuration and content couldn’t be saved.');
    await expect.element(page.getByText('Saving the configuration…')).not.toBeInTheDocument();

    vi.mocked(saveConfig).mockReturnValueOnce(new Promise(() => {}));
    await dialog.getByRole('button', { name: 'Save Configuration Only' }).click();
    await expect.poll(() => saveConfig).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});
