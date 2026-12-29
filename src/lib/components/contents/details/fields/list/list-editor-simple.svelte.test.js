import { flushSync } from 'svelte';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { createMockDraft } from '$lib/test/draft';
import { renderFieldEditor } from '$lib/test/field.svelte';

import ListEditorSimple from './list-editor-simple.svelte';

/**
 * @import { SimpleListField } from '$lib/types/public';
 */

vi.mock('$lib/services/user/env.svelte', async () => {
  const { createState } = await import('$lib/services/utils/state.svelte');

  return { env: createState({ hasMouse: true }), initUserEnvDetection: vi.fn() };
});

/**
 * Render the editor within a draft.
 * @param {string[]} value Field value.
 * @param {object} [options] Options.
 * @param {Partial<SimpleListField>} [options.config] Field options.
 * @param {boolean} [options.readonly] Whether the field is read-only.
 * @returns {Promise<{ draft: any, props: any, container: HTMLElement, unmount: () => void }>}
 * Draft, props, container and a function to unmount the editor.
 */
const renderEditor = async (value, { config = {}, readonly = false } = {}) => {
  /** @type {SimpleListField} */
  const fieldConfig = { name: 'tags', widget: 'list', ...config };

  const draft = createMockDraft({
    fields: [fieldConfig],
    values: { _default: Object.fromEntries(value.map((item, index) => [`tags.${index}`, item])) },
  });

  const { props, container, unmount } = await renderFieldEditor(ListEditorSimple, {
    fieldConfig,
    fieldLabel: 'Tags',
    locale: '_default',
    currentValue: value,
    props: { readonly },
    draft,
  });

  return { draft, props, container, unmount };
};

/**
 * Get the items stored in the draft. The list itself is stored as an empty placeholder next to the
 * numbered item keys.
 * @param {any} draft Draft.
 * @returns {string[]} Items.
 */
const getStoredItems = (draft) =>
  Object.entries(draft.currentValues._default)
    .filter(([key]) => key.startsWith('tags.'))
    .map(([, value]) => value);

/**
 * Get the values of the item inputs.
 * @returns {string[]} Values.
 */
const getInputValues = () =>
  page
    .getByRole('textbox', { name: 'Item Value' })
    .elements()
    .map((input) => /** @type {HTMLInputElement} */ (input).value);

