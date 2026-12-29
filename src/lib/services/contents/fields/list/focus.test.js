// @vitest-environment happy-dom

import { beforeEach, describe, expect, test } from 'vitest';

import { isFocusLeaving } from './focus';

/**
 * Check whether focus moving from the input in the list to the given element leaves the list.
 * @param {string | null} id ID of the element.
 * @returns {boolean} Result.
 */
const check = (id) =>
  isFocusLeaving(
    /** @type {FocusEvent} */ (
      /** @type {unknown} */ ({
        currentTarget: document.getElementById('root'),
        relatedTarget: id ? document.getElementById(id) : null,
      })
    ),
  );

describe('isFocusLeaving', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div id="ancestor" tabindex="-1">
        <div id="root"><input id="inside" /></div>
        <input id="outside" />
      </div>
      <dialog><button id="in-dialog"></button></dialog>
      <div popover="manual"><button id="in-popover"></button></div>
      <dialog open class="pane-wrapper"><input id="in-other-pane" /></dialog>
    `;
  });

  // An editor pane is a `<dialog>` without being an overlay
  test('tells the focus has left when it goes to another pane', () => {
    expect(check('in-other-pane')).toBe(true);
  });

  test('tells the focus has left only when it goes elsewhere in the page', () => {
    expect(check('outside')).toBe(true);
    expect(check('inside')).toBe(false);
    expect(check('ancestor')).toBe(false);
    expect(check('in-dialog')).toBe(false);
    expect(check('in-popover')).toBe(false);
    expect(check(null)).toBe(false);
  });

  test('works when the list is in a dialog itself', () => {
    document.body.innerHTML = `
      <dialog><div id="root"></div><input id="outside" /></dialog>
    `;

    expect(check('outside')).toBe(true);
  });
});
