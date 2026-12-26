import { createRawSnippet } from 'svelte';
import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import ObjectBody from './object-body.svelte';

/**
 * Build the props of a collapsed body.
 * @param {Record<string, any>} [overrides] Props to override.
 * @returns {any} Props.
 */
const getProps = (overrides = {}) => ({
  locale: '_default',
  subFields: [{ name: 'title', widget: 'string' }],
  getSubFieldProps: vi.fn(),
  expanded: false,
  unknownType: false,
  getSummary: vi.fn(() => 'Hello'),
  getThumbnail: vi.fn(() => undefined),
  ...overrides,
});

describe('ObjectBody', () => {
  test('warns about a type the field doesn’t define instead of showing anything', async () => {
    const getSummary = vi.fn(() => 'Hello');
    const { container } = await render(ObjectBody, getProps({ unknownType: true, getSummary }));
    const alert = page.getByRole('alert');

    await expect.element(alert).toMatchTextContent(/due to an unknown type/);
    expect(getSummary).not.toHaveBeenCalled();
    // The warning fills the value or item marked with the `object-unknown-type` class
    container.classList.add('object-unknown-type');
    expect(getComputedStyle(container).overflow).toBe('hidden');
    expect(getComputedStyle(alert.element()).borderWidth).toBe('0px');
    expect(getComputedStyle(alert.element()).borderRadius).toBe('0px');
  });

  test('shows the type’s hint above the subfields while expanded', async () => {
    const hint = 'Use a **landscape** image.\\nSee [docs](https://example.com).';

    const { container } = await render(
      ObjectBody,
      getProps({ subFields: [], expanded: true, typeConfig: { name: 'hero', fields: [], hint } }),
    );

    const element = /** @type {HTMLElement} */ (container.querySelector('.type-hint'));

    expect(element.innerHTML).toBe(
      'Use a <strong>landscape</strong> image.<br>See <a href="https://example.com">docs</a>.',
    );
  });

  test('shows no hint while collapsed, read-only, or without one', async () => {
    const typeConfig = { name: 'hero', fields: [], hint: 'Hint' };
    const { container } = await render(ObjectBody, getProps({ typeConfig }));

    expect(container.querySelector('.type-hint')).toBeNull();

    const { container: readonly } = await render(
      ObjectBody,
      getProps({ subFields: [], expanded: true, typeConfig, readonly: true }),
    );

    expect(readonly.querySelector('.type-hint')).toBeNull();

    const { container: expanded } = await render(
      ObjectBody,
      getProps({ subFields: [], expanded: true }),
    );

    expect(expanded.querySelector('.type-hint')).toBeNull();
  });

  test('shows the summary while collapsed', async () => {
    const { container } = await render(ObjectBody, getProps({ summaryId: 'object-1-summary' }));
    const summary = /** @type {HTMLElement} */ (container.querySelector('.summary'));

    await expect.element(summary).toHaveTextContent('Hello');
    expect(summary.id).toBe('object-1-summary');
    expect(summary.querySelector('img')).toBeNull();
  });

  test('shows the thumbnail along with the summary', async () => {
    const url = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

    const { container } = await render(
      ObjectBody,
      getProps({ getThumbnail: vi.fn(() => ({ url })) }),
    );

    await expect.poll(() => container.querySelector('.summary img')?.getAttribute('src')).toBe(url);
  });

  test('shows nothing while collapsed when there is no summary or thumbnail', async () => {
    const { container } = await render(ObjectBody, getProps({ getSummary: vi.fn(() => '') }));

    expect(container.querySelector('.summary')).toBeNull();
  });

  test('ends the subfields with the Add Field button if any can be hidden', async () => {
    await initTestConfig({ output: { unset_optional_fields: true } });

    const subFields = [{ name: 'alt', widget: 'string', required: false, on_demand: true }];
    const draft = createMockDraft({ fields: [] });

    await renderWithDraft(ObjectBody, {
      draft,
      props: getProps({
        expanded: true,
        subFields,
        /**
         * Get the key paths of the subfield.
         * @returns {{ keyPath: string, typedKeyPath: string }} Key paths.
         */
        getSubFieldProps: () => ({ keyPath: 'alt', typedKeyPath: 'alt' }),
      }),
    });

    await expect.element(page.getByRole('button', { name: 'Add Field' })).toBeVisible();
  });

  test('draws the given content in place of the summary text', async () => {
    const getSummary = vi.fn(() => 'Hello');
    const url = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

    const summaryContent = createRawSnippet(() => ({
      /**
       * Render the content.
       * @returns {string} HTML.
       */
      render: () => '<strong class="custom">Custom summary</strong>',
    }));

    const { container } = await render(
      ObjectBody,
      getProps({ getSummary, getThumbnail: vi.fn(() => ({ url })), summaryContent }),
    );

    const summary = /** @type {HTMLElement} */ (container.querySelector('.summary'));

    await expect.element(summary).toHaveTextContent('Custom summary');
    expect(summary.querySelector('.custom')).not.toBeNull();
    // The thumbnail is still shown beside it
    await expect.poll(() => summary.querySelector('img')?.getAttribute('src')).toBe(url);
    expect(getSummary).not.toHaveBeenCalled();
  });
});
