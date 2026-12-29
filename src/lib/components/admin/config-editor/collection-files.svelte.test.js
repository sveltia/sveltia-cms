import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';
import { dragOnto } from '$lib/test/drag';

import CollectionFiles from './collection-files.svelte';

vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

/**
 * A schema with the definition of a collection file.
 */
const SCHEMA = {
  definitions: {
    CollectionFile: {
      properties: {
        name: { type: 'string' },
        file: { type: 'string' },
        fields: { type: 'array' },
        admin: { type: 'boolean' },
      },
    },
    CompanionFile: {
      properties: {
        name: { type: 'string' },
        path: { type: 'string' },
        extension: { type: 'string' },
        fields: { type: 'array' },
      },
    },
  },
};

/**
 * Render the files.
 * @param {Record<string, any>} [initialCollection] File collection.
 * @returns {Promise<{ collection: Record<string, any> }>} The collection, a deep state the
 * component edits.
 */
const renderFiles = async (
  initialCollection = {
    name: 'pages',
    files: [
      { name: 'home', label: 'Home', file: 'content/home.md', fields: [{ name: 'title' }] },
      { name: 'about', file: 'content/about.md', fields: [] },
      {},
    ],
  },
) => {
  /** @type {Record<string, any>} */
  const collection = $state(initialCollection);

  await render(CollectionFiles, {
    collection,
    config: { collections: [collection] },
    onOpenFieldset: vi.fn(),
  });

  return { collection };
};

const listbox = page.getByRole('listbox', { name: 'Files' });
const addFile = page.getByRole('button', { name: 'Add File' });
const moveUp = page.getByRole('button', { name: 'Move Up' }).first();
const moveDown = page.getByRole('button', { name: 'Move Down' }).first();
const deleteButton = page.getByRole('button', { name: 'Delete' }).first();

/**
 * Get the labels of the files listed.
 * @returns {string[]} Labels.
 */
const getOptionLabels = () =>
  listbox
    .getByRole('option')
    .elements()
    .map((option) => /** @type {string} */ (option.textContent).trim());

/**
 * Get the names of the files.
 * @param {Record<string, any>} collection Collection.
 * @returns {string[]} Names.
 */
const getNames = (collection) => collection.files.map((/** @type {any} */ file) => file.name);

