import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { customComponentRegistry } from '$lib/services/api/registries';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import BacklinksPanel from './backlinks-panel.svelte';

const tagEntry = createMockEntry({
  slug: 'svelte',
  folder: 'content/tags',
  content: { _default: { name: 'Svelte' } },
});

describe('BacklinksPanel', () => {
  beforeAll(async () => {
    customComponentRegistry.set('tag-chip', {
      id: 'tag-chip',
      label: 'Tag Chip',
      fields: [{ name: 'tag', widget: 'relation', collection: 'tags' }],
      pattern: /^::tag\[(?<tag>[\w-]*)\]$/m,
      // eslint-disable-next-line jsdoc/require-jsdoc
      toBlock: ({ tag }) => `::tag[${tag}]`,
    });
    await initTestConfig({
      collections: [
        {
          name: 'tags',
          label: 'Tags',
          folder: 'content/tags',
          fields: [{ name: 'name', widget: 'string' }],
        },
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [
            { name: 'title', widget: 'string' },
            {
              name: 'tag',
              widget: 'relation',
              collection: 'tags',
              value_field: '{{slug}}',
              search_fields: ['name'],
            },
          ],
        },
        {
          name: 'settings',
          label: 'Settings',
          files: [
            {
              name: 'general',
              label: 'General Settings',
              file: 'content/general.yml',
              fields: [
                {
                  name: 'featured_tag',
                  widget: 'relation',
                  collection: 'tags',
                  value_field: '{{slug}}',
                  search_fields: ['name'],
                },
              ],
            },
          ],
        },
        {
          name: 'notes',
          label: 'Notes',
          folder: 'content/notes',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'body', widget: 'markdown' },
          ],
        },
        // Shares its label with the singletons
        {
          name: 'downloads',
          label: 'Files',
          folder: 'content/downloads',
          fields: [
            { name: 'title', widget: 'string' },
            {
              name: 'tag',
              widget: 'relation',
              collection: 'tags',
              value_field: '{{slug}}',
              search_fields: ['name'],
            },
          ],
        },
      ],
      singletons: [
        {
          name: 'home',
          label: 'Home Page',
          file: 'content/home.yml',
          fields: [
            {
              name: 'featured_tag',
              widget: 'relation',
              collection: 'tags',
              value_field: '{{slug}}',
              search_fields: ['name'],
            },
          ],
        },
      ],
    });
    setEntries([
      tagEntry,
      createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello', tag: 'svelte' } } }),
      createMockEntry({ slug: 'again', content: { _default: { title: 'Again', tag: 'svelte' } } }),
      createMockEntry({
        slug: 'chips',
        folder: 'content/notes',
        content: { _default: { title: 'Chips', body: 'Text\n\n::tag[svelte]' } },
      }),
      createMockEntry({ slug: 'world', content: { _default: { title: 'World', tag: 'react' } } }),
      createMockEntry({
        slug: 'general',
        folder: 'content',
        extension: 'yml',
        content: { _default: { featured_tag: 'svelte' } },
        entry: { subPath: 'content/general.yml' },
      }),
      createMockEntry({
        slug: 'manual',
        folder: 'content/downloads',
        content: { _default: { title: 'Manual', tag: 'svelte' } },
      }),
      createMockEntry({
        slug: 'home',
        folder: 'content',
        extension: 'yml',
        content: { _default: { featured_tag: 'svelte' } },
        entry: { subPath: 'content/home.yml' },
      }),
    ]);
  });

  test('lists the entries referencing the entry, grouped by collection', async () => {
    window.location.hash = '#/collections/tags/entries/svelte';

    await renderWithDraft(BacklinksPanel, {
      draft: createMockDraft({
        collectionName: 'tags',
        draft: { isNew: false, originalEntry: tagEntry },
      }),
    });

    const panel = page.getByRole('group', { name: 'Backlinks' });
    const group = panel.getByRole('group', { name: 'Posts' });

    await expect.element(group.getByRole('heading', { level: 4 })).toHaveTextContent('Posts');
    // The entries are sorted by summary
    expect(
      group
        .getByRole('button')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual(['Again', 'Hello']);

    await group.getByRole('button', { name: 'Hello' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/entries/hello');
  });

  test('opens a collection file by its name', async () => {
    window.location.hash = '#/collections/tags/entries/svelte';

    await renderWithDraft(BacklinksPanel, {
      draft: createMockDraft({
        collectionName: 'tags',
        draft: { isNew: false, originalEntry: tagEntry },
      }),
    });

    const group = page.getByRole('group', { name: 'Settings' });

    await group.getByRole('button', { name: 'General Settings' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/settings/entries/general');
  });

  test('lists a singleton under a localized label, apart from a collection with that label', async () => {
    window.location.hash = '#/collections/tags/entries/svelte';

    await renderWithDraft(BacklinksPanel, {
      draft: createMockDraft({
        collectionName: 'tags',
        draft: { isNew: false, originalEntry: tagEntry },
      }),
    });

    const groups = page.getByRole('group', { name: 'Files' });

    await expect.element(groups).toHaveLength(2);
    await expect.element(page.getByText('_singletons')).not.toBeInTheDocument();
    await expect.element(groups.first().getByRole('button')).toHaveTextContent('Manual');
    await groups.last().getByRole('button', { name: 'Home Page' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/_singletons/entries/home');
  });

  test('lists an entry referencing the entry only from an editor component', async () => {
    window.location.hash = '#/collections/tags/entries/svelte';

    await renderWithDraft(BacklinksPanel, {
      draft: createMockDraft({
        collectionName: 'tags',
        draft: { isNew: false, originalEntry: tagEntry },
      }),
    });

    await page.getByRole('group', { name: 'Notes' }).getByRole('button', { name: 'Chips' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/notes/entries/chips');
  });

  test('reports an entry without backlinks', async () => {
    await renderWithDraft(BacklinksPanel, {
      draft: createMockDraft({ collectionName: 'tags' }),
    });

    await expect
      .element(page.getByText('No entries are referencing this entry.'))
      .toBeInTheDocument();
  });
});
