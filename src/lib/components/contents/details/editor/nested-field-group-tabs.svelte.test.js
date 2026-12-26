import { createRawSnippet } from 'svelte';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import NestedFieldGroupTabs from './nested-field-group-tabs.svelte';

/**
 * Make a field group.
 * @param {string} name Name.
 * @param {boolean} [hidden] Whether it’s hidden.
 * @returns {any} Group.
 */
const group = (name, hidden = false) => ({ name, label: name, hidden, readonly: false });

const fields = /** @type {any[]} */ ([
  { name: 'title', _fieldGroup: 'Main' },
  { name: 'url', _fieldGroup: 'Link' },
  { name: 'token', _fieldGroup: 'Secret', _fieldGroupHidden: true },
]);

const fieldGroups = [group('Main'), group('Link'), group('Secret', true)];

const panel = createRawSnippet(
  /**
   * Render the names of the fields of a panel.
   * @param {() => any[]} getFields Fields.
   * @returns {{ render: () => string }} Snippet.
   */
  (getFields) => ({
    // eslint-disable-next-line jsdoc/require-jsdoc
    render: () =>
      `<p>${getFields()
        .map(({ name }) => name)
        .join()}</p>`,
  }),
);

/**
 * Get the text of the rendered panels.
 * @param {HTMLElement} container Container.
 * @returns {(string | null)[]} Text.
 */
const getPanels = (container) => [...container.querySelectorAll('p')].map((p) => p.textContent);

describe('NestedFieldGroupTabs', () => {
  test('keeps the selected group in the draft and marks an invalid one', async () => {
    const draft = $state(
      /** @type {any} */ ({
        validities: { en: { 'meta.url': { valid: false } } },
        fieldGroupSelections: {},
      }),
    );

    const { container } = await render(NestedFieldGroupTabs, {
      draft,
      locale: 'en',
      fields,
      fieldGroups,
      groupsKey: 'meta',
      type: 'card',
      panel,
    });

    expect(page.getByRole('tab').elements()).toHaveLength(2);
    expect(getPanels(container)).toEqual(['title']);
    await expect.element(page.getByRole('tab', { name: /^Link/ })).toHaveClass('error');

    await page.getByRole('tab', { name: /^Link/ }).click();
    await expect.poll(() => getPanels(container)).toEqual(['title', 'url']);
    expect(draft.fieldGroupSelections).toEqual({ meta: { card: 'Link' } });
  });

  test('shows the fields without tabs if they aren’t grouped, even with no draft', async () => {
    const { container } = await render(NestedFieldGroupTabs, {
      draft: undefined,
      locale: 'en',
      fields: [{ name: 'a' }, { name: 'b' }],
      groupsKey: '',
      panel,
    });

    expect(getPanels(container)).toEqual(['a,b']);
    expect(page.getByRole('tab').elements()).toHaveLength(0);
  });
});
