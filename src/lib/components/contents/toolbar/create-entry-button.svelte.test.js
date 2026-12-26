import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { nestedFilterPath } from '$lib/services/contents/collection/nested';
import { canManageEntryTemplates } from '$lib/services/contents/templates/save';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

import CreateEntryButton from './create-entry-button.svelte';

// Holds the reactive template list each test sets
const store = vi.hoisted(() => ({ templates: /** @type {any} */ (undefined) }));

vi.mock('$lib/services/contents/templates', () => ({
  /**
   * Get the templates of a collection.
   * @param {string} name Collection name.
   * @returns {any[]} Templates.
   */
  getEntryTemplates: (name) =>
    (store.templates?.list ?? []).filter(
      (/** @type {any} */ { collectionName }) => collectionName === name,
    ),
}));

vi.mock('$lib/services/contents/templates/save', () => ({
  canManageEntryTemplates: vi.fn(() => false),
  findEntryTemplateByLabel: vi.fn(),
  renameEntryTemplate: vi.fn(),
  deleteEntryTemplate: vi.fn(),
}));

describe('CreateEntryButton', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
        },
        {
          name: 'news',
          folder: 'content/news',
          default_template: 'b',
          fields: [{ name: 'title', widget: 'string' }],
        },
        {
          name: 'docs',
          folder: 'content/docs',
          nested: { depth: 3 },
          index_file: { name: '_index', label: 'Section Home', icon: 'home' },
          meta: { path: {} },
          fields: [{ name: 'title', widget: 'string' }],
        },
      ],
    });
  });

  beforeEach(() => {
    store.templates = undefined;
    vi.mocked(canManageEntryTemplates).mockReturnValue(false);
    setEntries([createMockEntry({ slug: 'a', content: { _default: { title: 'A' } } })]);
    nestedFilterPath.current = '';
    window.location.hash = '#/collections/posts';
  });

  test('opens the editor for a new entry', async () => {
    selectedCollection.current = getCollection('posts');

    await render(CreateEntryButton, { collectionName: 'posts', label: 'New' });

    const button = page.getByRole('button', { name: 'Create New Entry' });

    await expect.element(button).toHaveTextContent('edit New');
    await button.click();
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/new');
    expect(window.history.state?.index).toBe(false);
    // Without options, no popup opens to take the focus and make the editor inert
    expect(document.querySelector('dialog[open]')).toBeNull();
  });

  test('starts the entry in the folder being browsed', async () => {
    selectedCollection.current = getCollection('docs');
    nestedFilterPath.current = 'guides';

    await render(CreateEntryButton, { collectionName: 'docs' });
    await page.getByRole('button', { name: 'Create New Entry' }).click();

    await expect.poll(() => window.location.hash).toBe('#/collections/docs/new?path=guides');
  });

  test('offers to create the index file of a collection with nested entries', async () => {
    selectedCollection.current = getCollection('docs');

    await render(CreateEntryButton, { collectionName: 'docs', label: 'New' });

    // The split button’s dropdown lists the index file
    await page.getByRole('button', { name: 'More Options' }).click();
    await page.getByRole('menuitem', { name: 'Section Home' }).click();

    await expect.poll(() => window.location.hash).toBe('#/collections/docs/new');
    expect(window.history.state?.index).toBe(true);

    // A regular entry is offered too
    window.location.hash = '#/collections/docs';
    await page.getByRole('button', { name: 'More Options' }).click();
    await page.getByRole('menuitem', { name: 'Entry' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/docs/new');
    expect(window.history.state?.index).toBeFalsy();
  });

  /**
   * Set the templates of a collection.
   * @param {string} collectionName Collection name.
   */
  const setTemplates = (collectionName) => {
    const templates = $state({
      list: [
        { id: 'a', collectionName, label: 'Alpha', content: {} },
        { id: 'b', collectionName, label: 'Beta', content: {} },
      ],
    });

    store.templates = templates;
  };

  /**
   * Pick an item of the button’s menu.
   * @param {string} name Item label.
   */
  const pick = async (name) => {
    await page.getByRole('button', { name: 'More Options' }).click();
    await page.getByRole('menuitem', { name }).click();
  };

  test('offers a blank entry and each template', async () => {
    selectedCollection.current = getCollection('posts');
    setTemplates('posts');

    await render(CreateEntryButton, { collectionName: 'posts', label: 'New' });

    await pick('Beta');
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/new?_template=b');

    // Without a default template, a blank entry needs no parameter
    window.location.hash = '#/collections/posts';
    await pick('Blank Entry');
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/new');

    // The main button opens a blank entry as well
    window.location.hash = '#/collections/posts';
    await page.getByRole('button', { name: 'Create New Entry' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/new');
  });

  test('asks for a blank entry when a default template is configured', async () => {
    selectedCollection.current = getCollection('news');
    setTemplates('news');

    await render(CreateEntryButton, { collectionName: 'news', label: 'New' });
    await pick('Blank Entry');

    await expect.poll(() => window.location.hash).toBe('#/collections/news/new?_template=');
  });

  test('keeps the index file item last, after a divider', async () => {
    selectedCollection.current = getCollection('docs');
    setTemplates('docs');

    await render(CreateEntryButton, { collectionName: 'docs', label: 'New' });
    await page.getByRole('button', { name: 'More Options' }).click();

    await expect.element(page.getByRole('menuitem', { name: 'Section Home' })).toBeVisible();
    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map((item) => item.textContent?.trim()),
    ).toEqual(['Blank Entry', 'Alpha', 'Beta', 'Section Home']);
    expect(page.getByRole('separator').elements()).toHaveLength(1);
  });

  test('updates the menu when the templates are loaded', async () => {
    selectedCollection.current = getCollection('posts');

    const templates = $state({ list: /** @type {any[]} */ ([]) });

    store.templates = templates;

    await render(CreateEntryButton, { collectionName: 'posts', label: 'New' });
    await expect.element(page.getByRole('button', { name: 'Create New Entry' })).toBeVisible();
    expect(page.getByRole('button', { name: 'More Options' }).query()).toBeNull();

    templates.list = [{ id: 'a', collectionName: 'posts', label: 'Alpha', content: {} }];

    await expect.element(page.getByRole('button', { name: 'More Options' })).toBeVisible();
  });

  test('lists the templates to be managed last, after a divider', async () => {
    selectedCollection.current = getCollection('docs');
    setTemplates('docs');
    vi.mocked(canManageEntryTemplates).mockReturnValue(true);

    await render(CreateEntryButton, { collectionName: 'docs', label: 'New' });
    await page.getByRole('button', { name: 'More Options' }).click();

    await expect.element(page.getByRole('menuitem', { name: 'Manage Templates…' })).toBeVisible();
    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map((item) => item.textContent?.trim()),
    ).toEqual(['Blank Entry', 'Alpha', 'Beta', 'Section Home', 'Manage Templates…']);
    expect(page.getByRole('separator').elements()).toHaveLength(2);
  });

  test('opens the Manage Templates dialog and returns the focus', async () => {
    selectedCollection.current = getCollection('posts');
    setTemplates('posts');
    vi.mocked(canManageEntryTemplates).mockReturnValue(true);

    await render(CreateEntryButton, { collectionName: 'posts', label: 'New' });
    await pick('Manage Templates…');

    const dialog = page.getByRole('dialog', { name: 'Manage Templates' });

    await expect.element(dialog.getByRole('listitem').first()).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();

    await expect.element(page.getByRole('button', { name: 'More Options' })).toHaveFocus();
  });
});