describe('ListEditorSimple', () => {
  test('shows an input per item', async () => {
    await renderEditor(['a', 'b']);

    expect(getInputValues()).toEqual(['a', 'b']);
  });

  test('shows one empty input for an empty list, without item controls', async () => {
    await renderEditor([]);

    expect(getInputValues()).toEqual(['']);
    await expect
      .element(page.getByRole('button', { name: 'Remove' }))
      .toHaveAttribute('aria-disabled', 'true');
    await expect
      .element(page.getByRole('button', { name: 'Reorder Item' }))
      .toHaveAttribute('aria-disabled', 'true');
    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-required', 'true');
  });

  test('leaves the stored value alone until the items are edited', async () => {
    const { draft } = await renderEditor(['a', 'b']);

    expect(getInputValues()).toEqual(['a', 'b']);
    // Rewriting the value would add the list placeholder, which the loaded content doesn’t have,
    // so opening the entry would count as a change
    expect(draft.currentValues._default).toEqual({ 'tags.0': 'a', 'tags.1': 'b' });
  });

  test('stores the edited items, skipping blank ones', async () => {
    const { draft } = await renderEditor(['a', 'b']);

    await page.getByRole('textbox').nth(1).fill('  ');
    await expect.poll(() => getStoredItems(draft)).toEqual(['a']);

    await page.getByRole('textbox').nth(1).fill('c');
    await expect.poll(() => getStoredItems(draft)).toEqual(['a', 'c']);
  });

  test('doesn’t store the edited items once unmounted', async () => {
    const { draft, unmount } = await renderEditor(['a', 'b']);
    const input = /** @type {HTMLInputElement} */ (page.getByRole('textbox').nth(1).element());

    // The edit is written to the draft in a microtask, by which time the editor is gone, e.g.
    // along with a removed list item
    input.value = 'c';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    unmount();
    await Promise.resolve();

    expect(draft.currentValues._default).toEqual({ 'tags.0': 'a', 'tags.1': 'b' });
  });

  test('adds an item with the button or the Enter key', async () => {
    await renderEditor(['a']);

    await page.getByRole('button', { name: /Add\W+tags/ }).click();
    await expect.poll(getInputValues).toEqual(['a', '']);
    await expect.element(page.getByRole('textbox').nth(1)).toHaveFocus();

    await page.getByRole('textbox').nth(0).element().focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(getInputValues).toEqual(['a', '', '']);
    await expect.element(page.getByRole('textbox').nth(1)).toHaveFocus();
  });

  test('does not add an item beyond the maximum', async () => {
    await renderEditor(['a', 'b'], { config: { max: 2 } });

    await expect.element(page.getByRole('textbox').nth(1)).toBeVisible();
    expect(page.getByRole('button', { name: /Add\W+tags/ }).elements()).toHaveLength(0);
    await page.getByRole('textbox').nth(0).element().focus();
    await userEvent.keyboard('{Enter}');
    expect(getInputValues()).toEqual(['a', 'b']);
  });

  test('shows a list limited to one item as a single input', async () => {
    await renderEditor(['a'], { config: { max: 1 } });

    await expect.element(page.getByRole('textbox')).toHaveValue('a');
    // Neither reordering nor removing can do anything with the one row, and there’s no room to add
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  test('shows the item controls for more items than a limit of one', async () => {
    await renderEditor(['a', 'b'], { config: { max: 1 } });

    await expect.element(page.getByRole('textbox').nth(1)).toHaveValue('b');
    expect(page.getByRole('button', { name: 'Remove' }).elements()).toHaveLength(2);
  });

  test('removes an item', async () => {
    const { draft } = await renderEditor(['a', 'b', 'c']);

    await page.getByRole('button', { name: 'Remove' }).nth(1).click();

    await expect.poll(getInputValues).toEqual(['a', 'c']);
    await expect.poll(() => getStoredItems(draft)).toEqual(['a', 'c']);
    await expect.element(page.getByRole('textbox').nth(1)).toHaveFocus();
  });

  test('keeps the focus in a row while typing', async () => {
    const { draft } = await renderEditor(['a', 'b']);
    const input = page.getByRole('textbox').nth(1);

    await page.getByRole('button', { name: /Add\W+tags/ }).click();
    await expect.element(page.getByRole('textbox').nth(2)).toHaveFocus();

    const blankInput = page.getByRole('textbox').nth(2).element();

    // The leading space leaves the row blank, so it isn’t stored until the letter is typed
    await userEvent.keyboard(' c');
    await expect.poll(() => getStoredItems(draft)).toEqual(['a', 'b', 'c']);
    expect(page.getByRole('textbox').nth(2).element()).toBe(blankInput);
    await expect.element(page.getByRole('textbox').nth(2)).toHaveFocus();

    const element = input.element();

    await input.click();
    await userEvent.keyboard('xyz');
    await expect.poll(() => getStoredItems(draft)).toEqual(['a', 'bxyz', 'c']);
    expect(input.element()).toBe(element);
    await expect.element(input).toHaveFocus();
  });

  test('keeps each row with its item as the items are reordered or removed', async () => {
    await renderEditor(['a', 'b', 'c']);
    await expect.poll(getInputValues).toEqual(['a', 'b', 'c']);

    const [a, b, c] = page.getByRole('textbox').elements();

    await page.getByRole('button', { name: 'Reorder Item' }).nth(2).element().focus();
    await userEvent.keyboard('{Home}');
    await expect.poll(getInputValues).toEqual(['c', 'a', 'b']);
    expect(page.getByRole('textbox').elements()).toEqual([c, a, b]);

    await page.getByRole('button', { name: 'Remove' }).nth(1).click();
    await expect.poll(getInputValues).toEqual(['c', 'b']);
    expect(page.getByRole('textbox').elements()).toEqual([c, b]);

    // A new item gets a row of its own rather than taking over the removed one
    await page.getByRole('button', { name: /Add\W+tags/ }).click();
    await expect.poll(getInputValues).toEqual(['c', 'b', '']);
    expect([a, b, c]).not.toContain(page.getByRole('textbox').nth(2).element());
  });

  test('renders the rows afresh for an external change to the value', async () => {
    const { props } = await renderEditor(['a', 'b']);

    await expect.poll(getInputValues).toEqual(['a', 'b']);

    const [a, b] = page.getByRole('textbox').elements();

    props.currentValue = ['a', 'x'];

    await expect.poll(getInputValues).toEqual(['a', 'x']);

    const [first, second] = page.getByRole('textbox').elements();

    expect(first).not.toBe(a);
    expect(second).not.toBe(b);
  });

  test('reorders an item with the keyboard', async () => {
    const { draft } = await renderEditor(['a', 'b', 'c']);

    await page.getByRole('button', { name: 'Reorder Item' }).nth(2).element().focus();
    await userEvent.keyboard('{Home}');

    await expect.poll(getInputValues).toEqual(['c', 'a', 'b']);
    await expect.poll(() => getStoredItems(draft)).toEqual(['c', 'a', 'b']);
    await expect.element(page.getByRole('button', { name: 'Reorder Item' }).nth(0)).toHaveFocus();
  });

  test('reorders an item by dragging', async () => {
    const { draft, container } = await renderEditor(['a', 'b']);

    await expect.poll(() => container.querySelectorAll('.item').length).toBe(2);

    const [first, second] = container.querySelectorAll('.item');
    const dataTransfer = new DataTransfer();
    // Grab the item with the handle, then drag it below the other item
    const handle = page.getByRole('button', { name: 'Reorder Item' }).nth(0);

    handle.element().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await expect.poll(() => first.getAttribute('draggable')).toBe('true');

    first.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
    expect(dataTransfer.getData('text/plain')).toBe('a');

    const { bottom } = second.getBoundingClientRect();

    second.dispatchEvent(
      new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer,
        clientY: bottom - 1,
      }),
    );
    second.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    first.dispatchEvent(new DragEvent('dragend', { bubbles: true }));

    await expect.poll(() => getStoredItems(draft)).toEqual(['b', 'a']);
    await expect
      .poll(() => container.querySelector('.item')?.getAttribute('draggable'))
      .toBe('false');

    // Releasing the handle without dragging
    handle.element().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await expect
      .poll(() => container.querySelector('.item')?.getAttribute('draggable'))
      .toBe('true');
    handle.element().dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    await expect
      .poll(() => container.querySelector('.item')?.getAttribute('draggable'))
      .toBe('false');
  });

  test('follows an external change to the value', async () => {
    const { props } = await renderEditor(['a']);

    props.currentValue = ['x', 'y'];

    await expect.poll(getInputValues).toEqual(['x', 'y']);

    // A removed value leaves one empty input
    props.currentValue = undefined;

    await expect.poll(getInputValues).toEqual(['']);
  });

  test('hides the controls when read-only', async () => {
    await renderEditor(['a', 'b'], { readonly: true });

    expect(page.getByRole('button').elements()).toHaveLength(0);
    await expect.element(page.getByRole('textbox').nth(0)).toHaveAttribute('aria-readonly', 'true');
  });

  test('does not add an item with the Enter key when read-only', async () => {
    const { draft } = await renderEditor(['a', 'b'], { readonly: true });

    await page.getByRole('textbox').nth(0).element().focus();
    await userEvent.keyboard('{Enter}');
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(getInputValues()).toEqual(['a', 'b']);
    expect(getStoredItems(draft)).toEqual(['a', 'b']);
  });
});

