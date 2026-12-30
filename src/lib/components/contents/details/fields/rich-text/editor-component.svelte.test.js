import { flushSync } from 'svelte';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { customComponentRegistry } from '$lib/services/api/registries';
import { globalAssetFolder } from '$lib/services/assets/folders';
import {
  createValueMap,
  getValueMapVersion,
} from '$lib/services/contents/draft/create/versioned-map.svelte';
import {
  EntryDraftState,
  getEntryDraftByElement,
  setEntryDraftRoot,
} from '$lib/services/contents/draft/state.svelte';
import { revealInvalidFields } from '$lib/services/contents/draft/validate/reveal';
import { trackPendingFieldUpdate } from '$lib/services/contents/editor/pending';
import { createMockAsset, createMockImageFile, initTestConfig, setAssets } from '$lib/test/config';
import { createMockDraft } from '$lib/test/draft';

import EditorComponent from './editor-component.svelte';

const fields = [
  { name: 'title', label: 'Title', widget: 'string', required: true },
  { name: 'url', label: 'URL', widget: 'string', required: false },
];

/** @type {HTMLElement[]} */
const wrappers = [];

/**
 * Render the component the way the rich text editor does: within an entry editor pane, whose
 * elements tell the component which draft, locale and field it belongs to.
 * @param {Record<string, any>} props Props.
 * @param {object} [options] Options.
 * @param {boolean} [options.contained] Whether the pane elements are there. Otherwise the
 * component can’t tell which locale and field it belongs to.
 * @param {boolean} [options.readonly] Whether the rich text field the component is in is read-only,
 * which its textbox tells. Otherwise the component isn’t in a textbox.
 * @returns {Promise<{
 * draft: any,
 * entryDraft: EntryDraftState,
 * onChange: any,
 * wrapper: HTMLElement,
 * component: any,
 * }>} Draft, its state, handler, wrapper and component.
 */
const renderComponent = async (props, { contained = true, readonly = undefined } = {}) => {
  const draft = createMockDraft({
    fields: [{ name: 'body', widget: 'markdown' }],
    values: { _default: { body: '' } },
  });

  const entryDraft = new EntryDraftState();

  entryDraft.current = draft;

  const wrapper = document.createElement('div');

  if (contained) {
    wrapper.dataset.locale = '_default';
    wrapper.dataset.keyPath = 'body';
    wrapper.dataset.typedKeyPath = 'body';
  }

  if (readonly !== undefined) {
    wrapper.setAttribute('role', 'textbox');
    wrapper.setAttribute('aria-readonly', String(readonly));
  }

  document.body.appendChild(wrapper);
  wrappers.push(wrapper);
  setEntryDraftRoot(wrapper, entryDraft);

  const onChange = vi.fn();

  const { component } = await render(EditorComponent, {
    target: wrapper,
    props: /** @type {any} */ ({
      componentName: 'card',
      label: 'Card',
      fields,
      summary: '{{title}}',
      onChange,
      ...props,
    }),
  });

  return { draft, entryDraft, onChange, wrapper, component };
};

/**
 * Get the values of the component held in the draft.
 * @param {any} draft Draft.
 * @returns {Record<string, any>} Values without the prefix.
 */
const getStoredValues = (draft) =>
  Object.fromEntries(
    Object.entries(draft.extraValues._default).map(([key, value]) => [
      key.replace(/^body:[^:]+:/, ''),
      value,
    ]),
  );

