import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import AddFieldButton from './add-field-button.svelte';

/** @type {any[]} */
const fields = [
  { name: 'alt', label: 'Alt', widget: 'string', required: false, on_demand: true },
  { name: 'width', label: 'Width', widget: 'number', required: false, on_demand: true },
];

const items = fields.map((fieldConfig) => ({
  fieldConfig,
  keyPath: fieldConfig.name,
}));

/**
 * Render the button.
 * @param {Record<string, any>} [values] Values.
 * @returns {Promise<{ container: HTMLElement, draft: any }>} Container and draft.
 */
const renderButton = async (values = {}) => {
  const draft = createMockDraft({ fields, values: { _default: values } });

  const { container } = await renderWithDraft(AddFieldButton, {
    draft,
    props: { locale: '_default', fields: items },
  });

  return { container, draft };
};

describe('AddFieldButton', () => {
  beforeAll(async () => {
    await initTestConfig({ output: { unset_optional_fields: true } });
  });

  test('offers the unset fields, and adds the one chosen', async () => {
    const { draft } = await renderButton();
    const button = page.getByRole('button', { name: 'Add Field' });

    await button.click();
    await expect.element(page.getByRole('menuitem', { name: 'Width' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Alt' }).click();

    expect(draft.currentValues._default).toEqual({ alt: '' });

    await button.click();
    await expect.element(page.getByRole('menuitem', { name: 'Width' })).toBeVisible();
    await expect.element(page.getByRole('menuitem', { name: 'Alt' })).not.toBeInTheDocument();
    await page.getByRole('menuitem', { name: 'Width' }).click();

    await expect.element(button).not.toBeInTheDocument();
  });

  test('shows nothing if there’s no field to add', async () => {
    const { container } = await renderButton({ alt: '', width: null });

    expect(container.querySelector('.add-field')).toBeNull();
  });

  test('offers nothing within a rich text editor component', async () => {
    const draft = createMockDraft({ fields, values: { _default: {} } });

    const { container } = await renderWithDraft(AddFieldButton, {
      draft,
      props: { locale: '_default', fields: items },
      context: { 'field-editor': { valueStoreKey: 'extraValues' } },
    });

    expect(container.querySelector('.add-field')).toBeNull();
  });
});
