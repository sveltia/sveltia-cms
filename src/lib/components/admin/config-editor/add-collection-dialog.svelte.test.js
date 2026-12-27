import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { checkNewCollectionName } from '$lib/services/config/editor/collections';

import AddCollectionDialog from './add-collection-dialog.svelte';

const config = { collections: [{ name: 'posts' }], singletons: [{ name: 'about' }] };
/**
 * Check a name against the collections and singletons of the configuration.
 * @param {string} name Name.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, if any.
 */
const checkName = (name) => checkNewCollectionName(name, config);

/**
 * Render the dialog, open.
 * @param {'entry' | 'file' | 'singleton' | 'collection_file' | 'companion_file'} [kind] Kind of the
 * item to add.
 * @returns {Promise<{ props: { open: boolean, kind: string, onAdd: import('vitest').Mock } }>}
 * Props, which follow the bindings.
 */
const renderDialog = async (kind = 'entry') => {
  const props = $state({
    open: true,
    kind,
    checkName,
    onAdd: vi.fn(),
  });

  await render(AddCollectionDialog, props);

  return { props };
};

describe('AddCollectionDialog', () => {
  test('adds an entry collection with what has been entered, trimmed', async () => {
    const { props } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: 'Add Entry Collection' });

    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Name' }).fill(' news ');
    await dialog.getByRole('textbox', { name: 'Label' }).fill(' News ');
    await dialog.getByRole('textbox', { name: 'Folder' }).fill('/content/news/');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect
      .poll(() => props.onAdd)
      .toHaveBeenCalledExactlyOnceWith({
        name: 'news',
        label: 'News',
        path: 'content/news',
      });
    await expect.element(dialog).not.toBeInTheDocument();
    expect(props.open).toBe(false);
  });

  test('shows what’s wrong once Add is clicked, and keeps the dialog open', async () => {
    const { props } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: 'Add Entry Collection' });
    const add = dialog.getByRole('button', { name: 'Add' });

    await expect.element(dialog).toBeVisible();
    expect(dialog.getByRole('alert').elements()).toHaveLength(0);

    await add.click();
    await expect.element(dialog.getByRole('alert').first()).toHaveTextContent('Enter a name.');
    await expect
      .element(dialog.getByRole('alert').nth(1))
      .toHaveTextContent('Enter a path relative to the project’s root folder.');
    await expect.element(add).toBeDisabled();

    await dialog.getByRole('textbox', { name: 'Name' }).fill('my posts');
    await expect
      .element(dialog.getByRole('alert').first())
      .toHaveTextContent('Use only letters, numbers, hyphens and underscores.');

    await dialog.getByRole('textbox', { name: 'Name' }).fill('blog');
    await dialog.getByRole('textbox', { name: 'Label' }).fill('Blog');
    await dialog.getByRole('textbox', { name: 'Folder' }).fill('content/blog');
    await expect.element(add).toBeEnabled();
    expect(dialog.getByRole('alert').elements()).toHaveLength(0);
    expect(props.onAdd).not.toHaveBeenCalled();

    await add.click();
    await expect
      .poll(() => props.onAdd)
      .toHaveBeenCalledExactlyOnceWith({ name: 'blog', label: 'Blog', path: 'content/blog' });
    expect(props.open).toBe(false);

    // Opening it again starts afresh
    props.open = true;

    await expect.element(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('');
    await expect.element(dialog.getByRole('textbox', { name: 'Label' })).toHaveValue('');
    expect(dialog.getByRole('alert').elements()).toHaveLength(0);
    await expect.element(add).toBeEnabled();
  });

  test('rejects a name that’s already used', async () => {
    const { props } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: 'Add Entry Collection' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('about');
    await dialog.getByRole('textbox', { name: 'Folder' }).fill('content/about');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.element(dialog.getByRole('alert')).toHaveTextContent('This name is already used.');
    await expect.element(dialog).toBeVisible();
    expect(props.onAdd).not.toHaveBeenCalled();
  });

  test('asks for the file of a file collection', async () => {
    const { props } = await renderDialog('file');
    const dialog = page.getByRole('dialog', { name: 'Add File Collection' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('pages');
    await dialog.getByRole('textbox', { name: 'File' }).fill('content/home.md');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect
      .poll(() => props.onAdd)
      .toHaveBeenCalledExactlyOnceWith({
        name: 'pages',
        label: '',
        path: 'content/home.md',
      });
  });

  test('asks for the file of a singleton', async () => {
    await renderDialog('singleton');

    const dialog = page.getByRole('dialog', { name: 'Add Singleton' });

    await expect.element(dialog.getByRole('textbox', { name: 'File' })).toBeVisible();
  });

  test('asks for the file of a file of a file collection', async () => {
    await renderDialog('collection_file');

    const dialog = page.getByRole('dialog', { name: 'Add File' });

    await expect.element(dialog.getByRole('textbox', { name: 'File' })).toBeVisible();
  });

  test('asks for a path with the slug tag for a companion file', async () => {
    const { props } = await renderDialog('companion_file');
    const dialog = page.getByRole('dialog', { name: 'Add Companion File' });
    const path = dialog.getByRole('textbox', { name: 'File Path' });

    await expect.element(path).toHaveAccessibleDescription(/relative to the collection folder/);
    await dialog.getByRole('textbox', { name: 'Name' }).fill('details');
    await path.fill('details');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.element(dialog.getByRole('alert')).toMatchTextContent('that contains {{slug}}');
    expect(props.onAdd).not.toHaveBeenCalled();

    await path.fill('{{slug}}/details');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect
      .poll(() => props.onAdd)
      .toHaveBeenCalledExactlyOnceWith({ name: 'details', label: '', path: '{{slug}}/details' });
  });
});
