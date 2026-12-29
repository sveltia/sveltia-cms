import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import EditableText from './editable-text.svelte';

/**
 * Render the component with the given props.
 * @param {Record<string, any>} [overrides] Props to override.
 * @returns {Promise<any>} Props, which are bindable.
 */
const renderEditableText = async (overrides = {}) => {
  const props = $state({
    id: 'value',
    value: 'photo.png',
    editLabel: 'Rename',
    editing: false,
    text: '',
    onApply: vi.fn(),
    ...overrides,
  });

  await render(EditableText, props);

  return props;
};

describe('EditableText', () => {
  test('shows the value, which can be edited with the pencil button', async () => {
    const props = await renderEditableText({ ariaLabelledby: 'label' });
    const value = page.getByRole('textbox');

    await expect.element(value).toHaveTextContent('photo.png');
    await expect.element(value).toHaveAttribute('aria-readonly', 'true');
    await expect.element(value).toHaveAttribute('aria-labelledby', 'label');
    // The value, like a file path or a slug, can be selected to copy
    await expect.element(value).toHaveClass('selectable-text');

    await page.getByRole('button', { name: 'Rename' }).click();

    const input = page.getByRole('textbox');

    await expect.element(input).toHaveValue('photo.png');
    await expect.element(input).toHaveFocus();
    expect(props.editing).toBe(true);

    await input.fill('image.png');
    await page.getByRole('button', { name: 'Done' }).click();

    expect(props.onApply).toHaveBeenCalledExactlyOnceWith('image.png');
    await expect.poll(() => props.editing).toBe(false);
  });

  test('starts editing with the given text and selection', async () => {
    await renderEditableText({
      value: '/uploads/photo.png',
      initialText: 'photo.png',
      /**
       * Select the file name without the extension.
       * @param {string} text Text.
       * @returns {number} Selection end.
       */
      getSelectionEnd: (text) => text.lastIndexOf('.'),
    });

    await page.getByRole('button', { name: 'Rename' }).click();

    const input = page.getByRole('textbox');

    await expect.element(input).toHaveValue('photo.png');

    const element = /** @type {HTMLInputElement} */ (input.element());

    expect([element.selectionStart, element.selectionEnd]).toEqual([0, 5]);
  });

  test('uses up the Escape key on its buttons as well, then leaves it alone', async () => {
    const props = await renderEditableText();
    const onKeyDown = vi.fn();

    // The Back button of the entry editor
    window.addEventListener('keydown', onKeyDown);
    onTestFinished(() => {
      window.removeEventListener('keydown', onKeyDown);
    });

    await page.getByRole('button', { name: 'Rename' }).click();

    /** @type {HTMLElement} */ (page.getByRole('button', { name: 'Done' }).element()).focus();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => props.editing).toBe(false);
    expect(props.onApply).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onKeyDown).toHaveBeenCalledOnce();
  });

  test('cancels with the Escape key once the focus has left, unless it’s in a dialog', async () => {
    const props = await renderEditableText();
    const onKeyDown = vi.fn();
    const dialog = document.createElement('dialog');

    window.addEventListener('keydown', onKeyDown);
    document.body.append(dialog);
    onTestFinished(() => {
      window.removeEventListener('keydown', onKeyDown);
      dialog.remove();
    });

    await page.getByRole('button', { name: 'Rename' }).click();
    await expect.element(page.getByRole('textbox')).toHaveFocus();

    // A confirmation dialog, say
    dialog.showModal();
    await userEvent.keyboard('{Escape}');
    expect(props.editing).toBe(true);
    expect(onKeyDown).toHaveBeenCalledOnce();

    /** @type {HTMLElement} */ (document.activeElement).blur();
    expect(document.activeElement).toBe(document.body);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => props.editing).toBe(false);
    expect(onKeyDown).toHaveBeenCalledOnce();
  });

  // An editor pane is a `<dialog>` which is just a box, unlike the page around it
  test('cancels with the Escape key once the focus has left the pane it’s in', async () => {
    const props = await renderEditableText();
    const pane = document.createElement('dialog');
    const wrapper = /** @type {HTMLElement} */ (document.querySelector('.editable-text'));
    const parent = /** @type {HTMLElement} */ (wrapper.parentElement);

    pane.className = 'pane-wrapper';
    pane.setAttribute('open', '');
    parent.append(pane);
    pane.append(wrapper);
    onTestFinished(() => {
      parent.append(wrapper);
      pane.remove();
    });

    await page.getByRole('button', { name: 'Rename' }).click();
    await expect.element(page.getByRole('textbox')).toHaveFocus();
    /** @type {HTMLElement} */ (document.activeElement).blur();
    expect(document.activeElement).toBe(document.body);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => props.editing).toBe(false);
  });

  test('doesn’t apply the text with the Enter key that commits an IME conversion', async () => {
    const props = await renderEditableText();

    await page.getByRole('button', { name: 'Rename' }).click();

    // Safari sends it once the composition has ended, with the `keyCode` of `229`
    page
      .getByRole('textbox')
      .element()
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true }));
    expect(props.onApply).not.toHaveBeenCalled();
    expect(props.editing).toBe(true);
  });

  test('applies the text with the Enter key, and cancels with the Escape key', async () => {
    const props = await renderEditableText();

    await page.getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('textbox').fill('image.png');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => props.editing).toBe(false);
    expect(props.onApply).not.toHaveBeenCalled();
    // The focus moves back to the pencil button rather than being lost
    await expect.element(page.getByRole('button', { name: 'Rename' })).toHaveFocus();

    await page.getByRole('button', { name: 'Rename' }).click();
    // Other keys are typed as usual
    await userEvent.keyboard('a');
    await page.getByRole('textbox').fill('image.png');
    await userEvent.keyboard('{Enter}');
    expect(props.onApply).toHaveBeenCalledExactlyOnceWith('image.png');
    await expect.poll(() => props.editing).toBe(false);
    await expect.element(page.getByRole('button', { name: 'Rename' })).toHaveFocus();

    await page.getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => props.editing).toBe(false);
    await expect.element(page.getByRole('button', { name: 'Rename' })).toHaveFocus();
  });

  test('focuses the value when it can no longer be edited after applying the text', async () => {
    const props = await renderEditableText({
      onApply: vi.fn(() => {
        props.canEdit = false;
      }),
    });

    await page.getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('button', { name: 'Done' }).click();

    await expect.element(page.getByRole('textbox')).toHaveFocus();
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  test('keeps editing when the text isn’t applied', async () => {
    const props = await renderEditableText({ onApply: vi.fn(() => false) });

    await page.getByRole('button', { name: 'Rename' }).click();
    await userEvent.keyboard('{Enter}');

    expect(props.onApply).toHaveBeenCalledOnce();
    expect(props.editing).toBe(true);
    await expect.element(page.getByRole('textbox')).toHaveValue('photo.png');
  });

  test('disables the Done button when asked', async () => {
    await renderEditableText({ applyDisabled: true, placeholder: 'placeholder' });

    await page.getByRole('button', { name: 'Rename' }).click();

    await expect.element(page.getByRole('button', { name: 'Done' })).toBeDisabled();
    await expect.element(page.getByRole('textbox')).toHaveAttribute('placeholder', 'placeholder');
  });

  test('focuses nothing when applying the text removes the component', async () => {
    /** @type {any} */
    let screen;

    const onApply = vi.fn(() => {
      screen.unmount();
    });

    screen = await render(EditableText, {
      id: 'value',
      value: 'photo.png',
      editLabel: 'Rename',
      onApply,
    });

    await page.getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('button', { name: 'Done' }).click();

    expect(onApply).toHaveBeenCalledOnce();
    await expect.element(page.getByRole('textbox')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });

  test('offers no pencil button when the value can’t be edited', async () => {
    await renderEditableText({ canEdit: false, readonly: false, invalid: true, required: true });

    const value = page.getByRole('textbox');

    expect(page.getByRole('button').elements()).toHaveLength(0);
    await expect.element(value).toHaveAttribute('aria-readonly', 'false');
    await expect.element(value).toHaveAttribute('aria-invalid', 'true');
    await expect.element(value).toBeRequired();
  });
});
