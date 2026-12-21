import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import FieldsetList from './fieldset-list.svelte';

/**
 * Render the fieldsets.
 * @param {Record<string, any>} [initialConfig] Configuration.
 * @returns {Promise<{ props: { config: Record<string, any>, selectedName: string | undefined } }>}
 * Props, which follow the changes.
 */
const renderList = async (
  initialConfig = {
    fieldsets: {
      link: [{ name: 'label', label: 'Label' }, { name: 'url' }],
      card: [{ name: 'title' }, { include: 'link' }],
    },
    singletons: [{ name: 'home', fields: [{ include: 'card' }] }],
  },
) => {
  const props = $state({
    config: initialConfig,
    selectedName: /** @type {string | undefined} */ (undefined),
  });

  await render(FieldsetList, props);

  return { props };
};

const listbox = page.getByRole('listbox', { name: 'Fieldsets' });
const toolbar = page.getByRole('toolbar', { name: 'Fieldsets' });
const addButton = toolbar.getByRole('button', { name: 'Add Fieldset' });
const renameButton = toolbar.getByRole('button', { name: 'Rename' });
const deleteButton = toolbar.getByRole('button', { name: 'Delete' });
const tree = page.getByRole('tree', { name: 'Fields' });

describe('FieldsetList', () => {
  test('lists the fieldsets and shows the fields of the one selected', async () => {
    const { props } = await renderList();

    await expect.poll(() => listbox.getByRole('option').elements()).toHaveLength(2);
    await expect.element(renameButton).toBeDisabled();
    await expect.element(deleteButton).toBeDisabled();
    // The order doesn’t matter
    await expect.element(toolbar.getByRole('button', { name: 'Move Up' })).not.toBeInTheDocument();

    await listbox.getByRole('option', { name: 'card' }).click();
    await expect.element(page.getByRole('heading', { name: 'card' })).toBeVisible();
    await expect.element(tree.getByRole('treeitem', { name: 'title string' })).toBeVisible();
    expect(props.selectedName).toBe('card');

    // A fieldset included in this one can be opened from here
    await tree.getByRole('treeitem', { name: 'link Fieldset' }).click();
    await page.getByRole('button', { name: 'Edit Fieldset' }).click();
    await expect.element(page.getByRole('heading', { name: 'link' })).toBeVisible();
    await expect.element(tree.getByRole('treeitem', { name: 'Label string' })).toBeVisible();
    expect(props.selectedName).toBe('link');
  });

  test('adds a fieldset, then fields to it', async () => {
    const { props } = await renderList({ singletons: [] });

    await expect.element(page.getByText('There are no fieldsets.')).toBeVisible();
    await addButton.click();

    const dialog = page.getByRole('dialog', { name: 'Add Fieldset' });

    await expect.poll(() => dialog.getByRole('textbox').elements()).toHaveLength(1);
    await dialog.getByRole('textbox', { name: 'Name' }).fill('seo');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.element(page.getByRole('heading', { name: 'seo' })).toBeVisible();
    expect(props.config.fieldsets).toEqual({ seo: [] });

    await page.getByRole('button', { name: 'Add Field', exact: true }).click();

    const fieldDialog = page.getByRole('dialog', { name: 'Add Field' });

    await fieldDialog.getByRole('textbox', { name: 'Name' }).fill('title');
    await fieldDialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.element(tree.getByRole('treeitem', { name: 'title string' })).toBeVisible();
    expect(props.config.fieldsets.seo).toEqual([{ name: 'title', widget: 'string' }]);
  });

  test('renames a fieldset along with its includes', async () => {
    const { props } = await renderList();
    const dialog = page.getByRole('dialog', { name: 'Rename Fieldset' });
    const name = dialog.getByRole('textbox', { name: 'Name' });
    const rename = dialog.getByRole('button', { name: 'Rename' });

    await listbox.getByRole('option', { name: 'link' }).click();
    await renameButton.click();
    await expect.element(name).toHaveValue('link');

    // Keeping the name is no error, and changes nothing
    await rename.click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(Object.keys(props.config.fieldsets)).toEqual(['link', 'card']);

    await renameButton.click();
    await name.fill('card');
    await rename.click();
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('This name is already used.');
    await name.fill('anchor');
    await rename.click();
    await expect.element(page.getByRole('heading', { name: 'anchor' })).toBeVisible();
    expect(props.config.fieldsets.card).toEqual([{ name: 'title' }, { include: 'anchor' }]);
    expect(props.selectedName).toBe('anchor');
  });

  test('deletes a fieldset, keeping its fields where it’s included', async () => {
    const { props } = await renderList();
    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await listbox.getByRole('option', { name: 'card' }).click();
    await deleteButton.click();
    await expect
      .element(dialog)
      .toMatchTextContent(
        'Delete “⁨card⁩”? Its fields are copied to the places where it’s included.',
      );
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => listbox.getByRole('option').elements()).toHaveLength(1);
    expect(props.config.singletons[0].fields).toEqual([{ name: 'title' }, { include: 'link' }]);
    await expect.element(tree).not.toBeInTheDocument();
    await expect.element(deleteButton).toBeDisabled();
  });

  test('doesn’t mention the includes of a fieldset without any', async () => {
    const { props } = await renderList({ fieldsets: { seo: [] } });
    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await listbox.getByRole('option', { name: 'seo' }).click();
    await deleteButton.click();
    await expect.element(dialog).toMatchTextContent('Delete “⁨seo⁩”?');
    await expect.element(dialog).not.toMatchTextContent('copied');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.element(page.getByText('There are no fieldsets.')).toBeVisible();
    expect(props.config).toEqual({});
  });
});
