import { sleep } from '@sveltia/utils/misc';

import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { revealFieldGroup } from '$lib/services/contents/editor/field-groups.svelte';
import { revealNestedFieldGroups } from '$lib/services/contents/editor/nested-field-groups';
import { getField } from '$lib/services/contents/entry/fields';
import { getKeysByPrefix, ITEM_INDEX_SUFFIX_REGEX } from '$lib/services/contents/entry/key-paths';
import { isFieldCollapsed } from '$lib/services/contents/fields/on-demand';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { FieldKeyPath, ObjectField, ListField } from '$lib/types/public';
 */

/**
 * Expander state changes accumulated by {@link syncExpanderStates}, waiting to be written to the
 * entry draft, keyed by draft. A draft has no entry when no flush is scheduled for it.
 * @type {WeakMap<EntryDraft, Record<FieldKeyPath, boolean>>}
 */
const pendingExpanderStates = new WeakMap();

/**
 * Apply the accumulated expander state changes to the entry draft in one go.
 * @param {EntryDraft} draft Entry draft.
 */
const flushExpanderStates = (draft) => {
  // Always set, because the flush is only scheduled right after the map is created
  const stateMap = /** @type {Record<FieldKeyPath, boolean>} */ (pendingExpanderStates.get(draft));

  pendingExpanderStates.delete(draft);

  Object.entries(stateMap).forEach(([keyPath, expanded]) => {
    draft.expanderStates._[keyPath] = expanded;
  });
};

/**
 * Get the initial object/list expander state based on the `collapsed` option. If `collapsed` is set
 * to `auto`, it checks if there are any values in the object. Otherwise, it uses the `collapsed`
 * option directly, which defaults to `false` (expanded).
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.key Key path of the item. For a List field, it’s a key path of the list
 * item, e.g. `authors.0`. For an Object field, it’s a key path of the object with the `#` suffix,
 * e.g. `details#`.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {boolean | 'auto'} [args.collapsed] The `collapsed` option value.
 * @returns {boolean} Whether th expander should be expanded.
 */
export const getInitialExpanderState = ({ draft, key, locale, collapsed = false }) => {
  // A state that is queued but not written yet is still the authoritative one
  const currentState = pendingExpanderStates.get(draft)?.[key] ?? draft.expanderStates?._[key];

  if (currentState !== undefined) {
    return currentState;
  }

  if (collapsed === 'auto') {
    // This runs for every item of a list as it’s rendered, so the direct children are looked up in
    // the shared snapshot’s sorted key index, rather than by going through every value of the
    // draft’s live values each time
    const valueMap = getValueMapSnapshot(draft, locale);
    const prefix = `${key.replace(/#$/, '')}.`;

    return !getKeysByPrefix(valueMap, prefix).some(
      (keyPath) => !keyPath.slice(prefix.length).includes('.') && !!valueMap[keyPath],
    );
  }

  return !collapsed;
};

/**
 * Check whether the object/list expander at the given key path is expanded, which it is until it’s
 * collapsed.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @param {string} key Key path of the expander, e.g. `authors.0` for a list item or `details#` for
 * an Object field or a List field itself.
 * @returns {boolean} Result.
 */
export const isExpanded = (draft, key) => draft?.expanderStates?._[key] ?? true;

/**
 * Sync the field object/list expander states between locales.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Record<FieldKeyPath, boolean>} args.stateMap Map of key path and state.
 */
export const syncExpanderStates = ({ draft, stateMap }) => {
  const currentStates = draft.expanderStates?._;

  if (!currentStates) {
    return;
  }

  let pendingStates = pendingExpanderStates.get(draft);

  const changes = Object.entries(stateMap).filter(
    ([keyPath, expanded]) => (pendingStates?.[keyPath] ?? currentStates[keyPath]) !== expanded,
  );

  // Object/List editors call this as they mount, so revealing n of them — by expanding a field or
  // merely scrolling — would write to the draft n times in a row. Drop no-op changes, and coalesce
  // the rest into a single write per tick, which is enough to collapse a whole mount storm into
  // one update.
  if (!changes.length) {
    return;
  }

  if (!pendingStates) {
    pendingStates = {};
    pendingExpanderStates.set(draft, pendingStates);
    queueMicrotask(() => flushExpanderStates(draft));
  }

  Object.assign(pendingStates, Object.fromEntries(changes));
};

