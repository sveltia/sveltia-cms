import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { setHeldValue } from '$lib/services/contents/draft/held-values';
import {
  findEntryTemplateByLabel,
  hasUnsavableTemplateReferences,
  saveEntryTemplate,
} from '$lib/services/contents/templates/save';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import SaveTemplateDialog from './save-template-dialog.svelte';

vi.mock('$lib/services/contents/templates/save', () => ({
  findEntryTemplateByLabel: vi.fn(),
  hasUnsavableTemplateReferences: vi.fn(),
  saveEntryTemplate: vi.fn(),
}));

/**
 * Render the dialog, open.
 * @returns {Promise<{ draft: any, props: any }>} Draft and the `$state` props.
 */
const renderDialog = async () => {
  const draft = createMockDraft({ values: { _default: { title: 'Hello' } } });
  const props = $state({ open: true, saving: false, onClose: vi.fn() });

  await renderWithDraft(SaveTemplateDialog, { draft, props });

  return { draft, props };
};

const dialog = page.getByRole('dialog', { name: 'Save as Template' });
const textbox = dialog.getByRole('textbox', { name: 'Template Name' });

describe('SaveTemplateDialog', () => {
  beforeEach(() => {
    vi.mocked(findEntryTemplateByLabel).mockReturnValue(undefined);
    vi.mocked(hasUnsavableTemplateReferences).mockReturnValue(false);
    vi.mocked(saveEntryTemplate).mockResolvedValue(undefined);
  });

  test('saves the entry with the entered name', async () => {
    const { draft, props } = await renderDialog();
    const okButton = dialog.getByRole('button', { name: 'Save' });

    await expect.element(okButton).toBeDisabled();
    await textbox.fill('   ');
    await expect.element(okButton).toBeDisabled();
    expect(dialog.getByRole('status').elements()).toHaveLength(0);

    await textbox.fill(' Review ');
    await okButton.click();

    await vi.waitFor(() =>
      expect(saveEntryTemplate).toHaveBeenCalledWith({ draft, label: 'Review' }),
    );
    await expect.poll(() => getShownToastText('success')).toContain('Template saved.');
    expect(props.saving).toBe(false);
    expect(props.onClose).toHaveBeenCalled();
  });

  test('says that a template is replaced, and that some files are left out', async () => {
    vi.mocked(findEntryTemplateByLabel).mockImplementation((_name, label) =>
      label === 'Review' ? /** @type {any} */ ({ id: 'review', label }) : undefined,
    );
    vi.mocked(hasUnsavableTemplateReferences).mockReturnValue(true);
    await renderDialog();

    await expect.element(dialog.getByText(/won’t be included/)).toBeVisible();
    await textbox.fill('Review');
    await expect.element(dialog.getByText(/It will be replaced/)).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Replace' })).toBeEnabled();
  });

  test('says that a change held back by the editor is left out', async () => {
    const { draft } = await renderDialog();

    await expect.element(textbox).toBeVisible();
    expect(dialog.getByText(/It won’t be included/).elements()).toHaveLength(0);
    setHeldValue({ draft, locale: '_default', keyPath: 'body', value: '<script>a()</script>' });
    await expect.element(dialog.getByText(/It won’t be included/)).toBeVisible();
  });

  test('submits with the Enter key, and reports a failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(saveEntryTemplate).mockRejectedValue(new Error('Oops'));
    await renderDialog();
    await textbox.fill('Review');
    await userEvent.keyboard('{Enter}');

    await expect
      .poll(() => getShownToastText('error'))
      .toContain('Couldn’t save the template. Please try again.');
    await waitForToastsToHide();
    consoleError.mockRestore();
  });

  test('reports nothing when the commit is cancelled', async () => {
    vi.mocked(saveEntryTemplate).mockRejectedValue(new Error('commit_cancelled'));

    const { props } = await renderDialog();

    await textbox.fill('Review');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await vi.waitFor(() => expect(saveEntryTemplate).toHaveBeenCalled());
    await vi.waitFor(() => expect(props.saving).toBe(false));
    expect(getShownToastText('success')).toBeUndefined();
    expect(getShownToastText('error')).toBeUndefined();
  });

  test('starts with an empty name each time', async () => {
    const { props } = await renderDialog();

    await textbox.fill('Review');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();

    props.open = true;
    await expect.element(textbox).toHaveValue('');
    expect(saveEntryTemplate).not.toHaveBeenCalled();
  });
});
