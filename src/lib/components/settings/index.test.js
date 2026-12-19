import { describe, expect, test, vi } from 'vitest';

import { getAdditions } from '$lib/services/app/additions';
import { backendName } from '$lib/services/backends';
import { cmsConfig } from '$lib/services/config';

import { panels } from '.';

// Mock Svelte components - they're not needed for this test, but they must be mocked
// because Vitest 4 cannot load .svelte files in Node environment
vi.mock('$lib/components/settings/panels/accessibility-panel.svelte', () => ({
  default: {},
}));
vi.mock('$lib/components/settings/panels/ai-panel.svelte', () => ({
  default: {},
}));
vi.mock('$lib/components/settings/panels/appearance-panel.svelte', () => ({
  default: {},
}));
vi.mock('$lib/components/settings/panels/contents-panel.svelte', () => ({
  default: {},
}));
vi.mock('$lib/components/settings/panels/data-panel.svelte', () => ({
  default: {},
}));
vi.mock('$lib/components/settings/panels/developer-panel.svelte', () => ({
  default: {},
}));
vi.mock('$lib/components/settings/panels/i18n-panel.svelte', () => ({
  default: {},
}));
vi.mock('$lib/components/settings/panels/language-panel.svelte', () => ({
  default: {},
}));
vi.mock('$lib/components/settings/panels/assets-panel.svelte', () => ({
  default: {},
}));

// The Account panel comes from the Sveltia CMS Additions chunk, when it’s loaded
vi.mock('$lib/services/app/additions', () => ({ getAdditions: vi.fn() }));
vi.mock('$lib/services/backends', () => ({ backendName: { current: 'github' } }));

describe('Settings panels', () => {
  test('should export panels store', () => {
    expect(panels).toBeDefined();
  });

  test('should have appearance panel', () => {
    const panelList = panels.current;
    const appearancePanel = panelList.find((panel) => panel.key === 'appearance');

    expect(appearancePanel).toBeDefined();
    expect(appearancePanel?.icon).toBe('palette');
    expect(appearancePanel?.component).toBeDefined();
  });

  test('should have language panel', () => {
    const panelList = panels.current;
    const languagePanel = panelList.find((panel) => panel.key === 'language');

    expect(languagePanel).toBeDefined();
    expect(languagePanel?.icon).toBe('language');
    expect(languagePanel?.component).toBeDefined();
  });

  test('should have contents panel', () => {
    const panelList = panels.current;
    const contentsPanel = panelList.find((panel) => panel.key === 'contents');

    expect(contentsPanel).toBeDefined();
    expect(contentsPanel?.icon).toBe('library_books');
    expect(contentsPanel?.component).toBeDefined();
  });

  test('should have assets panel', () => {
    const panelList = panels.current;
    const assetsPanel = panelList.find((panel) => panel.key === 'assets');

    expect(assetsPanel).toBeDefined();
    expect(assetsPanel?.icon).toBe('photo_library');
    expect(assetsPanel?.component).toBeDefined();
  });

  test('should have AI panel before accessibility panel', () => {
    const panelList = panels.current;
    const index = panelList.findIndex((panel) => panel.key === 'ai');

    expect(panelList[index]?.icon).toBe('auto_awesome');
    expect(panelList[index]?.component).toBeDefined();
    expect(panelList[index + 1]?.key).toBe('accessibility');
  });

  test('should have accessibility panel', () => {
    const panelList = panels.current;
    const accessibilityPanel = panelList.find((panel) => panel.key === 'accessibility');

    expect(accessibilityPanel).toBeDefined();
    expect(accessibilityPanel?.icon).toBe('accessibility_new');
    expect(accessibilityPanel?.component).toBeDefined();
  });

  test('should have data management panel', () => {
    const panelList = panels.current;
    const dataPanel = panelList.find((panel) => panel.key === 'data');

    expect(dataPanel).toBeDefined();
    expect(dataPanel?.icon).toBe('database');
    expect(dataPanel?.component).toBeDefined();
  });

  test('should have developer panel', () => {
    const developerPanel = panels.current.find((panel) => panel.key === 'developer');

    expect(developerPanel).toBeDefined();
    expect(developerPanel?.icon).toBe('code_xml');
    expect(developerPanel?.component).toBeDefined();
  });

  test('should enable i18n panel when multiple locales configured', () => {
    cmsConfig.current = {
      backend: { name: 'github', repo: 'test/test' },
      media_folder: 'static/images',
      collections: [],
      i18n: {
        structure: 'multiple_files',
        locales: ['en', 'fr', 'de'],
        default_locale: 'en',
      },
      _siteURL: 'http://localhost',
      _baseURL: 'http://localhost',
    };

    const panelList = panels.current;
    const i18nPanel = panelList.find((panel) => panel.key === 'i18n');

    expect(i18nPanel?.icon).toBe('translate');
    expect(i18nPanel?.component).toBeDefined();
    // It’s listed right after the contents panel
    expect(panelList.at(panelList.indexOf(/** @type {any} */ (i18nPanel)) - 1)?.key).toBe(
      'contents',
    );
  });

  test('should disable i18n panel when single locale configured', () => {
    cmsConfig.current = {
      backend: { name: 'github', repo: 'test/test' },
      media_folder: 'static/images',
      collections: [],
      i18n: {
        structure: 'multiple_files',
        locales: ['en'],
        default_locale: 'en',
      },
      _siteURL: 'http://localhost',
      _baseURL: 'http://localhost',
    };

    expect(panels.current.find((panel) => panel.key === 'i18n')).toBeUndefined();
  });

  test('should disable i18n panel when no locales configured', () => {
    cmsConfig.current = {
      backend: { name: 'github', repo: 'test/test' },
      media_folder: 'static/images',
      collections: [],
      _siteURL: 'http://localhost',
      _baseURL: 'http://localhost',
    };

    expect(panels.current.find((panel) => panel.key === 'i18n')).toBeUndefined();
  });

  test('should add the account panel first with Sveltia CMS Additions', () => {
    const AccountPanel = {};

    vi.mocked(getAdditions).mockReturnValue(/** @type {any} */ ({ AccountPanel }));

    expect(panels.current[0]).toEqual({
      key: 'account',
      icon: 'account_circle',
      component: AccountPanel,
    });

    // Not with a local repository, used without signing in to the service
    backendName.current = 'local';
    expect(panels.current.find((panel) => panel.key === 'account')).toBeUndefined();
    backendName.current = 'github';

    // Nor without Sveltia CMS Additions
    vi.mocked(getAdditions).mockReturnValue(undefined);
    expect(panels.current.find((panel) => panel.key === 'account')).toBeUndefined();
  });
});
