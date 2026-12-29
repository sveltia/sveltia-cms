import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import ConditionInput from './condition-input.svelte';

const FIELDS = [
  { name: 'title', widget: 'string' },
  { name: 'draft', widget: 'boolean' },
  { name: 'count', widget: 'number' },
  { name: 'kind', widget: 'select', options: ['news', 'event'] },
  { name: 'self', widget: 'string' },
];

/**
 * Render the input of the condition of the `self` field.
 * @param {unknown} [condition] Condition it has, if any.
 * @returns {Promise<Record<string, any>>} Field, a deep state.
 */
const renderInput = async (condition) => {
  const fields = structuredClone(FIELDS);

  if (condition !== undefined) {
    Object.assign(fields[4], { condition });
  }

  /** @type {Record<string, any>} */
  const config = $state({ collections: [{ name: 'posts', fields }] });
  const [holder] = config.collections;
  const field = holder.fields[4];

  await render(ConditionInput, { config, holder, field });

  return field;
};

/**
 * Get the group of a rule.
 * @param {number} number Position.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const getRule = (number) => page.getByRole('group', { name: new RegExp(`^Rule .?${number}.?$`) });
const addButton = page.getByRole('button', { name: 'Add Rule' });
const combinator = page.getByRole('combobox', { name: 'Combine Rules With' });

/**
 * Choose an option of a list.
 * @param {import('vitest/browser').Locator} list List.
 * @param {string} name Option name.
 */
const choose = async (list, name) => {
  await list.click();
  await page.getByRole('option', { name, exact: true }).click();
};

/**
 * Get an input of the first rule.
 * @param {'Field' | 'Operator' | 'Value'} name Label.
 * @param {string} [role] Role.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const get = (name, role = 'combobox') => getRule(1).getByRole(/** @type {any} */ (role), { name });

