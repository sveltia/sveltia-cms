// Builders for the component tests of the review UI

import { getCollection } from '$lib/services/contents/collection';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { reviewActivities } from '$lib/services/workflow/reviews/state';
import { createMockEntry } from '$lib/test/config';
import { createMockDraft } from '$lib/test/draft';

export const fields = [
  { name: 'title', label: 'Title', widget: 'string' },
  { name: 'body', label: 'Body', widget: 'markdown' },
];

export const reviewConfig = /** @type {any} */ ({
  backend: { name: 'github', repo: 'me/site' },
  publish_mode: 'editorial_workflow',
  collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields }],
});

export const content = { title: 'Hello there', body: 'A new paragraph' };

export const publishedEntry = createMockEntry({
  slug: 'hello',
  content: { _default: { title: 'Hello', body: 'An old paragraph' } },
});

export const author = { login: 'ada', name: 'Ada Lovelace', email: 'ada@example.com' };

export const reviewer = { login: 'jane', name: 'Jane Doe' };

/**
 * Put an unpublished entry on the board.
 * @param {object} [options] Options.
 * @param {string} [options.status] Stage.
 * @param {Record<string, any>} [options.pullRequest] Pull request properties to override.
 * @returns {any} Unpublished entry.
 */
export const addEntry = ({ status = 'pending_review', pullRequest = {} } = {}) => {
  const entry = {
    ...createMockEntry({ slug: 'hello', content: { _default: content } }),
    workflow: {
      collectionName: 'posts',
      status,
      pullRequest: {
        number: 7,
        branch: 'cms/posts/hello',
        headSHA: 'abc',
        status,
        author,
        files: [],
        updatedDate: new Date(),
        ...pullRequest,
      },
    },
  };

  allUnpublishedEntries.current = [/** @type {any} */ (entry)];

  return entry;
};

/**
 * Create the editor draft of the entry.
 * @param {any} entry Entry.
 * @param {Record<string, any>} [draftProps] Draft properties to override.
 * @returns {any} Draft.
 */
export const createDraft = (entry, draftProps = {}) =>
  createMockDraft({
    fields: /** @type {any} */ (fields),
    values: { _default: { ...content } },
    draft: {
      isNew: false,
      originalEntry: entry,
      collection: getCollection('posts'),
      collectionName: 'posts',
      ...draftProps,
    },
  });

/**
 * Create an item of the conversation.
 * @param {string} id ID.
 * @param {Record<string, any>} [extra] Other properties.
 * @returns {any} Item.
 */
export const createItem = (id, extra = {}) => ({
  id,
  author: reviewer,
  trusted: true,
  body: '',
  date: new Date('2026-12-20T10:00:00Z'),
  ...extra,
});

/**
 * Store what has been read about pull request 7.
 * @param {Partial<import('$lib/types/private').ReviewActivity>} [activity] Activity.
 * @param {'loading' | 'loaded' | 'error'} [status] Status.
 */
export const setActivity = (activity = {}, status = 'loaded') => {
  reviewActivities.current = {
    7: {
      status,
      activity: {
        reviews: [],
        comments: [],
        threads: [],
        requestedReviewers: [],
        ...activity,
      },
    },
  };
};
