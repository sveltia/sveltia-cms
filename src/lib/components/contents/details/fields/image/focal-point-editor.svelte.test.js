import { beforeEach, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { globalAssetFolder } from '$lib/services/assets/folders';
import { expandImageField } from '$lib/services/config/image-fields';
import { createMockAsset, createMockImageFile, initTestConfig, setAssets } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import FocalPointEditor from './focal-point-editor.svelte';

const fieldConfig = /** @type {any} */ (
  expandImageField({ name: 'cover', widget: 'image', fields: ['src', 'focus'] })
);

/**
 * Render the editor.
 * @param {Record<string, any>} values Flattened values.
 * @param {object} [options] Options.
 * @param {Record<string, any>} [options.props] Props to override.
 * @param {boolean} [options.inComponent] Whether the field is in a rich text editor component.
 * @returns {Promise<{ draft: any, entryDraft: any }>} Draft and its state.
 */
const renderEditor = async (values, { props = {}, inComponent = false } = {}) => {
  const draft = createMockDraft({
    fields: [fieldConfig],
    ...(inComponent
      ? { draft: { extraValues: { _default: values } } }
      : { values: { _default: values } }),
  });

  const { entryDraft } = await renderWithDraft(FocalPointEditor, {
    draft,
    props: {
      locale: '_default',
      keyPath: 'cover.focus',
      typedKeyPath: 'cover.focus',
      fieldId: 'focus',
      fieldConfig: fieldConfig.fields[1],
      ...props,
    },
    context: inComponent
      ? { 'field-editor': { valueStoreKey: 'extraValues', parentComponentNames: ['x-figure'] } }
      : {},
  });

  return { draft, entryDraft };
};

describe('FocalPointEditor', () => {
  beforeEach(async () => {
    await initTestConfig();
    setAssets([
      createMockAsset({
        name: 'photo.png',
        file: await createMockImageFile(),
        asset: { folder: globalAssetFolder.current },
      }),
    ]);
  });

  test('sets the focal point, and clears it at the center', async () => {
    const { draft } = await renderEditor({
      'cover.src': '/static/uploads/photo.png',
      'cover.focus': null,
    });

    const slider = page.getByRole('slider');
    const { _default: values } = draft.currentValues;

    await expect.element(slider).toHaveAttribute('aria-valuenow', '50');
    /** @type {HTMLElement} */ (slider.element()).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(values).toMatchObject({ 'cover.focus.x': 51, 'cover.focus.y': 50 });
    await expect.element(slider).toHaveAttribute('aria-valuenow', '51');

    await userEvent.click(page.getByRole('button', { name: 'Reset to Center' }));
    expect({ ...values }).toEqual({
      'cover.src': '/static/uploads/photo.png',
      'cover.focus': null,
    });
  });

  test('works in a rich text editor component', async () => {
    const { draft } = await renderEditor(
      { 'cover.src': '/static/uploads/photo.png', 'cover.focus': null },
      { inComponent: true },
    );

    const slider = page.getByRole('slider');

    await expect.element(slider).toBeVisible();
    /** @type {HTMLElement} */ (slider.element()).focus();
    await userEvent.keyboard('{Home}');
    expect(draft.extraValues._default).toMatchObject({ 'cover.focus.x': 0, 'cover.focus.y': 50 });
  });

  test('shows an external image, unless it can’t be loaded', async () => {
    const url = URL.createObjectURL(await createMockImageFile());

    await renderEditor({ 'cover.src': url });
    await expect.element(page.getByRole('slider')).toBeVisible();

    URL.revokeObjectURL(url);
  });

  test('is hidden if the image can’t be shown', async () => {
    const url = URL.createObjectURL(new Blob(['invalid'], { type: 'image/png' }));
    const { draft } = await renderEditor({ 'cover.src': url });

    await expect.element(page.getByRole('slider')).not.toBeInTheDocument();

    draft.currentValues._default['cover.src'] = '';
    await expect.element(page.getByRole('slider')).not.toBeInTheDocument();
  });

  test('only tells the position if it can’t be changed', async () => {
    await renderEditor(
      { 'cover.src': '/static/uploads/photo.png', 'cover.focus.x': 30, 'cover.focus.y': 70 },
      { props: { readonly: true } },
    );

    await expect.element(page.getByText('30% from the left, 70% from the top')).toBeVisible();
    await expect.element(page.getByRole('slider')).not.toBeInTheDocument();
  });

  test('tells the center if no position is set', async () => {
    await renderEditor(
      { 'cover.src': '/static/uploads/photo.png', 'cover.focus': null },
      { props: { readonly: true } },
    );

    await expect.element(page.getByText('50% from the left, 50% from the top')).toBeVisible();
  });
});
