import { describe, expect, test, vi } from 'vitest';

import { getToolbarPages } from '$lib/services/app/toolbar-pages';

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);

vi.mock('$lib/services/app/custom-pages', () => ({
  getCustomPagePath: vi.fn(({ id }) => `/pages/${id}`),
}));

const baseArgs = {
  selectedPageName: '',
  searchMode: null,
  hasAssets: false,
  assetsLink: '/assets/-/all',
  workflowEnabled: false,
  workflowLabelKey: 'workflow.title',
  reviewCount: { stage: undefined, count: 0 },
  adminLink: undefined,
  customPages: [],
  selectedCustomPageId: '',
  isSmallScreen: false,
};

describe('getToolbarPages()', () => {
  test('always lists Contents', () => {
    expect(getToolbarPages(baseArgs)).toEqual([
      {
        key: 'collections',
        label: 'contents',
        icon: 'article',
        link: '/collections',
        selected: false,
      },
    ]);
  });

  test('selects Contents or Assets while searching them', () => {
    const pages = getToolbarPages({ ...baseArgs, hasAssets: true, searchMode: 'assets' });

    expect(pages.map(({ key, selected }) => [key, selected])).toEqual([
      ['collections', false],
      ['assets', true],
    ]);

    expect(getToolbarPages({ ...baseArgs, searchMode: 'contents' })[0].selected).toBe(true);
  });

  test('lists Assets, the workflow, custom pages and Menu when available', () => {
    const pages = getToolbarPages({
      ...baseArgs,
      selectedPageName: 'workflow',
      hasAssets: true,
      workflowEnabled: true,
      customPages: [{ id: 'stats', label: 'Stats', icon: 'monitoring', newTab: false }],
      selectedCustomPageId: 'stats',
      isSmallScreen: true,
    });

    expect(pages).toEqual([
      expect.objectContaining({ key: 'collections', selected: false }),
      expect.objectContaining({ key: 'assets', link: '/assets/-/all', selected: false }),
      expect.objectContaining({
        key: 'workflow',
        label: 'workflow.title',
        link: '/workflow',
        selected: true,
      }),
      {
        key: 'pages/stats',
        label: 'Stats',
        icon: 'monitoring',
        link: '/pages/stats',
        selected: true,
      },
      expect.objectContaining({ key: 'menu', link: '/menu', selected: false }),
    ]);
  });

  test.each(
    /** @type {const} */ ([
      ['pending_review', 3, 'editorial_workflow_in_review_count:{"count":3}'],
      ['pending_publish', 99, 'editorial_workflow_ready_count:{"count":99}'],
      ['pending_review', 100, 'editorial_workflow_in_review_count:{"count":100}'],
    ]),
  )('adds a badge to the workflow page in %s with %i items', (stage, count, label) => {
    const [, workflow] = getToolbarPages({
      ...baseArgs,
      workflowEnabled: true,
      reviewCount: { stage, count },
    });

    expect(workflow).toMatchObject({ key: 'workflow', badge: count, label });
  });

  test('has no badge without any item to review', () => {
    const [, workflow] = getToolbarPages({ ...baseArgs, workflowEnabled: true });

    expect(workflow.label).toBe('workflow.title');
    expect(workflow).not.toHaveProperty('badge');
  });

  test('selects Menu and Assets by page name', () => {
    expect(
      getToolbarPages({ ...baseArgs, selectedPageName: 'menu', isSmallScreen: true }).at(-1)
        ?.selected,
    ).toBe(true);

    expect(
      getToolbarPages({ ...baseArgs, selectedPageName: 'assets', hasAssets: true })[1].selected,
    ).toBe(true);
  });

  test('lists Administration after the workflow, except on a small screen', () => {
    const args = {
      ...baseArgs,
      selectedPageName: 'admin',
      workflowEnabled: true,
      adminLink: '/admin/domains',
    };

    expect(getToolbarPages(args).map(({ key }) => key)).toEqual([
      'collections',
      'workflow',
      'admin',
    ]);
    expect(getToolbarPages(args)[2]).toEqual({
      key: 'admin',
      label: 'administration',
      icon: 'settings_applications',
      link: '/admin/domains',
      selected: true,
    });
    // The Menu page lists it instead
    expect(getToolbarPages({ ...args, isSmallScreen: true }).map(({ key }) => key)).not.toContain(
      'admin',
    );
  });
});
