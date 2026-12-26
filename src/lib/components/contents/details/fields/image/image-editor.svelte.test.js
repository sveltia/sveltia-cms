import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import FieldEditor from '$lib/components/contents/details/editor/field-editor.svelte';
import { globalAssetFolder } from '$lib/services/assets/folders';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { expandImageField } from '$lib/services/config/image-fields';
import { validateEntry } from '$lib/services/contents/draft/validate';
import { awaitPendingFieldUpdates } from '$lib/services/contents/editor/pending';
import { getImageInfo } from '$lib/services/contents/fields/image/info';
import { analyzeImage } from '$lib/services/integrations/ai/image-analysis';
import { env } from '$lib/services/user/env.svelte';
import { getGitHash } from '$lib/services/utils/file';
import { createMockAsset, createMockImageFile, initTestConfig, setAssets } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { createFileDropEvent } from '$lib/test/drop';

vi.mock('$lib/services/contents/fields/image/info', { spy: true });
vi.mock('$lib/services/integrations/ai/image-analysis', () => ({ analyzeImage: vi.fn() }));

/**
 * Render the field.
 * @param {object} [args] Arguments.
 * @param {Record<string, any>} [args.options] Field options.
 * @param {Record<string, Record<string, any>>} [args.values] Flattened values in each locale.
 * @param {string} [args.locale] Locale shown.
 * @returns {Promise<{ draft: any, values: any, container: HTMLElement, entryDraft: any }>} Draft,
 * the values of the locale, the container and the draft state.
 */
const renderField = async ({
  options = {},
  values = { _default: {} },
  locale = Object.keys(values)[0],
} = {}) => {
  const rawField = { name: 'cover', widget: 'image', fields: ['src', 'alt'], ...options };
  const locales = Object.keys(values);

  const i18n =
    locales.length > 1
      ? { i18nEnabled: true, allLocales: locales, initialLocales: locales, defaultLocale: 'en' }
      : {};

  // The subfields are looked up through the collection
  await initTestConfig({
    ...(locales.length > 1
      ? { i18n: { structure: 'multiple_files', locales, default_locale: 'en' } }
      : {}),
    collections: [
      {
        name: 'posts',
        folder: 'content/posts',
        i18n: locales.length > 1,
        fields: [/** @type {any} */ (structuredClone(rawField))],
      },
    ],
  });

  const fieldConfig = expandImageField(rawField);
  const draft = createMockDraft({ fields: [fieldConfig], values, i18n });

  const { container, entryDraft } = await renderWithDraft(FieldEditor, {
    draft,
    props: { locale, keyPath: 'cover', typedKeyPath: 'cover', fieldConfig },
  });

  return { draft, values: draft.currentValues[locale], container, entryDraft };
};

/**
 * Drop a file on the field.
 * @param {HTMLElement} container Container.
 * @param {File} file File.
 */
const dropFile = (container, file) => {
  /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
    createFileDropEvent([file]),
  );
};