describe('EditorComponent', () => {
  beforeAll(async () => {
    // The fields are looked up in the component definition
    customComponentRegistry.set('card', /** @type {any} */ ({ id: 'card', label: 'Card', fields }));

    await initTestConfig({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'body', widget: 'markdown' }],
        },
      ],
    });
  });

  afterEach(() => {
    wrappers.forEach((wrapper) => wrapper.remove());
    wrappers.length = 0;
  });

  afterAll(() => {
    customComponentRegistry.delete('card');
  });

  describe('block mode', () => {
    test('edits the fields in place, reporting the changes', async () => {
      const { draft, onChange } = await renderComponent({
        values: { title: 'Hello', url: 'https://example.com' },
      });

      const group = page.getByRole('group', { name: 'Card' });

      await expect.element(group).toHaveAttribute('data-component-name', 'card');
      await expect
        .element(group.getByRole('button', { name: 'Collapse' }))
        .toHaveAttribute('aria-expanded', 'true');

      const title = group.getByRole('textbox', { name: 'Title' });

      await expect.element(title).toHaveValue('Hello');
      // The values live in the draft under a prefixed key path
      await expect
        .poll(() => getStoredValues(draft))
        .toEqual({
          title: 'Hello',
          url: 'https://example.com',
          __sc_component_name: 'card',
        });
      await vi.waitFor(() =>
        expect(onChange).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'update',
            detail: expect.objectContaining({ title: 'Hello' }),
          }),
        ),
      );

      await title.fill('Hi');
      await vi.waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith(
          expect.objectContaining({
            type: 'update',
            detail: expect.objectContaining({ title: 'Hi' }),
          }),
        ),
      );
    });

    test('takes the values of the node, e.g. after an undo, without reporting them', async () => {
      const { draft, onChange, component } = await renderComponent({
        values: { title: 'Hello', url: 'https://example.com' },
      });

      const title = page.getByRole('group', { name: 'Card' }).getByRole('textbox', {
        name: 'Title',
      });

      await expect.element(title).toHaveValue('Hello');
      await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
      onChange.mockClear();

      component.setValues({ title: 'Undone' });
      // The same values passed again before they’re taken are ignored
      component.setValues({ title: 'Undone' });

      await expect.element(title).toHaveValue('Undone');
      // The node’s data replaces the stored values as a whole
      await expect.poll(() => getStoredValues(draft).title).toBe('Undone');
      expect(getStoredValues(draft).url).not.toBe('https://example.com');
      // The node already holds the values, so reporting them would add a step to the history
      expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'update' }));

      // Taking the node’s values again doesn’t keep a later edit from being reported
      component.setValues({ title: 'Undone' });
      await title.fill('Edited');
      await vi.waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith(
          expect.objectContaining({
            type: 'update',
            detail: expect.objectContaining({ title: 'Edited' }),
          }),
        ),
      );
    });

    test('keeps newer values when those it has reported come back from the node', async () => {
      const { draft, onChange, component } = await renderComponent({ values: { title: 'Old' } });

      const title = page.getByRole('group', { name: 'Card' }).getByRole('textbox', {
        name: 'Title',
      });

      await expect.element(title).toHaveValue('Old');
      await title.fill('New');
      await expect.poll(() => getStoredValues(draft).title).toBe('New');
      component.setValues({ title: 'Older' }, { reported: true });
      await vi.waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith(
          expect.objectContaining({ detail: expect.objectContaining({ title: 'New' }) }),
        ),
      );
      expect(getStoredValues(draft).title).toBe('New');
      await expect.element(title).toHaveValue('New');
    });

    test('handles the keys pressed within the block', async () => {
      const { onChange, wrapper } = await renderComponent({ values: { title: 'Hello' } });
      const block = /** @type {HTMLElement} */ (wrapper.querySelector('.component'));

      await expect.element(page.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
      expect(block).toHaveClass('block');

      const { wrapper: inlineWrapper } = await renderComponent({
        inline: true,
        values: { title: 'Hello' },
      });

      expect(inlineWrapper.querySelector('.component')).toHaveClass('inline');

      // Typing in a field, and moving the focus with Tab, is left to the browser
      const input = /** @type {HTMLElement} */ (block.querySelector('input'));
      const typing = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });

      input.dispatchEvent(typing);
      expect(typing.defaultPrevented).toBe(false);

      const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });

      block.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(false);

      // Any other key on the block itself is swallowed, so the editor doesn’t act on it
      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });

      block.dispatchEvent(enter);
      expect(enter.defaultPrevented).toBe(true);
      expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'remove' }));
    });

    test('lets the field controls within the block handle the keys first', async () => {
      const listFields = [{ name: 'tags', label: 'Tags', widget: 'list' }];

      customComponentRegistry.set(
        'tags',
        /** @type {any} */ ({ id: 'tags', label: 'Tags', fields: listFields }),
      );

      try {
        const { wrapper } = await renderComponent({
          componentName: 'tags',
          label: 'Tags',
          fields: listFields,
          summary: undefined,
          values: { tags: ['a'] },
        });

        const group = page.getByRole('group', { name: 'Tags' });
        const items = group.getByRole('textbox', { name: 'Item Value' });
        const outerListener = vi.fn();

        await expect.element(items.first()).toHaveValue('a');
        // The outer editor’s listener, which the keys pressed within the block must not reach
        wrapper.addEventListener('keydown', outerListener);

        // A listener added to a control directly gets the key
        const input = /** @type {HTMLInputElement} */ (items.first().element());
        const inputListener = vi.fn();

        input.addEventListener('keydown', inputListener);
        input.focus();
        // A listener the list delegates to Svelte gets the Enter key too, and adds an item
        await userEvent.keyboard('{Enter}');
        expect(inputListener).toHaveBeenCalledOnce();
        await expect.poll(() => items.elements().length).toBe(2);
        expect(outerListener).not.toHaveBeenCalled();
      } finally {
        customComponentRegistry.delete('tags');
      }
    });

    test('leaves the keys pressed within a nested rich text editor alone', async () => {
      // The nested editor would otherwise build nodes from the stub definitions in the registry
      const nestedFields = [
        { name: 'content', label: 'Content', widget: 'richtext', editor_components: [] },
      ];

      customComponentRegistry.set(
        'note',
        /** @type {any} */ ({ id: 'note', label: 'Note', fields: nestedFields }),
      );

      try {
        const { wrapper } = await renderComponent({
          componentName: 'note',
          label: 'Note',
          fields: nestedFields,
          summary: undefined,
          values: { content: '' },
        });

        const block = /** @type {HTMLElement} */ (wrapper.querySelector('.component'));
        const editor = page.getByRole('group', { name: 'Note' }).getByRole('textbox');

        await expect.element(editor).toBeInTheDocument();

        const root = /** @type {HTMLElement} */ (editor.element());
        const outerListener = vi.fn();

        expect(root.isContentEditable).toBe(true);
        // The parent editor’s listener, which the nested editor’s keys have to reach as usual
        wrapper.addEventListener('keydown', outerListener);

        const enter = new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        });

        root.dispatchEvent(enter);
        expect(enter.defaultPrevented).toBe(false);
        expect(outerListener).toHaveBeenCalledWith(enter);

        // The block itself is still handled
        const blockEnter = new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        });

        block.dispatchEvent(blockEnter);
        expect(blockEnter.defaultPrevented).toBe(true);
        expect(outerListener).not.toHaveBeenCalledWith(blockEnter);
      } finally {
        customComponentRegistry.delete('note');
      }
    });

    test('keeps the header within the rounded corners of the block', async () => {
      await renderComponent({ values: { title: 'Hello' } });

      const block = page.getByRole('group', { name: 'Card' }).element();
      const header = /** @type {HTMLElement} */ (block.querySelector(':scope > .header'));

      /** Check that the header fits in the rounded border. */
      const checkTopCorners = () => {
        const { borderTopWidth, borderTopLeftRadius } = getComputedStyle(block);
        const innerRadius = `${parseFloat(borderTopLeftRadius) - 3}px`;

        expect(borderTopWidth).toBe('2px');
        expect(getComputedStyle(header).borderTopLeftRadius).toBe(innerRadius);
        expect(getComputedStyle(header).borderTopRightRadius).toBe(innerRadius);
      };

      // The fields are drawn once the block has found its locale
      await expect.element(page.getByRole('textbox').first()).toBeVisible();
      checkTopCorners();
      expect(getComputedStyle(header).borderBottomLeftRadius).toBe('0px');

      await page.getByRole('button', { name: 'Collapse' }).click();
      await expect.poll(() => block.querySelector('.summary')).not.toBeNull();
      checkTopCorners();
      expect(getComputedStyle(header).borderBottomLeftRadius).toBe('0px');
    });

    test('rounds all the corners of the header when there is nothing below it', async () => {
      await renderComponent({ fields: [], values: {} });

      const block = page.getByRole('group', { name: 'Card' }).element();
      const header = /** @type {HTMLElement} */ (block.querySelector(':scope > .header'));
      const { borderTopLeftRadius, borderBottomLeftRadius } = getComputedStyle(header);

      expect(parseFloat(borderTopLeftRadius)).toBeGreaterThan(0);
      expect(borderBottomLeftRadius).toBe(borderTopLeftRadius);
      expect(getComputedStyle(block).borderBottomWidth).toBe('2px');
    });

    test('collapses, and can be removed', async () => {
      const { onChange, wrapper } = await renderComponent({ values: { title: 'Hello' } });
      const group = page.getByRole('group', { name: 'Card' });

      await expect.element(group.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
      await group.getByRole('button', { name: 'Collapse' }).click();
      await expect.poll(() => group.getByRole('textbox').elements().length).toBe(0);

      await group.getByRole('button', { name: 'Remove' }).click();
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'remove' }));

      // The Backspace key on the block removes it too
      wrapper
        .querySelector('.component')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
      expect(
        onChange.mock.calls.filter((/** @type {any[]} */ [event]) => event.type === 'remove'),
      ).toHaveLength(2);
    });

    test('can’t be removed, nor its fields edited, in a read-only field', async () => {
      const { onChange, wrapper } = await renderComponent(
        { values: { title: 'Hello' } },
        { readonly: true },
      );

      const group = page.getByRole('group', { name: 'Card' });
      const title = group.getByRole('textbox', { name: 'Title' });

      await expect.element(title).toHaveAttribute('aria-readonly', 'true');
      expect(group.getByRole('button', { name: 'Remove' }).elements()).toHaveLength(0);

      wrapper
        .querySelector('.component')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
      expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'remove' }));

      // The field’s state is followed
      wrapper.setAttribute('aria-readonly', 'false');
      await expect.element(title).not.toHaveAttribute('aria-readonly', 'true');
      await group.getByRole('button', { name: 'Remove' }).click();
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'remove' }));
    });

    test('has no expander button without fields, but can be removed', async () => {
      const { onChange, wrapper } = await renderComponent({
        componentName: 'divider',
        label: 'Divider',
        fields: [],
        summary: undefined,
        values: undefined,
      });

      const group = page.getByRole('group', { name: 'Divider' });

      await expect.element(group).toMatchTextContent('Divider');
      expect(group.getByRole('button', { name: /^(Expand|Collapse)$/ }).elements()).toHaveLength(0);
      expect(wrapper.querySelector('.item-list')).toBeNull();
      expect(wrapper.querySelector('.component')?.classList.contains('expanded')).toBe(false);

      await group.getByRole('button', { name: 'Remove' }).click();
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'remove' }));
    });

    test('shows the first text field or the label without a summary template', async () => {
      // A field without a widget is a string field
      const { wrapper } = await renderComponent({
        mode: 'dialog',
        summary: undefined,
        fields: [
          { name: 'count', widget: 'number' },
          { name: 'note', widget: 'text' },
          { name: 'name' },
        ],
        values: { count: 1, note: 'Note', name: 'Name' },
      });

      await expect
        .poll(() => wrapper.querySelector('.placeholder')?.textContent?.trim())
        .toBe('Note');
    });

    test('starts collapsed with the default values when requested', async () => {
      // The change handler is optional
      const { draft, component, wrapper } = await renderComponent({
        collapsed: true,
        values: undefined,
        onChange: undefined,
      });

      await expect
        .element(page.getByRole('group', { name: 'Card' }).getByRole('button', { name: 'Expand' }))
        .toBeInTheDocument();
      await expect
        .poll(() => getStoredValues(draft))
        .toEqual({
          title: '',
          url: '',
          __sc_component_name: 'card',
        });
      expect(component.getElement()).toBe(wrapper.querySelector('.component'));
    });

    describe('summary in block mode', () => {
      /**
       * Get the summary element of the block.
       * @returns {HTMLElement | null} Element.
       */
      const getSummary = () => document.body.querySelector('.component .summary');

      test('shows the summary while collapsed and describes the block with it', async () => {
        await renderComponent({ collapsed: true, values: { title: 'Hello', url: '' } });

        const group = page.getByRole('group', { name: 'Card' });

        await expect.poll(() => getSummary()?.textContent?.trim()).toBe('Hello');
        await expect
          .element(group)
          .toHaveAttribute('aria-describedby', /** @type {string} */ (getSummary()?.id));
      });

      test('falls back to the first string field without a template', async () => {
        await renderComponent({
          collapsed: true,
          summary: undefined,
          values: { title: 'First', url: 'https://example.com' },
        });

        await expect.poll(() => getSummary()?.textContent?.trim()).toBe('First');
      });

      test('is not shown while expanded or when empty', async () => {
        const { wrapper } = await renderComponent({ values: { title: 'Hello', url: '' } });

        await expect.element(page.getByRole('button', { name: 'Collapse' })).toBeVisible();
        expect(wrapper.querySelector('.summary')).toBeNull();

        await page.getByRole('button', { name: 'Collapse' }).click();
        await expect.poll(() => getSummary()?.textContent?.trim()).toBe('Hello');

        await page.getByRole('button', { name: 'Expand' }).click();
        await expect.poll(() => getSummary()).toBeNull();
        await expect
          .element(page.getByRole('group', { name: 'Card' }))
          .not.toHaveAttribute('aria-describedby');
      });

      test('resolves the summaries of Object and List fields within a component', async () => {
        const color = {
          name: 'color',
          widget: 'select',
          options: [{ label: 'Crimson', value: 'r' }],
        };

        const boxFields = [
          {
            name: 'meta',
            widget: 'object',
            collapsed: true,
            summary: '{{color}}',
            fields: [color],
          },
          {
            name: 'items',
            widget: 'list',
            collapsed: true,
            summary: '{{color.@value}} is {{color}}',
            field: color,
          },
        ];

        customComponentRegistry.set(
          'box',
          /** @type {any} */ ({ id: 'box', label: 'Box', fields: boxFields }),
        );

        try {
          await renderComponent({
            componentName: 'box',
            label: 'Box',
            fields: boxFields,
            summary: undefined,
            values: { meta: { color: 'r' }, items: ['r'] },
          });

          await expect.element(page.getByText('Crimson', { exact: true })).toBeVisible();
          await expect.element(page.getByText('r is Crimson')).toBeVisible();
        } finally {
          customComponentRegistry.delete('box');
        }
      });

      test('shows Select option labels in the summary, or the values when asked', async () => {
        const statusFields = [
          {
            name: 'status',
            label: 'Status',
            widget: 'select',
            options: [{ label: 'In progress', value: 'wip' }],
          },
        ];

        customComponentRegistry.set(
          'status',
          /** @type {any} */ ({ id: 'status', label: 'Status', fields: statusFields }),
        );

        try {
          await renderComponent({
            componentName: 'status',
            label: 'Task',
            fields: statusFields,
            summary: '{{status}} ({{status.@value}})',
            collapsed: true,
            values: { status: 'wip' },
          });

          await expect.element(page.getByText('In progress (wip)')).toBeVisible();
        } finally {
          customComponentRegistry.delete('status');
        }
      });

      test('shows nothing when the collapsed block has no summary', async () => {
        const { wrapper } = await renderComponent({
          collapsed: true,
          values: { title: '', url: '' },
        });

        await expect.element(page.getByRole('button', { name: 'Expand' })).toBeVisible();
        expect(wrapper.querySelector('.summary')).toBeNull();
      });
    });

    test('reconciles the values with the field definitions', async () => {
      // A list where a single value is expected: the first item is kept
      const { draft } = await renderComponent({ values: { title: ['Hello', 'World'], url: 1 } });

      await expect
        .poll(() => getStoredValues(draft))
        .toEqual({ title: 'Hello', url: '1', __sc_component_name: 'card' });
    });
    test('doesn’t put the values back into the draft once unmounted', async () => {
      const draft = createMockDraft({
        fields: [{ name: 'body', widget: 'markdown' }],
        values: { _default: { body: '' } },
      });

      const entryDraft = new EntryDraftState();
      const wrapper = document.createElement('div');

      const props = $state({
        componentName: 'card',
        label: 'Card',
        fields,
        summary: '{{title}}',
        onChange: vi.fn(),
        values: { title: 'Hello' },
      });

      entryDraft.current = draft;
      wrapper.dataset.locale = '_default';
      wrapper.dataset.keyPath = 'body';
      document.body.appendChild(wrapper);
      wrappers.push(wrapper);
      setEntryDraftRoot(wrapper, entryDraft);

      const { unmount } = await render(EditorComponent, { target: wrapper, props });

      await expect.poll(() => getStoredValues(draft).title).toBe('Hello');

      const titleKeyPath = /** @type {string} */ (
        Object.keys(draft.extraValues._default).find((key) => key.endsWith(':title'))
      );

      // The text held back in a field without a value goes away as well
      draft.heldValues = {
        _default: { body: 'a', [titleKeyPath.replace(/title$/, 'text')]: 'b' },
      };

      // The changed values are written to the draft in a microtask, by which time the component
      // has removed its values on its way out
      props.values = { title: 'Hi' };
      flushSync();
      await unmount();

      expect(getStoredValues(draft)).toEqual({});
      expect(draft.heldValues).toEqual({ _default: { body: 'a' } });
    });

    test('doesn’t write the values the draft already holds', async () => {
      const draft = createMockDraft({
        fields: [{ name: 'body', widget: 'markdown' }],
        values: { _default: { body: '' } },
      });

      const entryDraft = new EntryDraftState();
      const wrapper = document.createElement('div');

      const props = $state({
        componentName: 'card',
        label: 'Card',
        fields,
        summary: '{{title}}',
        onChange: vi.fn(),
        values: { title: 'Hello' },
      });

      entryDraft.current = draft;
      wrapper.dataset.locale = '_default';
      wrapper.dataset.keyPath = 'body';
      document.body.appendChild(wrapper);
      wrappers.push(wrapper);
      setEntryDraftRoot(wrapper, entryDraft);

      await render(EditorComponent, { target: wrapper, props });
      await expect.poll(() => getStoredValues(draft).title).toBe('Hello');

      // Count the writes from here on, the way the app’s value maps do
      const valueMap = createValueMap($state.snapshot(draft.extraValues._default));

      draft.extraValues._default = valueMap;
      flushSync();

      const version = getValueMapVersion(valueMap);

      // The rich text editor hands the reported values back, e.g. after re-rendering the node
      props.values = /** @type {any} */ (getStoredValues(draft));
      flushSync();
      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      expect(getValueMapVersion(valueMap)).toBe(version);
    });

    test('writes the values to the draft that replaced the previous one in the meantime', async () => {
      /**
       * Create a draft holding no component values.
       * @returns {any} Draft.
       */
      const createDraft = () =>
        createMockDraft({
          fields: [{ name: 'body', widget: 'markdown' }],
          values: { _default: { body: '' } },
        });

      const draft = createDraft();
      const entryDraft = new EntryDraftState();
      const wrapper = document.createElement('div');

      const props = $state({
        componentName: 'card',
        label: 'Card',
        fields,
        summary: '{{title}}',
        onChange: vi.fn(),
        values: { title: 'Hello' },
      });

      entryDraft.current = draft;
      wrapper.dataset.locale = '_default';
      wrapper.dataset.keyPath = 'body';
      document.body.appendChild(wrapper);
      wrappers.push(wrapper);
      setEntryDraftRoot(wrapper, entryDraft);

      await render(EditorComponent, { target: wrapper, props });
      await expect.poll(() => getStoredValues(draft).title).toBe('Hello');

      // The draft is replaced, e.g. reset after a save, before the changed values are written
      const newDraft = createDraft();

      props.values = { title: 'Hi' };
      flushSync();
      entryDraft.current = newDraft;

      await expect.poll(() => getStoredValues(newDraft).title).toBe('Hi');
    });
  });

  describe('inline mode', () => {
    const statusFields = [
      { name: 'value', label: 'Value', widget: 'select', options: ['draft', 'done'] },
    ];

    beforeAll(() => {
      customComponentRegistry.set(
        'status',
        /** @type {any} */ ({
          id: 'status',
          label: 'Status',
          mode: 'inline',
          fields: statusFields,
        }),
      );
    });

    afterAll(() => {
      customComponentRegistry.delete('status');
    });

    test('renders only the control of the field, which updates the component', async () => {
      const { draft, onChange, wrapper } = await renderComponent({
        componentName: 'status',
        label: 'Status',
        mode: 'inline',
        inline: true,
        fields: statusFields,
        summary: undefined,
        values: { value: 'draft' },
      });

      const group = page.getByRole('group', { name: 'Status' });
      // Even with a few options, which would otherwise be radio buttons
      const select = group.getByRole('combobox', { name: 'Value' });

      await expect.element(select).toHaveTextContent('draft');
      await expect.element(group).toHaveAttribute('data-component-name', 'status');
      await expect.element(group).toHaveAttribute('contenteditable', 'false');
      expect(wrapper.querySelector('.component')).toHaveClass('inline-field');
      // No label, hint, menu or dialog
      expect(wrapper.querySelector('h4, header, .hint, dialog')).toBeNull();
      expect(wrapper.querySelector('.field.inline')).toHaveAttribute('data-field-type', 'select');

      await expect
        .poll(() => getStoredValues(draft))
        .toEqual({ value: 'draft', __sc_component_name: 'status' });

      await select.click();
      await page.getByRole('option', { name: 'done' }).click();
      await vi.waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith(
          expect.objectContaining({
            type: 'update',
            detail: expect.objectContaining({ value: 'done' }),
          }),
        ),
      );
    });

    test('is removed with the Backspace key while focused', async () => {
      const { onChange, wrapper } = await renderComponent({
        componentName: 'status',
        label: 'Status',
        mode: 'inline',
        inline: true,
        fields: statusFields,
        values: { value: 'draft' },
      });

      await expect.element(page.getByRole('combobox', { name: 'Value' })).toBeInTheDocument();

      const chip = /** @type {HTMLElement} */ (wrapper.querySelector('.component'));

      chip.focus();
      await userEvent.keyboard('{Backspace}');
      expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ type: 'remove' }));
    });

    test('falls back to the block mode for fields the mode can’t have', async () => {
      // A component registered after the configuration was checked, e.g. by a late script
      const { wrapper } = await renderComponent({
        mode: 'inline',
        inline: true,
        values: { title: 'Hello' },
      });

      await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Hello');
      expect(wrapper.querySelector('.component')).toHaveClass('wrapper');
      expect(wrapper.querySelector('.inline-field')).toBeNull();
    });

    test('has no control outside an entry editor pane', async () => {
      const { wrapper } = await renderComponent(
        {
          componentName: 'status',
          label: 'Status',
          mode: 'inline',
          inline: true,
          fields: statusFields,
          values: { value: 'draft' },
        },
        { contained: false },
      );

      await expect.element(page.getByRole('group', { name: 'Status' })).toBeInTheDocument();
      await new Promise((resolve) => {
        setTimeout(resolve, 100);
      });
      expect(wrapper.querySelector('.field')).toBeNull();
    });
  });

  describe('dialog mode', () => {
    test('shows a summary, and edits the fields in a dialog', async () => {
      const { onChange } = await renderComponent({
        mode: 'dialog',
        inline: true,
        values: { title: 'Hello', url: '' },
      });

      const placeholder = page.getByRole('button', { name: 'Card' });

      await expect.element(placeholder).toHaveTextContent('Hello');
      await expect.element(placeholder).toHaveClass('inline');
      // Nothing is reported until the dialog is confirmed
      expect(onChange).not.toHaveBeenCalled();

      await placeholder.click();

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await dialog.getByRole('textbox', { name: 'Title' }).fill('Hi');
      await dialog.getByRole('button', { name: 'Update' }).click();

      await vi.waitFor(() =>
        expect(onChange).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'update',
            detail: { title: 'Hi', url: '', __sc_component_name: 'card' },
          }),
        ),
      );
      await expect.element(placeholder).toHaveTextContent('Hi');
    });

    test('lets a component nested in the dialog find the draft and locale', async () => {
      const { entryDraft } = await renderComponent({
        mode: 'dialog',
        values: { title: 'Hello', url: '' },
      });

      await page.getByRole('button', { name: 'Card' }).click();

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toBeVisible();

      // The dialog is rendered outside the editor, so its fields can’t be found from the elements
      // around the component; the element holding them tells a nested component instead
      const title = dialog.getByRole('textbox', { name: 'Title' }).element();
      const fieldsElement = /** @type {HTMLElement} */ (title.closest('[data-locale]'));

      expect(fieldsElement.closest('dialog')).not.toBeNull();
      expect(fieldsElement.dataset.locale).toBe('_default');
      expect(getEntryDraftByElement(title)).toBe(entryDraft);
    });

    test('waits for a change still on its way to the draft before confirming', async () => {
      const { draft, onChange } = await renderComponent({
        mode: 'dialog',
        values: { title: 'Hello', url: '' },
      });

      await page.getByRole('button', { name: 'Card' }).click();

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Hello');

      // A rich text field in the dialog converts what was just typed with a short delay
      /** @type {PromiseWithResolvers<void>} */
      const { promise, resolve } = Promise.withResolvers();

      trackPendingFieldUpdate(promise);
      await dialog.getByRole('button', { name: 'Update' }).click();
      expect(onChange).not.toHaveBeenCalled();

      const key = /** @type {string} */ (
        Object.keys(draft.extraValues._default).find((k) => k.endsWith(':title'))
      );

      draft.extraValues._default[key] = 'Late';
      resolve();

      await vi.waitFor(() =>
        expect(onChange).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'update',
            detail: expect.objectContaining({ title: 'Late' }),
          }),
        ),
      );
      await expect.element(dialog).not.toBeInTheDocument();
    });

    test('adds no space between an inline placeholder and the text before it', async () => {
      const { wrapper } = await renderComponent({
        mode: 'dialog',
        inline: true,
        values: { title: 'Hello', url: '' },
      });

      // Lexical puts the text before an inline node in a sibling element
      const text = document.createElement('span');

      text.textContent = 'Text ';
      wrapper.prepend(text);

      const placeholder = page.getByRole('button', { name: 'Card' });

      await expect.element(placeholder).toBeVisible();
      expect(getComputedStyle(placeholder.element()).marginInlineStart).toBe('0px');
    });

    test('shows the first text field or the label without a summary template', async () => {
      await renderComponent({
        mode: 'dialog',
        summary: undefined,
        values: { title: ' Hello ', url: '' },
      });

      await expect.element(page.getByRole('button', { name: 'Card' })).toHaveTextContent('Hello');

      await renderComponent({
        mode: 'dialog',
        summary: undefined,
        values: { title: ' ', url: '' },
      });

      await expect
        .poll(() =>
          page
            .getByRole('button', { name: 'Card' })
            .elements()
            .map((el) => el.textContent?.trim()),
        )
        .toEqual(['Hello', 'Card']);
    });

    test('restores the values when dismissed with the Escape key', async () => {
      const { draft, onChange } = await renderComponent({
        mode: 'dialog',
        values: { title: 'Hello', url: '' },
      });

      await page.getByRole('button', { name: 'Card' }).click();

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await dialog.getByRole('textbox', { name: 'Title' }).fill('Hi');
      await expect.poll(() => getStoredValues(draft).title).toBe('Hi');
      await userEvent.keyboard('{Escape}');

      await expect.poll(() => getStoredValues(draft).title).toBe('Hello');
      await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
      expect(onChange).not.toHaveBeenCalled();
    });

    test('restores the values when cancelled', async () => {
      const { draft, onChange } = await renderComponent({
        mode: 'dialog',
        values: { title: 'Hello', url: '' },
      });

      await page.getByRole('button', { name: 'Card' }).click();

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await dialog.getByRole('textbox', { name: 'Title' }).fill('Hi');
      await expect.poll(() => getStoredValues(draft).title).toBe('Hi');
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      await expect.poll(() => getStoredValues(draft).title).toBe('Hello');
      expect(onChange).not.toHaveBeenCalled();
    });

    test('opens right away for a new component, which is removed when cancelled', async () => {
      const { onChange } = await renderComponent({ mode: 'dialog', values: undefined });
      const dialog = page.getByRole('dialog', { name: 'Card' });

      await expect.element(dialog).toBeInTheDocument();
      await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeInTheDocument();

      // An invalid entry can’t be inserted
      await dialog.getByRole('button', { name: 'Insert' }).click();
      await expect
        .element(dialog.getByRole('alert'))
        .toHaveTextContent('error This field is required.');
      expect(onChange).not.toHaveBeenCalled();

      await dialog.getByRole('button', { name: 'Cancel' }).click();
      // The insertion is cancelled, rather than the component removed
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'remove', detail: { cancelled: true } }),
      );
    });

    test('opens right away for a new component with the initial values filled in', async () => {
      const { draft, onChange } = await renderComponent({
        mode: 'dialog',
        values: undefined,
        initialValues: { title: 'Selected' },
      });

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeInTheDocument();
      await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Selected');
      // The other fields get their defaults
      await expect
        .poll(() => getStoredValues(draft))
        .toEqual({ title: 'Selected', url: '', __sc_component_name: 'card' });
      expect(onChange).not.toHaveBeenCalled();
    });

    test('is inserted right away without a dialog when there are no fields', async () => {
      const { onChange, wrapper } = await renderComponent({
        mode: 'dialog',
        componentName: 'divider',
        label: 'Divider',
        fields: [],
        summary: undefined,
        values: undefined,
      });

      await expect
        .poll(() => onChange.mock.calls.at(-1)?.[0])
        .toEqual(expect.objectContaining({ type: 'update' }));
      expect(onChange.mock.calls.at(-1)[0].detail).toEqual({ __sc_component_name: 'divider' });
      expect(onChange).toHaveBeenCalledOnce();

      const placeholder = page.getByRole('img', { name: 'Divider' });

      await expect.element(placeholder).toHaveTextContent('Divider');

      // Neither a click nor the Enter key opens a dialog, but the Backspace key removes it
      await placeholder.click();
      await userEvent.keyboard('{Enter}');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      wrapper
        .querySelector('.placeholder')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'remove' }));
    });

    test('is not updated again without fields when it already exists', async () => {
      const { draft, onChange } = await renderComponent({
        mode: 'dialog',
        componentName: 'divider',
        label: 'Divider',
        fields: [],
        summary: undefined,
        values: { __sc_component_name: 'divider' },
      });

      await expect.element(page.getByRole('img', { name: 'Divider' })).toBeInTheDocument();
      // The values are stored by the same watcher that would report a new component
      await expect.poll(() => getStoredValues(draft)).toEqual({ __sc_component_name: 'divider' });
      expect(onChange).not.toHaveBeenCalled();
    });

    test('has no fields to edit outside an entry editor pane', async () => {
      await renderComponent({ mode: 'dialog', values: undefined }, { contained: false });

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await expect.element(dialog).toBeInTheDocument();
      expect(dialog.getByRole('textbox').elements()).toHaveLength(0);
    });

    test('can be removed from the dialog or with the keyboard', async () => {
      const { onChange } = await renderComponent({ mode: 'dialog', values: { title: 'Hello' } });
      const placeholder = page.getByRole('button', { name: 'Card' });

      placeholder.element().focus();
      await userEvent.keyboard('{Enter}');

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await expect.element(dialog).toBeInTheDocument();
      await dialog.getByRole('button', { name: 'Remove' }).click();
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'remove' }));

      placeholder
        .element()
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
      expect(
        onChange.mock.calls.filter((/** @type {any[]} */ [event]) => event.type === 'remove'),
      ).toHaveLength(2);
    });

    test('can only be viewed in a read-only field', async () => {
      const { onChange } = await renderComponent(
        { mode: 'dialog', values: { title: 'Hello' } },
        { readonly: true },
      );

      const placeholder = page.getByRole('button', { name: 'Card' });

      await placeholder.click();

      const dialog = page.getByRole('dialog', { name: 'Card' });

      await expect
        .element(dialog.getByRole('textbox', { name: 'Title' }))
        .toHaveAttribute('aria-readonly', 'true');
      expect(dialog.getByRole('button', { name: /^(Remove|Update)$/ }).elements()).toHaveLength(0);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect.element(dialog).not.toBeInTheDocument();

      placeholder
        .element()
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
      expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'remove' }));
    });

    test('does nothing once unmounted before the next frame', async () => {
      // Hold the frames back, so the component can be unmounted before the next one comes
      /** @type {Map<number, FrameRequestCallback>} */
      const frames = new Map();
      let lastFrame = 0;

      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        lastFrame += 1;
        frames.set(lastFrame, callback);

        return lastFrame;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
        frames.delete(id);
      });

      const draft = createMockDraft({
        fields: [{ name: 'body', widget: 'markdown' }],
        values: { _default: { body: '' } },
      });

      const entryDraft = new EntryDraftState();
      const wrapper = document.createElement('div');

      entryDraft.current = draft;
      wrapper.dataset.locale = '_default';
      wrapper.dataset.keyPath = 'body';
      wrapper.setAttribute('role', 'textbox');
      wrapper.setAttribute('aria-readonly', 'false');
      document.body.appendChild(wrapper);
      wrappers.push(wrapper);
      setEntryDraftRoot(wrapper, entryDraft);

      // A freshly inserted component, which would open the dialog in the next frame
      const { unmount } = await render(EditorComponent, {
        target: wrapper,
        props: /** @type {any} */ ({
          componentName: 'card',
          label: 'Card',
          fields,
          mode: 'dialog',
          onChange: vi.fn(),
        }),
      });

      await unmount();

      const closest = vi.spyOn(Element.prototype, 'closest');

      frames.forEach((callback) => callback(performance.now()));
      vi.restoreAllMocks();

      // The component neither looks up the draft, the locale and the read-only state through the
      // DOM, nor opens the dialog
      expect(closest).not.toHaveBeenCalled();
      expect(draft.extraValues._default).toEqual({});
      expect(page.getByRole('dialog').elements()).toHaveLength(0);
    });

    test('opens the dialog with the Space key, which doesn’t reach the editor', async () => {
      await renderComponent({ mode: 'dialog', values: { title: 'Hello' } });

      const placeholder = page.getByRole('button', { name: 'Card' });
      const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });

      placeholder.element().dispatchEvent(space);
      expect(space.defaultPrevented).toBe(true);
      await expect.element(page.getByRole('dialog', { name: 'Card' })).toBeInTheDocument();
    });

    describe('thumbnail', () => {
      const iconFields = [
        { name: 'icon', label: 'Icon', widget: 'image' },
        { name: 'title', label: 'Title', widget: 'string', required: false },
      ];

      const iconProps = {
        componentName: 'icon',
        label: 'Icon',
        mode: 'dialog',
        inline: true,
        summary: undefined,
        thumbnail: 'icon',
        fields: iconFields,
      };

      beforeAll(async () => {
        customComponentRegistry.set(
          'icon',
          /** @type {any} */ ({ id: 'icon', label: 'Icon', fields: iconFields }),
        );
        setAssets([
          createMockAsset({
            name: 'photo.png',
            file: await createMockImageFile(),
            asset: { folder: globalAssetFolder.current },
          }),
          createMockAsset({ name: 'notes.docx', asset: { folder: globalAssetFolder.current } }),
          createMockAsset({
            name: 'broken.png',
            file: new File(['broken'], 'broken.png', { type: 'image/png' }),
            asset: { folder: globalAssetFolder.current },
          }),
        ]);
      });

      afterAll(() => {
        customComponentRegistry.delete('icon');
        setAssets([]);
      });

      /**
       * Get the `src` of the thumbnail in the placeholder.
       * @returns {string | null | undefined} Source.
       */
      const getThumbnailSrc = () =>
        page
          .getByRole('button', { name: 'Icon' })
          .element()
          .querySelector('img')
          ?.getAttribute('src');

      test('shows only the image when there is no text to show', async () => {
        await renderComponent({
          ...iconProps,
          values: { icon: '/static/uploads/photo.png', title: '' },
        });

        const placeholder = page.getByRole('button', { name: 'Icon' });

        await expect.poll(getThumbnailSrc).toMatch(/^blob:/);
        await expect.element(placeholder).toHaveTextContent('');
        await expect.element(placeholder).toHaveClass('thumbnail-only');

        const { width, height } = /** @type {HTMLElement} */ (
          placeholder.element().querySelector('.preview')
        ).getBoundingClientRect();

        expect([width, height]).toEqual([20, 20]);
      });

      test('shows the image along with the text', async () => {
        await renderComponent({
          ...iconProps,
          values: { icon: '/static/uploads/photo.png', title: 'Star' },
        });

        const placeholder = page.getByRole('button', { name: 'Icon' });

        await expect.poll(getThumbnailSrc).toMatch(/^blob:/);
        await expect.element(placeholder).toHaveTextContent('Star');
        await expect.element(placeholder).not.toHaveClass('thumbnail-only');
      });

      test('shows the image along with a summary without placeholders', async () => {
        await renderComponent({
          ...iconProps,
          summary: 'Symbol',
          values: { icon: '/static/uploads/photo.png', title: '' },
        });

        const placeholder = page.getByRole('button', { name: 'Icon' });

        await expect.poll(getThumbnailSrc).toMatch(/^blob:/);
        await expect.element(placeholder).toHaveTextContent('Symbol');
      });

      test('shows the label for a file that is not an image', async () => {
        await renderComponent({
          ...iconProps,
          values: { icon: '/static/uploads/notes.docx', title: '' },
        });

        const placeholder = page.getByRole('button', { name: 'Icon' });

        await expect.element(placeholder).toHaveTextContent('Icon');
        expect(getThumbnailSrc()).toBeUndefined();
      });

      test('shows the label instead of an image that fails to load', async () => {
        await renderComponent({
          ...iconProps,
          values: { icon: 'data:image/png;base64,AAAA', title: '' },
        });

        const placeholder = page.getByRole('button', { name: 'Icon' });

        // The label is shown until the draft, which the thumbnail is looked up with, is resolved
        await expect.poll(() => placeholder.element().dataset.keyPathPrefix).toMatch(/^body:/);
        await expect.element(placeholder).toHaveTextContent('Icon');
        await expect.element(placeholder).not.toHaveClass('thumbnail-only');
        expect(placeholder.element().querySelector('.preview')).toBeNull();
      });

      test('shows the label instead of an asset that fails to load', async () => {
        await renderComponent({
          ...iconProps,
          values: { icon: '/static/uploads/broken.png', title: '' },
        });

        const placeholder = page.getByRole('button', { name: 'Icon' });

        await expect.poll(() => placeholder.element().dataset.keyPathPrefix).toMatch(/^body:/);
        await expect.element(placeholder).toHaveTextContent('Icon');
        await expect.poll(() => placeholder.element().querySelector('.preview')).toBeNull();
      });

      test('is shown in the collapsed block in block mode', async () => {
        await renderComponent({
          ...iconProps,
          mode: 'block',
          collapsed: true,
          values: { icon: '/static/uploads/photo.png', title: 'Star' },
        });

        const group = page.getByRole('group', { name: 'Icon' });

        await expect
          .poll(
            () =>
              /** @type {HTMLImageElement | null} */ (group.element().querySelector('.summary img'))
                ?.src,
          )
          .toMatch(/^blob:/);
        await expect
          .element(/** @type {HTMLElement} */ (group.element().querySelector('.summary')))
          .toHaveTextContent('Star');
      });

      test('is replaced with nothing in the collapsed block if it fails to load', async () => {
        await renderComponent({
          ...iconProps,
          mode: 'block',
          collapsed: true,
          values: { icon: 'data:image/png;base64,AAAA', title: '' },
        });

        const group = page.getByRole('group', { name: 'Icon' });

        await expect.poll(() => group.element().dataset.keyPathPrefix).toMatch(/^body:/);
        await expect.poll(() => group.element().querySelector('.summary')).toBeNull();
      });
    });
  });
});

