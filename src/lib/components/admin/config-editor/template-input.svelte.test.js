import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { entryTemplateFiles } from '$lib/services/contents/templates';

import TemplateInput from './template-input.svelte';

/**
 * Add the template files of the `posts` collection.
 */
const addTemplates = () => {
  entryTemplateFiles.current = /** @type {any[]} */ ([
    {
      path: '.sveltia/templates/posts/review.json',
      text: JSON.stringify({ label: 'Book Review', content: {} }),
    },
    { path: '.sveltia/templates/posts/memo.json', text: JSON.stringify({ content: {} }) },
  ]);
};

/**
 * Render the input, keeping the value it reports.
 * @param {unknown} [initialValue] Value of the option.
 * @returns {Promise<{ props: Record<string, any>, onChange: import('vitest').Mock }>} Props, a deep
 * state, and the change handler.
 */
const renderInput = async (initialValue = undefined) => {
  const onChange = vi.fn((value) => {
    // eslint-disable-next-line no-use-before-define
    props.value = value;
  });

  /** @type {{ labelId: string, value: any, collectionName: string, onChange: any }} */
  const props = $state({
    labelId: 'label',
    value: initialValue,
    collectionName: 'posts',
    onChange,
  });

  await render(TemplateInput, { props });

  return { props, onChange };
};

const list = page.getByRole('combobox');
const input = page.getByRole('textbox');

describe('TemplateInput', () => {
  afterEach(() => {
    entryTemplateFiles.current = [];
  });

  test('lists the templates, one of which can be chosen or left out', async () => {
    addTemplates();

    const { props, onChange } = await renderInput();

    await expect.element(list).toHaveTextContent('Default');
    expect(onChange).not.toHaveBeenCalled();

    await list.click();
    await expect.element(page.getByRole('option', { name: 'memo', exact: true })).toBeVisible();
    await page.getByRole('option', { name: 'Book Review (review)' }).click();
    expect(props.value).toBe('review');

    await list.click();
    await page.getByRole('option', { name: 'Default' }).click();
    expect(props.value).toBeUndefined();
  });

  test('keeps an ID matching no template', async () => {
    addTemplates();

    const { props, onChange } = await renderInput('missing');

    await expect.element(list).toHaveTextContent('missing');
    expect(props.value).toBe('missing');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('keeps an empty string as it is', async () => {
    addTemplates();

    const { onChange } = await renderInput('');

    await expect.element(list).toHaveTextContent('Default');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('takes an ID as text while there are no templates', async () => {
    const { props } = await renderInput();

    await input.fill('draft');
    expect(props.value).toBe('draft');
    // The input stays, rather than becoming a list as a value appears
    await expect.element(input).toHaveValue('draft');
    await expect.element(list).not.toBeInTheDocument();

    // Another collection name can have templates
    addTemplates();
    await expect.element(list).toHaveTextContent('draft');
  });

  test('shows a value that isn’t a string as the text input does', async () => {
    addTemplates();

    const { onChange } = await renderInput(1);

    await expect.element(input).toHaveValue('');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('has no templates for a collection without a name', async () => {
    addTemplates();

    const { props } = await renderInput();

    props.collectionName = undefined;
    await expect.element(input).toBeVisible();
  });
});