describe('ConditionInput', () => {
  test('adds and deletes rules, combining them', async () => {
    const field = await renderInput();

    await expect.element(addButton).toBeVisible();
    await expect.element(getRule(1)).not.toBeInTheDocument();
    expect(field).not.toHaveProperty('condition');

    await addButton.click();
    expect(field.condition).toEqual({ field: '' });
    await expect.element(combinator).not.toBeInTheDocument();
    await choose(get('Field'), 'title');
    await addButton.click();
    expect(field.condition).toEqual({ all: [{ field: 'title' }, { field: '' }] });
    await expect.element(combinator).toHaveTextContent('all');
    await choose(combinator, 'any');
    expect(field.condition).toEqual({ any: [{ field: 'title' }, { field: '' }] });

    await choose(getRule(2).getByRole('combobox', { name: 'Field' }), 'count');
    await getRule(1).getByRole('button', { name: 'Delete Rule' }).click();
    expect(field.condition).toEqual({ field: 'count' });
    await expect.element(combinator).not.toBeInTheDocument();
    // The remaining rule keeps the focus in the list
    await expect.element(getRule(1).getByRole('button', { name: 'Delete Rule' })).toHaveFocus();

    await getRule(1).getByRole('button', { name: 'Delete Rule' }).click();
    expect(field).not.toHaveProperty('condition');
    await expect.element(addButton).toHaveFocus();
  });

  test('doesn’t change a condition by showing it', async () => {
    const condition = { any: [{ field: 'title', eq: '' }] };
    const field = await renderInput(condition);

    await expect.element(get('Value', 'textbox')).toHaveValue('');
    await expect.element(get('Operator')).toHaveTextContent('eq');
    await expect.element(combinator).not.toBeInTheDocument();
    expect(field.condition).toEqual(condition);
  });

  test('offers the other fields, or any text', async () => {
    const field = await renderInput({ field: 'elsewhere', eq: 'x' });
    const name = get('Field', 'textbox');

    await expect.element(get('Field')).toHaveTextContent('Text');
    await expect.element(name).toHaveValue('elsewhere');
    await name.fill('seo.title');
    expect(field.condition.field).toBe('seo.title');

    await get('Field').click();
    await expect.element(page.getByRole('option', { name: 'self' })).not.toBeInTheDocument();
    await page.getByRole('option', { name: 'Choose a field' }).click();
    expect(field.condition).toEqual({ field: '', eq: 'x' });
  });

  test('edits a value as text, removed once emptied while the operator stays', async () => {
    const field = await renderInput({ field: 'title' });

    await expect.element(get('Value', 'textbox')).not.toBeInTheDocument();
    await choose(get('Operator'), 'eq');
    expect(field.condition).toEqual({ field: 'title' });

    const value = get('Value', 'textbox');

    await value.fill('hello');
    expect(field.condition).toEqual({ field: 'title', eq: 'hello' });
    await value.clear();
    expect(field.condition).toEqual({ field: 'title' });
    await expect.element(get('Operator')).toHaveTextContent('eq');
    await expect.element(value).toBeVisible();

    await choose(get('Operator'), 'pattern');
    await get('Value', 'textbox').fill('^a');
    expect(field.condition).toEqual({ field: 'title', pattern: '^a' });
  });

  test('chooses a boolean', async () => {
    const field = await renderInput({ field: 'draft' });

    await choose(get('Operator'), 'eq');
    await choose(get('Value'), 'false');
    expect(field.condition).toEqual({ field: 'draft', eq: false });

    await choose(get('Operator'), 'empty');
    expect(field.condition).toEqual({ field: 'draft', empty: true });
    await choose(get('Value'), 'false');
    expect(field.condition).toEqual({ field: 'draft', empty: false });
  });

  test('enters a number', async () => {
    const field = await renderInput({ field: 'count', gt: 1 });
    const value = get('Value', 'spinbutton');

    await expect.element(value).toHaveValue('1');
    await value.fill('2.5');
    await expect.poll(() => field.condition).toEqual({ field: 'count', gt: 2.5 });
    await value.clear();
    await expect.poll(() => field.condition).toEqual({ field: 'count' });
    await expect.element(value).toBeVisible();
  });

  test('chooses an option of a Select field, or enters text', async () => {
    const field = await renderInput({ field: 'kind' });

    await choose(get('Operator'), 'ne');
    await choose(get('Value'), 'event');
    expect(field.condition).toEqual({ field: 'kind', ne: 'event' });
    await choose(get('Value'), 'Choose a value');
    expect(field.condition).toEqual({ field: 'kind' });
    await choose(get('Value'), 'Text');
    await get('Value', 'textbox').fill('other');
    expect(field.condition).toEqual({ field: 'kind', ne: 'other' });
  });

  test('chooses a Select option spelled like a boolean, keeping it a string', async () => {
    const fields = structuredClone(FIELDS);

    Object.assign(fields[3], { options: ['true', 'false'] });
    Object.assign(fields[4], { condition: { field: 'kind' } });

    /** @type {Record<string, any>} */
    const config = $state({ collections: [{ name: 'posts', fields }] });
    const [holder] = config.collections;

    await render(ConditionInput, { config, holder, field: holder.fields[4] });
    await choose(get('Operator'), 'eq');
    await choose(get('Value'), 'true');
    expect(holder.fields[4].condition).toEqual({ field: 'kind', eq: 'true' });
    await expect.element(get('Value')).toHaveTextContent('true');
    await expect.element(get('Value', 'textbox')).not.toBeInTheDocument();
  });

  test('enters a list, keeping it between list operators', async () => {
    const field = await renderInput({ field: 'title', in: [1, true] });
    const lines = get('Value', 'textbox');

    await expect.element(lines).toHaveValue('1\ntrue');
    expect(field.condition.in).toEqual([1, true]);
    await lines.fill('a\nb');
    expect(field.condition.in).toEqual(['a', 'b']);
    await choose(get('Operator'), 'not_in');
    expect(field.condition).toEqual({ field: 'title', not_in: ['a', 'b'] });
    await get('Value', 'textbox').clear();
    expect(field.condition).toEqual({ field: 'title' });
    await expect.element(get('Operator')).toHaveTextContent('not_in');
  });

  test('offers the `value` alias to a rule using it', async () => {
    const field = await renderInput({ field: 'title', value: ['a'] });

    await expect.element(get('Operator')).toHaveTextContent('value');
    await get('Value', 'textbox').clear();
    expect(field.condition).toEqual({ field: 'title' });
    await get('Value', 'textbox').fill('b');
    expect(field.condition).toEqual({ field: 'title', value: ['b'] });
  });

  test('keeps the text typed in the input when it would suit another one', async () => {
    const field = await renderInput({ field: 'count', eq: 'x' });
    const value = get('Value', 'textbox');

    await value.clear();
    await value.fill('12');
    expect(field.condition.eq).toBe('12');
    await expect.element(value).toBeVisible();
  });

  test('keeps the chosen operator with its rule when an earlier rule is deleted', async () => {
    await renderInput({ all: [{ field: 'title' }, { field: 'title' }] });

    await choose(getRule(2).getByRole('combobox', { name: 'Operator' }), 'lt');
    await getRule(1).getByRole('button', { name: 'Delete Rule' }).click();
    await expect.element(get('Operator')).toHaveTextContent('lt');
  });

  test('leaves a condition it can’t show as is, until it’s deleted', async () => {
    const condition = { field: 'title', eq: null };
    const field = await renderInput(condition);

    await expect.element(page.getByText(/can’t be edited here/)).toBeVisible();
    await expect.element(addButton).not.toBeInTheDocument();
    expect(field.condition).toEqual(condition);

    await page.getByRole('button', { name: 'Delete Condition' }).click();
    expect(field).not.toHaveProperty('condition');
    await expect.element(addButton).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(field.condition).toEqual({ field: '' });
  });
});
