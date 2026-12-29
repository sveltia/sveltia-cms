import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAdditions, getAdditionsProvider } from '$lib/services/app/additions';
import {
  getAdminLink,
  getAdminPageAnnouncement,
  getAdminSectionKey,
  getAdminSectionPath,
  getAdminSections,
  lastAdminSectionKey,
} from '$lib/services/app/admin';
import { backendName } from '$lib/services/backends';
import { cmsConfig } from '$lib/services/config';
import { hasLocalConfigFile } from '$lib/services/config/editor-availability';
import { user } from '$lib/services/user/account.svelte';
import { prefs } from '$lib/services/user/prefs.svelte';

vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((key, { values } = {}) => (values ? `${key} ${JSON.stringify(values)}` : key)),
}));
vi.mock('$lib/services/app/additions', () => ({
  getAdditions: vi.fn(),
  getAdditionsProvider: vi.fn(() => 'github'),
}));

/** Sections the Sveltia CMS Additions chunk comes with. */
const ADDITIONS_SECTIONS = [
  { key: 'users', labelKey: 'additions.users.title', icon: 'group' },
  { key: 'domains', labelKey: 'additions.users.domains_tab', icon: 'language' },
];

/**
 * Load the Sveltia CMS Additions chunk, or not.
 * @param {boolean} loaded Whether it’s loaded.
 */
const setAdditions = (loaded) => {
  vi.mocked(getAdditions).mockReturnValue(
    loaded ? /** @type {any} */ ({ adminSections: ADDITIONS_SECTIONS }) : undefined,
  );
};

vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));
vi.mock('$lib/services/user/prefs.svelte', () => ({ prefs: { devModeEnabled: false } }));
vi.mock('$lib/services/config/editor-availability', () => ({
  hasLocalConfigFile: { current: false },
}));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/backends', () => ({ backendName: { current: undefined } }));

describe('getAdminSections()', () => {
  beforeEach(() => {
    user.account = undefined;
    prefs.devModeEnabled = false;
    backendName.current = undefined;
    hasLocalConfigFile.current = false;
    setAdditions(false);
  });

  test('lists the site settings first, for those who can see any of them', () => {
    const site = { key: 'site', labelKey: 'site_settings', icon: 'tune' };
    const file = { name: 'site', file: 'site.yml', fields: [] };

    cmsConfig.current = /** @type {any} */ ({ singletons: [file] });
    expect(getAdminSections()).toEqual([]);

    cmsConfig.current = /** @type {any} */ ({ singletons: [{ ...file, admin: true }] });
    expect(getAdminSections()).toEqual([site]);

    prefs.devModeEnabled = true;
    expect(getAdminSections().map(({ key }) => key)).toEqual(['site', 'config']);

    setAdditions(true);
    user.account = /** @type {any} */ ({ role: 'admin' });
    expect(getAdminSections().map(({ key }) => key)).toEqual([
      'site',
      'users',
      'domains',
      'config',
    ]);

    // The role is read each time, as it can change while the user is signed in
    user.account = /** @type {any} */ ({ role: 'editor' });
    expect(getAdminSections().map(({ key }) => key)).toEqual(['config']);

    cmsConfig.current = undefined;
  });

  test('has nothing for most users', () => {
    expect(getAdminSections()).toEqual([]);

    // An editor of Sveltia CMS Additions
    setAdditions(true);
    user.account = /** @type {any} */ ({ role: 'editor' });
    expect(getAdminSections()).toEqual([]);
  });

  test('lists the Sveltia CMS Additions settings for an admin', () => {
    setAdditions(true);
    user.account = /** @type {any} */ ({ role: 'admin' });

    expect(getAdminSections()).toEqual(ADDITIONS_SECTIONS);

    // An admin role with another backend means nothing
    setAdditions(false);
    expect(getAdminSections()).toEqual([]);
  });

  test('leaves out the sections of another backend', () => {
    const github = { key: 'github', labelKey: 'github', icon: 'commit', backends: ['github'] };
    const connection = { key: 'connection', labelKey: 'c', icon: 'commit', backends: ['gitea'] };

    vi.mocked(getAdditions).mockReturnValue(
      /** @type {any} */ ({ adminSections: [...ADDITIONS_SECTIONS, github, connection] }),
    );
    user.account = /** @type {any} */ ({ role: 'admin' });
    expect(getAdminSections()).toEqual([...ADDITIONS_SECTIONS, github]);

    vi.mocked(getAdditionsProvider).mockReturnValue('gitea');
    expect(getAdminSections()).toEqual([...ADDITIONS_SECTIONS, connection]);
    vi.mocked(getAdditionsProvider).mockReturnValue('github');
  });

  test('leaves out a section the service isn’t ready for', () => {
    let available = false;
    const isAvailable = vi.fn(() => available);
    const audit = { key: 'audit', labelKey: 'a', icon: 'history', isAvailable };

    vi.mocked(getAdditions).mockReturnValue(
      /** @type {any} */ ({ adminSections: [...ADDITIONS_SECTIONS, audit] }),
    );
    user.account = /** @type {any} */ ({ role: 'admin' });
    expect(getAdminSections()).toEqual(ADDITIONS_SECTIONS);

    available = true;
    expect(getAdminSections()).toEqual([...ADDITIONS_SECTIONS, audit]);
  });

  test('lists the CMS configuration in developer mode', () => {
    prefs.devModeEnabled = true;
    expect(getAdminSections()).toEqual([
      { key: 'config', labelKey: 'cms_config', icon: 'data_object' },
    ]);

    setAdditions(true);
    user.account = /** @type {any} */ ({ role: 'admin' });
    expect(getAdminSections().at(-1)?.key).toBe('config');
  });

  test('lists the CMS configuration with the local backend', () => {
    hasLocalConfigFile.current = true;
    backendName.current = 'local';
    expect(getAdminSections()).toEqual([
      { key: 'config', labelKey: 'cms_config', icon: 'data_object' },
    ]);

    backendName.current = 'github';
    expect(getAdminSections()).toEqual([]);
  });

  test('leaves out a CMS configuration that isn’t a file in the local repository', () => {
    backendName.current = 'local';
    expect(getAdminSections()).toEqual([]);

    // It can still be viewed in developer mode
    prefs.devModeEnabled = true;
    expect(getAdminSections()).toHaveLength(1);
  });
});

