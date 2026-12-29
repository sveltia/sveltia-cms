// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { containInteractiveEvents, isInteractiveEvent } from './interactive';

describe('interactive elements', () => {
  test('tells whether an event came from an interactive element within the container', () => {
    const outer = document.createElement('div');

    outer.setAttribute('tabindex', '0');
    outer.innerHTML = `
      <div class="container">
        <p><a href="#x"><b>link</b></a></p>
        <button>button</button>
        <span class="text">text</span>
        <a class="anchor">no link</a>
        <div tabindex="0" class="tab">tab</div>
      </div>`;
    document.body.append(outer);

    const container = /** @type {Element} */ (outer.querySelector('.container'));
    /** @type {boolean[]} */
    const results = [];

    container.addEventListener('click', (event) => {
      results.push(isInteractiveEvent(event, container));
    });

    ['b', 'button', '.text', '.anchor', '.tab'].forEach((selector) => {
      /** @type {HTMLElement} */ (container.querySelector(selector)).click();
    });
    /** @type {HTMLElement} */ (container).click();

    expect(results).toEqual([true, true, false, false, true, false]);
    outer.remove();
  });

  describe('containInteractiveEvents()', () => {
    const outer = document.createElement('div');
    const element = document.createElement('div');
    const onEvent = vi.fn();

    /**
     * Dispatch a `keydown` event on an element.
     * @param {string} selector Selector of the element.
     * @param {string} key Pressed key.
     */
    const press = (selector, key) => {
      element
        .querySelector(selector)
        ?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    };

    beforeEach(() => {
      element.innerHTML = '<button>button</button><span>text</span>';
      outer.append(element);
      document.body.append(outer);
      outer.addEventListener('click', onEvent);
      outer.addEventListener('keydown', onEvent);
    });

    afterEach(() => {
      outer.remove();
      outer.removeEventListener('click', onEvent);
      outer.removeEventListener('keydown', onEvent);
    });

    test('stops only the clicks and activation keys of an interactive element', () => {
      const detach = containInteractiveEvents(element);

      element.querySelector('button')?.click();
      press('button', 'Enter');
      press('button', ' ');
      expect(onEvent).not.toHaveBeenCalled();

      element.querySelector('span')?.click();
      press('span', 'Enter');
      press('button', 'ArrowDown');
      expect(onEvent).toHaveBeenCalledTimes(3);

      detach();
      element.querySelector('button')?.click();
      press('button', 'Enter');
      expect(onEvent).toHaveBeenCalledTimes(5);
    });
  });
});