describe('EditorComponent with field groups', () => {
  /**
   * Make a group.
   * @param {string} name Name.
   * @param {boolean} [hidden] Whether it’s hidden.
   * @returns {any} Group.
   */
  const group = (name, hidden = false) => ({ name, label: name, hidden, readonly: false });

  const groupedFields = [
    { name: 'title', label: 'Title', widget: 'string', required: false, _fieldGroup: 'Main' },
    { name: 'url', label: 'URL', widget: 'string', required: true, _fieldGroup: 'Link' },
    {
      name: 'secret',
      label: 'Secret',
      widget: 'string',
      _fieldGroup: 'Hidden',
      _fieldGroupHidden: true,
    },
  ];

  const fieldGroups = [group('Main'), group('Link'), group('Hidden', true)];
  const groupedProps = { componentName: 'grouped', fields: groupedFields, fieldGroups };

  beforeAll(async () => {
    customComponentRegistry.set(
      'grouped',
      /** @type {any} */ ({
        id: 'grouped',
        label: 'Card',
        fields: groupedFields,
        _fieldGroups: fieldGroups,
      }),
    );

    await initTestConfig({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'body', widget: 'markdown' }],
        },
      ],
    });
  });

  afterEach(() => {
    wrappers.forEach((wrapper) => wrapper.remove());
    wrappers.length = 0;
  });

  afterAll(() => {
    customComponentRegistry.delete('grouped');
  });

  test('switches tabs in block mode, keeping the values, without the hidden fields', async () => {
    const { draft } = await renderComponent({
      ...groupedProps,
      values: { title: 'Hello', url: 'https://example.com' },
    });

    const card = page.getByRole('group', { name: 'Card' });
    const title = card.getByRole('textbox', { name: 'Title' });
    const url = card.getByRole('textbox', { name: 'URL' });

    await expect.element(title).toHaveValue('Hello');
    expect(card.getByRole('tab').elements()).toHaveLength(2);
    expect(card.getByRole('textbox', { name: 'Secret' }).elements()).toHaveLength(0);
    await title.fill('Hi');
    await card.getByRole('tab', { name: 'Link' }).click();
    await expect.element(url).toHaveValue('https://example.com');
    await url.fill('https://example.org');
    await expect.poll(() => getStoredValues(draft).url).toBe('https://example.org');
    await card.getByRole('tab', { name: 'Main' }).click();
    await expect.element(title).toHaveValue('Hi');
  });

  test('operates the tabs with the keyboard without the outer editor getting the keys', async () => {
    const { wrapper } = await renderComponent({ ...groupedProps, values: { title: 'Hello' } });
    const card = page.getByRole('group', { name: 'Card' });
    const onKeyDown = vi.fn();

    // Where the rich text editor listens
    wrapper.addEventListener('keydown', onKeyDown);
    await expect.element(card.getByRole('tab', { name: 'Main' })).toBeInTheDocument();

    /** @type {HTMLElement} */ (card.getByRole('tab', { name: 'Main' }).element()).focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect
      .element(card.getByRole('tab', { name: 'Link' }))
      .toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Home}');
    await expect
      .element(card.getByRole('tab', { name: 'Main' }))
      .toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{End}');
    await expect
      .element(card.getByRole('tab', { name: 'Link' }))
      .toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowLeft}{ArrowRight}');
    /** @type {HTMLElement} */ (card.getByRole('tab', { name: 'Main' }).element()).focus();
    await userEvent.keyboard('{Enter}');
    await expect
      .element(card.getByRole('tab', { name: 'Main' }))
      .toHaveAttribute('aria-selected', 'true');
    /** @type {HTMLElement} */ (card.getByRole('tab', { name: 'Link' }).element()).focus();
    await userEvent.keyboard(' ');
    await expect
      .element(card.getByRole('tab', { name: 'Link' }))
      .toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Backspace}');
    expect(onKeyDown).not.toHaveBeenCalled();
    await expect.element(card).toBeInTheDocument();
  });

  test('shows the group with an error after a failed save', async () => {
    // A newly inserted component, which starts with the default values
    const { draft } = await renderComponent(groupedProps);
    const card = page.getByRole('group', { name: 'Card' });

    await expect.element(card.getByRole('tab', { name: 'Main' })).toBeInTheDocument();
    await expect.poll(() => getStoredValues(draft).url).toBe('');
    await revealInvalidFields({ draft });
    await expect.element(card.getByRole('tab', { name: /Link.+error/i })).toBeInTheDocument();
    await expect
      .element(card.getByRole('tab', { name: /Link/ }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(card.getByRole('textbox', { name: 'URL' })).toBeVisible();
  });

  test('switches to the invalid tab when the dialog is confirmed', async () => {
    const { draft, onChange } = await renderComponent({ ...groupedProps, mode: 'dialog' });
    const dialog = page.getByRole('dialog');

    await expect.element(dialog.getByRole('tab', { name: 'Main' })).toBeInTheDocument();
    await dialog.getByRole('textbox', { name: 'Title' }).fill('Hello');
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await expect
      .element(dialog.getByRole('tab', { name: /Link/ }))
      .toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('textbox', { name: 'URL' }).fill('https://example.com');
    await expect.poll(() => getStoredValues(draft).url).toBe('https://example.com');
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await vi.waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'update',
          detail: expect.objectContaining({ title: 'Hello', url: 'https://example.com' }),
        }),
      ),
    );
  });

  test('marks and selects the tab of an invalid value when the dialog is confirmed', async () => {
    await renderComponent({
      ...groupedProps,
      mode: 'dialog',
      values: { title: 'Hello', url: undefined },
    });
    await page.getByRole('button', { name: 'Card' }).click();

    const dialog = page.getByRole('dialog');

    await expect.element(dialog.getByRole('tab', { name: 'Main' })).toBeInTheDocument();
    await dialog.getByRole('button', { name: 'Update' }).click();

    await expect
      .element(dialog.getByRole('tab', { name: /Link.+error/i }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(dialog).toBeVisible();
  });

  // A UUID field only gets its value when its editor is rendered
  const uuidProps = {
    ...groupedProps,
    fields: [groupedFields[0], { name: 'uid', widget: 'uuid', _fieldGroup: 'Link' }],
    values: { title: 'Hello' },
  };

  test('renders the fields of an unvisited tab in block mode', async () => {
    const { draft } = await renderComponent(uuidProps);

    await expect.poll(() => getStoredValues(draft).uid).toMatch(/^[\da-f-]{36}$/);
    await expect
      .element(page.getByRole('tab', { name: 'Main' }))
      .toHaveAttribute('aria-selected', 'true');
  });

  test('renders the fields of an unvisited tab in a dialog', async () => {
    const { onChange } = await renderComponent({ ...uuidProps, mode: 'dialog' });

    await page.getByRole('button', { name: 'Card' }).click();

    const dialog = page.getByRole('dialog');

    await expect.element(dialog.getByRole('tab', { name: 'Main' })).toBeInTheDocument();
    await dialog.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => onChange.mock.lastCall?.[0].detail.uid).toMatch(/^[\da-f-]{36}$/);
  });

  test('shows no tabs in inline mode, nor the hidden fields', async () => {
    await renderComponent({
      ...groupedProps,
      mode: 'inline',
      inline: true,
      fields: [groupedFields[0], groupedFields[2]],
      values: { title: 'Hello' },
    });

    await expect.element(page.getByRole('textbox').first()).toHaveValue('Hello');
    expect(page.getByRole('textbox').elements()).toHaveLength(1);
    expect(page.getByRole('tab').elements()).toHaveLength(0);
  });
});
