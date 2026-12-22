import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import GeneratePropertyButton from './generate-property-button.svelte';

describe('GeneratePropertyButton', () => {
  test('is only shown while there’s an image', async () => {
    const draft = createMockDraft({ values: { _default: { 'cover.src': '', 'cover.alt': '' } } });

    await renderWithDraft(GeneratePropertyButton, {
      draft,
      props: {
        fieldConfig: { name: 'alt', use_ai: true, _imageProperty: 'alt', _imageSrcName: 'src' },
        fieldLabel: 'Alt Text',
        locale: '_default',
        keyPath: 'cover.alt',
        typedKeyPath: 'cover.alt',
      },
      context: { 'field-editor': { valueStoreKey: 'currentValues', parentComponentNames: [] } },
    });

    const button = page.getByRole('button', { name: 'Generate \u2068Alt Text\u2069 with AI' });

    expect(button.elements()).toHaveLength(0);
    draft.currentValues._default['cover.src'] = '/static/uploads/photo.png';
    await expect.element(button).toBeVisible();
    draft.currentValues._default['cover.src'] = '';
    await expect.element(button).not.toBeInTheDocument();
  });
});