/**
 * Get a list of keys for the expander states, given the key path. The returned keys could include
 * nested lists and objects.
 * @param {object} args Partial arguments for {@link getField}.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {FlattenedEntryContent} args.valueMap Object holding current entry values.
 * @param {FieldKeyPath} args.keyPath Key path, e.g. `testimonials.0.authors.2.foo`.
 * @param {boolean} [args.isIndexFile] Whether the corresponding entry is the collection’s special
 * index file used specifically in Hugo.
 * @returns {string[]} Keys, e.g. `['testimonials', 'testimonials.0', 'testimonials.0.authors',
 * 'testimonials.0.authors.2', 'testimonials.0.authors.2.foo']`.
 */
export const getExpanderKeys = ({
  collectionName,
  fileName,
  valueMap,
  keyPath,
  isIndexFile = false,
}) => {
  const keys = new Set();
  const getFieldArgs = { collectionName, fileName, valueMap, isIndexFile };

  keyPath.split('.').forEach((_keyPart, index, arr) => {
    const _keyPath = arr.slice(0, index + 1).join('.');
    const config = getField({ ...getFieldArgs, keyPath: _keyPath });
    const endingWithNumber = ITEM_INDEX_SUFFIX_REGEX.test(_keyPath);

    if (config?.widget === 'object') {
      if (endingWithNumber) {
        keys.add(_keyPath);
      }

      keys.add(`${_keyPath}#`);
    } else if (config?.widget === 'list') {
      keys.add(endingWithNumber ? _keyPath : `${_keyPath}#`);
    } else if (index > 0) {
      const parentKeyPath = arr.slice(0, index).join('.');
      const parentConfig = getField({ ...getFieldArgs, keyPath: parentKeyPath });

      if (
        parentConfig?.widget === 'object' &&
        'fields' in /** @type {ObjectField} */ (parentConfig)
      ) {
        keys.add(`${parentKeyPath}.${parentConfig.name}#`);
      }

      // A list item is expanded by its own key: `config` is the subfield of a List field with
      // `field`, or the resolved type of a List field with `types`, which has no `widget`
      if (
        parentConfig?.widget === 'list' &&
        ('field' in /** @type {ListField} */ (parentConfig) ||
          'types' in /** @type {ListField} */ (parentConfig))
      ) {
        keys.add(_keyPath);
      }
    }
  });

  return [...keys];
};

/**
 * Expand any invalid fields, including the parent list/object(s).
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 */
export const expandInvalidFields = ({ draft }) => {
  const { collectionName, fileName, currentValues, validities, isIndexFile } = draft;
  /** @type {Record<FieldKeyPath, boolean>} */
  const stateMap = {};

  Object.entries(validities ?? {}).forEach(([locale, validityMap]) => {
    Object.entries(validityMap).forEach(([keyPath, { valid }]) => {
      if (!valid) {
        getExpanderKeys({
          collectionName,
          fileName,
          valueMap: currentValues[locale],
          keyPath,
          isIndexFile,
        }).forEach((key) => {
          stateMap[key] = true;
        });
      }
    });
  });

  syncExpanderStates({ draft, stateMap });
};

/**
 * Highlight the corresponding field in the editor by posting a message to the window.
 * @param {object} args Arguments object.
 * @param {InternalLocaleCode} args.locale The locale of the field to highlight.
 * @param {FieldKeyPath} args.keyPath The key path of the field to highlight.
 * @param {string} [args.file] Name of the companion file the field is in. The main file by default.
 */
export const highlightEditorField = ({ locale, keyPath, file }) => {
  window.postMessage(
    { type: 'highlight-editor-field', payload: { locale, keyPath, ...(file ? { file } : {}) } },
    window.location.origin,
  );
};

/**
 * Get the last rendered field of the deepest rendered parent of the given field in an edit pane,
 * or the parent field itself if none of its subfields are rendered, e.g. a List field whose
 * collapsed items have none.
 * @param {HTMLElement} pane Edit pane element.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @returns {HTMLElement | undefined} Field element.
 * @see https://github.com/sveltia/sveltia-cms/issues/1070
 */
