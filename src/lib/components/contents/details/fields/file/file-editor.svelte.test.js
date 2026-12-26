import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import ConflictResolutionDialog from '$lib/components/assets/shared/conflict-resolution-dialog.svelte';
import { globalAssetFolder } from '$lib/services/assets/folders';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { updateListField } from '$lib/services/contents/draft/update/list';
import {
  awaitPendingFieldUpdates,
  fieldUpdatePending,
} from '$lib/services/contents/editor/pending';
import { listAssets } from '$lib/services/contents/fields/file/helpers';
import { getUnsavedAssets } from '$lib/services/contents/fields/file/process';
import { processResources } from '$lib/services/contents/fields/file/resources';
import { allCloudStorageServices } from '$lib/services/integrations/media-libraries/cloud';
import { env } from '$lib/services/user/env.svelte';
import {
  createMockAsset,
  createMockCloudService,
  createMockExternalAsset,
  createMockImageFile,
  initTestConfig,
  setAssets,
} from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { createFileDropEvent } from '$lib/test/drop';

import FileEditor from './file-editor.svelte';

vi.mock('$lib/services/contents/fields/file/helpers', { spy: true });
vi.mock('$lib/services/contents/fields/file/process', { spy: true });
vi.mock('$lib/services/contents/fields/file/resources', { spy: true });

/**
 * Render the editor within a draft.
 * @param {Record<string, any>} config Field options.
 * @param {any} currentValue Field value.
 * @param {Record<string, any>} [values] Flattened values.
 * @param {Record<string, any>} [props] Props to override.
 * @param {Record<string, any>} [context] Field editor context.
 * @param {any[]} [otherFields] Other fields of the entry.
 * @param {Record<string, Record<string, any>>} [localizedValues] Flattened values in each locale,
 * for an entry in multiple locales. Takes precedence over `values`.
 * @returns {Promise<{ draft: any, props: any, container: HTMLElement, entryDraft: any }>} Draft,
 * props, container and the draft state, whose `current` can be replaced to open another entry.
 */
const renderEditor = async (
  config,
  currentValue,
  values = {},
  props = {},
  context = undefined,
  otherFields = [],
  localizedValues = undefined,
) => {
  const fieldConfig = { name: 'image', widget: 'image', ...config };

  const draft = createMockDraft({
    fields: [fieldConfig, ...otherFields],
    values: localizedValues ?? { _default: values },
    ...(localizedValues
      ? {
          i18n: {
            i18nEnabled: true,
            allLocales: Object.keys(localizedValues),
            initialLocales: Object.keys(localizedValues),
            defaultLocale: Object.keys(localizedValues)[0],
          },
        }
      : {}),
  });

  const _props = $state({
    locale: '_default',
    keyPath: 'image',
    typedKeyPath: 'image',
    fieldId: 'image',
    fieldConfig,
    currentValue,
    required: false,
    ...props,
  });

  const { container, entryDraft } = await renderWithDraft(FileEditor, {
    draft,
    props: _props,
    context: context ? { 'field-editor': context } : {},
  });

  return { draft, props: _props, container, entryDraft };
};

