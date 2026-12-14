import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import {
  awaitPendingFieldUpdates,
  fieldUpdatePending,
} from '$lib/services/contents/editor/pending';
import { createMockDraft } from '$lib/test/draft';
import { renderFieldEditor } from '$lib/test/field.svelte';

import CodeEditor from './code-editor.svelte';

/**
 * @import { CodeField } from '$lib/types/public';
 */

/**
 * Render the editor within a draft.
 * @param {object} args Arguments.
 * @param {Partial<CodeField>} [args.config] Field options.
 * @param {string | undefined} [args.currentValue] Field value.
 * @param {Record<string, any>} [args.values] Flattened values in the draft.
 * @returns {Promise<{ draft: any, props: any }>} Draft and props.
 */
const renderEditor = async ({ config = {}, currentValue = undefined, values = {} }) => {
  /** @type {CodeField} */
  const fieldConfig = { name: 'snippet', widget: 'code', ...config };
  const draft = createMockDraft({ fields: [fieldConfig], values: { _default: values } });

  const { props } = await renderFieldEditor(CodeEditor, {
    fieldConfig,
    fieldLabel: 'Snippet',
    locale: '_default',
    currentValue,
    draft,
  });

  return { draft, props };
};

describe('CodeEditor', () => {
  test('edits the code and language stored under the default keys', async () => {
    const { draft } = await renderEditor({
      values: { snippet: {}, 'snippet.code': 'console.log(1);', 'snippet.lang': 'javascript' },
    });

    const editor = page.getByRole('textbox');

    await expect.element(editor).toHaveTextContent('console.log(1);');
    await expect.element(page.getByRole('combobox')).toHaveTextContent('JavaScript');

    await editor.fill('console.log(2);');
    await expect.poll(() => draft.currentValues._default['snippet.code']).toBe('console.log(2);');
  });

  test('leaves long lines unwrapped by default', async () => {
    await renderEditor({ values: { snippet: {}, 'snippet.code': 'x' } });
    await expect.element(page.getByRole('switch', { name: 'Wrap Long Lines' })).not.toBeChecked();
  });

  test('wraps long lines with the `wrap` option set to `true`', async () => {
    const { draft } = await renderEditor({
      config: { wrap: true },
      values: { snippet: {}, 'snippet.code': 'x' },
    });

    const toggle = page.getByRole('switch', { name: 'Wrap Long Lines' });

    await expect.element(toggle).toBeChecked();
    // The user can still turn it off, which changes nothing in the draft
    await toggle.click();
    await expect.element(toggle).not.toBeChecked();
    expect(draft.currentValues._default.snippet).toEqual({});
  });

  test('registers a change as pending until it reaches the draft', async () => {
    const { draft } = await renderEditor({
      values: { snippet: {}, 'snippet.code': 'one', 'snippet.lang': 'plain' },
    });

    const editor = page.getByRole('textbox');
    /** @type {boolean[]} */
    const states = [];

    // Record the state rather than read it after typing, which a slow runner may only get to once
    // the change has landed
    const cleanup = $effect.root(() => {
      $effect(() => {
        states.push(fieldUpdatePending.current);
      });
    });

    await expect.element(editor).toHaveTextContent('one');
    await editor.fill('two');
    // The editor passes the code on a moment later, so a save has to wait for it
    await expect.poll(() => states.includes(true)).toBe(true);
    await awaitPendingFieldUpdates();
    expect(draft.currentValues._default['snippet.code']).toBe('two');
    expect(fieldUpdatePending.current).toBe(false);
    cleanup();
  });

  test('uses the custom keys and the default language', async () => {
    const { draft } = await renderEditor({
      config: { keys: { code: 'source', lang: 'language' }, default_language: 'ruby' },
      values: { snippet: {}, 'snippet.source': 'puts 1' },
    });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('puts 1');
    await expect.element(page.getByRole('combobox')).toHaveTextContent('Ruby');
    // Opening the entry leaves the missing language alone
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    expect(draft.currentValues._default['snippet.language']).toBeUndefined();

    // Editing the code stores the default language along with it
    await page.getByRole('textbox').fill('puts 2');
    await expect.poll(() => draft.currentValues._default['snippet.source']).toBe('puts 2');
    expect(draft.currentValues._default['snippet.language']).toBe('ruby');
  });

  test('leaves the stored value as it is until the user edits it', async () => {
    // A loaded entry has no placeholder for the object, only its flattened properties
    const values = { 'snippet.code': 'x', 'snippet.lang': 'js' };
    const { draft } = await renderEditor({ values: { ...values } });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('x');
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    expect({ ...draft.currentValues._default }).toEqual(values);

    await page.getByRole('textbox').fill('y');
    await expect.poll(() => draft.currentValues._default['snippet.code']).toBe('y');
    expect(draft.currentValues._default.snippet).toEqual({});
    expect(draft.currentValues._default['snippet.lang']).toBe('js');
  });

  test('gives a new value the default language', async () => {
    // A new value comes with an empty code and language
    const { draft } = await renderEditor({
      config: { default_language: 'ruby' },
      values: { snippet: {}, 'snippet.code': '', 'snippet.lang': '' },
    });

    await expect.element(page.getByRole('combobox')).toHaveTextContent('Ruby');
    await expect.poll(() => draft.currentValues._default['snippet.lang']).toBe('ruby');
    expect(draft.currentValues._default['snippet.code']).toBe('');
  });

  test('stores the code and language of a value missing from the draft once the user types', async () => {
    const { draft } = await renderEditor({ values: {} });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('');
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    expect({ ...draft.currentValues._default }).toEqual({});

    await page.getByRole('textbox').fill('hello');
    await expect.poll(() => draft.currentValues._default['snippet.code']).toBe('hello');
    expect(draft.currentValues._default.snippet).toEqual({});
    expect(draft.currentValues._default['snippet.lang']).toBe('plain');
  });

  test('stores the code only when configured so', async () => {
    const { draft, props } = await renderEditor({
      config: { output_code_only: true, allow_language_selection: false },
      currentValue: 'print(1)',
    });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('print(1)');
    expect(page.getByRole('combobox').elements()).toHaveLength(0);

    await page.getByRole('textbox').fill('print(2)');
    await expect.poll(() => props.currentValue).toBe('print(2)');

    // The draft catching up with the value changes nothing
    draft.currentValues._default.snippet = 'print(2)';
    await expect.element(page.getByRole('textbox')).toHaveTextContent('print(2)');
  });

  test('starts empty without a value, and clears a value of the wrong type', async () => {
    const { draft } = await renderEditor({
      config: { output_code_only: true },
      currentValue: undefined,
    });

    await expect.element(page.getByRole('textbox')).toHaveTextContent('');

    // The stored object is replaced when it holds something other than code and language
    const { draft: other } = await renderEditor({
      values: { snippet: 'not an object', 'snippet.lang': 123 },
    });

    await expect.element(page.getByRole('textbox').last()).toHaveTextContent('');
    // Nothing is replaced until the user edits the value
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    expect(other.currentValues._default.snippet).toBe('not an object');

    await page.getByRole('textbox').last().fill('code');
    await expect.poll(() => other.currentValues._default.snippet).toEqual({});
    expect(other.currentValues._default['snippet.code']).toBe('code');
    // The language falls back to the default, plain text
    expect(other.currentValues._default['snippet.lang']).toBe('plain');
    expect(draft.currentValues._default.snippet).toBeUndefined();
  });
});
