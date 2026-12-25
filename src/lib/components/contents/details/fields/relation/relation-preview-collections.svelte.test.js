import { beforeAll, describe, expect, test } from 'vitest';

import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';
import { createMockDraft } from '$lib/test/draft';
import { renderFieldPreview } from '$lib/test/field.svelte';

import RelationPreview from './relation-preview.svelte';

/**
 * @import { RelationField } from '$lib/types/public';
 */

/** @type {RelationField} */
const fieldConfig = {
  name: 'link',
  widget: 'relation',
  multiple: true,
  collections: ['posts', 'pages'],
};

const titleField = { name: 'title', widget: 'string' };

/**
 * Build a referenced entry.
 * @param {string} folder Folder.
 * @param {string} title Title.
 * @returns {any} Entry.
 */
const createEntry = (folder, title) =>
  createMockEntry({
    slug: 'about',
    folder: `content/${folder}`,
    content: { _default: { title } },
  });

describe('RelationPreview with the `collections` option', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [
        { name: 'posts', folder: 'content/posts', fields: [titleField] },
        { name: 'pages', folder: 'content/pages', fields: [titleField] },
        { name: 'docs', folder: 'content/docs', fields: [titleField, fieldConfig] },
      ],
    });
    setEntries([createEntry('posts', 'About post'), createEntry('pages', 'About page')]);
  });

  test('shows the labels of the entries of each collection', async () => {
    const { container } = await renderFieldPreview(RelationPreview, {
      fieldConfig,
      locale: 'en',
      currentValue: ['pages/about', 'posts/about', 'posts/deleted'],
      draft: createMockDraft({ fields: [fieldConfig] }),
    });

    expect(container).toHaveTextContent('About page, About post, posts/deleted');
  });
});
