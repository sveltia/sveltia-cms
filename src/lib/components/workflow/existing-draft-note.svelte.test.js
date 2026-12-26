import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { user } from '$lib/services/user/account.svelte';
import {
  createMockEntry,
  createMockWorkflowEntry,
  initTestConfig,
  setEntries,
} from '$lib/test/config';

import ExistingDraftNote from './existing-draft-note.svelte';

const author = { name: 'Ada Lovelace', email: 'ada@example.com', id: 1, login: 'ada' };

describe('ExistingDraftNote', () => {
  beforeAll(async () => {
    await initTestConfig();
    setEntries([createMockEntry({ slug: 'hello' })]);
  });

  test('says that the changes of someone else are published too', async () => {
    user.account = /** @type {any} */ ({ backendName: 'github', id: 2, login: 'bob' });

    await render(ExistingDraftNote, {
      entry: createMockWorkflowEntry({ slug: 'hello', pullRequest: { author } }),
    });

    await expect
      .element(page.getByText(/This will also publish the changes .*Ada Lovelace.* saved/))
      .toBeInTheDocument();
  });

  test('says nothing to the author', async () => {
    user.account = /** @type {any} */ ({ backendName: 'github', id: 1, login: 'ada' });

    await render(ExistingDraftNote, {
      entry: createMockWorkflowEntry({ slug: 'hello', pullRequest: { author } }),
    });

    expect(page.getByText(/This will also publish/).query()).toBeNull();
  });
});