const getLastRenderedParentField = (pane, keyPath) => {
  const parts = keyPath.split('.');

  // Deepest parent first, then the root
  for (let depth = parts.length - 1; depth >= 0; depth -= 1) {
    const parentKeyPath = parts.slice(0, depth).join('.');

    // The fields of the other field groups can’t be scrolled to, as their panels are hidden
    const lastField = /** @type {HTMLElement[]} */ ([
      ...pane.querySelectorAll(
        parentKeyPath
          ? `.field[data-key-path^="${CSS.escape(`${parentKeyPath}.`)}"]`
          : '.field[data-key-path]',
      ),
    ]).findLast((field) => !field.closest('[role="tabpanel"][hidden]'));

    if (lastField) {
      return lastField;
    }

    // Moving up to the grandparent would scroll to its last subfield, which may be well past the
    // field, e.g. a field below the List field the field is in
    /** @type {HTMLElement | null} */
    const parentField = parentKeyPath
      ? pane.querySelector(`.field[data-key-path="${CSS.escape(parentKeyPath)}"]`)
      : null;

    if (parentField) {
      return parentField;
    }
  }

  return undefined;
};

/**
 * Find the field with the given key path in the edit pane for the given locale. The pane renders
 * fields lazily as they scroll into view, so a field just revealed by expanding its parents may not
 * be rendered yet, especially near the bottom of the pane. In that case, scroll the pane towards
 * the field, to the last rendered field of its deepest rendered parent or to that parent itself,
 * until it’s rendered or no more fields are rendered.
 * @param {object} args Arguments.
 * @param {InternalLocaleCode} args.locale Locale of the edit pane.
 * @param {FieldKeyPath} args.keyPath Key path of the field. The path editor isn’t a field, so it’s
 * marked with a validation key instead of a key path; that’s matched as well.
 * @param {number} [args.maxAttempts] How many times to scroll the pane before giving up.
 * @param {number} [args.interval] How long to wait for fields to render after scrolling, in
 * milliseconds.
 * @returns {Promise<HTMLElement | null>} Field element, or `null` if it couldn’t be found.
 */
export const findEditorField = async ({ locale, keyPath, maxAttempts = 20, interval = 100 }) => {
  const key = CSS.escape(keyPath);
  const selector = `.field:is([data-key-path="${key}"], [data-validation-key="${key}"])`;

  // Let the expanded parents render first
  await new Promise((resolve) => {
    window.requestAnimationFrame(resolve);
  });

  // The panes of the companion files that aren’t shown are kept in the page, hidden
  const pane = [
    .../** @type {NodeListOf<HTMLElement>} */ (
      document.querySelectorAll(
        `.content-editor .pane[data-mode="edit"][data-locale="${CSS.escape(locale)}"]`,
      )
    ),
  ].find((element) => !element.closest('[data-file-panel][hidden]'));

  if (!pane) {
    return null;
  }

  /** @type {HTMLElement | undefined} */
  let previousLastRenderedField;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    /** @type {HTMLElement | null} */
    const field = pane.querySelector(selector);

    if (field || !pane.isConnected) {
      return field;
    }

    const lastRenderedField = getLastRenderedParentField(pane, keyPath);

    // Stop if no more fields are rendered after scrolling, e.g. when the field doesn’t exist or is
    // hidden by a condition
    if (!lastRenderedField || lastRenderedField === previousLastRenderedField) {
      return null;
    }

    previousLastRenderedField = lastRenderedField;
    lastRenderedField.scrollIntoView({ block: 'center' });

    // eslint-disable-next-line no-await-in-loop
    await sleep(interval);
  }

  return pane.querySelector(selector);
};

/**
 * Check whether a field, or a field holding it, is out of sight because of the `on_demand` option.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @returns {boolean} Result.
 */
const isInCollapsedField = ({ draft, locale, keyPath }) => {
  const { collectionName, fileName, isIndexFile, currentValues } = draft;
  const valueMap = currentValues[locale] ?? {};
  const getFieldArgs = { collectionName, fileName, isIndexFile, valueMap };

  return keyPath.split('.').some((_keyPart, index, parts) => {
    const _keyPath = parts.slice(0, index + 1).join('.');
    const fieldConfig = getField({ ...getFieldArgs, keyPath: _keyPath });

    return (
      !!fieldConfig && isFieldCollapsed({ draft, fieldConfig, keyPath: _keyPath, locale, valueMap })
    );
  });
};

