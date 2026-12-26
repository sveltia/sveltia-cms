import { describe, expect, test } from 'vitest';

import { getExistingDraftNotice, isOtherAuthor } from '$lib/services/workflow/existing-draft';

const date = new Date('2026-12-20T10:00:00Z');
const ada = { name: 'Ada', email: 'ada@example.com', id: 1, login: 'ada' };

/**
 * Create an unpublished entry.
 * @param {Record<string, any>} [pullRequest] Pull request properties to override.
 * @returns {any} Entry.
 */
const createEntry = (pullRequest = {}) => ({
  workflow: { pullRequest: { author: ada, updatedDate: date, ...pullRequest } },
});

describe('isOtherAuthor', () => {
  test('is false when either side is missing', () => {
    expect(isOtherAuthor(undefined, { backendName: 'github', id: 2 })).toBe(false);
    expect(isOtherAuthor(ada, undefined)).toBe(false);
    expect(isOtherAuthor(ada, null)).toBe(false);
  });

  test('is false when nothing can be compared', () => {
    expect(isOtherAuthor({ name: 'Ada', email: '' }, { backendName: 'github', id: 2 })).toBe(false);
  });

  test('is false for the same account, by any identifier', () => {
    expect(isOtherAuthor(ada, { backendName: 'github', id: 1, login: 'x' })).toBe(false);
    expect(isOtherAuthor(ada, { backendName: 'github', id: 2, login: 'ADA' })).toBe(false);
    expect(isOtherAuthor(ada, { backendName: 'github', email: 'Ada@Example.com' })).toBe(false);
  });

  test('is true when every identifier differs', () => {
    expect(
      isOtherAuthor(ada, { backendName: 'github', id: 2, login: 'bob', email: 'bob@example.com' }),
    ).toBe(true);
  });

  test('compares with the commit author of a Sveltia CMS Additions user', () => {
    const commitAuthor = { mode: 'user', name: 'Ada', email: 'ada@example.com' };

    expect(
      isOtherAuthor(ada, {
        backendName: 'github',
        commitAuthor: /** @type {any} */ (commitAuthor),
      }),
    ).toBe(false);
    expect(
      isOtherAuthor(ada, {
        backendName: 'github',
        id: 2,
        commitAuthor: /** @type {any} */ ({ ...commitAuthor, email: 'bob@example.com' }),
      }),
    ).toBe(true);
  });

  test('is false when the commits are authored by the Sveltia CMS Additions app', () => {
    const commitAuthor = { mode: 'bot', name: 'Bob', email: 'bob@example.com' };

    expect(
      isOtherAuthor(ada, {
        backendName: 'github',
        id: 2,
        commitAuthor: /** @type {any} */ (commitAuthor),
      }),
    ).toBe(false);
  });
});

describe('getExistingDraftNotice', () => {
  const account = /** @type {any} */ ({ backendName: 'github', id: 2, login: 'bob' });

  test('tells who started the draft and when it was saved', () => {
    expect(
      getExistingDraftNotice({ entry: createEntry(), publishedVersionExists: true, account }),
    ).toEqual({ name: 'Ada', date });
  });

  test('tells nothing without a draft, a published version or an author’s name', () => {
    expect(
      getExistingDraftNotice({ entry: undefined, publishedVersionExists: true, account }),
    ).toBeUndefined();
    expect(
      getExistingDraftNotice({ entry: createEntry(), publishedVersionExists: false, account }),
    ).toBeUndefined();
    expect(
      getExistingDraftNotice({
        entry: createEntry({ author: undefined }),
        publishedVersionExists: true,
        account,
      }),
    ).toBeUndefined();
  });

  test('tells nothing to the author of the draft', () => {
    expect(
      getExistingDraftNotice({
        entry: createEntry(),
        publishedVersionExists: true,
        account: { ...account, id: 1 },
      }),
    ).toBeUndefined();
  });

  test('tells nothing about a pending deletion', () => {
    const entry = createEntry();

    entry.workflow.status = 'pending_deletion';

    expect(
      getExistingDraftNotice({ entry, publishedVersionExists: true, account }),
    ).toBeUndefined();
  });

  test('tells nothing about a contributor’s pull request', () => {
    expect(
      getExistingDraftNotice({
        entry: createEntry({ fork: { owner: 'ada', repo: 'site', editable: true } }),
        publishedVersionExists: true,
        account,
      }),
    ).toBeUndefined();
  });
});