describe('ImageEditor', () => {
  beforeEach(async () => {
    await initTestConfig();
    env.hasMouse = true;
    assetMetadataFiles.current = [];
    setAssets([
      createMockAsset({
        name: 'photo.png',
        file: await createMockImageFile(),
        asset: { folder: globalAssetFolder.current },
      }),
    ]);
  });

  test('shows the properties once an image is selected, and removes them with it', async () => {
    const { values, container } = await renderField({
      options: { required: false, fields: ['src', 'alt', 'width', 'height'] },
      values: { _default: { cover: null } },
    });

    await expect.element(page.getByRole('textbox', { name: 'Alt Text' })).not.toBeInTheDocument();

    dropFile(container, await createMockImageFile({ name: 'new.png', width: 40, height: 30 }));

    await expect.element(page.getByRole('textbox', { name: 'Alt Text' })).toBeVisible();
    expect(values['cover.src']).toMatch(/^blob:/);
    expect(values).toMatchObject({ 'cover.alt': '', 'cover.width': 40, 'cover.height': 30 });
    expect(values).not.toHaveProperty('cover');

    await userEvent.click(page.getByRole('button', { name: 'Remove Image' }));
    await expect.element(page.getByRole('textbox', { name: 'Alt Text' })).not.toBeInTheDocument();
    expect({ ...values }).toEqual({ cover: null });
  });

  test('shows the properties of a video', async () => {
    const { values } = await renderField({
      options: { widget: 'video', required: false, fields: ['src', 'title', 'duration'] },
      values: {
        _default: {
          'cover.src': 'https://example.com/a.mp4',
          'cover.title': 'Barn',
          'cover.duration': 12,
        },
      },
    });

    await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Barn');
    await expect.element(page.getByText('Duration (Seconds)')).toBeVisible();
    await page.getByRole('button', { name: 'Remove Video' }).click();
    await expect.element(page.getByRole('textbox', { name: 'Title' })).not.toBeInTheDocument();
    expect(values).not.toHaveProperty('cover.title');
  });

  test('fills in the coordinates, which can be edited', async () => {
    const { values, container } = await renderField({
      options: { required: false, fields: ['src', 'latitude', 'longitude'] },
      values: { _default: { cover: null } },
    });

    vi.mocked(getImageInfo).mockResolvedValueOnce({
      coordinates: { latitude: 0, longitude: -73.5673456 },
    });
    dropFile(container, await createMockImageFile({ name: 'new.png' }));

    const latitude = page.getByRole('textbox', { name: 'Latitude' });

    await expect.element(latitude).toHaveValue('0');
    await expect
      .element(page.getByRole('textbox', { name: 'Longitude' }))
      .toHaveValue('-73.5673456');
    expect(values).toMatchObject({ 'cover.latitude': 0, 'cover.longitude': -73.5673456 });

    await userEvent.fill(latitude, '-45.5');
    await expect.poll(() => values['cover.latitude']).toBe(-45.5);
  });

  test('keeps the text while the image is replaced', async () => {
    const { values, container } = await renderField({
      options: { fields: [{ name: 'url', property: 'src' }, 'alt', 'width'] },
      values: {
        _default: {
          'cover.url': '/static/uploads/photo.png',
          'cover.alt': 'Barn',
          'cover.width': 4,
        },
      },
    });

    dropFile(container, await createMockImageFile({ name: 'new.png', width: 50 }));

    await expect.poll(() => values['cover.width']).toBe(50);
    expect(values['cover.url']).toMatch(/^blob:/);
    expect(values['cover.alt']).toBe('Barn');
  });

  test('takes the text of an existing image from its metadata', async () => {
    const { values, container } = await renderField({
      options: { fields: ['src', 'alt', 'credit'] },
    });

    const file = await createMockImageFile({ width: 7 });

    // Picked again by dropping the same file
    setAssets([
      createMockAsset({
        name: 'photo.png',
        file,
        asset: { folder: globalAssetFolder.current, sha: await getGitHash(file) },
      }),
    ]);
    assetMetadataFiles.current = /** @type {any} */ ([
      {
        path: '.sveltia/media/static/uploads/photo.png.json',
        text: JSON.stringify({ alt: { _default: 'A red barn' }, credit: 'Photo by Jane' }),
      },
    ]);
    dropFile(container, file);

    await expect.poll(() => values['cover.alt']).toBe('A red barn');
    expect(values['cover.credit']).toBe('Photo by Jane');
    // Nothing is left to insert by hand
    await expect.element(page.getByRole('textbox', { name: 'Alt Text' })).toBeVisible();
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('keeps the previous image and its properties if the new one can’t be used', async () => {
    const { values, container } = await renderField({
      options: { fields: ['src', 'width'] },
      values: { _default: { 'cover.src': '/static/uploads/photo.png', 'cover.width': 4 } },
    });

    dropFile(container, new File(['invalid'], 'broken.png', { type: 'image/png' }));

    await expect.element(page.getByRole('alertdialog')).toBeVisible();
    expect({ ...values }).toEqual({ 'cover.src': '/static/uploads/photo.png', 'cover.width': 4 });
  });

  test('fills in the item the image was selected for after it has moved', async () => {
    const { values, container } = await renderField({
      options: { multiple: true, fields: ['src', 'alt', 'width'] },
      values: {
        _default: {
          'cover.0.src': '/static/uploads/photo.png',
          'cover.0.alt': 'A',
          'cover.0.width': 1,
          'cover.1.src': '/static/uploads/photo.png',
          'cover.1.alt': 'B',
          'cover.1.width': 2,
        },
      },
    });

    /** @type {PromiseWithResolvers<any>} */
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(getImageInfo).mockReturnValueOnce(promise);
    // Along with that of the list
    await expect.poll(() => container.querySelectorAll('.drop-target').length).toBe(3);
    dropFile(
      /** @type {HTMLElement} */ (container.querySelector('.item')),
      await createMockImageFile({ name: 'new.png' }),
    );
    await vi.waitFor(() => expect(getImageInfo).toHaveBeenCalled());
    await userEvent.click(page.getByRole('button', { name: 'Move Down' }).first());
    await expect.poll(() => values['cover.0.alt']).toBe('B');
    resolve({ dimensions: { width: 50, height: 50 } });
    await expect.poll(() => values['cover.1.width']).toBe(50);
    await awaitPendingFieldUpdates();

    expect(values).toMatchObject({
      'cover.0.src': '/static/uploads/photo.png',
      'cover.0.alt': 'B',
      'cover.0.width': 2,
      'cover.1.src': expect.stringMatching(/^blob:/),
      'cover.1.alt': 'A',
    });
    expect(Object.keys(values).filter((key) => key.includes('marker'))).toEqual([]);
    // The list hasn’t taken the file as well
    expect(values).not.toHaveProperty(['cover.2.src']);
  });

  describe('list of images', () => {
    const options = { multiple: true, fields: ['src', 'alt', 'width', 'credit'] };

    const values = {
      _default: { 'cover.0.src': '/static/uploads/photo.png', 'cover.0.alt': 'A' },
    };

    /**
     * Create image files.
     * @param {number} count Number of files.
     * @returns {Promise<File[]>} Files, each with a content of its own.
     */
    const createFiles = (count) =>
      Promise.all(
        Array.from({ length: count }, (_item, i) =>
          createMockImageFile({ name: `new-${i}.png`, width: 50 + i }),
        ),
      );

    const items = page.getByRole('group', { name: /^Item/ });

    test('adds each dropped image with its properties', async () => {
      const { values: content, container } = await renderField({ options, values });

      await expect.element(items).toBeVisible();
      await expect.element(page.getByRole('button', { name: 'Add' })).not.toBeInTheDocument();

      /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
        createFileDropEvent(await createFiles(2)),
      );

      await expect.poll(() => content['cover.2.width']).toBe(51);
      expect(content).toMatchObject({
        'cover.0.alt': 'A',
        'cover.1.src': expect.stringMatching(/^blob:/),
        'cover.1.alt': '',
        'cover.1.width': 50,
      });

      // The focus stays where it was, and each image can be edited right away
      await expect.element(items.nth(2)).toBeInTheDocument();
      expect(document.activeElement).toBe(document.body);
    });

    test('has a save wait for all the images dropped one after another', async () => {
      /** @type {PromiseWithResolvers<any>} */
      const { promise, resolve } = Promise.withResolvers();

      const { values: content, container } = await renderField({
        options,
        values: { _default: { cover: [] } },
      });

      const [slow, fast] = await createFiles(2);

      vi.mocked(getImageInfo).mockReturnValueOnce(promise);
      dropFile(container, slow);
      await vi.waitFor(() => expect(getImageInfo).toHaveBeenCalled());
      dropFile(container, fast);
      await expect.poll(() => content['cover.0.width']).toBe(51);

      const saved = vi.fn();
      const waiting = awaitPendingFieldUpdates().then(saved);

      await expect.element(page.getByText(/^Processing/)).toBeVisible();
      expect(saved).not.toHaveBeenCalled();
      resolve({ dimensions: { width: 50, height: 50 } });
      await waiting;
      expect(content['cover.1.width']).toBe(50);
    });

    test('takes no more images once it’s full', async () => {
      const { values: content, container } = await renderField({
        options: { ...options, max: 2 },
        values,
      });

      dropFile(container, (await createFiles(1))[0]);
      await expect.poll(() => content['cover.1.width']).toBe(50);
      await expect.element(page.getByRole('button', { name: 'Browse' })).not.toBeInTheDocument();
    });

    test('keeps adding images while the list is collapsed', async () => {
      /** @type {PromiseWithResolvers<any>} */
      const { promise, resolve } = Promise.withResolvers();
      const { values: content, container } = await renderField({ options, values });

      vi.mocked(getImageInfo).mockReturnValueOnce(promise);
      dropFile(container, (await createFiles(1))[0]);
      await vi.waitFor(() => expect(getImageInfo).toHaveBeenCalled());
      await userEvent.click(page.getByRole('button', { name: 'Collapse', exact: true }).first());
      await expect.element(page.getByText('Processing')).not.toBeInTheDocument();
      resolve({ dimensions: { width: 50, height: 50 } });
      // A save waits for it
      await awaitPendingFieldUpdates();
      expect(content['cover.1.width']).toBe(50);
    });

    test('takes a copied item while it’s empty', async () => {
      await renderField({ options, values: { _default: { cover: [] } } });

      await expect.element(page.getByRole('button', { name: 'Paste Item' })).toBeVisible();
      await expect.element(page.getByRole('button', { name: 'Browse' })).toBeVisible();
    });

    test('adds nothing once another entry is open', async () => {
      /** @type {PromiseWithResolvers<any>} */
      const { promise, resolve } = Promise.withResolvers();

      const {
        draft,
        values: content,
        container,
        entryDraft,
      } = await renderField({ options, values });

      vi.mocked(getImageInfo).mockReturnValueOnce(promise);
      dropFile(container, (await createFiles(1))[0]);
      await vi.waitFor(() => expect(getImageInfo).toHaveBeenCalled());
      entryDraft.current = createMockDraft({ fields: draft.fields, values });
      flushSync();
      resolve({});
      await awaitPendingFieldUpdates();
      expect(content).not.toHaveProperty(['cover.1.src']);
    });
  });

  test('generates a property with the `use_ai` option', async () => {
    const { values } = await renderField({
      options: {
        fields: [
          'src',
          { name: 'alt', use_ai: true },
          'description',
          { name: 'focus', use_ai: true },
        ],
      },
      values: {
        _default: {
          'cover.src': '/static/uploads/photo.png',
          'cover.alt': 'Old',
          'cover.description': '',
          'cover.focus': null,
        },
      },
    });

    /**
     * Get the Generate button of a property.
     * @param {string} label Label.
     * @returns {import('vitest/browser').Locator} Button.
     */
    const getButton = (label) =>
      page.getByRole('button', { name: `Generate \u2068${label}\u2069 with AI` });

    /**
     * Answer the next request once the image has been retrieved, as the actual function does.
     * @param {any} result Result.
     */
    const answer = (result) => {
      vi.mocked(analyzeImage).mockImplementationOnce(async (getImage) => {
        expect((await getImage()).type).toBe('image/png');

        return result;
      });
    };

    answer({ _default: 'A red barn' });
    await getButton('Alt Text').click();
    await expect.poll(() => values['cover.alt']).toBe('A red barn');

    expect(vi.mocked(analyzeImage).mock.calls[0][1]).toEqual({
      property: 'alt',
      locales: ['_default'],
    });

    answer({ x: 20, y: 30 });
    await getButton('Focal Point').click();
    await expect.poll(() => values['cover.focus.x']).toBe(20);
    expect(values['cover.focus.y']).toBe(30);
    // The option isn’t set
    expect(getButton('Description').elements()).toHaveLength(0);
  });

  test('generates the text in a locale without an image of its own', async () => {
    const { values } = await renderField({
      options: {
        i18n: true,
        fields: [
          { name: 'src', i18n: false },
          { name: 'alt', use_ai: true },
        ],
      },
      values: {
        en: { 'cover.src': '/static/uploads/photo.png', 'cover.alt': 'Barn' },
        fr: { 'cover.alt': '' },
      },
      locale: 'fr',
    });

    vi.mocked(analyzeImage).mockImplementationOnce(async (getImage) => ({
      fr: `Grange ${(await getImage()).type}`,
    }));
    await page.getByRole('button', { name: 'Generate \u2068Alt Text\u2069 with AI' }).click();
    await expect.poll(() => values['cover.alt']).toBe('Grange image/png');
  });

  test('drops a property generated for an image that has been replaced', async () => {
    const { values } = await renderField({
      options: { fields: ['src', { name: 'alt', use_ai: true }] },
      values: { _default: { 'cover.src': '/static/uploads/photo.png', 'cover.alt': '' } },
    });

    /** @type {PromiseWithResolvers<any>} */
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(analyzeImage).mockImplementationOnce(async (getImage) => {
      await getImage();

      return promise;
    });

    const button = page.getByRole('button', { name: 'Generate \u2068Alt Text\u2069 with AI' });

    await button.click();
    values['cover.src'] = 'https://example.com/other.png';
    resolve({ _default: 'A red barn' });
    await expect.element(button).toBeEnabled();
    expect(values['cover.alt']).toBe('');
  });

  test('reports a missing image, but not its properties', async () => {
    const { draft } = await renderField({
      options: { fields: ['src', { name: 'alt', required: true }] },
      values: { _default: { 'cover.src': '', 'cover.alt': '' } },
    });

    await expect(validateEntry({ draft })).resolves.toBe(false);
    flushSync();
    await expect.element(page.getByRole('alert')).toMatchTextContent('This field is required.');
    expect(draft.validities._default['cover.src'].valueMissing).toBe(true);
    expect(draft.validities._default).not.toHaveProperty('cover.alt');

    draft.currentValues._default['cover.src'] = '/static/uploads/photo.png';
    await expect(validateEntry({ draft })).resolves.toBe(false);
    expect(draft.validities._default['cover.src'].valid).toBe(true);
    expect(draft.validities._default['cover.alt'].valueMissing).toBe(true);
  });

  test('lets the text be translated with an image shared by the locales', async () => {
    const shared = { 'cover.src': '/static/uploads/photo.png', 'cover.alt': '' };

    await renderField({
      options: { i18n: 'duplicate' },
      values: { en: { ...shared }, fr: { ...shared } },
      locale: 'fr',
    });

    await expect.element(page.getByRole('textbox', { name: 'Alt Text' })).toBeEnabled();
    await expect.element(page.getByRole('button', { name: 'Replace Image' })).toBeDisabled();
  });

  test('shows only the text if the image is in the default locale alone', async () => {
    const { container } = await renderField({
      options: { i18n: true, fields: [{ name: 'src', i18n: false }, 'alt'] },
      values: {
        en: { 'cover.src': '/static/uploads/photo.png', 'cover.alt': '' },
        fr: { 'cover.alt': '' },
      },
      locale: 'fr',
    });

    await expect.element(page.getByRole('textbox', { name: 'Alt Text' })).toBeVisible();
    expect(container.querySelector('.source')).toBeNull();
  });

  test('hides the text while the field is empty in the locale', async () => {
    const { container } = await renderField({
      options: { i18n: true, required: false, fields: [{ name: 'src', i18n: false }, 'alt'] },
      values: { en: { cover: null }, fr: { cover: null } },
      locale: 'fr',
    });

    await expect.element(page.getByRole('group', { name: /cover/ })).toBeVisible();
    expect(container.querySelector('.source')).toBeNull();
    expect(container.querySelector('.properties')).toBeNull();
  });

  test('shows nothing else if only the source is saved', async () => {
    const { container } = await renderField({
      options: { fields: ['src'] },
      values: { _default: { 'cover.src': '/static/uploads/photo.png' } },
    });

    await expect.element(page.getByRole('button', { name: 'Replace Image' })).toBeVisible();
    expect(container.querySelector('.properties')).toBeNull();
  });
});
