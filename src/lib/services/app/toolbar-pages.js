import { _ } from '@sveltia/i18n';

import { getCustomPagePath } from '$lib/services/app/custom-pages';

/**
 * @import { CustomPage } from '$lib/types/private';
 * @import { ReviewCount } from '$lib/services/workflow/review-count';
 */

/**
 * Page to switch to with the page switcher in the toolbar or the bottom navigation.
 * @typedef {object} ToolbarPage
 * @property {string} key Unique key.
 * @property {string} label Label.
 * @property {string} icon Icon name.
 * @property {string} link Path to go to.
 * @property {boolean} selected Whether the page is the current one.
 * @property {number} [badge] Number in the badge drawn on the icon, if any. The label then says
 * what it counts.
 */

/**
 * Get the pages to switch between with the page switcher: Contents, followed by Assets if there is
 * anything to show, the Editorial Workflow, Administration, the custom pages and, on a small
 * screen, Menu, which lists the Administration sections instead.
 * @param {object} args Arguments.
 * @param {string} args.selectedPageName Name of the current page.
 * @param {'contents' | 'assets' | null} args.searchMode Search mode, which makes the page
 * being searched the selected one.
 * @param {boolean} args.hasAssets Whether there is anything to show on the Assets page: an asset
 * folder, an external location or a linked file.
 * @param {string} args.assetsLink Path of the Assets page.
 * @param {boolean} args.workflowEnabled Whether the Editorial Workflow is enabled.
 * @param {string} args.workflowLabelKey Message key of the Editorial Workflow page label.
 * @param {ReviewCount} args.reviewCount Number of items waiting for review, shown on the
 * Editorial Workflow page.
 * @param {string | undefined} args.adminLink Path of the Administration page, if the user can see
 * any of it.
 * @param {CustomPage[]} args.customPages Custom pages to switch to, which don’t open in a new tab.
 * @param {string} args.selectedCustomPageId ID of the current custom page, if any.
 * @param {boolean} args.isSmallScreen Whether the screen is small.
 * @returns {ToolbarPage[]} Pages.
 */
export const getToolbarPages = ({
  selectedPageName,
  searchMode,
  hasAssets,
  assetsLink,
  workflowEnabled,
  workflowLabelKey,
  reviewCount,
  adminLink,
  customPages,
  selectedCustomPageId,
  isSmallScreen,
}) => {
  /** @type {ToolbarPage[]} */
  const pages = [
    {
      key: 'collections',
      label: _('contents'),
      icon: 'article',
      link: '/collections',
      selected: selectedPageName === 'collections' || searchMode === 'contents',
    },
  ];

  if (hasAssets) {
    pages.push({
      key: 'assets',
      label: _('assets'),
      icon: 'photo',
      link: assetsLink,
      selected: selectedPageName === 'assets' || searchMode === 'assets',
    });
  }

  if (workflowEnabled) {
    const { stage, count } = reviewCount;

    pages.push({
      key: 'workflow',
      label: count
        ? _(
            stage === 'pending_review'
              ? 'editorial_workflow_in_review_count'
              : 'editorial_workflow_ready_count',
            { values: { count } },
          )
        : _(workflowLabelKey),
      icon: 'rebase_edit',
      link: '/workflow',
      selected: selectedPageName === 'workflow',
      ...(count ? { badge: count } : {}),
    });
  }

  if (adminLink && !isSmallScreen) {
    pages.push({
      key: 'admin',
      label: _('administration'),
      icon: 'settings_applications',
      link: adminLink,
      selected: selectedPageName === 'admin',
    });
  }

  customPages.forEach((page) => {
    pages.push({
      key: `pages/${page.id}`,
      label: page.label,
      icon: page.icon,
      link: getCustomPagePath(page),
      selected: selectedCustomPageId === page.id,
    });
  });

  if (isSmallScreen) {
    pages.push({
      key: 'menu',
      label: _('menu'),
      icon: 'menu',
      link: '/menu',
      selected: selectedPageName === 'menu',
    });
  }

  return pages;
};
