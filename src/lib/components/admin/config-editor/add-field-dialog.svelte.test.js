import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import AddFieldDialog from './add-field-dialog.svelte';

/**
 * Render the dialog, open.
 * @param {boolean} [isType] Whether to add a variable type.
 * @returns {Promise<{ props: { open: boolean, onAdd: import('vitest').Mock } }>} Props, which
 * follow the bindings.
 */
const renderDialog = async (isType = false) => {
  const props = $state({
    open: true,
    isType,
    siblings: [{ name: 'title' }, { label: 'No Name' }],
    onAdd: vi.fn(),
  });

  await render(AddFieldDialog, props);

  return { props };
};

describe('AddFieldDialog', () => {
  test('adds a field with what has been entered, trimmed', async () => {
    const { props } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: 'Add Field' });
    const typeSelect = dialog.getByRole('combobox', { name: 'Field Type' });

    await expect.element(dialog).toBeVisible();
    await expect.element(typeSelect).toHaveTextContent('string');
    await dialog.getByRole('textbox', { name: 'Name' }).fill(' body ');
    await dialog.getByRole('textbox', { name: 'Label' }).fill(' Body ');
    await typeSelect.click();

    const markdown = page.getByRole('option', { name: 'markdown', exact: true });

    // Shown with its icon
    expect(markdown.element().querySelector('.icon')?.textContent).toBe('article');
    await markdown.click();
    await expect.element(typeSelect).toHaveTextContent('markdown');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect
      .poll(() => props.onAdd)
      .toHaveBeenCalledExactlyOnceWith({ name: 'body', label: 'Body', type: 'markdown' });
    await expect.element(dialog).not.toBeInTheDocument();
    expect(props.open).toBe(false);

    // Opening it again starts afresh
    props.open = true;

    await expect.element(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('');
    await expect.element(dialog.getByRole('textbox', { name: 'Label' })).toHaveValue('');
    await expect.element(typeSelect).toHaveTextContent('string');
  });

  test('shows what’s wrong with the name once Add is clicked, and keeps the dialog open', async () => {
    const { props } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: 'Add Field' });
    const name = dialog.getByRole('textbox', { name: 'Name' });
    const add = dialog.getByRole('button', { name: 'Add' });

    await expect.element(dialog).toBeVisible();
    expect(dialog.getByRole('alert').elements()).toHaveLength(0);
    await expect.element(name).not.toHaveAttribute('aria-invalid', 'true');

    await add.click();
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('Enter a name.');
    await expect.element(name).toHaveAttribute('aria-invalid', 'true');
    await expect.element(add).toBeDisabled();

    await name.fill('my title');
    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('Don’t use spaces, dots, asterisks, colons or angle brackets.');

    await name.fill('title');
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('This name is already used.');

    await name.fill('subtitle');
    await expect.element(add).toBeEnabled();
    expect(dialog.getByRole('alert').elements()).toHaveLength(0);
    expect(props.onAdd).not.toHaveBeenCalled();
    await expect.element(dialog).toBeVisible();

    await add.click();
    await expect
      .poll(() => props.onAdd)
      .toHaveBeenCalledExactlyOnceWith({ name: 'subtitle', label: '', type: 'string' });
  });

  test('adds a variable type, which has no field type', async () => {
    const { props } = await renderDialog(true);
    const dialog = page.getByRole('dialog', { name: 'Add Variable Type' });

    await expect.element(dialog).toBeVisible();
    await expect
      .element(dialog.getByRole('combobox', { name: 'Field Type' }))
      .not.toBeInTheDocument();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('hero');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect
      .poll(() => props.onAdd)
      .toHaveBeenCalledExactlyOnceWith({ name: 'hero', label: '', type: 'string' });
  });

  test('offers the fieldsets that can be included', async () => {
    const props = $state({
      open: true,
      isType: false,
      siblings: [],
      fieldsets: ['seo', 'link'],
      onAdd: vi.fn(),
      onInclude: vi.fn(),
    });

    await render(AddFieldDialog, props);

    const dialog = page.getByRole('dialog', { name: 'Add Field' });
    const name = dialog.getByRole('textbox', { name: 'Name' });

    await expect.element(dialog.getByRole('radio', { name: 'New Field' })).toBeChecked();
    await expect.element(name).toBeVisible();
    await dialog.getByRole('radio', { name: 'Fieldset' }).click();
    await expect.element(name).not.toBeInTheDocument();

    const select = dialog.getByRole('combobox', { name: 'Fieldset' });

    await expect.element(select).toHaveTextContent('seo');
    await select.click();
    await page.getByRole('option', { name: 'link' }).click();
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.poll(() => props.onInclude).toHaveBeenCalledExactlyOnceWith('link');
    expect(props.onAdd).not.toHaveBeenCalled();
    await expect.element(dialog).not.toBeInTheDocument();

    // Opening it again starts afresh
    props.isType = true;
    props.open = true;

    const typeDialog = page.getByRole('dialog', { name: 'Add Variable Type' });

    await expect
      .element(typeDialog.getByRole('radio', { name: 'New Variable Type' }))
      .toBeChecked();
    await typeDialog.getByRole('radio', { name: 'Fieldset' }).click();
    await expect.element(select).not.toBeInTheDocument();
    await expect
      .element(typeDialog.getByRole('combobox', { name: 'Fieldset' }))
      .toHaveTextContent('seo');
  });
});
