import { afterEach, describe, expect, test } from 'vitest';

import { user } from '$lib/services/user/account.svelte';

import {
  ADMIN_SINGLETONS_PATH,
  adminSingletonOpen,
  canSeeAdminSingletons,
  getAdminSingletonFiles,
  isAdminSingleton,
  isHiddenSingleton,
  isListedInContents,
} from './admin-singletons';

const adminFile = /** @type {any} */ ({ name: 'site', file: 'site.yml', fields: [], admin: true });
const plainFile = /** @type {any} */ ({ name: 'about', file: 'about.yml', fields: [] });

/**
 * Sign in with the given role, or as a user without one.
 * @param {string} [role] Role.
 */
const signIn = (role) => {
  user.account = /** @type {any} */ ({ role });
};

describe('admin singletons', () => {
  afterEach(() => {
    user.account = undefined;
  });

  test('have a section of their own', () => {
    expect(ADMIN_SINGLETONS_PATH).toBe('/admin/site');
    expect(adminSingletonOpen.current).toBe(false);
  });

  test('can be seen by everyone without roles, and only by admins with them', () => {
    expect(canSeeAdminSingletons()).toBe(true);

    signIn();
    expect(canSeeAdminSingletons()).toBe(true);

    signIn('admin');
    expect(canSeeAdminSingletons()).toBe(true);

    ['editor', 'viewer'].forEach((role) => {
      signIn(role);
      expect(canSeeAdminSingletons()).toBe(false);
    });
  });

  test('are singletons with the option, not files of a file collection', () => {
    expect(isAdminSingleton('_singletons', adminFile)).toBe(true);
    expect(isAdminSingleton('_singletons', plainFile)).toBe(false);
    expect(isAdminSingleton('_singletons', undefined)).toBe(false);
    expect(isAdminSingleton('settings', adminFile)).toBe(false);
  });

  test('are hidden from those who can’t see them', () => {
    expect(isHiddenSingleton('_singletons', adminFile)).toBe(false);

    signIn('editor');
    expect(isHiddenSingleton('_singletons', adminFile)).toBe(true);
    expect(isHiddenSingleton('_singletons', plainFile)).toBe(false);
  });

  test('aren’t listed in the collection list', () => {
    expect(isListedInContents(adminFile)).toBe(false);
    expect(isListedInContents(plainFile)).toBe(true);
  });

  test('are picked from the `singletons` option', () => {
    expect(getAdminSingletonFiles([adminFile, plainFile, { divider: true }])).toEqual([adminFile]);
    expect(getAdminSingletonFiles(undefined)).toEqual([]);
  });
});
