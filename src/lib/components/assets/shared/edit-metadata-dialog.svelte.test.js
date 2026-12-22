import { describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { AssetMetadataForm } from '$lib/services/assets/data/metadata-form.svelte';
import { getAssetTagChoices } from '$lib/services/assets/tags';
import { analyzeImage } from '$lib/services/integrations/ai/image-analysis';
import { createMockImageFile } from '$lib/test/config';

import EditMetadataDialog from './edit-metadata-dialog.svelte';

vi.mock('$lib/services/integrations/ai/image-analysis', () => ({ analyzeImage: vi.fn() }));
vi.mock('$lib/services/assets/tags', async (importOriginal) => ({
  ...(await importOriginal()),
  getAssetTagChoices: vi.fn(() => ({ options: [], restricted: true })),
}));

describe('EditMetadataDialog', () => {
  /**
   * Create the values of the dialog.
   * @returns {AssetMetadataForm} Form.
   */
  const createForm = () =>
    new AssetMetadataForm({
      metadata: { credit: 'Photo by Jane', alt: { en: 'A barn' } },
      fields: [{ name: 'year', label: 'Year', widget: 'number', i18n: false, options: [] }],
      locales: ['en', 'ja'],
    });

  test('shows the values of the form, and saves them once edited', async () => {
    const onSave = vi.fn(() => true);

    await render(EditMetadataDialog, { open: true, form: createForm(), onSave });

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const save = dialog.getByRole('button', { name: 'Save' });

    await expect
      .element(dialog.getByRole('textbox', { name: 'Credit' }))
      .toHaveValue('Photo by Jane');
    await expect
      .element(dialog.getByRole('textbox', { name: 'Alternative Text (\u2068English\u2069)' }))
      .toHaveValue('A barn');
    await expect.element(save).toBeDisabled();

    await dialog.getByRole('textbox', { name: 'Year' }).fill('1902');
    await save.click();

    await vi.waitFor(() =>
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ credit: 'Photo by Jane', fields: { year: 1902 } }),
      ),
    );
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('falls back to the locale code for a language without a name', async () => {
    const form = new AssetMetadataForm({
      metadata: { alt: { l10n: 'A barn' } },
      fields: [],
      locales: ['en', 'l10n'],
    });

    await render(EditMetadataDialog, { open: true, form, onSave: vi.fn() });

    await expect
      .element(page.getByRole('textbox', { name: 'Alternative Text (\u2068l10n\u2069)' }))
      .toHaveValue('A barn');
  });

  test('adds a new tag with the Enter key', async () => {
    vi.mocked(getAssetTagChoices).mockReturnValue({ options: [], restricted: false });

    const form = createForm();

    await render(EditMetadataDialog, { open: true, form, onSave: vi.fn() });
    await page.getByRole('textbox', { name: 'New Tag' }).click();
    await userEvent.keyboard('sea');
    expect(form.tags).toEqual([]);
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => form.tags).toEqual(['sea']);
  });

  test('generates the text, tags and focal point of an image', async () => {
    vi.mocked(getAssetTagChoices).mockReturnValue({
      options: [{ label: 'Farm', value: 'farm', searchValue: 'farm' }],
      restricted: false,
    });

    const form = createForm();
    const file = await createMockImageFile();

    await render(EditMetadataDialog, { open: true, form, onSave: vi.fn() });

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    /**
     * Get the Generate button of a property.
     * @param {string} label Label.
     * @returns {import('vitest/browser').Locator} Button.
     */
    const getButton = (label) =>
      dialog.getByRole('button', { name: `Generate \u2068${label}\u2069 with AI` });

    await expect.element(dialog.getByRole('textbox', { name: 'Credit' })).toBeVisible();
    // Not an image, or not retrieved yet
    expect(getButton('Tags').elements()).toHaveLength(0);
    form.imageSrc = URL.createObjectURL(file);

    vi.mocked(analyzeImage).mockResolvedValueOnce({ en: 'A red barn', ja: '赤い納屋' });
    await getButton('Alternative Text').click();
    await expect.poll(() => form.alt).toEqual({ en: 'A red barn', ja: '赤い納屋' });

    const [getImage, request] = vi.mocked(analyzeImage).mock.calls[0];

    expect(request).toEqual({ property: 'alt', locales: ['en', 'ja'] });
    expect((await getImage()).size).toBe(file.size);

    vi.mocked(analyzeImage).mockResolvedValueOnce({ ja: '説明' });
    await getButton('Description').click();
    await expect.poll(() => form.description).toEqual({ en: '', ja: '説明' });

    form.tags = ['farm'];
    vi.mocked(analyzeImage).mockResolvedValueOnce(['farm', 'barn']);
    await getButton('Tags').click();
    await expect.poll(() => form.tags).toEqual(['farm', 'barn']);
    expect(vi.mocked(analyzeImage).mock.calls[2][1]).toEqual({
      property: 'tags',
      choices: [{ label: 'Farm', value: 'farm' }],
      restricted: false,
    });

    vi.mocked(analyzeImage).mockResolvedValueOnce({ x: 20, y: 30 });
    await getButton('Focal Point').click();
    await expect.poll(() => form.focus).toEqual({ x: 20, y: 30 });
  });

  test('generates everything missing at once', async () => {
    vi.mocked(getAssetTagChoices).mockReturnValue({ options: [], restricted: true });

    const form = createForm();

    form.imageSrc = URL.createObjectURL(await createMockImageFile());
    await render(EditMetadataDialog, { open: true, form, onSave: vi.fn() });

    const button = page.getByRole('button', { name: 'Generate All with AI' });

    vi.mocked(analyzeImage).mockResolvedValueOnce({
      alt: { ja: '納屋' },
      description: { en: 'A red barn', ja: '赤い納屋' },
      focus: { x: 20, y: 30 },
    });
    await button.click();
    await expect.poll(() => form.focus).toEqual({ x: 20, y: 30 });
    expect(form.alt).toEqual({ en: 'A barn', ja: '納屋' });
    expect(analyzeImage).toHaveBeenCalledExactlyOnceWith(form.getImage, {
      property: 'all',
      requests: [
        { property: 'alt', locales: ['ja'] },
        { property: 'description', locales: ['en', 'ja'] },
        { property: 'focus' },
      ],
    });
    // Nothing is missing any more
    await expect.element(button).toBeDisabled();
  });

  test('sets the focal point of an image, after the tags', async () => {
    const onSave = vi.fn(() => true);
    const form = createForm();

    form.imageSrc = URL.createObjectURL(await createMockImageFile());

    const { container } = await render(EditMetadataDialog, { open: true, form, onSave });
    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const slider = dialog.getByRole('slider', { name: 'Focal Point' });

    await expect.element(slider).toBeVisible();

    const labels = [...container.ownerDocument.querySelectorAll('.field > .label')].map((label) =>
      // Without the icon of the Generate button
      label.textContent?.replace('auto_awesome', '').trim(),
    );

    // After the tags, before the credit
    expect(labels.slice(labels.indexOf('Tags'), labels.indexOf('Credit') + 1)).toEqual([
      'Tags',
      'Focal Point',
      'Credit',
    ]);

    /** @type {HTMLElement} */ (slider.element()).focus();
    await userEvent.keyboard('{End}');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await vi.waitFor(() =>
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ focus: { x: 100, y: 50 } }),
      ),
    );
  });

  test('leaves out the focal point of an image the browser can’t show', async () => {
    const form = createForm();

    // Like a TIFF image, which Chromium can’t decode
    form.imageSrc = URL.createObjectURL(new Blob(['not an image'], { type: 'image/tiff' }));
    await render(EditMetadataDialog, { open: true, form, onSave: vi.fn() });

    await expect.element(page.getByRole('dialog', { name: 'Edit Metadata' })).toBeVisible();
    await expect.poll(() => form.imageSrc).toBe(undefined);
    expect(page.getByRole('slider').elements()).toHaveLength(0);
    expect(page.getByText('Focal Point').elements()).toHaveLength(0);
  });

  test('offers no focal point for a file that isn’t an image', async () => {
    await render(EditMetadataDialog, { open: true, form: createForm(), onSave: vi.fn() });

    await expect.element(page.getByRole('dialog', { name: 'Edit Metadata' })).toBeVisible();
    expect(page.getByRole('slider').elements()).toHaveLength(0);
  });

  test('opens again with the edited values when saving fails', async () => {
    const onSave = vi.fn(async () => false);
    const form = createForm();

    await render(EditMetadataDialog, { open: true, form, okLabel: 'Apply', onSave });

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const credit = dialog.getByRole('textbox', { name: 'Credit' });

    await credit.fill('Photo by Joe');
    await dialog.getByRole('button', { name: 'Apply' }).click();

    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    await expect.element(credit).toHaveValue('Photo by Joe');
    expect(form.credit).toBe('Photo by Joe');
  });
});
