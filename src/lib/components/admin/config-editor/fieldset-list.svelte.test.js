import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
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

  test('can’t delete a fieldset including itself while it’s included elsewhere', async () => {
    const { props } = await renderList({
      fieldsets: {
        blocks: [{ name: 'children', widget: 'list', fields: [{ include: 'blocks' }] }],
      },
      singletons: [{ name: 'home', fields: [{ include: 'blocks' }] }],
    });

    const note = page.getByText(/can’t be deleted while it’s included elsewhere/);

    await listbox.getByRole('option', { name: 'blocks' }).click();
    await expect.element(deleteButton).toBeDisabled();
    await expect.element(note).toBeVisible();
    await expect
      .element(deleteButton)
      .toHaveAccessibleDescription(
        '“\u2068blocks\u2069” can’t be deleted while it’s included elsewhere, because it includes ' +
          'itself. Remove those includes first.',
      );

    // Once nothing else includes it, it can be deleted, and nothing is copied
    props.config.singletons[0].fields = [];
    await expect.element(note).not.toBeInTheDocument();
    await deleteButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await expect.element(dialog).toMatchTextContent('Delete “\u2068blocks\u2069”?');
    await expect.element(dialog).not.toMatchTextContent('copied');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.element(page.getByText('There are no fieldsets.')).toBeVisible();
  });

  describe('includes closing a loop', () => {
    const fieldDialog = page.getByRole('dialog', { name: 'Add Field' });
    const depth = page.getByRole('spinbutton', { name: 'max_depth' });

    /**
     * Get the settings of the fieldsets the dialog offers, then choose one and add it.
     * @param {string[]} offered Names expected in the list.
     * @param {string} name Name to choose.
     */
    const addInclude = async (offered, name) => {
      await fieldDialog.getByRole('radio', { name: 'Fieldset' }).click();
      await fieldDialog.getByRole('combobox', { name: 'Fieldset' }).click();
      await expect
        .poll(() =>
          page
            .getByRole('option')
            .elements()
            .filter((element) => !element.closest('[aria-label="Fieldsets"]'))
            // The selected one has a check mark icon
            .map((element) => element.textContent?.replace(/check\s*$/, '').trim()),
        )
        .toEqual(offered);
      await page.getByRole('option', { name, exact: true }).last().click();
      await fieldDialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect.element(fieldDialog).not.toBeInTheDocument();
    };

    test('gives `max_depth` to a fieldset added to itself, which can be changed', async () => {
      const { props } = await renderList({
        fieldsets: {
          blocks: [{ name: 'children', widget: 'list', fields: [{ name: 'note' }] }],
          link: [{ name: 'url' }],
        },
        singletons: [],
      });

      await listbox.getByRole('option', { name: 'blocks' }).click();

      // Click the item’s own row, as the middle of an expanded item is a child
      const item = tree.getByRole('treeitem', { name: 'children list' });

      await expect.element(item).toBeInTheDocument();
      await userEvent.click(
        /** @type {HTMLElement} */ (item.element().querySelector(':scope > .row')),
      );
      await page.getByRole('button', { name: 'Add Subfield', exact: true }).click();
      await addInclude(['blocks', 'link'], 'blocks');

      /**
       * Get the list the include is added to.
       * @returns {any[]} List.
       */
      const list = () => props.config.fieldsets.blocks[0].fields;

      expect(list()).toEqual([{ name: 'note' }, { include: 'blocks', max_depth: 3 }]);
      await expect.element(depth).toHaveValue('3');
      await expect.element(depth).toHaveAttribute('aria-valuemin', '2');
      await expect.element(depth).toHaveAttribute('aria-valuemax', '10');
      await expect
        .element(depth)
        .toHaveAccessibleDescription(/counting the outermost one.+`required: false`/);

      await depth.fill('5');
      await expect.poll(() => list()[1]).toEqual({ include: 'blocks', max_depth: 5 });

      // The input stays, as the include still closes a loop
      await depth.clear();
      await expect.poll(() => list()[1]).toEqual({ include: 'blocks' });
      expect(Object.keys(list()[1])).toEqual(['include']);
      await expect.element(depth).toHaveValue('');

      await depth.fill('4');
      await expect.poll(() => list()[1]).toEqual({ include: 'blocks', max_depth: 4 });
    });

    test('doesn’t offer the fieldset itself in its top-level list', async () => {
      const { props } = await renderList({
        fieldsets: {
          blocks: [{ name: 'title' }],
          link: [{ name: 'url' }],
          wrapper: [{ include: 'blocks' }],
        },
        singletons: [],
      });

      await listbox.getByRole('option', { name: 'blocks' }).click();
      await page.getByRole('button', { name: 'Add Field', exact: true }).click();
      await addInclude(['link'], 'link');

      // An ordinary include has no settings for the depth
      expect(props.config.fieldsets.blocks).toEqual([{ name: 'title' }, { include: 'link' }]);
      await expect.element(page.getByRole('button', { name: 'Edit Fieldset' })).toBeVisible();
      await expect.element(depth).not.toBeInTheDocument();
    });

    test('shows a leftover `max_depth`, so it can be removed', async () => {
      const { props } = await renderList({
        fieldsets: {},
        singletons: [],
      });

      props.config.fieldsets = {
        card: [
          { include: 'link', max_depth: 4 },
          { include: 'gone', max_depth: '4' },
        ],
        link: [{ name: 'url' }],
      };

      await listbox.getByRole('option', { name: 'card' }).click();

      // A value of another type is left as it is
      await tree.getByRole('treeitem', { name: 'gone Fieldset' }).click();
      await expect.element(page.getByText('This fieldset is not defined.')).toBeVisible();
      await expect.element(depth).toHaveValue('');
      expect(props.config.fieldsets.card[1]).toEqual({ include: 'gone', max_depth: '4' });

      await tree.getByRole('treeitem', { name: 'link Fieldset' }).click();
      await expect.element(depth).toHaveValue('4');
      await depth.clear();
      await expect.poll(() => props.config.fieldsets.card[0]).toEqual({ include: 'link' });
      await expect.element(depth).not.toBeInTheDocument();
    });
  });
});
