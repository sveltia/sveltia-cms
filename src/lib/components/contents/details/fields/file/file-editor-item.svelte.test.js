import { flushSync } from 'svelte';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { globalAssetFolder } from '$lib/services/assets/folders';
import { fetchYouTubeVideoInfo } from '$lib/services/integrations/media-libraries/youtube';
import { getSourceFile } from '$lib/services/utils/media/image/source-file';
import { createMockAsset, createMockImageFile, initTestConfig, setAssets } from '$lib/test/config';
import { expectFileNameSelected } from '$lib/test/dialog';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import FileEditorItem from './file-editor-item.svelte';

vi.mock('$lib/services/integrations/media-libraries/youtube', { spy: true });

/**
 * Render the item within a draft.
 * @param {string} value Field value.
 * @param {Record<string, any>} [props] Props to override.
 * @param {Record<string, any>} [draftProps] Draft properties to override.
 * @returns {Promise<{ draft: any, container: HTMLElement, props: any }>} Draft, container and
 * props.
 */
const renderItem = async (value, props = {}, draftProps = {}) => {
  const fieldConfig = { name: 'image', widget: 'image' };

  const draft = createMockDraft({
    fields: [fieldConfig],
    values: { _default: { image: value } },
    draft: draftProps,
  });

  const itemProps = $state({
    value,
    fieldId: 'image',
    fieldConfig,
    collectionName: 'posts',
    typedKeyPath: 'image',
    onReplace: vi.fn(),
    onRemove: vi.fn(),
    ...props,
  });

  const { container } = await renderWithDraft(FileEditorItem, { draft, props: itemProps });

  return { draft, container, props: itemProps };
};