describe('getAdminSectionKey()', () => {
  test('reads the section from the path', () => {
    expect(getAdminSectionKey('/admin')).toBe('');
    expect(getAdminSectionKey('/admin/users')).toBe('users');
    expect(getAdminSectionKey('/admin/users/u1')).toBeUndefined();
    expect(getAdminSectionKey('/admin-x')).toBeUndefined();
    expect(getAdminSectionKey('/collections')).toBeUndefined();
  });
});

describe('getAdminSectionPath()', () => {
  test('gives the path of a section', () => {
    expect(getAdminSectionPath('users')).toBe('/admin/users');
  });
});

describe('getAdminPageAnnouncement()', () => {
  const sections = [{ key: 'users', labelKey: 'additions.users.title', icon: 'group' }];

  test('names the section shown, or says it can’t be found', () => {
    expect(getAdminPageAnnouncement({ sectionKey: 'users', sections, isSmallScreen: false })).toBe(
      'viewing_x_admin_section {"section":"additions.users.title"}',
    );
    expect(getAdminPageAnnouncement({ sectionKey: 'x', sections, isSmallScreen: false })).toBe(
      'page_not_found',
    );
    expect(getAdminPageAnnouncement({ sectionKey: undefined, sections, isSmallScreen: true })).toBe(
      'page_not_found',
    );
  });

  test('announces the list of sections on a small screen only', () => {
    expect(getAdminPageAnnouncement({ sectionKey: '', sections, isSmallScreen: true })).toBe(
      'viewing_admin_section_list',
    );
    // A large screen opens the first section instead
    expect(getAdminPageAnnouncement({ sectionKey: '', sections, isSmallScreen: false })).toBe('');
  });
});

describe('getAdminLink()', () => {
  beforeEach(() => {
    user.account = /** @type {any} */ ({ role: 'admin' });
    prefs.devModeEnabled = false;
    setAdditions(true);
    lastAdminSectionKey.current = '';
  });

  test('opens the section shown last, while the user can still see it', () => {
    expect(getAdminLink()).toBe('/admin');

    lastAdminSectionKey.current = 'domains';
    expect(getAdminLink()).toBe('/admin/domains');

    // The CMS configuration, once developer mode is off
    lastAdminSectionKey.current = 'config';
    expect(getAdminLink()).toBe('/admin');
  });

  test('isn’t there for someone who can see none of the page', () => {
    user.account = /** @type {any} */ ({ role: 'editor' });
    expect(getAdminLink()).toBeUndefined();
  });
});
