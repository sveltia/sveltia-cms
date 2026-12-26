// @vitest-environment happy-dom

import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  createTargetEntryGetter,
  getCreateChoices,
  getEditChoices,
} from '$lib/services/contents/fields/relation/editor';
import { getRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { EntryDraft } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

/** @type {RelationField} */
const fieldConfig = { name: 'link', widget: 'relation', collections: ['posts', 'pages'] };

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const titleField = { name: 'title', widget: 'string' };

const post = createMockEntry({
  slug: 'about',
  folder: 'content/posts',
  content: { _default: { title: 'About' } },
});

const page = createMockEntry({
  slug: 'about',
  folder: 'content/pages',
  content: { _default: { title: 'About' } },
});

const [postTarget, pageTarget] = getRelationTargets(fieldConfig);

describe('Relation field editor helpers', () => {
  beforeAll(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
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
          limit: 1,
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
    setEntries([post, page]);
  });

  test('gets the entries of each target', () => {
    const getTargetEntries = createTargetEntryGetter({ draft: undefined, fieldConfig });

    expect(getTargetEntries(postTarget)).toEqual([post]);
    expect(getTargetEntries(pageTarget)).toEqual([page]);
  });

  test('gets the collections an entry can be created in, with the room left', () => {
    const draft = /** @type {EntryDraft} */ (
      /** @type {unknown} */ ({ id: 'draft', collectionName: 'docs', pendingEntries: [] })
    );

    expect(
      getCreateChoices({ fieldConfig, draft }).map(({ name, hasRoom, collection }) => ({
        name,
        hasRoom,
        collectionName: collection.name,
      })),
    ).toEqual([
      { name: 'Post', hasRoom: true, collectionName: 'posts' },
      // The quota of the collection is used up
      { name: 'Page', hasRoom: false, collectionName: 'pages' },
    ]);
  });

  test('names the collection of the entries to edit when it’s the same', () => {
    expect(getEditChoices([{ label: 'About', entry: post, target: postTarget }])).toEqual({
      items: [{ label: 'About', entry: post, collectionName: 'posts' }],
      name: 'Post',
    });
  });

  test('tells the entries of different collections apart', () => {
    expect(
      getEditChoices([
        { label: 'About', entry: post, target: postTarget },
        { label: 'About', entry: page, target: pageTarget },
      ]),
    ).toEqual({
      items: [
        { label: 'About (Posts)', entry: post, collectionName: 'posts' },
        { label: 'About (Pages)', entry: page, collectionName: 'pages' },
      ],
      name: undefined,
    });
  });

  test('has nothing to name without entries', () => {
    expect(getEditChoices([])).toEqual({
      items: [],
      name: undefined,
    });
  });
});
