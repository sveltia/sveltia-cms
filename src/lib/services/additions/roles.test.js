import { afterEach, describe, expect, test, vi } from 'vitest';

import { canEdit } from '$lib/services/additions/roles';
import { user } from '$lib/services/user/account.svelte';

vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));

describe('canEdit', () => {
  afterEach(() => {
    user.account = undefined;
  });

  test.each([
    ['admin', true],
    ['editor', true],
    ['viewer', false],
  ])('tells whether an account with the %s role can: %s', (role, expected) => {
    user.account = /** @type {any} */ ({ role });

    expect(canEdit()).toBe(expected);
  });

  test('needs a signed-in user', () => {
    expect(canEdit()).toBe(false);
  });
});
