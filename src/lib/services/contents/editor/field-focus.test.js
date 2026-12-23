// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { focusAddedField, focusAddFieldButton, focusFieldControl } from './field-focus';

const options = { maxAttempts: 3, interval: 0 };
/**
 * Get an element of the page.
 * @param {string} selector Selector.
 * @returns {HTMLElement} Element.
 */
const get = (selector) => /** @type {HTMLElement} */ (document.querySelector(selector));

describe('field focus', () => {
  beforeEach(() => {
    /**
     * Stand in for the method, which happy-dom doesn’t have.
     * @returns {boolean} Whether the element is visible.
     */
    HTMLElement.prototype.checkVisibility = function checkVisibility() {
      return !this.hidden;
    };

    vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});

    document.body.innerHTML = `
      <div id="list">
        <section class="field" data-key-path="alt">
          <div class="field-wrapper">
            <button id="tool"></button><input id="hidden" hidden><input id="input">
          </div>
        </section>
        <div class="add-field"><button id="add"></button></div>
      </div>
      <div id="empty"></div>
    `;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('focuses the first visible text box before a button', () => {
    focusFieldControl(get('.field-wrapper'));
    expect(document.activeElement).toBe(get('#input'));
  });

  test('focuses a button if there’s no text box, and does nothing without a control', () => {
    get('#input').remove();
    focusFieldControl(get('.field-wrapper'));
    expect(document.activeElement).toBe(get('#tool'));

    focusFieldControl(get('#empty'));
    focusFieldControl(undefined);
    expect(document.activeElement).toBe(get('#tool'));
  });

  test('scrolls to and focuses the added field of the list', async () => {
    await focusAddedField(get('#list'), 'alt', options);

    expect(document.activeElement).toBe(get('#input'));
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledExactlyOnceWith({
      block: 'nearest',
    });
  });

  test('gives up on a field that doesn’t appear', async () => {
    await focusAddedField(get('#list'), 'width', { maxAttempts: 2, interval: 0 });

    expect(document.activeElement).toBe(document.body);
  });

  test('tries again while the element can’t take the focus', async () => {
    const button = get('#add');
    const focus = vi.spyOn(button, 'focus').mockImplementationOnce(() => {});

    await focusAddFieldButton(get('#list'), options);

    expect(focus).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(button);
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledOnce();
  });

  test('uses its own defaults', async () => {
    await focusAddFieldButton(get('#list'));

    expect(document.activeElement).toBe(get('#add'));
  });
});
