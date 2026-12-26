import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { runAssetCommit } from '$lib/services/assets/data/commit';
import {
  canEditAssetMetadata,
  getAssetMetadataLocales,
  saveAssetMetadata,
} from '$lib/services/assets/data/metadata';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { getAssetMetadataFields } from '$lib/services/assets/metadata-fields';
import { getAssetTagChoices } from '$lib/services/assets/tags';
import { createMockAsset } from '$lib/test/config';

import EditMetadataButton from './edit-metadata-button.svelte';
import MetadataSections from './metadata-sections.svelte';

vi.mock('$lib/services/assets/data/commit', () => ({
  runAssetCommit: vi.fn(async (/** @type {() => Promise<any>} */ action) => {
    await action();

    return { ok: true, cancelled: false, result: undefined, error: undefined };
  }),
}));

vi.mock('$lib/services/assets/tags', async (importOriginal) => ({
  ...(await importOriginal()),
  getAssetTagChoices: vi.fn(() => ({
    options: [{ label: 'Seaside', value: 'sea', searchValue: 'Seaside' }],
    restricted: false,
  })),
  getAssetTagLabels: vi.fn((/** @type {string[]} */ tags) =>
    tags.map((tag) => (tag === 'sea' ? 'Seaside' : tag)),
  ),
}));

vi.mock('$lib/services/assets/metadata-fields', async (importOriginal) => ({
  ...(await importOriginal()),
  getAssetMetadataFields: vi.fn(() => []),
}));

vi.mock('$lib/services/assets/data/metadata', () => ({
  canEditAssetMetadata: vi.fn(() => false),
  getAssetMetadataLocales: vi.fn(() => ['_default']),
  saveAssetMetadata: vi.fn(),
}));

/**
 * Set the metadata of the given asset.
 * @param {string} path Asset path.
 * @param {Record<string, any>} data Metadata.
 */
const setMetadata = (path, data) => {
  assetMetadataFiles.current = [
    {
      path: `.sveltia/media/${path}.json`,
      name: `${path.split('/').pop()}.json`,
      sha: 'abc',
      size: 0,
      text: JSON.stringify(data),
      type: 'assetMetadata',
    },
  ];
};

/**
 * Render the metadata sections of the given asset, along with the Edit Metadata button the info
 * panel shows at its bottom.
 * @param {any} asset Asset.
 * @returns {Promise<{ container: HTMLElement }>} Container of the sections.
 */
const renderPanel = async (asset) => {
  const result = await render(MetadataSections, { asset });

  await render(EditMetadataButton, { asset });

  return result;
};