describe('CollectionFiles', () => {
  beforeEach(() => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
  });

  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  test('lists the files, nothing selected', async () => {
    await renderFiles();

    await expect.element(listbox.getByRole('option', { name: 'Home' })).toBeVisible();
    expect(getOptionLabels()).toEqual(['Home', 'about', 'Unnamed']);
    await expect.element(addFile).toBeEnabled();
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeDisabled();
    await expect.element(deleteButton).toBeDisabled();
    expect(page.getByRole('heading').elements()).toHaveLength(0);
  });

  test('lists no files when the collection has none', async () => {
    await renderFiles({ name: 'pages' });

    await expect.element(listbox).toBeInTheDocument();
    expect(listbox.getByRole('option').elements()).toHaveLength(0);
  });

  test('shows the settings and fields of the selected file, which can be edited', async () => {
    const { collection } = await renderFiles();

    await listbox.getByRole('option', { name: 'Home' }).click();

    await expect.element(page.getByRole('heading', { name: 'Home', level: 4 })).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'Fields', level: 5 })).toBeVisible();

    const file = page.getByRole('textbox', { name: 'file' });

    await expect.element(file).toHaveValue('content/home.md');
    await file.fill('content/index.md');
    expect(collection.files[0].file).toBe('content/index.md');
    // The fields are edited in the tree
    await expect.element(page.getByRole('textbox', { name: 'fields' })).not.toBeInTheDocument();
    await expect
      .element(
        page.getByRole('tree', { name: 'Fields' }).getByRole('treeitem', { name: 'title string' }),
      )
      .toBeVisible();

    await listbox.getByRole('option', { name: 'about' }).click();
    await expect.element(page.getByRole('heading', { name: 'about', level: 4 })).toBeVisible();
    await expect
      .element(page.getByRole('textbox', { name: 'file' }))
      .toHaveValue('content/about.md');
    await expect.element(page.getByText('There are no fields.')).toBeVisible();
  });

  test('offers the `admin` option only for a file that already has it', async () => {
    await renderFiles({
      name: 'pages',
      files: [
        { name: 'home', file: 'content/home.md' },
        { name: 'about', file: 'content/about.md', admin: true },
      ],
    });

    await listbox.getByRole('option', { name: 'home' }).click();
    await expect.element(page.getByRole('textbox', { name: 'file' })).toBeVisible();
    await expect.element(page.getByRole('combobox', { name: 'admin' })).not.toBeInTheDocument();

    await listbox.getByRole('option', { name: 'about' }).click();
    await expect.element(page.getByRole('combobox', { name: 'admin' })).toBeVisible();
  });

  test('moves the selected file up and down', async () => {
    const { collection } = await renderFiles();

    await listbox.getByRole('option', { name: 'Home' }).click();
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeEnabled();

    await moveDown.click();
    expect(getNames(collection)).toEqual(['about', 'home', undefined]);
    // The moved file stays selected
    await expect
      .element(listbox.getByRole('option', { name: 'Home' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(moveUp).toBeEnabled();

    await moveUp.click();
    expect(getNames(collection)).toEqual(['home', 'about', undefined]);
    await expect.element(moveUp).toBeDisabled();

    // The last file can’t be moved further down
    await listbox.getByRole('option', { name: 'Unnamed' }).click();
    await expect.element(moveDown).toBeDisabled();
    await expect.element(moveUp).toBeEnabled();
  });

  test('reorders the files by dragging them, keeping the selection', async () => {
    const { collection } = await renderFiles();
    const home = listbox.getByRole('option', { name: 'Home' });

    // Nothing selected
    dragOnto(listbox.getByRole('option', { name: 'Unnamed' }).element(), home.element());
    await expect.poll(() => getNames(collection)).toEqual([undefined, 'home', 'about']);

    await home.click();
    dragOnto(home.element(), listbox.getByRole('option', { name: 'about' }).element(), {
      position: 'after',
    });
    await expect.poll(() => getNames(collection)).toEqual([undefined, 'about', 'home']);
    await expect.element(home).toHaveAttribute('aria-selected', 'true');
    await expect.element(moveDown).toBeDisabled();
  });

  test('deletes the selected file once confirmed', async () => {
    const { collection } = await renderFiles();

    await listbox.getByRole('option', { name: 'Home' }).click();
    await deleteButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await expect
      .element(dialog)
      .toMatchTextContent('Delete “\u2068Home\u2069”? Its content file is kept in the repository.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(collection.files).toHaveLength(3);

    await deleteButton.click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => getNames(collection)).toEqual(['about', undefined]);
    await expect.element(page.getByRole('heading')).not.toBeInTheDocument();
    await expect.element(deleteButton).toBeDisabled();
    expect(getOptionLabels()).toEqual(['about', 'Unnamed']);
  });

  test('adds a file, which is selected', async () => {
    const { collection } = await renderFiles({ name: 'pages' });

    await addFile.click();

    const dialog = page.getByRole('dialog', { name: 'Add File' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('contact');
    await dialog.getByRole('textbox', { name: 'Label' }).fill('Contact');
    await dialog.getByRole('textbox', { name: 'File' }).fill('content/contact.md');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => collection.files).toHaveLength(1);
    expect(collection.files[0]).toEqual({
      name: 'contact',
      label: 'Contact',
      file: 'content/contact.md',
      fields: [{ name: 'title', label: 'Title', widget: 'string' }],
    });
    await expect
      .element(listbox.getByRole('option', { name: 'Contact' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('heading', { name: 'Contact', level: 4 })).toBeVisible();

    // A name another file uses is rejected
    await addFile.click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('contact');
    await dialog.getByRole('textbox', { name: 'File' }).fill('content/contact-2.md');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('This name is already used.');
    expect(collection.files).toHaveLength(1);
  });
});

describe('CollectionFiles with companion files', () => {
  beforeEach(() => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
  });

  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  /**
   * Render the companion files of a collection.
   * @param {Record<string, any>} [initialCollection] Entry collection.
   * @param {boolean} [canAdd] Whether a file can be added.
   * @returns {Promise<{ collection: Record<string, any> }>} The collection.
   */
  const renderCompanions = async (
    initialCollection = { name: 'posts', folder: 'content/posts' },
    canAdd = true,
  ) => {
    /** @type {Record<string, any>} */
    const collection = $state(initialCollection);

    await render(CollectionFiles, {
      collection,
      config: { collections: [collection] },
      onOpenFieldset: vi.fn(),
      companion: true,
      canAdd,
    });

    return { collection };
  };

  const companions = page.getByRole('listbox', { name: 'Companion Files' });
  const addCompanion = page.getByRole('button', { name: 'Add Companion File' });

  test('adds, edits and deletes a companion file', async () => {
    const { collection } = await renderCompanions();

    await addCompanion.click();

    const dialog = page.getByRole('dialog', { name: 'Add Companion File' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('details');
    await dialog.getByRole('textbox', { name: 'File Path' }).fill('{{slug}}/details');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.element(companions.getByRole('option', { name: 'details' })).toBeVisible();
    expect(collection.companion_files).toEqual([
      {
        name: 'details',
        path: '{{slug}}/details',
        fields: [{ name: 'title', label: 'Title', widget: 'string' }],
      },
    ]);

    await page.getByRole('textbox', { name: 'extension' }).fill('yaml');
    expect(collection.companion_files[0].extension).toBe('yaml');
    await expect.element(page.getByRole('textbox', { name: 'fields' })).not.toBeInTheDocument();
    await expect
      .element(
        page.getByRole('tree', { name: 'Fields' }).getByRole('treeitem', { name: 'Title string' }),
      )
      .toBeVisible();

    await page.getByRole('button', { name: 'Delete' }).first().click();

    const confirm = page.getByRole('alertdialog', { name: 'Delete' });

    await expect
      .element(confirm)
      .toMatchTextContent('Delete “\u2068details\u2069”? Its content files are kept');
    await confirm.getByRole('button', { name: 'Delete' }).click();
    // The option is removed along with its last file
    await expect.poll(() => 'companion_files' in collection).toBe(false);
  });

  test('reorders them and rejects a taken name', async () => {
    const { collection } = await renderCompanions({
      name: 'posts',
      folder: 'content/posts',
      companion_files: [
        { name: 'a', path: '{{slug}}/a', fields: [] },
        { name: 'b', path: '{{slug}}/b', fields: [] },
      ],
    });

    await companions.getByRole('option', { name: 'a' }).click();
    await page.getByRole('button', { name: 'Move Down' }).first().click();
    expect(collection.companion_files.map((/** @type {any} */ f) => f.name)).toEqual(['b', 'a']);

    await addCompanion.click();

    const dialog = page.getByRole('dialog', { name: 'Add Companion File' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('a');
    await dialog.getByRole('textbox', { name: 'File Path' }).fill('{{slug}}/c');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('This name is already used.');
  });

  test('can’t add one where they aren’t supported', async () => {
    await renderCompanions({ name: 'posts', folder: 'content/posts' }, false);

    await expect.element(addCompanion).toBeDisabled();
  });
});