/**
 * Reveal the field with the given key path in the edit pane for the given locale: select its field
 * group, expand its parent List and Object fields, move it into the viewport, and focus any control
 * within it, such as a text input or button.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale of the edit pane.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {() => boolean} [args.isOutdated] Function telling whether the request has been
 * superseded by a newer one while the field was being looked up, in which case it’s left alone.
 * @returns {Promise<void>} A promise that resolves once the field has been revealed, or couldn’t
 * be found.
 */
export const revealEditorField = async ({ draft, locale, keyPath, isOutdated = () => false }) => {
  const { collectionName, fileName, currentValues, isIndexFile } = draft;

  const expanderKeys = getExpanderKeys({
    collectionName,
    fileName,
    valueMap: currentValues[locale] ?? {},
    keyPath,
    isIndexFile,
  });

  revealFieldGroup(draft, keyPath);
  revealNestedFieldGroups({ draft, locale, keyPath });
  syncExpanderStates({
    draft,
    stateMap: Object.fromEntries(expanderKeys.map((key) => [key, true])),
  });

  // There’s no field to show, and looking for it would scroll the pane to the end of the list
  if (isInCollapsedField({ draft, locale, keyPath })) {
    return;
  }

  const targetField = await findEditorField({ locale, keyPath });

  // Finding the field can take a while, so leave it to a newer request that came in meanwhile
  if (!targetField || isOutdated()) {
    return;
  }

  // `scrollIntoViewIfNeeded()` is non-standard; Firefox doesn’t have it
  if (typeof targetField.scrollIntoViewIfNeeded === 'function') {
    targetField.scrollIntoViewIfNeeded();
  } else {
    targetField.scrollIntoView();
  }

  const selection = window.getSelection();

  // Leave the focus alone while text is selected in the Preview Pane: moving it to the field would
  // clear the selection. A click there asks for the field before the browser knows it’s the first
  // of a double or triple click, and finding the field can take until the user has made the
  // selection
  if (selection?.isCollapsed === false) {
    // A non-collapsed selection always has an anchor, which is in an element
    const { anchorNode } = /** @type {{ anchorNode: Node }} */ (selection);

    const anchorElement = /** @type {Element} */ (
      anchorNode instanceof Element ? anchorNode : anchorNode.parentElement
    );

    if (anchorElement.closest('.entry-preview')) {
      return;
    }
  }

  const widgetWrapper = targetField.querySelector('.field-wrapper');

  /** @type {HTMLElement | null} */ (
    widgetWrapper?.querySelector('[contenteditable="true"], [tabindex="0"]') ??
      widgetWrapper?.querySelector('input, textarea, button')
  )?.focus();
};

/**
 * Text range selected in each window when the mouse button was last pressed, or `null` if none.
 * @type {WeakMap<Window, Range | null>}
 */
const rangesAtMouseDown = new WeakMap();

/**
 * Get the text range selected in a window.
 * @param {Window} view Window.
 * @returns {Range | null} Range, or `null` if no text is selected.
 */
const getSelectedRange = (view) => {
  const selection = view.getSelection();

  // A non-collapsed selection always has a range
  return selection?.isCollapsed === false ? selection.getRangeAt(0) : null;
};

/**
 * Remember the text selected when the mouse button is pressed on the Preview Pane, so
 * {@link isTextSelected} can tell if the click that follows changed it. The browser updates the
 * selection after every listener has run; listen to the event in the capture phase anyway, so an
 * element in the preview can’t stop it from getting here.
 * @param {MouseEvent} event `mousedown` event.
 */
export const rememberSelection = ({ view }) => {
  if (view) {
    rangesAtMouseDown.set(view, getSelectedRange(view)?.cloneRange() ?? null);
  }
};

/**
 * Check if a click on the Preview Pane selected text, in which case it shouldn’t highlight the
 * Edit Pane field: moving the focus there would clear the selection the user has just made. A
 * plain click on selectable text collapses any existing selection on `mousedown`, so it still
 * highlights the field, while one on a non-selectable element, like a field label or the space
 * around a field, leaves the selection alone. Only a selection that has changed since
 * {@link rememberSelection} was last called is therefore taken into account. A click made with the
 * keyboard can’t select text, so it also highlights the field.
 * @param {MouseEvent} event `click` event.
 * @returns {boolean} Whether the click selected text.
 */
