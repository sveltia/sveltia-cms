/**
 * Moving the focus around the fields in the editor.
 */

import { sleep } from '@sveltia/utils/misc';

/**
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Selectors of the controls in a field, in the order of preference: a text box comes first, as a
 * toolbar or a language selector can precede it.
 */
const CONTROL_SELECTORS = [
  'textarea, input:not([type="file"]), [contenteditable="true"]',
  'button, select, [tabindex="0"]',
];

/**
 * Find the control of a field to move the focus to.
 * @param {Element | null | undefined} wrapper Element holding the field’s controls.
 * @returns {HTMLElement | undefined} Control.
 */
const findFieldControl = (wrapper) =>
  /** @type {HTMLElement | undefined} */ (
    CONTROL_SELECTORS.flatMap((selector) => [...(wrapper?.querySelectorAll(selector) ?? [])]).find(
      (control) => control.checkVisibility(),
    )
  );

/**
 * Move the focus to the control of a field, if there’s one.
 * @param {Element | null | undefined} wrapper Element holding the field’s controls.
 */
export const focusFieldControl = (wrapper) => {
  // An editor loaded on demand may have no control yet
  findFieldControl(wrapper)?.focus();
};

/**
 * Move the focus to an element that may not be there yet, or can’t take the focus yet because a
 * menu is still open, trying again until it has the focus.
 * @param {() => HTMLElement | null | undefined} find Function to find the element.
 * @param {object} [options] Options.
 * @param {number} [options.maxAttempts] How many times to try before giving up.
 * @param {number} [options.interval] How long to wait between the attempts, in milliseconds.
 * @returns {Promise<void>} Promise that resolves once focused, or given up.
 */
const focusWhenReady = async (find, { maxAttempts = 20, interval = 50 } = {}) => {
  let scrolled = false;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const element = find();

    if (element) {
      if (!scrolled) {
        element.scrollIntoView({ block: 'nearest' });
        scrolled = true;
      }

      element.focus();

      if (element.ownerDocument.activeElement === element) {
        return;
      }
    }

    // eslint-disable-next-line no-await-in-loop
    await sleep(interval);
  }
};

/**
 * Move the focus to the control of a field just added to a field list, scrolling to it. It’s only
 * looked up among the fields of the list, as another editor, e.g. in a Relation field’s quick-add
 * dialog, can have the same key paths.
 * @param {Element} container Element holding the fields of the list.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @param {Parameters<typeof focusWhenReady>[1]} [options] Options.
 * @returns {Promise<void>} Promise that resolves once focused, or given up.
 */
export const focusAddedField = (container, keyPath, options) =>
  focusWhenReady(
    () =>
      findFieldControl(
        container.querySelector(
          `:scope > .field[data-key-path="${CSS.escape(keyPath)}"] > .field-wrapper`,
        ),
      ),
    options,
  );

/**
 * Move the focus to the Add Field button of a field list, e.g. after a field has gone back to the
 * menu.
 * @param {Element} container Element holding the fields of the list.
 * @param {Parameters<typeof focusWhenReady>[1]} [options] Options.
 * @returns {Promise<void>} Promise that resolves once focused, or given up.
 */
export const focusAddFieldButton = (container, options) =>
  focusWhenReady(
    () => /** @type {HTMLElement | null} */ (container.querySelector(':scope > .add-field button')),
    options,
  );