describe('FileEditorItem', () => {
  beforeAll(async () => {
    await initTestConfig({ site_url: 'https://example.com' });
    setAssets([
      createMockAsset({
        name: 'photo.png',
        file: await createMockImageFile(),
        asset: { folder: globalAssetFolder.current },
      }),
    ]);
  });

  test('shows a saved asset with its path and the actions', async () => {
    const onReplace = vi.fn();
    const onRemove = vi.fn();
    const { container } = await renderItem('/static/uploads/photo.png', { onReplace, onRemove });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/photo.png');
    await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/);
    // A saved asset can’t be renamed here
    expect(page.getByRole('button', { name: 'Rename' }).elements()).toHaveLength(0);

    await page.getByRole('button', { name: 'Replace Image' }).click();
    expect(onReplace).toHaveBeenCalledOnce();

    await page.getByRole('button', { name: 'Remove Image' }).click();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  test('shows an image URL, without its query string', async () => {
    const { container } = await renderItem('https://images.example.com/a.jpg?w=100&h=100');

    await expect
      .element(page.getByRole('textbox'))
      .toHaveTextContent('https://images.example.com/a.jpg…');
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      'https://images.example.com/a.jpg?w=100&h=100',
    );
  });

  test('shows a URL without a query string as is', async () => {
    const { container } = await renderItem('https://cdn.example.com/a.png');

    await expect
      .poll(() => container.querySelector('img')?.getAttribute('src'))
      .toBe('https://cdn.example.com/a.png');
    await expect
      .element(page.getByRole('textbox'))
      .toHaveTextContent('https://cdn.example.com/a.png');
  });

  test('shows a file of an unknown kind without a preview', async () => {
    const { container } = await renderItem('/uploads/notes.xyz', {
      fieldConfig: { name: 'file', widget: 'file' },
    });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('/uploads/notes.xyz');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.no-thumbnail')).toHaveTextContent('draft');
  });

  test('shows a folder with a folder icon', async () => {
    const { container } = await renderItem('/uploads/gallery', {
      fieldConfig: { name: 'folder', widget: 'file', select_folder: true },
    });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('/uploads/gallery');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.no-thumbnail')).toHaveTextContent('folder');
  });

  test('renames an unsaved file', async () => {
    const file = await createMockImageFile({ name: 'new photo.png' });
    const blobURL = URL.createObjectURL(file);

    const { draft } = await renderItem(
      blobURL,
      {},
      { files: { [blobURL]: { file, folder: globalAssetFolder.current } } },
    );

    await expect
      .element(page.getByRole('textbox'))
      .toHaveTextContent('/static/uploads/new photo.png');

    await page.getByRole('button', { name: 'Rename' }).click();

    const input = page.getByRole('textbox');

    await expectFileNameSelected(input, 'new photo.png');
    await input.fill('Renamed Photo.png');
    await userEvent.keyboard('{Enter}');

    // The name is sanitized
    await expect
      .element(page.getByRole('textbox'))
      .toHaveTextContent('/static/uploads/Renamed Photo.png');
    expect(draft.files[blobURL].file.name).toBe('Renamed Photo.png');
    // The original is still known, for its Exif data
    expect(getSourceFile(draft.files[blobURL].file).name).toBe('new photo.png');
  });

  test('slugifies the new name with the `slugify_filename` option', async () => {
    const config = { site_url: 'https://example.com' };

    await initTestConfig({
      ...config,
      media_libraries: { default: { config: { slugify_filename: true } } },
    });

    try {
      const file = await createMockImageFile({ name: 'new-photo.png' });
      const blobURL = URL.createObjectURL(file);

      const { draft } = await renderItem(
        blobURL,
        {},
        { files: { [blobURL]: { file, folder: globalAssetFolder.current } } },
      );

      await page.getByRole('button', { name: 'Rename' }).click();

      const input = page.getByRole('textbox');

      await expectFileNameSelected(input, 'new-photo.png');
      // The current name is already a slug, so there’s nothing to show
      expect(page.getByRole('status').elements()).toHaveLength(0);

      await input.fill('Blog Photo 1.png');
      await expect
        .element(page.getByRole('status'))
        .toHaveTextContent('The file will be saved as “\u2068blog-photo-1.png\u2069”.');
      await userEvent.keyboard('{Enter}');

      await expect
        .element(page.getByRole('textbox'))
        .toHaveTextContent('/static/uploads/blog-photo-1.png');
      expect(draft.files[blobURL].file.name).toBe('blog-photo-1.png');
      expect(page.getByRole('status').elements()).toHaveLength(0);
    } finally {
      await initTestConfig(config);
    }
  });

  test('shows the name filled with the file name template, until renamed by hand', async () => {
    const file = await createMockImageFile({ name: 'new photo.png' });
    const blobURL = URL.createObjectURL(file);

    const nameTemplate = {
      template: '{{filename}}-{{year}}',
      randomValues: new Map(),
      dateTimeParts: { year: '2026' },
    };

    const { draft } = await renderItem(
      blobURL,
      {},
      { files: { [blobURL]: { file, folder: globalAssetFolder.current, nameTemplate } } },
    );

    await expect
      .element(page.getByRole('textbox'))
      .toHaveTextContent('/static/uploads/new-photo-2026.png');

    await page.getByRole('button', { name: 'Rename' }).click();

    const input = page.getByRole('textbox');

    await expectFileNameSelected(input, 'new-photo-2026.png');

    // Applying the name as is keeps the template
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('button', { name: 'Rename' })).toBeVisible();
    expect(draft.files[blobURL].nameTemplate).toBeDefined();

    await page.getByRole('button', { name: 'Rename' }).click();
    await input.fill('Manual.png');
    await userEvent.keyboard('{Enter}');

    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/Manual.png');
    expect(draft.files[blobURL].file.name).toBe('Manual.png');
    expect(draft.files[blobURL].nameTemplate).toBeUndefined();
  });

  test('asks for confirmation when the extension changes, and can cancel', async () => {
    const file = await createMockImageFile({ name: 'photo.png' });
    const blobURL = URL.createObjectURL(file);

    const { draft } = await renderItem(
      blobURL,
      {},
      { files: { [blobURL]: { file, folder: globalAssetFolder.current } } },
    );

    await page.getByRole('button', { name: 'Rename' }).click();
    await expectFileNameSelected(page.getByRole('textbox'), 'photo.png');
    await page.getByRole('textbox').fill('photo.webp');
    await page.getByRole('button', { name: 'Done' }).click();

    const dialog = page.getByRole('alertdialog');

    await expect.element(dialog).toBeInTheDocument();
    await dialog.getByRole('button', { name: 'Rename' }).click();
    await expect.poll(() => draft.files[blobURL].file.name).toBe('photo.webp');

    // Editing can be cancelled
    await page.getByRole('button', { name: 'Rename' }).click();
    await expectFileNameSelected(page.getByRole('textbox'), 'photo.webp');
    await page.getByRole('textbox').fill('other.webp');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/photo.webp');
  });

  test('keeps the name when it’s left as is, or emptied', async () => {
    const file = await createMockImageFile({ name: 'photo.png' });
    const blobURL = URL.createObjectURL(file);

    const { draft } = await renderItem(
      blobURL,
      {},
      { files: { [blobURL]: { file, folder: globalAssetFolder.current } } },
    );

    await page.getByRole('button', { name: 'Rename' }).click();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/photo.png');

    await page.getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('textbox').fill('');
    await expect.element(page.getByRole('button', { name: 'Done' })).toBeDisabled();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/photo.png');
    expect(draft.files[blobURL].file).toBe(file);

    // Other keys are left to the input, where the name is selected without the extension
    await page.getByRole('button', { name: 'Rename' }).click();
    await userEvent.keyboard('a');
    await expect.element(page.getByRole('textbox')).toHaveValue('a.png');
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/photo.png');
  });

  test('goes back to the input when the extension change is not confirmed', async () => {
    const file = await createMockImageFile({ name: 'photo.png' });
    const blobURL = URL.createObjectURL(file);

    await renderItem(
      blobURL,
      {},
      { files: { [blobURL]: { file, folder: globalAssetFolder.current } } },
    );

    await page.getByRole('button', { name: 'Rename' }).click();
    await expectFileNameSelected(page.getByRole('textbox'), 'photo.png');
    await page.getByRole('textbox').fill('photo.webp');
    await userEvent.keyboard('{Enter}');

    const dialog = page.getByRole('alertdialog');

    await expect.element(dialog).toBeInTheDocument();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => document.querySelector('[role="alertdialog"]')).toBeNull();
    await expect.element(page.getByRole('textbox')).toHaveValue('photo.webp');
    await expect.element(page.getByRole('textbox')).toHaveFocus();
  });

  test('clears the preview when the value is removed', async () => {
    const { container, props } = await renderItem('/static/uploads/photo.png');

    await expect.poll(() => container.querySelector('img')).not.toBeNull();

    props.value = '';
    await expect.poll(() => container.querySelector('img')).toBeNull();
    await expect.element(page.getByRole('textbox')).toHaveTextContent('');
  });

  test('shows the saved path once an unsaved file is reverted', async () => {
    const file = await createMockImageFile({ name: 'new photo.png' });
    const blobURL = URL.createObjectURL(file);

    const { props } = await renderItem(
      blobURL,
      {},
      { files: { [blobURL]: { file, folder: globalAssetFolder.current } } },
    );

    await expect
      .element(page.getByRole('textbox'))
      .toHaveTextContent('/static/uploads/new photo.png');
    await expect.element(page.getByRole('button', { name: 'Rename' })).toBeVisible();

    props.value = '/static/uploads/photo.png';
    await expect.element(page.getByRole('textbox')).toHaveTextContent('/static/uploads/photo.png');
    expect(page.getByRole('button', { name: 'Rename' }).elements()).toHaveLength(0);
  });

  test('shows the preview of an unsaved file replacing a saved asset or another unsaved file', async () => {
    const fileA = await createMockImageFile({ name: 'a.png' });
    const fileB = await createMockImageFile({ name: 'b.png' });
    const blobA = URL.createObjectURL(fileA);
    const blobB = URL.createObjectURL(fileB);

    const { container, props } = await renderItem(
      '/static/uploads/photo.png',
      {},
      {
        files: {
          [blobA]: { file: fileA, folder: globalAssetFolder.current },
          [blobB]: { file: fileB, folder: globalAssetFolder.current },
        },
      },
    );

    await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/);

    props.value = blobA;
    await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toBe(blobA);

    props.value = blobB;
    await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toBe(blobB);
  });

  test('ignores the preview of an earlier value resolved after the current one', async () => {
    const file = await createMockImageFile({ name: 'a.png' });
    const blobURL = URL.createObjectURL(file);

    const { container, props } = await renderItem(
      '/static/uploads/photo.png',
      {},
      { files: { [blobURL]: { file, folder: globalAssetFolder.current } } },
    );

    await expect.poll(() => container.querySelector('img')).not.toBeNull();

    // The kind of the unsaved file is still being read when the value is removed
    props.value = blobURL;
    flushSync();
    props.value = '';
    flushSync();

    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    expect(container.querySelector('img')).toBeNull();
  });

  test('offers the reorder controls in a list', async () => {
    const onMove = vi.fn();

    await renderItem('/static/uploads/photo.png', { index: 1, itemCount: 3, onMove });

    await page.getByRole('button', { name: 'Reorder Item' }).element().focus();
    await userEvent.keyboard('{ArrowUp}');
    expect(onMove).toHaveBeenCalledWith(0, expect.anything());
  });

  test('can be dragged once grabbed', async () => {
    const onDragStart = vi.fn();
    const onDragEnd = vi.fn();

    const { container } = await renderItem('/static/uploads/photo.png', {
      index: 1,
      itemCount: 3,
      onMove: vi.fn(),
      onDragStart,
      onDragEnd,
    });

    const item = /** @type {HTMLElement} */ (container.querySelector('.filled'));
    const handle = page.getByRole('button', { name: 'Reorder Item' });

    handle.element().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await expect.poll(() => item.getAttribute('draggable')).toBe('true');

    const dataTransfer = new DataTransfer();

    item.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
    expect(onDragStart).toHaveBeenCalledOnce();
    expect(dataTransfer.getData('text/plain')).toBe('/static/uploads/photo.png');

    item.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    expect(onDragEnd).toHaveBeenCalledOnce();
    await expect.poll(() => item.getAttribute('draggable')).toBe('false');

    // A drag without a data transfer still starts
    handle.element().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await expect.poll(() => item.getAttribute('draggable')).toBe('true');
    item.dispatchEvent(new DragEvent('dragstart', { bubbles: true }));
    expect(onDragStart).toHaveBeenCalledTimes(2);
    item.dispatchEvent(new DragEvent('dragend', { bubbles: true }));

    // Releasing the handle without dragging
    handle.element().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await expect.poll(() => item.getAttribute('draggable')).toBe('true');
    handle.element().dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    await expect.poll(() => item.getAttribute('draggable')).toBe('false');
  });

  test('disables the actions while read-only', async () => {
    await renderItem('/static/uploads/photo.png', {
      readonly: true,
      index: 0,
      itemCount: 2,
      onMove: vi.fn(),
    });

    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
    await expect.element(page.getByRole('button', { name: 'Replace Image' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Remove Image' })).toBeDisabled();
    expect(page.getByRole('button', { name: 'Reorder Item' }).elements()).toHaveLength(0);
  });
});

describe('FileEditorItem with asset metadata', () => {
  beforeAll(async () => {
    await initTestConfig({
      site_url: 'https://example.com',
      media_libraries: { default: { config: { metadata: true } } },
    });
    setAssets([
      createMockAsset({
        name: 'photo.png',
        file: await createMockImageFile(),
        asset: { folder: globalAssetFolder.current },
      }),
    ]);
  });

  test('keeps the metadata edits of a saved asset in the draft', async () => {
    const { draft, container } = await renderItem('/static/uploads/photo.png');

    await expect.element(page.getByRole('button', { name: 'Edit Metadata' })).toBeVisible();
    // Before Replace and Remove
    expect(
      [...container.querySelectorAll('button:not(.thumbnail)')].map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(['Edit Metadata', 'Replace', 'Remove']);

    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await dialog.getByRole('textbox', { name: 'Credit' }).fill('Photo by Jane');
    await dialog.getByRole('button', { name: 'Done' }).click();

    await expect.element(dialog).not.toBeInTheDocument();
    expect(draft.assetMetadata['static/uploads/photo.png']).toEqual(
      expect.objectContaining({ credit: 'Photo by Jane' }),
    );

    // Opened again with the edits
    await page.getByRole('button', { name: 'Edit Metadata' }).click();
    await expect
      .element(dialog.getByRole('textbox', { name: 'Credit' }))
      .toHaveValue('Photo by Jane');
  });

  test('updates the metadata of an unsaved file', async () => {
    const file = await createMockImageFile({ name: 'new.png' });
    const blobURL = URL.createObjectURL(file);

    const { draft } = await renderItem(
      blobURL,
      {},
      {
        files: {
          [blobURL]: {
            file,
            folder: globalAssetFolder.current,
            metadata: { credit: 'Photo by Ana', source: { service: 'pexels' } },
          },
        },
      },
    );

    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await expect
      .element(dialog.getByRole('textbox', { name: 'Credit' }))
      .toHaveValue('Photo by Ana');
    // An unsaved image is shown to set its focal point on
    await expect.element(dialog.getByRole('slider', { name: 'Focal Point' })).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Alternative Text' }).fill('A kite');
    await dialog.getByRole('button', { name: 'Done' }).click();

    await vi.waitFor(() =>
      expect(draft.files[blobURL].metadata).toEqual({
        credit: 'Photo by Ana',
        source: { service: 'pexels' },
        alt: { _default: 'A kite' },
      }),
    );
  });

  test('offers no metadata for an image URL or a read-only field', async () => {
    await renderItem('https://cdn.example.com/a.png');
    await expect.element(page.getByRole('button', { name: 'Remove Image' })).toBeInTheDocument();
    expect(page.getByRole('button', { name: 'Edit Metadata' }).elements()).toHaveLength(0);

    document.body.replaceChildren();
    await renderItem('/static/uploads/photo.png', { readonly: true });
    await expect.element(page.getByRole('button', { name: 'Remove Image' })).toBeDisabled();
    expect(page.getByRole('button', { name: 'Edit Metadata' }).elements()).toHaveLength(0);
  });

  test('opens a saved file in a dialog and returns the focus on closing', async () => {
    await renderItem('/static/uploads/photo.png', { readonly: true });

    const button = page.getByRole('button', { name: 'Preview \u2068photo.png\u2069' });
    const dialog = page.getByRole('dialog', { name: 'photo.png' });

    await button.click();
    await expect.element(dialog.getByRole('img', { name: 'photo.png' })).toBeInTheDocument();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(button).toHaveFocus();

    await button.click();
    await expect.element(dialog).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();

    await button.click();
    await expect.element(dialog).toBeInTheDocument();
    // A click in the gap around the content closes the dialog
    await dialog.click({ position: { x: 4, y: 4 } });
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('opens an unsaved text file', async () => {
    const file = new File(['Meeting notes'], 'notes.txt', { type: 'text/plain' });
    const blobURL = URL.createObjectURL(file);

    await renderItem(
      blobURL,
      { fieldConfig: { name: 'file', widget: 'file' } },
      { files: { [blobURL]: { file, folder: globalAssetFolder.current } } },
    );
    await page.getByRole('button', { name: 'Preview \u2068notes.txt\u2069' }).click();

    await expect.element(page.getByRole('figure')).toHaveTextContent('Meeting notes');
  });

  test('falls back to a plain label for a file without a name', async () => {
    await renderItem('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
    await page.getByRole('button', { name: 'Preview', exact: true }).click();

    await expect.element(page.getByRole('dialog', { name: 'Preview' })).toBeInTheDocument();
  });

  test('opens an external PDF in a frame', async () => {
    await renderItem('https://cdn.example.com/report.pdf', {
      fieldConfig: { name: 'file', widget: 'file' },
    });
    await page.getByRole('button', { name: 'Preview \u2068report.pdf\u2069' }).click();

    await expect
      .element(page.getByTitle('report.pdf'))
      .toHaveAttribute('src', 'https://cdn.example.com/report.pdf');
    // Anything can be behind an external URL
    await expect.element(page.getByTitle('report.pdf')).toHaveAttribute('sandbox');
  });

  test('offers no preview for a folder or a file that can’t be previewed', async () => {
    await renderItem('/uploads/gallery', {
      fieldConfig: { name: 'folder', widget: 'file', select_folder: true },
    });
    await expect.element(page.getByRole('textbox')).toHaveTextContent('/uploads/gallery');
    expect(page.getByRole('button', { name: /^Preview/ }).elements()).toHaveLength(0);

    document.body.replaceChildren();
    await renderItem('https://cdn.example.com/a.docx', {
      fieldConfig: { name: 'file', widget: 'file' },
    });
    await expect
      .element(page.getByRole('textbox'))
      .toHaveTextContent('https://cdn.example.com/a.docx');
    expect(page.getByRole('button', { name: /^Preview/ }).elements()).toHaveLength(0);
  });
});

describe('FileEditorItem with a YouTube video', () => {
  const link = 'https://youtu.be/dQw4w9WgXcQ';
  const fieldConfig = { name: 'image', widget: 'video' };

  test('shows the thumbnail and title, and the value if the title is unknown', async () => {
    vi.mocked(fetchYouTubeVideoInfo).mockResolvedValue({
      title: 'A title',
      authorName: '',
      thumbnailURL: '',
    });

    const { container, props } = await renderItem(link, { fieldConfig });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('A title');
    await expect
      .poll(() => container.querySelector('img')?.getAttribute('src'))
      .toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

    vi.mocked(fetchYouTubeVideoInfo).mockRejectedValue(new Error('Offline'));
    props.value = 'https://youtu.be/9bZkp7q19f0';
    await expect
      .element(page.getByRole('textbox'))
      .toHaveTextContent('https://youtu.be/9bZkp7q19f0');

    vi.mocked(fetchYouTubeVideoInfo).mockResolvedValue(undefined);
    props.value = link;
    await expect.element(page.getByRole('textbox')).toHaveTextContent(link);
  });
});