export const isTextSelected = ({ view, detail }) => {
  // A click from the keyboard, with a `detail` of `0`, can’t select text
  const range = view && detail ? getSelectedRange(view) : null;

  if (!range) {
    return false;
  }

  const previousRange = rangesAtMouseDown.get(/** @type {Window} */ (view));

  return !(
    previousRange &&
    previousRange.startContainer === range.startContainer &&
    previousRange.startOffset === range.startOffset &&
    previousRange.endContainer === range.endContainer &&
    previousRange.endOffset === range.endOffset
  );
};

/**
 * Selector for the elements text can be typed or a value picked in.
 */
const TEXT_ENTRY_SELECTOR =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * Selector for the elements a custom preview can be interacted with, along with everything within
 * them.
 */
const INTERACTIVE_SELECTOR = [
  TEXT_ENTRY_SELECTOR,
  'button',
  'label',
  'summary',
  ...[
    'button',
    'checkbox',
    'combobox',
    'listbox',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'option',
    'radio',
    'searchbox',
    'slider',
    'spinbutton',
    'switch',
    'tab',
    'textbox',
  ].map((role) => `[role="${role}"]`),
].join(', ');

/**
 * Check whether an event targets an interactive element of a custom preview, in which case the
 * focus shouldn’t be moved to the Edit Pane. A button or other control that is marked with the
 * `data-key-path` attribute, or holds the marked element, is meant to move it, unlike one inside
 * the marked element; a text input never is. The target can belong to the preview frame’s realm,
 * so `instanceof` can’t be used.
 * @param {Event} event Event.
 * @returns {boolean} Result.
 */
export const isInteractiveTarget = ({ target }) => {
  const element = /** @type {Element | null} */ (target);

  if (element?.closest?.(TEXT_ENTRY_SELECTOR)) {
    return true;
  }

  const control = element?.closest?.(INTERACTIVE_SELECTOR);
  const marked = control && element?.closest('[data-key-path]');

  return !!marked && marked !== control && marked.contains(control);
};

/**
 * Highlight the Edit Pane field that corresponds to an element in a custom preview template, just
 * like clicking a field in the default preview does. The template marks the element with the
 * `data-key-path` attribute, which Scroll Synchronization also uses. A click on the element or
 * anything inside it highlights the field of the innermost marked element, while the Enter key
 * does so only when the marked element itself has the focus, so it doesn’t get in the way of a
 * focused link or form control. A click that selects text, or targets a text input or a control
 * inside the marked element (see {@link isInteractiveTarget}), is ignored. The template can also
 * opt out by calling `preventDefault()`.
 * @param {object} args Arguments.
 * @param {MouseEvent | KeyboardEvent} args.event `click` or `keydown` event on the preview frame’s
 * document.
 * @param {InternalLocaleCode} args.locale Locale of the Preview Pane.
 * @see https://github.com/sveltia/sveltia-cms/issues/1029
 */
export const highlightPreviewTemplateField = ({ event, locale }) => {
  const isKeyDown = event.type === 'keydown';

  if (
    event.defaultPrevented ||
    (isKeyDown
      ? /** @type {KeyboardEvent} */ (event).key !== 'Enter'
      : isTextSelected(/** @type {MouseEvent} */ (event)) || isInteractiveTarget(event))
  ) {
    return;
  }

  // The target comes from the frame’s realm, so `instanceof Element` can’t be used. A key event
  // always targets an element, while a click event can be dispatched to the document
  const { target } = event;

  const element = /** @type {Element | null | undefined} */ (
    isKeyDown ? target : /** @type {Element} */ (target).closest?.('[data-key-path]')
  );

  const keyPath = element?.getAttribute('data-key-path');

  // A key event targets the marked element itself, which only counts if text can’t be typed in it
  if (keyPath && !(isKeyDown && element?.matches?.(TEXT_ENTRY_SELECTOR))) {
    highlightEditorField({ locale, keyPath });
  }
};