describe('FileEditor', () => {
  beforeEach(async () => {
    await initTestConfig({
      site_url: 'https://example.com',
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [
            { name: 'image', widget: 'image' },
            { name: 'images', widget: 'image', multiple: true },
          ],
        },
      ],
    });
    setAssets([
      createMockAsset({
        name: 'photo.png',
        file: await createMockImageFile(),
        asset: { folder: globalAssetFolder.current },
      }),
    ]);
    env.hasMouse = true;
  });

  test('offers to upload a file, and takes a dropped one', async () => {
    const { draft, props, container } = await renderEditor({}, '');

    await expect.element(page.getByText(/Drop an image file here/)).toBeInTheDocument();

    const file = await createMockImageFile({ name: 'new.png' });

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([file]),
    );

    // The file is held in the draft under a temporary URL until the entry is saved
    await expect.poll(() => props.currentValue).toMatch(/^blob:/);
    expect(draft.files[props.currentValue]).toEqual({
      file,
      folder: globalAssetFolder.current,
      replace: false,
    });
    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/new.png');
  });

  test('shows the selected file and lets it be removed', async () => {
    const { props } = await renderEditor({}, '/static/uploads/photo.png');

    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/photo.png');

    await page.getByRole('button', { name: 'Remove Image' }).click();
    expect(props.currentValue).toBe('');
    await expect.element(page.getByText(/Drop an image file here/)).toBeInTheDocument();
  });

  test('doesn’t offer to remove a required file', async () => {
    await renderEditor({}, '/static/uploads/photo.png', {}, { required: true });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/photo.png');
    await expect.element(page.getByRole('button', { name: 'Replace Image' })).toBeVisible();
    expect(page.getByRole('button', { name: 'Remove Image' }).elements()).toHaveLength(0);
  });

  test('shows nothing for a value that isn’t a path', async () => {
    const { container } = await renderEditor({}, ['/static/uploads/photo.png']);

    await expect.poll(() => container.querySelector('.drop-target')).not.toBeNull();
    expect(page.getByRole('textbox').elements()).toHaveLength(0);
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  test('opens the asset dialog to select or replace a file', async () => {
    const { props } = await renderEditor({}, '');

    await page.getByRole('button', { name: 'Browse' }).click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await expect.element(dialog).toBeInTheDocument();
    await expect
      .poll(() => document.querySelectorAll('#select-assets-grid [role="option"]').length)
      .toBe(1);
    await page
      .elementLocator(
        /** @type {HTMLElement} */ (document.querySelector('#select-assets-grid [role="option"]')),
      )
      .click();
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await expect.poll(() => props.currentValue).toBe('/static/uploads/photo.png');

    // Replacing opens the dialog again
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0);
    await page.getByRole('button', { name: 'Replace Image' }).click();
    await expect.element(page.getByRole('dialog', { name: 'Select Image' })).toBeInTheDocument();
  });

  test('offers the credit and alternative text kept in the metadata of an existing image', async () => {
    const [{ path }] = allAssets.current;

    assetMetadataFiles.current = [
      {
        path: `.sveltia/media/${path}.json`,
        name: 'photo.png.json',
        sha: 'abc',
        size: 0,
        text: JSON.stringify({ credit: 'Photo by Jane', alt: { _default: 'A photo' } }),
        type: 'assetMetadata',
      },
    ];

    const { draft } = await renderEditor(
      {},
      '',
      {},
      { keyPath: 'body:c1:src' },
      { valueStoreKey: 'extraValues', parentComponentNames: ['image'] },
      [{ name: 'body', label: 'Body', widget: 'markdown' }],
    );

    draft.extraValues._default = {};

    await page.getByRole('button', { name: 'Browse' }).click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await expect
      .poll(() => document.querySelectorAll('#select-assets-grid [role="option"]').length)
      .toBe(1);
    await page
      .elementLocator(
        /** @type {HTMLElement} */ (document.querySelector('#select-assets-grid [role="option"]')),
      )
      .click();
    await dialog.getByRole('button', { name: 'Insert' }).click();

    const credit = page.getByRole('alertdialog', { name: 'Photo Credit' });

    await expect.element(credit.getByRole('textbox')).toHaveValue('Photo by Jane');
    expect(draft.extraValues._default['body:c1:alt']).toBe('A photo');
    await credit.getByRole('button', { name: 'Cancel' }).click();

    assetMetadataFiles.current = [];
  });

  test('selects a folder, without taking dropped or pasted files', async () => {
    setAssets([
      createMockAsset({
        name: 'photo.png',
        folderPath: 'static/uploads/gallery',
        file: await createMockImageFile(),
        asset: { folder: globalAssetFolder.current },
      }),
    ]);

    const { props, container } = await renderEditor(
      { name: 'folder', widget: 'file', select_folder: true },
      '',
    );

    await expect.element(page.getByText(/Click to browse/)).toBeInTheDocument();
    expect(container.querySelector('.drop-target')).toBeNull();
    expect(page.getByRole('button', { name: 'Paste' }).elements()).toHaveLength(0);

    await page.getByRole('button', { name: 'Browse' }).click();

    const dialog = page.getByRole('dialog', { name: 'Select Folder' });

    await expect.element(dialog.getByRole('listbox', { name: 'Folders' })).toBeVisible();
    await dialog
      .getByRole('listbox', { name: 'Folders' })
      .getByRole('option', { name: 'gallery' })
      .click();
    await dialog.getByRole('button', { name: 'Select' }).click();

    await expect.poll(() => props.currentValue).toBe('/static/uploads/gallery');
    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/gallery');
  });

  test('adds multiple folders at once', async () => {
    setAssets(
      await Promise.all(
        ['gallery', 'news'].map(async (name) =>
          createMockAsset({
            name: 'photo.png',
            folderPath: `static/uploads/${name}`,
            file: await createMockImageFile(),
            asset: { folder: globalAssetFolder.current },
          }),
        ),
      ),
    );

    const { draft } = await renderEditor(
      { name: 'folders', widget: 'file', select_folder: true, multiple: true },
      [],
      {},
      { keyPath: 'folders', typedKeyPath: 'folders', fieldId: 'folders' },
    );

    await page.getByRole('button', { name: 'Browse' }).click();

    const dialog = page.getByRole('dialog', { name: 'Select Folder' });
    const folders = dialog.getByRole('listbox', { name: 'Folders' });

    await expect.element(folders).toBeVisible();
    await folders.getByRole('option', { name: 'gallery' }).click();
    await folders.getByRole('option', { name: 'news' }).click();
    await dialog.getByRole('button', { name: 'Select' }).click();

    await expect
      .poll(() => draft.currentValues._default)
      .toEqual({
        'folders.0': '/static/uploads/gallery',
        'folders.1': '/static/uploads/news',
      });
  });

  test('lists multiple files, adding, reordering and removing them', async () => {
    const { draft, props, container } = await renderEditor(
      { name: 'images', multiple: true },
      ['/static/uploads/a.png', '/static/uploads/b.png'],
      { 'images.0': '/static/uploads/a.png', 'images.1': '/static/uploads/b.png' },
      { keyPath: 'images', typedKeyPath: 'images', fieldId: 'images' },
    );

    /**
     * Get the listed file paths.
     * @returns {(string | undefined)[]} Paths.
     */
    const getPaths = () =>
      page
        .getByRole('textbox')
        .elements()
        .map((el) => el.textContent?.trim());

    await expect.poll(getPaths).toEqual(['/static/uploads/a.png', '/static/uploads/b.png']);
    await expect.element(page.getByText(/Drop image files here/)).toBeInTheDocument();

    // Add another file
    const file = await createMockImageFile({ name: 'c.png' });

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([file]),
    );
    await expect.poll(() => draft.currentValues._default['images.2']).toMatch(/^blob:/);

    /**
     * Reflect the draft in the value, the way the field editor does.
     * @returns {void}
     */
    const syncValue = () => {
      props.currentValue = [0, 1, 2]
        .map((i) => draft.currentValues._default[`images.${i}`])
        .filter((v) => v !== undefined);
    };

    syncValue();
    await expect.poll(() => getPaths().length).toBe(3);

    // Move the last one to the top
    page.getByRole('button', { name: 'Reorder Item' }).nth(2).element().focus();
    await userEvent.keyboard('{Home}');
    await expect.poll(() => draft.currentValues._default['images.0']).toMatch(/^blob:/);
    expect(draft.currentValues._default['images.1']).toBe('/static/uploads/a.png');

    // Remove the first one
    syncValue();
    await expect.poll(() => getPaths()[0]).toBe('/static/uploads/new-c.png'.replace('new-', ''));
    await page.getByRole('button', { name: 'Remove Image' }).nth(0).click();
    await expect.poll(() => draft.currentValues._default['images.0']).toBe('/static/uploads/a.png');
    expect(draft.currentValues._default['images.2']).toBeUndefined();
  });

  test('labels each of multiple files with the field’s label and error message', async () => {
    await renderEditor(
      { name: 'images', multiple: true },
      ['/static/uploads/a.png', '/static/uploads/b.png'],
      { 'images.0': '/static/uploads/a.png', 'images.1': '/static/uploads/b.png' },
      { keyPath: 'images', typedKeyPath: 'images', fieldId: 'images' },
    );

    await expect.poll(() => page.getByRole('textbox').elements()).toHaveLength(2);

    page
      .getByRole('textbox')
      .elements()
      .forEach((textbox, index) => {
        // The value element is the item’s own, which the item’s buttons control
        expect(textbox).toHaveAttribute('id', `images-${index}-value`);
        expect(textbox).toHaveAttribute('aria-labelledby', 'images-label');
        expect(textbox).toHaveAttribute('aria-errormessage', 'images-error');
      });

    expect(page.getByRole('button', { name: 'Remove Image' }).nth(1)).toHaveAttribute(
      'aria-controls',
      'images-1-value',
    );
  });

  test('keeps the focus in the field as files are removed', async () => {
    const fieldConfig = { name: 'images', widget: 'image', multiple: true };

    const draft = createMockDraft({
      fields: [fieldConfig],
      values: {
        _default: {
          'images.0': '/static/uploads/a.png',
          'images.1': '/static/uploads/b.png',
          'images.2': '/static/uploads/c.png',
        },
      },
    });

    await renderWithDraft(FileEditor, {
      draft,
      props: {
        locale: '_default',
        keyPath: 'images',
        typedKeyPath: 'images',
        fieldId: 'images',
        fieldConfig,
        required: false,
        /**
         * Recompute the value from the draft, the way the field editor does.
         * @returns {string[]} Value.
         */
        get currentValue() {
          return Object.entries(draft.currentValues._default)
            .filter(([key]) => key.startsWith('images.'))
            .map(([, value]) => value);
        },
      },
    });

    const removeButtons = page.getByRole('button', { name: 'Remove Image' });

    /**
     * Get the path of the item whose Remove button has the focus.
     * @returns {string | undefined} Path.
     */
    const getFocusedItemPath = () =>
      document
        .getElementById(String(document.activeElement?.getAttribute('aria-controls')))
        ?.textContent?.trim();

    await expect.poll(() => removeButtons.elements()).toHaveLength(3);

    // The next item takes the place of the removed one
    await removeButtons.nth(1).click();
    await expect.poll(getFocusedItemPath).toBe('/static/uploads/c.png');

    // The previous item, once the last one is removed
    await removeButtons.nth(1).click();
    await expect.poll(getFocusedItemPath).toBe('/static/uploads/a.png');

    // The upload button, once no item is left
    await removeButtons.nth(0).click();
    await expect.poll(() => document.activeElement?.textContent?.trim()).toBe('Browse');
  });

  test('moves the focus to the upload button once the single file is removed', async () => {
    await renderEditor({}, '/static/uploads/photo.png');
    await page.getByRole('button', { name: 'Remove Image' }).click();
    await expect.poll(() => document.activeElement?.textContent?.trim()).toBe('Browse');
  });

  test('takes any kind of file for a file field', async () => {
    const { draft, props, container } = await renderEditor(
      { name: 'file', widget: 'file' },
      '',
      {},
      { keyPath: 'file', typedKeyPath: 'file', fieldId: 'file' },
    );

    await expect.element(page.getByText(/Drop a file here/)).toBeInTheDocument();

    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([file]),
    );

    await expect.poll(() => props.currentValue).toMatch(/^blob:/);
    expect(draft.files[props.currentValue].file).toBe(file);
  });

  test('starts a list of files from nothing', async () => {
    const { draft, props, container } = await renderEditor(
      { name: 'images', multiple: true },
      undefined,
      {},
      { keyPath: 'images', typedKeyPath: 'images', fieldId: 'images' },
    );

    await expect.element(page.getByText(/Drop image files here/)).toBeInTheDocument();

    const file = await createMockImageFile({ name: 'new.png' });

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([file]),
    );

    await expect.poll(() => draft.currentValues._default['images.0']).toMatch(/^blob:/);
    expect(props.currentValue).toBeUndefined();
  });

  // A List with a single subfield gives it a context of its own, which mustn’t hide the component
  test.each(['rich-text-editor-component', 'single-subfield-list-field'])(
    'encodes spaces in the path within the rich text editor (%s)',
    async (fieldContext) => {
      setAssets([
        createMockAsset({
          name: 'my photo.png',
          file: await createMockImageFile(),
          asset: { folder: globalAssetFolder.current },
        }),
      ]);

      const { props } = await renderEditor(
        {},
        '/static/uploads/my photo.png',
        {},
        {},
        { fieldContext, valueStoreKey: 'extraValues' },
      );

      // The component has its own way to remove the image
      await expect
        .element(page.getByRole('textbox'))
        .toHaveTextContent('/static/uploads/my photo.png');
      expect(page.getByRole('button', { name: 'Remove Image' }).elements()).toHaveLength(0);

      await page.getByRole('button', { name: 'Replace Image' }).click();

      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await expect
        .poll(() => document.querySelectorAll('#select-assets-grid [role="option"]').length)
        .toBe(1);
      await page
        .elementLocator(
          /** @type {HTMLElement} */ (
            document.querySelector('#select-assets-grid [role="option"]')
          ),
        )
        .click();
      await dialog.getByRole('button', { name: 'Insert' }).click();

      await expect.poll(() => props.currentValue).toBe('/static/uploads/my%20photo.png');
    },
  );

  test('stops offering uploads at the limit', async () => {
    await renderEditor(
      { name: 'images', multiple: true, max: 1 },
      ['/static/uploads/a.png'],
      { 'images.0': '/static/uploads/a.png' },
      { keyPath: 'images', typedKeyPath: 'images', fieldId: 'images' },
    );

    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/a.png');
    expect(page.getByText(/Drop/).elements()).toHaveLength(0);
  });

  test('takes no more dropped files than the limit allows', async () => {
    const { draft, props, container } = await renderEditor(
      { name: 'images', multiple: true, max: 2 },
      ['/static/uploads/a.png'],
      { 'images.0': '/static/uploads/a.png' },
      { keyPath: 'images', typedKeyPath: 'images', fieldId: 'images' },
    );

    await expect.element(page.getByText(/Drop image files here/)).toBeInTheDocument();

    const dropTarget = /** @type {HTMLElement} */ (container.querySelector('.drop-target'));

    // Only the first of the two dropped files fits. The files differ, as a file with the same
    // content as an earlier one would be stored only once
    dropTarget.dispatchEvent(
      createFileDropEvent([
        await createMockImageFile({ name: 'b.png', width: 5 }),
        await createMockImageFile({ name: 'c.png', width: 6 }),
      ]),
    );
    await expect.poll(() => draft.currentValues._default['images.1']).toMatch(/^blob:/);
    expect(draft.currentValues._default['images.2']).toBeUndefined();

    // The drop zone is disabled once the list is full
    props.currentValue = [
      draft.currentValues._default['images.0'],
      draft.currentValues._default['images.1'],
    ];
    await expect.poll(() => page.getByText(/Drop/).elements()).toHaveLength(0);

    const files = { ...draft.files };

    dropTarget.dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'd.png', width: 7 })]),
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(draft.currentValues._default['images.2']).toBeUndefined();
    expect(draft.files).toEqual(files);
  });

  test('reports a file that can’t be used', async () => {
    const { props, container } = await renderEditor({}, '');

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([new File(['x'], 'broken.png', { type: 'image/png' })]),
    );

    const dialog = page.getByRole('alertdialog');

    await expect.element(dialog).toBeInTheDocument();
    expect(dialog.element().textContent).toContain('broken.png');
    expect(props.currentValue).toBe('');
  });

  test('is read-only', async () => {
    await renderEditor({}, '/static/uploads/photo.png', {}, { readonly: true });

    await expect.element(page.getByRole('button', { name: 'Replace Image' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Remove Image' })).toBeDisabled();
  });

  describe('with a cloud storage service', () => {
    const CREDIT = 'Photo by <a href="https://example.com/melvin?a=1&amp;b=2">Melvin</a>';
    /** @type {any} */
    const services = allCloudStorageServices;
    /** @type {string} */
    let imageURL;

    beforeEach(async () => {
      imageURL = URL.createObjectURL(await createMockImageFile());

      // Register a service that needs no network access
      services.test_cloud = createMockCloudService({
        hotlinking: false,
        list: vi.fn().mockResolvedValue([
          createMockExternalAsset({
            fileName: 'cloud.png',
            asset: { downloadURL: imageURL, previewURL: imageURL, credit: CREDIT },
          }),
        ]),
        upload: vi.fn(),
      });
    });

    afterEach(() => {
      delete services.test_cloud;
    });

    /**
     * Select the image on the test service, and wait for the photo credit dialog.
     * @param {any} props Editor props.
     * @returns {Promise<import('vitest/browser').Locator>} Photo credit dialog.
     */
    const selectCloudImage = async (props) => {
      await page.getByRole('button', { name: 'Browse' }).click();

      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await dialog.getByRole('option', { name: 'Test Cloud' }).click();
      await expect
        .poll(() => document.querySelectorAll('#select-assets-grid [role="option"]').length)
        .toBe(1);
      await page
        .elementLocator(
          /** @type {HTMLElement} */ (
            document.querySelector('#select-assets-grid [role="option"]')
          ),
        )
        .click();
      await dialog.getByRole('button', { name: 'Insert' }).click();

      // The downloaded file goes into the default folder
      await expect.poll(() => props.currentValue).toMatch(/^blob:/);

      const credit = page.getByRole('alertdialog', { name: 'Photo Credit' });

      await expect.element(credit.getByRole('textbox')).toHaveValue(CREDIT);

      return credit;
    };

    test('downloads a selected file, showing the credit', async () => {
      // Two providers, so nothing can be dropped
      const { props } = await renderEditor({}, '');

      expect(document.querySelector('.drop-target')).toBeNull();

      const credit = await selectCloudImage(props);
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

      await credit.getByRole('button', { name: 'Copy' }).click();
      expect(writeText).toHaveBeenCalledWith(CREDIT);
      await expect.element(credit).not.toBeInTheDocument();
    });

    test('offers to insert the credit into the image component holding the field', async () => {
      const { draft, props } = await renderEditor(
        {},
        '',
        {},
        { keyPath: 'body:c1:src' },
        { valueStoreKey: 'extraValues', parentComponentNames: ['linked-image'] },
        [{ name: 'body', label: 'Body', widget: 'markdown' }],
      );

      draft.extraValues._default = {};

      const credit = await selectCloudImage(props);

      await credit.getByRole('button', { name: 'Insert', exact: true }).click();
      expect(draft.extraValues._default['body:c1:caption']).toBe(CREDIT);
    });

    test('hands dropped files to the service when the default library is off', async () => {
      const file = await createMockImageFile({ name: 'up.png' });

      const { container } = await renderEditor(
        { media_libraries: { default: false, stock_assets: false } },
        '',
      );

      /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
        createFileDropEvent([file]),
      );

      // The dialog opens on the service to upload the files there
      await expect.element(page.getByRole('dialog', { name: 'Select Image' })).toBeInTheDocument();
      await vi.waitFor(() =>
        expect(services.test_cloud.upload).toHaveBeenCalledWith([file], expect.anything()),
      );
    });

    test('hands dropped files to the service marked as the default', async () => {
      const file = await createMockImageFile({ name: 'up.png' });

      const { container, draft } = await renderEditor(
        { media_libraries: { test_cloud: { default: true }, stock_assets: false } },
        '',
      );

      // The repository is available too, but the mark tells where the files go
      /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
        createFileDropEvent([file]),
      );

      await expect.element(page.getByRole('dialog', { name: 'Select Image' })).toBeInTheDocument();
      await vi.waitFor(() =>
        expect(services.test_cloud.upload).toHaveBeenCalledWith([file], expect.anything()),
      );
      expect(draft.files).toEqual({});
    });

    test('takes no dropped files when the only service can’t upload them', async () => {
      delete services.test_cloud.upload;

      const { container } = await renderEditor(
        { media_libraries: { default: false, stock_assets: false } },
        '',
      );

      expect(container.querySelector('.drop-target')).toBeNull();
    });
  });

  test('accepts HEIC photos only when they are converted on upload', async () => {
    /**
     * Get the `accept` attribute of the file input in the given container.
     * @param {HTMLElement} container Container.
     * @returns {string} Accepted types.
     */
    const getAccept = (container) =>
      /** @type {HTMLInputElement} */ (container.querySelector('input[type="file"]')).accept;

    const { container } = await renderEditor({}, '');

    // Listing the HEIC types would make iOS Safari hand over raw HEIC photos, which nothing else
    // could display
    expect(getAccept(container)).toContain('image/png');
    expect(getAccept(container)).not.toContain('image/heic');

    await initTestConfig({
      media_libraries: { default: { config: { transformations: { raster_image: {} } } } },
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'image', widget: 'image' }],
        },
      ],
    });

    const { container: convertingContainer } = await renderEditor({}, '');

    expect(getAccept(convertingContainer)).toContain('image/heic');
  });

  test('refuses a file of another type, whether dropped or picked', async () => {
    const { draft, props, container } = await renderEditor(
      { name: 'file', widget: 'file', accept: '.pdf, .txt' },
      '',
      {},
      { keyPath: 'file', typedKeyPath: 'file', fieldId: 'file' },
    );

    const dialog = page.getByRole('alertdialog', { name: 'Unsupported File Type' });

    /**
     * Check that the file is refused and the field is left alone.
     */
    const expectRefused = async () => {
      await expect
        .element(dialog)
        .toMatchTextContent(
          'This file cannot be uploaded because it’s not one of the following types: \u2068.pdf or .txt\u2069.',
        );
      expect(dialog.element().querySelector('li')?.textContent).toBe('kite.png');
      await dialog.getByRole('button', { name: 'OK' }).click();
      await expect.poll(() => page.getByRole('alertdialog').elements().length).toBe(0);
      expect(props.currentValue).toBe('');
      expect(draft.files).toEqual({});
    };

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'kite.png' })]),
    );
    await expectRefused();

    // A file picker can offer every file, like the “All Files” filter on Windows
    const input = /** @type {HTMLInputElement} */ (container.querySelector('input[type="file"]'));
    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'kite.png' }));
    input.files = dataTransfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await expectRefused();
  });

  test('checks the type of a file once it is transformed', async () => {
    await initTestConfig({
      media_libraries: {
        default: { config: { transformations: { png: { format: 'webp', quality: 80 } } } },
      },
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'image', widget: 'image' }],
        },
      ],
    });

    const { draft, props, container } = await renderEditor({ accept: 'image/webp' }, '');

    // A PNG image converted to WebP fits a field only taking WebP images
    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'kite.png' })]),
    );

    await expect.poll(() => props.currentValue).toMatch(/^blob:/);
    expect(draft.files[props.currentValue].file).toMatchObject({
      name: 'kite.webp',
      type: 'image/webp',
    });
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0);
  });

  test('reports a file that is too large', async () => {
    await initTestConfig({
      media_libraries: { all: { max_file_size: 10 } },
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'image', widget: 'image' }],
        },
      ],
    });

    const { container } = await renderEditor({}, '');

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'big.png' })]),
    );

    const dialog = page.getByRole('alertdialog', { name: 'Large File' });

    await expect.element(dialog).toBeInTheDocument();
    expect(dialog.element().textContent).toContain('big.png');
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect.poll(() => page.getByRole('alertdialog').elements().length).toBe(0);
  });

  /**
   * Hold the processing of the next dropped files until the returned function is called.
   * @returns {(value: any) => void} Function finishing the processing with the given results.
   */
  const holdProcessing = () => {
    /**
     * Finish processing the dropped files.
     * @type {(value: any) => void}
     */
    let resolve = () => undefined;

    vi.mocked(processResources).mockImplementationOnce(
      () =>
        new Promise((_resolve) => {
          resolve = _resolve;
        }),
    );

    return (value) => resolve(value);
  };

  test('doesn’t take a file processed after another entry has been opened', async () => {
    const { props, container, entryDraft } = await renderEditor({}, '');
    const finish = holdProcessing();

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'new.png' })]),
    );
    await vi.waitFor(() => expect(processResources).toHaveBeenCalled());

    // Open another entry while the file is being processed
    const otherDraft = createMockDraft({ fields: [{ name: 'image', widget: 'image' }] });

    entryDraft.current = otherDraft;
    finish([{ value: 'blob:late' }]);
    // The field is no longer processing, but the value isn’t taken
    await expect.element(page.getByText(/Drop an image file here/)).toBeInTheDocument();
    expect(props.currentValue).toBe('');
  });

  test('takes no other file while one is processed', async () => {
    const { props, container } = await renderEditor({}, '');
    const finish = holdProcessing();

    /**
     * Drop a file.
     * @param {string} name File name.
     */
    const drop = async (name) => {
      /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
        createFileDropEvent([await createMockImageFile({ name })]),
      );
    };

    await drop('new.png');
    await vi.waitFor(() => expect(processResources).toHaveBeenCalledOnce());
    await expect.element(page.getByText(/^Processing/)).toBeVisible();
    await drop('other.png');
    finish([{ value: 'blob:new' }]);
    await expect.poll(() => props.currentValue).toBe('blob:new');
    await awaitPendingFieldUpdates();
    expect(processResources).toHaveBeenCalledOnce();
    expect(props.currentValue).toBe('blob:new');
  });

  test('registers the processing of a file as a pending field update', async () => {
    const { props, container } = await renderEditor({}, '/static/uploads/photo.png');
    const finish = holdProcessing();

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'new.png' })]),
    );
    await vi.waitFor(() => expect(processResources).toHaveBeenCalled());
    // The previous file is cleared while the new one is being processed, so a save made meanwhile
    // has to wait for the new file rather than write the field empty
    expect(props.currentValue).toBe('');
    await expect.poll(() => fieldUpdatePending.current).toBe(true);

    let settled = false;

    const waiting = awaitPendingFieldUpdates().then(() => {
      settled = true;
    });

    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(settled).toBe(false);
    finish([{ value: 'blob:new' }]);
    await waiting;
    // The new file is there once the update has settled
    expect(props.currentValue).toBe('blob:new');
    expect(fieldUpdatePending.current).toBe(false);
  });

  test('writes a file processed after the locale has changed to the locale it was picked in', async () => {
    const { draft, props, container } = await renderEditor(
      {},
      '/static/uploads/photo.png',
      {},
      { locale: 'en' },
      undefined,
      [],
      { en: { image: '/static/uploads/photo.png' }, fr: { image: '' } },
    );

    const finish = holdProcessing();

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'new.png' })]),
    );
    await vi.waitFor(() => expect(processResources).toHaveBeenCalled());
    expect(vi.mocked(processResources).mock.calls[0][0].locale).toBe('en');
    // The editor is reused for another locale while the file is being processed
    props.locale = 'fr';
    props.currentValue = '';
    finish([{ value: 'blob:new' }]);
    await expect.poll(() => draft.currentValues.en.image).toBe('blob:new');
    expect(draft.currentValues.fr.image).toBe('');
    expect(props.currentValue).toBe('');
  });

  test('writes a file processed after the list has been edited to the item it was picked in', async () => {
    const list = {
      name: 'gallery',
      widget: 'list',
      fields: [
        { name: 'image', widget: 'image' },
        { name: 'alt', required: false },
      ],
    };

    const { draft, props, container } = await renderEditor(
      {},
      '',
      { 'gallery.0.image': '', 'gallery.0.alt': 'A', 'gallery.1.image': 'b', 'gallery.1.alt': 'B' },
      { keyPath: 'gallery.0.image', typedKeyPath: 'gallery.*.image' },
      undefined,
      [list],
    );

    const { _default: values } = draft.currentValues;

    /**
     * Pick a file, and edit the list while it’s being processed.
     * @param {Parameters<typeof updateListField>[0]['manipulate']} manipulate Change to the list.
     */
    const pickFile = async (manipulate) => {
      const finish = holdProcessing();

      vi.mocked(processResources).mockClear();

      /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
        createFileDropEvent([await createMockImageFile({ name: 'new.png' })]),
      );
      await vi.waitFor(() => expect(processResources).toHaveBeenCalled());
      updateListField({ draft, locale: '_default', keyPath: 'gallery', manipulate });
      finish([{ value: 'blob:new' }]);
      await awaitPendingFieldUpdates();
    };

    await pickFile(({ valueList }) => valueList.reverse());
    expect({ ...values }).toEqual({
      'gallery.0.image': 'b',
      'gallery.0.alt': 'B',
      'gallery.1.image': 'blob:new',
      'gallery.1.alt': 'A',
    });
    expect(props.currentValue).toBe('');

    // The item is gone
    await pickFile(({ valueList }) => valueList.shift());
    expect({ ...values }).toEqual({ 'gallery.0.image': 'blob:new', 'gallery.0.alt': 'A' });
    expect(props.currentValue).toBe('');
  });

  test('adds files processed after the locale has changed to the locale they were picked in', async () => {
    const { draft, props, container } = await renderEditor(
      { name: 'images', multiple: true },
      [],
      {},
      { locale: 'en', keyPath: 'images', typedKeyPath: 'images', fieldId: 'images' },
      undefined,
      [],
      { en: {}, fr: {} },
    );

    const finish = holdProcessing();

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'new.png' })]),
    );
    await vi.waitFor(() => expect(processResources).toHaveBeenCalled());
    props.locale = 'fr';
    finish([{ value: 'blob:new' }]);
    await expect.poll(() => draft.currentValues.en['images.0']).toBe('blob:new');
    expect(draft.currentValues.fr['images.0']).toBeUndefined();
  });

  test('asks what to do with a file that has the name of an existing asset', async () => {
    const { props, container } = await renderEditor({}, '');

    // The dialog is rendered at the app level
    await render(ConflictResolutionDialog, {});

    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'photo.png' })]),
    );

    const dialog = page.getByRole('alertdialog');

    await expect.element(dialog).toBeInTheDocument();
    // Cancelling leaves the field alone
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => page.getByRole('alertdialog').elements().length).toBe(0);
    expect(props.currentValue).toBe('');
  });

  test('ignores the unsaved assets of an earlier draft state that are read late', async () => {
    const { draft, container } = await renderEditor({}, '');
    /** @type {((assets: any[]) => void)[]} */
    const resolvers = [];

    await vi.waitFor(() => expect(getUnsavedAssets).toHaveBeenCalled());
    onTestFinished(() => {
      vi.mocked(getUnsavedAssets).mockReset();
    });
    // Read the draft’s files synchronously like the real function, so their changes are tracked
    vi.mocked(getUnsavedAssets).mockImplementation(({ draft: _draft }) => {
      void Object.keys(_draft.files);

      return new Promise((resolve) => {
        resolvers.push(resolve);
      });
    });
    // The draft’s files change twice, and the reads are answered in reverse order
    draft.files['blob:a'] = /** @type {any} */ ({ file: new File(['a'], 'a.png') });
    await vi.waitFor(() => expect(resolvers.length).toBeGreaterThan(0));

    const firstReadCount = resolvers.length;

    draft.files['blob:b'] = /** @type {any} */ ({ file: new File(['b'], 'b.png') });
    await vi.waitFor(() => expect(resolvers.length).toBe(firstReadCount * 2));
    resolvers.slice(firstReadCount).forEach((resolve) => resolve([{ name: 'latest.png' }]));
    await vi.waitFor(() => {});
    resolvers.slice(0, firstReadCount).forEach((resolve) => resolve([{ name: 'stale.png' }]));
    await vi.waitFor(() => {});
    vi.mocked(listAssets).mockClear();

    // The assets listed for the duplicate check are read when a file is dropped
    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'new.png' })]),
    );

    await vi.waitFor(() => expect(listAssets).toHaveBeenCalled());
    expect(vi.mocked(listAssets).mock.calls[0][0].unsavedAssets).toEqual([{ name: 'latest.png' }]);
  });

  test('takes a pasted image', async () => {
    const { props } = await renderEditor({}, '');
    const blob = await createMockImageFile();

    vi.spyOn(navigator.clipboard, 'read').mockResolvedValue([
      /** @type {any} */ ({ types: ['image/png'], getType: vi.fn().mockResolvedValue(blob) }),
    ]);

    await page.getByRole('button', { name: 'Paste Image' }).click();
    await expect.poll(() => props.currentValue).toMatch(/^blob:/);
  });

  test('replaces one of multiple files, and reorders them by dragging', async () => {
    const { draft, props, container } = await renderEditor(
      { name: 'images', multiple: true },
      ['/static/uploads/a.png', '/static/uploads/b.png'],
      { 'images.0': '/static/uploads/a.png', 'images.1': '/static/uploads/b.png' },
      { keyPath: 'images', typedKeyPath: 'images', fieldId: 'images' },
    );

    await page.getByRole('button', { name: 'Replace Image' }).nth(1).click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await expect
      .poll(() => document.querySelectorAll('#select-assets-grid [role="option"]').length)
      .toBe(1);
    await page
      .elementLocator(
        /** @type {HTMLElement} */ (document.querySelector('#select-assets-grid [role="option"]')),
      )
      .click();
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await expect
      .poll(() => draft.currentValues._default['images.1'])
      .toBe('/static/uploads/photo.png');
    expect(draft.currentValues._default['images.0']).toBe('/static/uploads/a.png');

    // Reflect the draft in the value, the way the field editor does, then drag the first item
    // below the second
    props.currentValue = ['/static/uploads/a.png', '/static/uploads/photo.png'];
    await expect.poll(() => container.querySelectorAll('.item-list > div').length).toBe(2);

    const [first, second] = container.querySelectorAll('.item-list > div');
    const item = /** @type {HTMLElement} */ (first.querySelector('.filled'));
    const dataTransfer = new DataTransfer();

    item.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));

    const { bottom } = second.getBoundingClientRect();

    second.dispatchEvent(
      new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer,
        clientY: bottom - 1,
      }),
    );
    // The move is previewed, animated, before it’s committed
    await expect
      .poll(() => container.querySelector('.item-list > div [role="textbox"]')?.textContent?.trim())
      .toBe('/static/uploads/photo.png');
    second.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    item.dispatchEvent(new DragEvent('dragend', { bubbles: true }));

    await expect
      .poll(() => draft.currentValues._default['images.0'])
      .toBe('/static/uploads/photo.png');
  });

  test('adds a file dropped or pasted after one of multiple files is replaced', async () => {
    const { draft, container } = await renderEditor(
      { name: 'images', multiple: true },
      ['/static/uploads/a.png', '/static/uploads/b.png'],
      { 'images.0': '/static/uploads/a.png', 'images.1': '/static/uploads/b.png' },
      { keyPath: 'images', typedKeyPath: 'images', fieldId: 'images' },
    );

    await page.getByRole('button', { name: 'Replace Image' }).nth(1).click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await expect
      .poll(() => document.querySelectorAll('#select-assets-grid [role="option"]').length)
      .toBe(1);
    await page
      .elementLocator(
        /** @type {HTMLElement} */ (document.querySelector('#select-assets-grid [role="option"]')),
      )
      .click();
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await expect
      .poll(() => draft.currentValues._default['images.1'])
      .toBe('/static/uploads/photo.png');

    // A dropped file is added to the list instead of replacing the same item again
    /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
      createFileDropEvent([await createMockImageFile({ name: 'c.png' })]),
    );
    await expect.poll(() => draft.currentValues._default['images.2']).toMatch(/^blob:/);
    expect(draft.currentValues._default['images.1']).toBe('/static/uploads/photo.png');

    // So is a pasted one, after the Replace dialog is dismissed
    await page.getByRole('button', { name: 'Replace Image' }).nth(0).click();
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();

    vi.spyOn(navigator.clipboard, 'read').mockResolvedValue([
      /** @type {any} */ ({
        types: ['image/png'],
        getType: vi.fn().mockResolvedValue(await createMockImageFile()),
      }),
    ]);

    await page.getByRole('button', { name: 'Paste Image' }).click();
    await expect.poll(() => draft.currentValues._default['images.3']).toMatch(/^blob:/);
    expect(draft.currentValues._default['images.0']).toBe('/static/uploads/a.png');
  });

  describe('Video field', () => {
    test('takes a dropped video, and labels the field for videos', async () => {
      const { props, container } = await renderEditor({ widget: 'video' }, '');
      const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' });

      // There’s no video to paste from the clipboard
      expect(page.getByRole('button', { name: /Paste/ }).elements()).toHaveLength(0);
      /** @type {HTMLElement} */ (container.querySelector('.drop-target')).dispatchEvent(
        createFileDropEvent([file]),
      );

      await expect.poll(() => props.currentValue).toMatch(/^blob:/);
      await expect.element(page.getByRole('button', { name: 'Replace Video' })).toBeVisible();
      await expect.element(page.getByRole('button', { name: 'Remove Video' })).toBeVisible();
    });

    test('opens the dialog for videos only', async () => {
      await renderEditor({ widget: 'video' }, '');
      await page.getByRole('button', { name: 'Browse' }).click();

      const dialog = page.getByRole('dialog', { name: 'Select Video' });

      await expect.element(dialog).toBeInTheDocument();
      await expect
        .element(dialog.getByRole('searchbox', { name: 'Search for Videos' }))
        .toBeVisible();
      // The image in the folder isn’t offered
      expect(document.querySelectorAll('#select-assets-grid [role="option"]')).toHaveLength(0);
      await dialog
        .getByRole('radio', { name: 'Enter URL' })
        .or(dialog.getByRole('option', { name: 'Enter URL' }))
        .click();
      await expect.element(dialog.getByText('Enter URL of the video:')).toBeVisible();
    });
  });
});