describe('MetadataSections', () => {
  const asset = createMockAsset({ name: 'barn.jpg' });

  beforeEach(() => {
    vi.mocked(getAssetMetadataFields).mockReturnValue([]);
    vi.mocked(getAssetTagChoices).mockReturnValue({
      options: [{ label: 'Seaside', value: 'sea', searchValue: 'Seaside' }],
      restricted: false,
    });
    vi.mocked(canEditAssetMetadata).mockReturnValue(false);
    vi.mocked(getAssetMetadataLocales).mockReturnValue(['_default']);
  });

  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('shows the credit, source and alternative text', async () => {
    vi.mocked(getAssetMetadataLocales).mockReturnValue(['en', 'ja']);
    setMetadata(asset.path, {
      credit: 'Photo by <a href="https://www.pexels.com/@ana">Ana Lima</a> on Pexels',
      source: { service: 'pexels', id: '101', url: 'https://www.pexels.com/photo/101/' },
      alt: { en: 'A red barn', ja: '赤い納屋' },
    });

    const { container } = await renderPanel(asset);

    await expect.element(page.getByRole('heading', { name: 'Credit' })).toBeInTheDocument();
    // The links open in a new tab rather than leaving the CMS
    await expect
      .element(page.getByRole('link', { name: 'Ana Lima' }))
      .toHaveAttribute('target', '_blank');
    await expect
      .element(page.getByRole('link', { name: 'Pexels' }))
      .toHaveAttribute('href', 'https://www.pexels.com/photo/101/');
    await expect
      .element(page.getByRole('heading', { name: 'Alternative Text' }))
      .toBeInTheDocument();

    const altTexts = [...container.querySelectorAll('bdi[lang]')];

    // Each text is in its language, labeled with the language name rather than its code
    expect(altTexts.map((text) => [text.getAttribute('lang'), text.textContent])).toEqual([
      ['en', 'A red barn'],
      ['ja', '赤い納屋'],
    ]);
    expect(
      altTexts.map((text) => text.parentElement?.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual(['English A red barn', 'Japanese 赤い納屋']);

    const [label] = container.querySelectorAll('.locale');

    // The language name is a pill, and the text keeps its words whole
    expect(getComputedStyle(label).borderStyle).toBe('solid');
    expect(getComputedStyle(label).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(altTexts[0]).wordBreak).toBe('normal');
    // The sections follow the order of the Edit Metadata dialog
    expect([...container.querySelectorAll('h4')].map((heading) => heading.textContent)).toEqual([
      'Alternative Text',
      'Credit',
      'Source',
    ]);
    // Not editable
    expect(page.getByRole('button', { name: 'Edit Metadata' }).elements()).toHaveLength(0);
  });

  test('falls back to the locale code for a language without a name', async () => {
    setMetadata(asset.path, { alt: { l10n: 'A red barn' } });

    const { container } = await renderPanel(asset);

    expect(container.querySelector('.locale')).toHaveTextContent('l10n');
  });

  test('shows the focal point of an image after the tags, before the credit', async () => {
    setMetadata(asset.path, {
      credit: 'Photo by Jane',
      focus: { x: 30, y: 70 },
      alt: { _default: 'A barn' },
    });

    const { container } = await renderPanel(asset);

    await expect.element(page.getByRole('heading', { name: 'Focal Point' })).toBeInTheDocument();
    expect([...container.querySelectorAll('h4')].map((heading) => heading.textContent)).toEqual([
      'Alternative Text',
      'Focal Point',
      'Credit',
    ]);
    expect(container.querySelectorAll('section p')[1]).toHaveTextContent(
      '30% from the left, 70% from the top',
    );
  });

  test('shows nothing for an asset without metadata', async () => {
    const { container } = await renderPanel(asset);

    expect(container.querySelectorAll('section')).toHaveLength(0);
  });

  test('shows a source without a page, and a monolingual alternative text', async () => {
    setMetadata(asset.path, {
      source: { service: 'picsum', id: '1' },
      alt: { _default: 'A barn' },
    });

    const { container } = await renderPanel(asset);

    await expect.element(page.getByRole('heading', { name: 'Source' })).toBeInTheDocument();
    expect(page.getByRole('link').elements()).toHaveLength(0);
    expect(container.textContent).toContain('Lorem Picsum');
    expect(container.querySelector('.locale')).toBeNull();
    expect(container.textContent).toContain('A barn');
  });

  test('edits the credit and alternative text', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    setMetadata(asset.path, { credit: 'Photo by Jane' });

    await renderPanel(asset);
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const save = dialog.getByRole('button', { name: 'Save' });

    await expect
      .element(dialog.getByRole('textbox', { name: 'Credit' }))
      .toHaveValue('Photo by Jane');
    await expect.element(save).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'Alternative Text' }).fill('A barn');
    await expect.element(save).toBeEnabled();
    await save.click();

    await vi.waitFor(() =>
      expect(saveAssetMetadata).toHaveBeenCalledExactlyOnceWith(asset, {
        credit: 'Photo by Jane',
        alt: { _default: 'A barn' },
        description: { _default: '' },
        license: { name: '', url: '' },
        fields: {},
        tags: [],
      }),
    );
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('shows and edits the description and license', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(getAssetMetadataLocales).mockReturnValue(['en', 'ja']);
    setMetadata(asset.path, {
      description: { en: 'A red barn on a hill at dusk' },
      license: { name: 'Pexels License', url: 'https://www.pexels.com/license/' },
    });

    const { container } = await renderPanel(asset);

    await expect.element(page.getByRole('heading', { name: 'Description' })).toBeInTheDocument();
    expect(container.textContent).toContain('A red barn on a hill at dusk');
    await expect
      .element(page.getByRole('link', { name: 'Pexels License' }))
      .toHaveAttribute('href', 'https://www.pexels.com/license/');

    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await dialog
      .getByRole('textbox', { name: 'Description (\u2068Japanese\u2069)' })
      .fill('丘の上の赤い納屋');

    const licenseName = dialog.getByRole('textbox', { name: 'License Name' });
    const licenseURL = dialog.getByRole('textbox', { name: 'License URL' });
    const save = dialog.getByRole('button', { name: 'Save' });

    // A link without a license name, or one that isn’t a web page, would be left out
    await licenseName.fill('');
    await expect.element(save).toBeDisabled();
    await licenseName.fill('CC BY 4.0');
    await expect.element(save).toBeEnabled();
    await licenseURL.fill('creativecommons.org/licenses/by/4.0/');
    await expect.element(save).toBeDisabled();
    await licenseURL.fill('https://creativecommons.org/licenses/by/4.0/');
    await expect.element(save).toBeEnabled();
    await save.click();

    await vi.waitFor(() =>
      expect(saveAssetMetadata).toHaveBeenCalledExactlyOnceWith(asset, {
        credit: '',
        alt: { en: '', ja: '' },
        description: { en: 'A red barn on a hill at dusk', ja: '丘の上の赤い納屋' },
        license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
        fields: {},
        tags: [],
      }),
    );
  });

  test('shows and edits the custom properties', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(getAssetMetadataLocales).mockReturnValue(['en', 'ja']);
    vi.mocked(getAssetMetadataFields).mockReturnValue([
      { name: 'location', label: 'Location', widget: 'string', i18n: true, options: [] },
      { name: 'story', label: 'Story', widget: 'text', i18n: true, options: [] },
      { name: 'notes', label: 'Notes', widget: 'text', i18n: false, options: [] },
      { name: 'year', label: 'Year', widget: 'number', i18n: false, options: [] },
      { name: 'featured', label: 'Featured', widget: 'boolean', i18n: false, options: [] },
      {
        name: 'mood',
        label: 'Mood',
        widget: 'select',
        i18n: false,
        options: [
          { label: 'Calm', value: 'calm' },
          { label: 'Lively', value: 'lively' },
        ],
      },
      { name: 'camera', label: 'Camera', widget: 'string', i18n: false, options: [] },
      // Named like a built-in method
      { name: 'constructor', label: 'Builder', widget: 'string', i18n: false, options: [] },
    ]);
    setMetadata(asset.path, {
      fields: {
        location: { en: 'Hokkaido' },
        year: 2024,
        featured: true,
        mood: 'calm',
        story: 'x',
      },
    });

    const { container } = await renderPanel(asset);

    await expect.element(page.getByRole('heading', { name: 'Location' })).toBeInTheDocument();
    expect(container.textContent).toContain('Hokkaido');
    expect(container.textContent).toContain('2024');
    expect(container.textContent).toContain('Yes');
    expect(container.textContent).toContain('Calm');
    // Nothing to show
    expect(page.getByRole('heading', { name: 'Notes' }).elements()).toHaveLength(0);
    expect(page.getByRole('heading', { name: 'Builder' }).elements()).toHaveLength(0);

    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const save = dialog.getByRole('button', { name: 'Save' });
    const year = dialog.getByRole('textbox', { name: 'Year' });

    await expect.element(year).toHaveValue('2024');
    await expect.element(dialog.getByRole('textbox', { name: 'Builder' })).toHaveValue('');
    await dialog
      .getByRole('textbox', { name: '\u2068Location\u2069 (\u2068Japanese\u2069)' })
      .fill('北海道');
    await dialog
      .getByRole('textbox', { name: '\u2068Story\u2069 (\u2068Japanese\u2069)' })
      .fill('朝');
    await dialog.getByRole('textbox', { name: 'Notes' }).fill('Shot at dawn');
    await dialog.getByRole('textbox', { name: 'Camera' }).fill('X100');
    // A number that can’t be read keeps the dialog from being saved
    await year.fill('two');
    await expect.element(year).toHaveAttribute('aria-invalid', 'true');
    await expect.element(save).toBeDisabled();
    await year.fill('2025');
    await dialog.getByRole('switch', { name: 'Featured' }).click();
    await dialog.getByRole('combobox', { name: 'Mood' }).click();
    await page.getByRole('option', { name: 'Lively' }).click();
    await save.click();

    await vi.waitFor(() =>
      expect(saveAssetMetadata).toHaveBeenCalledExactlyOnceWith(
        asset,
        expect.objectContaining({
          fields: {
            location: { en: 'Hokkaido', ja: '北海道' },
            // Text that wasn’t localized yet is kept in the first locale
            story: { en: 'x', ja: '朝' },
            notes: 'Shot at dawn',
            year: 2025,
            featured: false,
            mood: 'lively',
            camera: 'X100',
          },
        }),
      ),
    );
  });

  test('saves an emptied number as nothing, and leaves an unset switch alone', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(getAssetMetadataFields).mockReturnValue([
      { name: 'year', label: 'Year', widget: 'number', i18n: false, options: [] },
      { name: 'featured', label: 'Featured', widget: 'boolean', i18n: false, options: [] },
      // Localized on a monolingual site
      { name: 'place', label: 'Place', widget: 'string', i18n: true, options: [] },
      { name: 'story', label: 'Story', widget: 'text', i18n: true, options: [] },
    ]);
    setMetadata(asset.path, { fields: { year: 2024, featured: 'yes' } });

    await renderPanel(asset);
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await dialog.getByRole('textbox', { name: 'Year' }).fill('');
    await dialog.getByRole('textbox', { name: 'Place' }).fill('Sapporo');
    await dialog.getByRole('textbox', { name: 'Story' }).fill('At dawn');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await vi.waitFor(() =>
      expect(saveAssetMetadata).toHaveBeenCalledExactlyOnceWith(
        asset,
        expect.objectContaining({
          // The switch left alone isn’t saved
          fields: {
            year: '',
            place: { _default: 'Sapporo' },
            story: { _default: 'At dawn' },
          },
        }),
      ),
    );
  });

  test('keeps an untouched value stored in another shape', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    // Localized text of a property that is no longer localized
    vi.mocked(getAssetMetadataFields).mockReturnValue([
      { name: 'location', label: 'Location', widget: 'string', i18n: false, options: [] },
      // A value that isn’t a number doesn’t keep the dialog from being saved while untouched
      { name: 'year', label: 'Year', widget: 'number', i18n: false, options: [] },
    ]);
    setMetadata(asset.path, { fields: { location: { en: 'Hokkaido' }, year: 'unknown' } });

    await renderPanel(asset);
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    // Shown, so the user sees what they would replace
    await expect.element(dialog.getByRole('textbox', { name: 'Location' })).toHaveValue('Hokkaido');
    await dialog.getByRole('textbox', { name: 'Credit' }).fill('Photo by Jane');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await vi.waitFor(() =>
      expect(saveAssetMetadata).toHaveBeenCalledExactlyOnceWith(
        asset,
        expect.objectContaining({ credit: 'Photo by Jane', fields: {} }),
      ),
    );
  });

  test('shows a stored option that is no longer configured', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(getAssetMetadataFields).mockReturnValue([
      {
        name: 'photo mood',
        label: 'Mood of the photo',
        widget: 'select',
        i18n: false,
        options: [{ label: 'Calm', value: 'calm' }],
      },
    ]);
    setMetadata(asset.path, { fields: { 'photo mood': 'stormy' } });

    await renderPanel(asset);
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    // Labeled even though the property name has a space in it
    const mood = page
      .getByRole('dialog', { name: 'Edit Metadata' })
      .getByRole('combobox', { name: 'Mood of the photo' });

    await expect.element(mood).toMatchTextContent('stormy');
  });

  test('shows a license without a link', async () => {
    setMetadata(asset.path, { license: { name: 'All rights reserved' } });

    const { container } = await renderPanel(asset);

    await expect.element(page.getByRole('heading', { name: 'License' })).toBeInTheDocument();
    expect(page.getByRole('link').elements()).toHaveLength(0);
    expect(container.textContent).toContain('All rights reserved');
  });

  test('shows and edits the tags', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    setMetadata(asset.path, { tags: ['sea', 'barn'] });

    const { container } = await renderPanel(asset);

    await expect.element(page.getByRole('heading', { name: 'Tags' })).toBeInTheDocument();
    expect(container.textContent).toContain('Seaside, barn');

    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const newTag = dialog.getByRole('textbox', { name: 'New Tag' });
    const addTag = dialog.getByRole('button', { name: 'Add Tag' });

    await expect.element(addTag).toBeDisabled();
    await dialog.getByRole('button', { name: /Remove.*barn/ }).click();
    // Typed and added with the Enter key, or the button; a tag the asset has isn’t added twice
    await newTag.fill(' farm ');
    await userEvent.keyboard('{Enter}');
    await expect.element(newTag).toHaveValue('');
    await newTag.fill('sea');
    await addTag.click();
    await newTag.fill('dusk');
    await addTag.click();
    await dialog.getByRole('button', { name: 'Save' }).click();

    await vi.waitFor(() =>
      expect(saveAssetMetadata).toHaveBeenCalledExactlyOnceWith(asset, {
        credit: '',
        alt: { _default: '' },
        description: { _default: '' },
        license: { name: '', url: '' },
        fields: {},
        tags: ['sea', 'farm', 'dusk'],
      }),
    );
  });

  test('offers the tags of the collection alone, if configured', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(getAssetTagChoices).mockReturnValue({ options: [], restricted: true });

    await renderPanel(asset);
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await expect.element(dialog.getByRole('textbox', { name: 'Credit' })).toBeInTheDocument();
    expect(dialog.getByRole('textbox', { name: 'New Tag' }).elements()).toHaveLength(0);
  });

  test('labels the alternative text with the locales of a multilingual site', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(getAssetMetadataLocales).mockReturnValue(['en', 'ja']);

    await renderPanel(asset);
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await expect
      .element(dialog.getByRole('textbox', { name: 'Alternative Text (\u2068Japanese\u2069)' }))
      .toHaveAttribute('lang', 'ja');
  });

  test('opens the dialog again with the edited values when saving fails', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(runAssetCommit).mockResolvedValueOnce({
      ok: false,
      cancelled: false,
      result: undefined,
      error: new Error('Failed'),
    });

    await renderPanel(asset);
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await dialog.getByRole('textbox', { name: 'Credit' }).fill('Photo by Joe');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect
      .element(
        page
          .getByRole('dialog', { name: 'Edit Metadata' })
          .getByRole('textbox', { name: 'Credit' }),
      )
      .toHaveValue('Photo by Joe');
  });

  test('closes the dialog when the commit is cancelled', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(runAssetCommit).mockResolvedValueOnce({
      ok: false,
      cancelled: true,
      result: undefined,
      error: undefined,
    });

    await renderPanel(asset);
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await dialog.getByRole('textbox', { name: 'Credit' }).fill('Photo by Joe');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  });
});
