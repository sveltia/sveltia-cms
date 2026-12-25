import { beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import RelationEditor from './relation-editor.svelte';

/**
 * @import { RelationField } from '$lib/types/public';
 */

/** @type {RelationField} */
const fieldConfig = {
  name: 'link',
  widget: 'relation',
  required: false,
  dropdown_threshold: 2,
  collections: ['posts', 'pages'],
};

const titleField = { name: 'title', widget: 'string', label: 'Title' };

/**
 * Build a referenced entry.
 * @param {string} folder Folder.
 * @param {string} slug Slug.
 * @param {string} title Title.
 * @returns {any} Entry.
 */
const createEntry = (folder, slug, title) =>
  createMockEntry({ slug, folder: `content/${folder}`, content: { _default: { title } } });

const postAbout = createEntry('posts', 'about', 'About');
const pageAbout = createEntry('pages', 'about', 'About');
const pageContact = createEntry('pages', 'contact', 'Contact');
// Enough entries for the drop-down to have a filter
const otherPages = ['imprint', 'privacy', 'terms'].map((slug) => createEntry('pages', slug, slug));

/**
 * Build the props of the editor.
 * @param {Partial<RelationField>} [config] Field options.
 * @param {any} [currentValue] Field value.
 * @returns {any} Props.
 */
const getProps = (config = {}, currentValue = '') => ({
  locale: '_default',
  keyPath: 'link',
  typedKeyPath: 'link',
  fieldId: 'link',
  fieldLabel: 'Link',
  fieldConfig: { ...fieldConfig, ...config },
  currentValue,
});

/**
 * Render the editor with a draft of the `docs` collection.
 * @param {any} props Props.
 * @param {Record<string, any>} [values] Values of the draft.
 * @returns {Promise<any>} Draft.
 */
const renderEditor = async (props, values = { link: '' }) => {
  const draft = createMockDraft({
    collectionName: 'docs',
    fields: [props.fieldConfig],
    values: { _default: values },
  });

  await renderWithDraft(RelationEditor, { draft, props });

  return draft;
};

describe('RelationEditor with the `collections` option', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          label_singular: 'Post',
          folder: 'content/posts',
          create: true,
          fields: [titleField],
        },
        {
          name: 'pages',
          label: 'Pages',
          label_singular: 'Page',
          folder: 'content/pages',
          create: true,
          limit: 2,
          fields: [titleField],
        },
        {
          name: 'docs',
          folder: 'content/docs',
          fields: [titleField, fieldConfig],
        },
      ],
    });
  });

  beforeEach(() => {
    setEntries([postAbout, pageAbout, pageContact, ...otherPages]);
  });

  test('groups the options by collection and keeps the search working', async () => {
    const props = $state(getProps());

    await renderEditor(props);
    await page.getByRole('combobox').click();

    const posts = page.getByRole('group', { name: 'Posts' });
    const pages = page.getByRole('group', { name: 'Pages' });

    await expect.element(posts.getByRole('option')).toHaveAccessibleName('About');
    expect(pages.getByRole('option').elements()).toHaveLength(5);

    await userEvent.type(page.getByRole('searchbox'), 'contact');

    await expect.element(page.getByRole('option', { name: 'Contact' })).toBeVisible();
    await expect.element(page.getByText('Posts', { exact: true })).not.toBeVisible();
    await expect.element(page.getByText('Pages', { exact: true })).toBeVisible();

    await page.getByRole('option', { name: 'Contact' }).click();
    expect(props.currentValue).toBe('pages/contact');
  });

  test('adds the collection to the labels of radio buttons', async () => {
    await renderEditor(getProps({ dropdown_threshold: 10 }));

    await expect.element(page.getByRole('radio', { name: 'About (Posts)' })).toBeVisible();
    await expect.element(page.getByRole('radio', { name: 'About (Pages)' })).toBeVisible();
  });

  test('offers the collections to create an entry in, disabling the full ones', async () => {
    const draft = await renderEditor(getProps({ dropdown_threshold: 10 }));

    await page.getByRole('button', { name: 'Add', exact: true }).click();

    const menu = page.getByRole('menu', { name: 'Add' });

    await expect.element(menu.getByRole('menuitem', { name: 'Page' })).toBeDisabled();
    await menu.getByRole('menuitem', { name: 'Post' }).click();

    const dialog = page.getByRole('dialog', { name: /Creating.*Post/ });

    await dialog.getByRole('textbox', { name: 'Title' }).fill('News');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => draft.currentValues._default.link).toBe('posts/news');
    expect(draft.pendingEntries[0].collectionName).toBe('posts');
  });

  test('offers a single button for the only collection entries can be created in', async () => {
    await renderEditor(getProps({ collections: ['posts'] }));

    await expect.element(page.getByRole('button', { name: /Add.*Post/ })).toBeEnabled();
  });

  test('edits the selected entry in its own collection', async () => {
    await renderEditor(getProps({}, 'pages/contact'), { link: 'pages/contact' });

    await page.getByRole('button', { name: /Edit.*Contact/ }).click();

    const dialog = page.getByRole('dialog', { name: /Editing.*Page/ });

    await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Contact');
  });

  test('tells apart the entries of different collections in the edit menu', async () => {
    await renderEditor(getProps({ multiple: true }, ['posts/about', 'pages/about']), {
      'link.0': 'posts/about',
      'link.1': 'pages/about',
    });

    await page.getByRole('button', { name: 'Edit', exact: true }).click();

    const menu = page.getByRole('menu', { name: 'Select an Entry to Edit' });

    await expect.element(menu.getByRole('menuitem', { name: 'About (Posts)' })).toBeVisible();
    await menu.getByRole('menuitem', { name: 'About (Pages)' }).click();

    await expect.element(page.getByRole('dialog', { name: /Editing.*Page/ })).toBeVisible();
  });

  test('names the collection in the edit menu when the entries share it', async () => {
    await renderEditor(getProps({ multiple: true }, ['pages/about', 'pages/contact']), {
      'link.0': 'pages/about',
      'link.1': 'pages/contact',
    });

    await expect.element(page.getByRole('button', { name: /Edit.*Page/ })).toBeVisible();
  });
});