describe('ListEditorSimple with sort_by', () => {
  /**
   * Add a button outside the editor to move the focus to.
   * @returns {HTMLButtonElement} Button.
   */
  const addOutsideButton = () => {
    const button = document.createElement('button');

    button.textContent = 'Outside';
    document.body.append(button);
    onTestFinished(() => button.remove());

    return button;
  };

  /**
   * Get an item input.
   * @param {number} index Index.
   * @returns {HTMLInputElement} Input.
   */
  const getInput = (index) =>
    /** @type {HTMLInputElement} */ (
      page.getByRole('textbox', { name: 'Item Value' }).elements()[index]
    );

  const config = { sort_by: {} };

  test('has no controls to reorder the items, and changes nothing on open', async () => {
    const { draft } = await renderEditor(['b', 'a'], { config });

    expect(page.getByRole('button', { name: 'Reorder Item' }).elements()).toHaveLength(0);
    expect(getInputValues()).toEqual(['b', 'a']);
    expect(draft.currentValues._default).toEqual({ 'tags.0': 'b', 'tags.1': 'a' });
  });

  test('sorts once the focus leaves the list, keeping blank rows last', async () => {
    const { draft } = await renderEditor(['c', 'a', 'b'], { config });
    const outside = addOutsideButton();

    await page.getByRole('textbox').nth(0).fill('');
    getInput(1).focus();
    getInput(2).focus();
    expect(getInputValues()).toEqual(['', 'a', 'b']);

    outside.focus();

    await expect.poll(getInputValues).toEqual(['a', 'b', '']);
    await expect.poll(() => getStoredItems(draft)).toEqual(['a', 'b']);
  });

  test('sorts in descending order, leaving a sorted list alone', async () => {
    const { draft } = await renderEditor(['a', 'c', 'b'], {
      config: { sort_by: { direction: 'descending' } },
    });

    const outside = addOutsideButton();

    getInput(0).focus();
    outside.focus();
    await expect.poll(() => getStoredItems(draft)).toEqual(['c', 'b', 'a']);

    const values = { ...draft.currentValues._default };

    getInput(0).focus();
    outside.focus();
    expect(getInputValues()).toEqual(['c', 'b', 'a']);
    expect(draft.currentValues._default).toEqual(values);
  });

  test('doesn’t sort a read-only list, or one without the option', async () => {
    const outside = addOutsideButton();
    const readonly = await renderEditor(['b', 'a'], { config, readonly: true });

    getInput(0).focus();
    outside.focus();
    expect(getInputValues()).toEqual(['b', 'a']);
    readonly.unmount();

    await renderEditor(['b', 'a']);
    getInput(0).focus();
    outside.focus();
    expect(getInputValues()).toEqual(['b', 'a']);
  });
});

describe('ListEditorSimple with sort_by and a shared list', () => {
  test('sorts a list kept the same in every locale', async () => {
    const { draft } = await renderEditor(['b', 'a'], { config: { sort_by: {}, i18n: 'sync' } });
    const button = document.createElement('button');

    button.textContent = 'Outside';
    document.body.append(button);
    onTestFinished(() => button.remove());

    /** @type {HTMLElement} */ (page.getByRole('textbox').nth(0).element()).focus();
    button.focus();

    await expect.poll(() => getStoredItems(draft)).toEqual(['a', 'b']);
  });
});
