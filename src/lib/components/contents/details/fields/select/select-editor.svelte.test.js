import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { createMockDraft } from '$lib/test/draft';
import { renderFieldEditor } from '$lib/test/field.svelte';

import SelectEditor from './select-editor.svelte';

/**
 * @import { SelectField, SelectFieldValue } from '$lib/types/public';
 */

/**
 * Render the editor within a draft.
 * @param {object} args Arguments.
 * @param {Partial<SelectField>} args.config Field options.
 * @param {SelectFieldValue | SelectFieldValue[] | undefined} [args.currentValue] Field value.
 * @param {Record<string, any>} [args.values] Flattened values in the draft.
 * @param {boolean} [args.required] Whether the field is required.
 * @returns {Promise<{ props: { currentValue: any }, draft: any }>} Props and draft.
 */
const renderEditor = async ({ config, currentValue = undefined, values = {}, required = true }) => {
  /** @type {SelectField} */
  const fieldConfig = { name: 'category', widget: 'select', options: [], ...config };
  const draft = createMockDraft({ fields: [fieldConfig], values: { _default: values } });

  const { props } = await renderFieldEditor(SelectEditor, {
    fieldConfig,
    fieldLabel: 'Category',
    locale: '_default',
    currentValue,
    props: { required },
    draft,
  });

  return { props, draft };
};

describe('SelectEditor', () => {
  describe('single', () => {
    test('shows a few options as radio buttons', async () => {
      const { props } = await renderEditor({
        config: { options: ['apple', 'banana'] },
        currentValue: 'apple',
      });

      const group = page.getByRole('radiogroup');

      await expect.element(group).toHaveAttribute('aria-labelledby', 'category-label');
      await expect.element(group.getByRole('radio', { name: 'apple' })).toBeChecked();

      await group.getByRole('radio', { name: 'banana' }).click();
      expect(props.currentValue).toBe('banana');
    });

    test('shows labelled options in the configured order', async () => {
      await renderEditor({
        config: {
          options: [
            { label: 'Banana', value: 'banana' },
            { label: 'Apple', value: 'apple' },
          ],
        },
      });

      const radios = page.getByRole('radio');

      await expect.element(radios.nth(0)).toHaveAccessibleName('Banana');
      await expect.element(radios.nth(1)).toHaveAccessibleName('Apple');
    });

    test('offers an empty option when the field is optional', async () => {
      const { props } = await renderEditor({
        config: { options: ['apple', 'banana'] },
        currentValue: 'apple',
        required: false,
      });

      await page.getByRole('radio', { name: '(None)' }).click();
      expect(props.currentValue).toBe('');
    });

    test('shows many options in a dropdown', async () => {
      const { props } = await renderEditor({
        config: { options: ['a', 'b', 'c', 'd', 'e', 'f'] },
        currentValue: 'b',
      });

      const select = page.getByRole('combobox');

      await expect.element(select).toHaveAttribute('aria-labelledby', 'category-label');
      await expect.element(select).toHaveTextContent('b');
      await select.click();
      await page.getByRole('option', { name: 'e' }).click();
      expect(props.currentValue).toBe('e');
    });

    test.each([
      { value: 0, options: [1, 0, 2] },
      { value: false, options: [true, false, null] },
      { value: null, options: [true, false, null] },
    ])('labels a plain $value option in the radio buttons', async ({ value, options }) => {
      const { props } = await renderEditor({ config: { options }, currentValue: options[0] });
      const radio = page.getByRole('radio', { name: String(value), exact: true });

      await expect.element(radio).not.toBeChecked();
      await radio.click();
      await expect.element(radio).toBeChecked();
      expect(props.currentValue).toBe(value);
    });

    test.each([0, false, null])('labels a plain %s option in the dropdown', async (value) => {
      const { props } = await renderEditor({
        config: { options: [1, 2, 0, true, false, null] },
        currentValue: 1,
      });

      const select = page.getByRole('combobox');

      await select.click();
      await page.getByRole('searchbox').fill(String(value));
      await expect.element(page.getByRole('option')).toHaveAccessibleName(String(value));
      await page.getByRole('option').click();
      await expect.element(select).toHaveTextContent(String(value));
      expect(props.currentValue).toBe(value);
    });
  });

  describe('multiple', () => {
    test('shows a few options as checkboxes and updates the draft', async () => {
      const { draft } = await renderEditor({
        config: { options: ['apple', 'banana', 'cherry'], multiple: true },
        currentValue: ['banana'],
        values: { 'category.0': 'banana' },
      });

      const apple = page.getByRole('checkbox', { name: 'apple' });
      const banana = page.getByRole('checkbox', { name: 'banana' });

      await expect.element(banana).toBeChecked();
      await expect.element(apple).not.toBeChecked();

      await apple.click();
      expect(draft.currentValues._default).toEqual({
        'category.0': 'banana',
        'category.1': 'apple',
      });

      await banana.click();
      expect(draft.currentValues._default).toEqual({ 'category.0': 'apple' });
    });

    test('shows many options as tags', async () => {
      const { draft } = await renderEditor({
        config: { options: ['a', 'b', 'c', 'd', 'e', 'f'], multiple: true },
        currentValue: ['b'],
        values: { 'category.0': 'b' },
      });

      await page.getByRole('combobox').click();
      await page.getByRole('option', { name: 'e' }).click();

      expect(draft.currentValues._default).toEqual({ 'category.0': 'b', 'category.1': 'e' });
    });

    test.each([0, false, null])('labels a plain %s option in the checkboxes', async (value) => {
      const { draft } = await renderEditor({
        config: { options: [1, 0, false, null], multiple: true },
        currentValue: [1],
        values: { 'category.0': 1 },
      });

      await page.getByRole('checkbox', { name: String(value), exact: true }).click();
      expect(draft.currentValues._default).toEqual({ 'category.0': 1, 'category.1': value });
    });

    test.each([0, false, null])('labels a plain %s option in the tags', async (value) => {
      const { draft } = await renderEditor({
        // The search box is shown when more than five options are left to pick
        config: { options: [1, 2, 3, 0, true, false, null], multiple: true },
        currentValue: [1],
        values: { 'category.0': 1 },
      });

      await page.getByRole('combobox').click();
      await page.getByRole('searchbox').fill(String(value));
      await expect.element(page.getByRole('option')).toHaveAccessibleName(String(value));
      await page.getByRole('option').click();
      expect(draft.currentValues._default).toEqual({ 'category.0': 1, 'category.1': value });
    });

    test('labels the tags of selected plain 0, false and null options', async () => {
      const { draft } = await renderEditor({
        config: { options: [1, 2, 0, true, false, null], multiple: true },
        currentValue: [0, false, null],
        values: { 'category.0': 0, 'category.1': false, 'category.2': null },
      });

      const tags = page.getByRole('grid').getByRole('row');

      await expect.element(tags.nth(0)).toMatchTextContent('0');
      await expect.element(tags.nth(1)).toMatchTextContent('false');
      await expect.element(tags.nth(2)).toMatchTextContent('null');

      await tags.nth(0).getByRole('button').click();
      expect(draft.currentValues._default).toEqual({ 'category.0': false, 'category.1': null });
    });
  });
});
