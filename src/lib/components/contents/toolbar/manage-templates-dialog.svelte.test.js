import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import {
  deleteEntryTemplate,
  findEntryTemplateByLabel,
  renameEntryTemplate,
} from '$lib/services/contents/templates/save';

import ManageTemplatesDialog from './manage-templates-dialog.svelte';

// Holds the reactive template list each test sets
const store = vi.hoisted(() => ({ templates: /** @type {any} */ (undefined) }));

vi.mock('$lib/services/contents/templates', () => ({
  /**
   * Get the templates.
   * @returns {any[]} Templates.
   */
  getEntryTemplates: () => store.templates.list,
}));
vi.mock('$lib/services/contents/templates/save', () => ({
  findEntryTemplateByLabel: vi.fn(),
  renameEntryTemplate: vi.fn(),
  deleteEntryTemplate: vi.fn(),
}));

const dialog = page.getByRole('dialog', { name: 'Manage Templates' });
const renameDialog = page.getByRole('dialog', { name: /^Rename / });
const confirmDialog = page.getByRole('alertdialog', { name: 'Delete Template' });

/**
 * Get a row button.
 * @param {string} action Button text.
 * @param {string} label Template name.
 * @returns {import('vitest/browser').Locator} Button.
 */
const rowButton = (action, label) =>
  dialog.getByRole('button', { name: `${action} \u2068${label}\u2069` });

/**
 * Render the dialog, open.
 * @param {string} [defaultTemplate] Default template ID.
 * @returns {Promise<any>} `$state` props.
 */
const renderDialog = async (defaultTemplate = undefined) => {
  const props = $state({
    open: true,
    collectionName: 'posts',
    defaultTemplate,
    onClose: vi.fn(),
  });

  await render(ManageTemplatesDialog, props);

  return props;
};

describe('ManageTemplatesDialog', () => {
  beforeEach(() => {
    const templates = $state({
      list: [
        { id: 'a', collectionName: 'posts', label: 'Alpha', content: {} },
        { id: 'b', collectionName: 'posts', label: 'Beta', content: {} },
      ],
    });

    store.templates = templates;
    vi.mocked(findEntryTemplateByLabel).mockImplementation((_name, label) =>
      store.templates.list.find(
        (/** @type {any} */ template) => template.label.toLowerCase() === label.toLowerCase(),
      ),
    );
    vi.mocked(renameEntryTemplate).mockImplementation(async ({ template, label }) => {
      store.templates.list = store.templates.list.map((/** @type {any} */ item) =>
        item.id === template.id ? { ...item, label } : item,
      );
    });
    vi.mocked(deleteEntryTemplate).mockImplementation(async (template) => {
      store.templates.list = store.templates.list.filter(
        (/** @type {any} */ { id }) => id !== template.id,
      );
    });
  });

  test('renames a template, rejecting an empty or taken name', async () => {
    await renderDialog();
    await rowButton('Rename', 'Alpha').click();

    const textbox = renameDialog.getByRole('textbox', { name: 'Template Name' });
    const okButton = renameDialog.getByRole('button', { name: 'Rename' });

    await expect.element(textbox).toHaveValue('Alpha');
    await expect.element(okButton).toBeDisabled();

    await textbox.fill(' ');
    await expect.element(renameDialog.getByText('Enter a name.')).toBeVisible();
    await expect.element(okButton).toBeDisabled();

    await textbox.fill('beta');
    await expect
      .element(renameDialog.getByText('Another template already has this name.'))
      .toBeVisible();
    await expect.element(okButton).toBeDisabled();

    await textbox.fill('ALPHA');
    await expect.element(okButton).toBeEnabled();
    await textbox.fill('Gamma');
    await okButton.click();

    await vi.waitFor(() =>
      expect(renameEntryTemplate).toHaveBeenCalledWith(expect.objectContaining({ label: 'Gamma' })),
    );
    await expect.element(rowButton('Rename', 'Gamma')).toHaveFocus();
  });

  test('deletes templates after confirmation, moving the focus', async () => {
    await renderDialog('b');
    await rowButton('Delete', 'Alpha').click();

    await expect.element(confirmDialog).toMatchTextContent('Alpha');
    expect(confirmDialog.getByText(/new entries will start blank/).elements()).toHaveLength(0);
    await confirmDialog.getByRole('button', { name: 'Delete' }).click();
    await expect.element(rowButton('Rename', 'Beta')).toHaveFocus();

    await rowButton('Delete', 'Beta').click();
    await expect.element(confirmDialog).toMatchTextContent(/new entries will start blank/);
    await confirmDialog.getByRole('button', { name: 'Delete' }).click();

    await expect.element(dialog.getByText('There are no templates.')).toHaveFocus();
    expect(dialog.getByRole('listitem').elements()).toHaveLength(0);
  });

  test('shows an error and clears it when reopened', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(deleteEntryTemplate).mockRejectedValue(new Error('Oops'));
    vi.mocked(renameEntryTemplate).mockRejectedValue(new Error('Oops'));

    const props = await renderDialog();

    await rowButton('Delete', 'Alpha').click();
    await confirmDialog.getByRole('button', { name: 'Delete' }).click();
    await expect.element(dialog.getByText(/Couldn’t delete the template/)).toBeVisible();
    await expect.element(rowButton('Delete', 'Alpha')).toHaveFocus();

    await rowButton('Rename', 'Alpha').click();
    await renameDialog.getByRole('textbox').fill('Gamma');
    await renameDialog.getByRole('button', { name: 'Rename' }).click();
    await expect.element(dialog.getByText(/Couldn’t rename the template/)).toBeVisible();
    await expect.element(rowButton('Rename', 'Alpha')).toHaveFocus();

    await dialog.getByRole('button', { name: 'Close' }).click();
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalled());
    props.open = true;
    await expect.element(dialog).toBeVisible();
    expect(dialog.getByText(/Couldn’t rename/).elements()).toHaveLength(0);
    consoleError.mockRestore();
  });

  test('disables the controls while a change is made, and ignores a cancelled commit', async () => {
    const { promise, reject } = Promise.withResolvers();

    vi.mocked(deleteEntryTemplate).mockReturnValue(/** @type {any} */ (promise));
    await renderDialog();
    await rowButton('Delete', 'Alpha').click();
    await confirmDialog.getByRole('button', { name: 'Delete' }).click();

    await expect.element(rowButton('Rename', 'Beta')).toBeDisabled();
    await expect.element(dialog.getByRole('button', { name: 'Close' })).toBeDisabled();

    reject(new Error('commit_cancelled'));
    await expect.element(rowButton('Rename', 'Beta')).toBeEnabled();
    expect(dialog.getByText(/Couldn’t/).elements()).toHaveLength(0);
  });
});
