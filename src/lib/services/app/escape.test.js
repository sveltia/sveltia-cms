// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { clickWithEscape } from './escape';

describe('clickWithEscape()', () => {
  /** @type {HTMLButtonElement} */
  let button;
  /** @type {HTMLInputElement} */
  let field;
  /** @type {() => void} */
  let cleanUp;
  const onClick = vi.fn();

  /**
   * Press a key on the text field.
   * @param {string} [key] Key.
   * @returns {KeyboardEvent} Event.
   */
  const press = (key = 'Escape') => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

    field.dispatchEvent(event);

    return event;
  };

  beforeEach(() => {
    button = document.createElement('button');
    field = document.createElement('input');
    button.addEventListener('click', onClick);
    document.body.append(button, field);
    document.elementsFromPoint = vi.fn(() => [button, document.body]);
    cleanUp = /** @type {() => void} */ (clickWithEscape(button));
  });

  afterEach(() => {
    cleanUp();
    document.body.replaceChildren();
  });

  test('clicks the button with Escape only', () => {
    press('Enter');
    expect(onClick).not.toHaveBeenCalled();
    expect(press().defaultPrevented).toBe(true);
    expect(onClick).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(button);
  });

  test('leaves the key to anything that uses it up', () => {
    field.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    press();
    field.addEventListener('keydown', (event) => event.stopPropagation(), { once: true });
    press();
    expect(onClick).not.toHaveBeenCalled();
    press();
    expect(onClick).toHaveBeenCalledOnce();
  });

  test('does nothing while the button is covered', () => {
    vi.mocked(document.elementsFromPoint).mockReturnValue([document.body]);
    expect(press().defaultPrevented).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
  });

  test('stops listening once cleaned up', () => {
    cleanUp();
    press();
    expect(onClick).not.toHaveBeenCalled();
  });
});
