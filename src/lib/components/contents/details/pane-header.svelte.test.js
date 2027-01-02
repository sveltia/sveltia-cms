import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import {
  customPreviewStyleRegistry,
  customPreviewTemplateRegistry,
} from '$lib/services/api/registries';
import { backendName } from '$lib/services/backends';
import { repository } from '$lib/services/backends/git/github/repository';
import { getCollection } from '$lib/services/contents/collection';
import { setHeldValue } from '$lib/services/contents/draft/held-values';
import {
  exitPreviewFullscreen,
  fullscreenPaneId,
} from '$lib/services/contents/editor/preview-fullscreen.svelte';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { deployPollTimedOut } from '$lib/services/deployments';
import { recheckDeployments } from '$lib/services/deployments/poll';
import { env } from '$lib/services/user/env.svelte';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createRawState } from '$lib/services/utils/state.svelte';
import { openNewTab } from '$lib/services/utils/window';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { createMockEntry, initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import PaneHeader from './pane-header.svelte';

vi.mock('$lib/services/deployments/poll', () => ({
  retainDeployPolling: vi.fn(() => () => {}),
  recheckDeployments: vi.fn(),
}));
vi.mock('$lib/services/utils/window', () => ({ openNewTab: vi.fn() }));

const fields = [{ name: 'title', widget: 'string' }];

const i18n = {
  i18nEnabled: true,
  canToggleLocales: true,
  allLocales: ['en', 'fr'],
  initialLocales: ['en', 'fr'],
  defaultLocale: 'en',
  structure: /** @type {const} */ ('multiple_folders'),
};

/**
 * Render the header.
 * @param {object} [options] Options.
 * @param {any} [options.i18nConfig] I18n configuration.
 * @param {Record<string, any>} [options.draftProps] Draft properties to override.
 * @param {any} [options.thisPane] This pane’s state.
 * @param {any} [options.thatPane] The other pane’s state.
 * @returns {Promise<{ draft: any, thisPane: any }>} Draft and pane.
 */
const renderHeader = async ({
  i18nConfig = i18n,
  draftProps = {},
  thisPane = createRawState(/** @type {any} */ ({ mode: 'edit', locale: 'en' })),
  thatPane = createRawState(/** @type {any} */ ({ mode: 'preview', locale: 'en' })),
} = {}) => {
  const draft = createMockDraft({
    fields,
    i18n: i18nConfig,
    values: Object.fromEntries(
      i18nConfig.allLocales.map((/** @type {string} */ locale) => [locale, { title: 'Hello' }]),
    ),
    draft: { collection: getCollection('posts'), ...draftProps },
  });

  await renderWithDraft(PaneHeader, {
    draft,
    props: { id: 'pane-1-header', thisPane, thatPane },
  });

  return { draft, thisPane };
};

/**
 * Open the content options menu.
 * @param {string | null} [locale] Locale label, or `null` for a monolingual entry, whose content
 * has no locale to name.
 * @returns {Promise<import('vitest/browser').Locator>} Menu.
 */
const openMenu = async (locale = 'English') => {
  const name = locale ? `\u2068${locale}\u2069 Content Options` : 'Content Options';

  await page.getByRole('button', { name: `Show ${name}`, exact: true }).click();

  return page.getByRole('menu', { name, exact: true });
};

describe('PaneHeader', () => {
  beforeEach(async () => {
    await initTestConfig({
      site_url: 'https://example.com',
      i18n: {
        structure: /** @type {const} */ ('multiple_folders'),
        locales: ['en', 'fr'],
        default_locale: 'en',
        initial_locales: 'all',
      },
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          preview_path: 'posts/{{slug}}',
          i18n: true,
          // A collection with i18n enabled needs a localized field
          fields: [{ ...fields[0], i18n: true }],
        },
        { name: 'pages', label: 'Pages', folder: 'content/pages', fields },
      ],
    });
    env.isSmallScreen = false;
    env.isMediumScreen = false;
    prefs.devModeEnabled = false;
    backendName.current = undefined;
    allUnpublishedEntries.current = [];
    deployPollTimedOut.current = false;
    entryEditorSettings.current = undefined;
  });

  test('falls back to the locale code for a language without a name', async () => {
    await renderHeader({
      i18nConfig: { ...i18n, allLocales: ['en', 'l10n'], initialLocales: ['en', 'l10n'] },
      thisPane: createRawState(/** @type {any} */ ({ mode: 'edit', locale: 'l10n' })),
    });

    const menu = await openMenu('l10n');

    await expect.element(menu.getByRole('menuitem', { name: /Disable .*l10n/ })).toBeVisible();
  });

  test('offers the locale switcher and content options', async () => {
    const { draft } = await renderHeader();
    const toolbar = page.getByRole('toolbar', { name: 'Secondary' });

    await expect.element(toolbar.getByRole('radiogroup', { name: 'Switch Locale' })).toBeVisible();
    await expect
      .element(toolbar.getByRole('button', { name: 'Translate from \u2068French\u2069' }))
      .toBeEnabled();

    const menu = await openMenu();

    expect(
      menu
        .getByRole('menuitem')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual([
      'Copy from \u2068French\u2069',
      'Revert Changes',
      'Restore Default',
      'Clear All',
      'Disable \u2068English\u2069',
    ]);
    await expect.element(menu.getByRole('menuitem', { name: 'Revert Changes' })).toBeDisabled();
    // The title differs from its default value, which is empty
    // The default locale can’t be disabled
    await expect
      .element(menu.getByRole('menuitem', { name: 'Disable \u2068English\u2069' }))
      .toBeDisabled();

    await expect.element(menu.getByRole('menuitem', { name: 'Restore Default' })).toBeEnabled();
    await expect.element(menu.getByRole('menuitem', { name: 'Clear All' })).toBeEnabled();

    draft.currentValues.en.title = 'Hi';
    await expect.element(menu.getByRole('menuitem', { name: 'Revert Changes' })).toBeEnabled();
    await menu.getByRole('menuitem', { name: 'Revert Changes' }).click();

    // The changes are only reverted once confirmed
    const dialog = page.getByRole('alertdialog');

    await expect
      .element(dialog)
      .toMatchTextContent('revert all the changes made to the \u2068English\u2069 content');
    expect(draft.currentValues.en.title).toBe('Hi');
    await dialog.getByRole('button', { name: 'Revert Changes' }).click();
    await expect.poll(() => draft.currentValues.en.title).toBe('Hello');
  });

  test('can revert a change held back by the rich text editor', async () => {
    const { draft } = await renderHeader();

    setHeldValue({ draft, locale: 'en', keyPath: 'title', value: 'Hi' });

    const menu = await openMenu();

    await menu.getByRole('menuitem', { name: 'Revert Changes' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Revert Changes' }).click();
    await expect.poll(() => draft.heldValues).toEqual({ en: {} });
  });

  test('disables and reenables a locale', async () => {
    const { draft } = await renderHeader({
      thisPane: createRawState({ mode: 'edit', locale: 'fr' }),
    });

    await (
      await openMenu('French')
    )
      .getByRole('menuitem', { name: 'Disable \u2068French\u2069' })
      .click();
    expect(draft.currentLocales.fr).toBe(false);

    await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
    await (
      await openMenu('French')
    )
      .getByRole('menuitem', { name: 'Reenable \u2068French\u2069' })
      .click();
    expect(draft.currentLocales.fr).toBe(true);
  });

  test('offers to enable a locale that has never had content', async () => {
    const { draft } = await renderHeader({
      draftProps: {
        currentLocales: { en: true, fr: false },
        originalValues: { en: { title: 'Hello' } },
        currentValues: { en: { title: 'Hello' } },
      },
      thisPane: createRawState({ mode: 'edit', locale: 'fr' }),
    });

    const menu = await openMenu('French');

    // There are no changes to revert either
    await expect.element(menu.getByRole('menuitem', { name: 'Revert Changes' })).toBeDisabled();
    // The locale has no content to bring back, so it’s enabled rather than reenabled
    await menu.getByRole('menuitem', { name: 'Enable \u2068French\u2069' }).click();
    expect(draft.currentLocales.fr).toBe(true);
    // The translatable field starts empty rather than duplicated from the default locale
    expect(draft.currentValues.fr).toEqual({ title: '' });
  });

  test('has a button for the fullscreen mode of a preview pane', async () => {
    exitPreviewFullscreen();
    await renderHeader({
      thisPane: createRawState({ mode: 'preview', locale: 'en' }),
      thatPane: createRawState({ mode: 'edit', locale: 'en' }),
    });

    await page.getByRole('button', { name: 'Enter Fullscreen' }).click();
    expect(fullscreenPaneId.current).toBe('pane-1-header');
    await page.getByRole('button', { name: 'Exit Fullscreen' }).click();
    expect(fullscreenPaneId.current).toBeUndefined();
  });

  test.each([
    ['an edit pane', { mode: 'edit', locale: 'en' }, false],
    ['a disabled locale', { mode: 'preview', locale: 'de' }, false],
    ['a small screen', { mode: 'preview', locale: 'en' }, true],
  ])('has no fullscreen button for %s', async (_name, pane, small) => {
    env.isSmallScreen = small;
    await renderHeader({ thisPane: createRawState(pane) });
    await expect.element(page.getByRole('toolbar')).toBeInTheDocument();
    expect(page.getByRole('button', { name: 'Enter Fullscreen' }).elements()).toHaveLength(0);
  });

  test('links to the entry on the live site', async () => {
    await renderHeader({
      draftProps: {
        isNew: false,
        originalEntry: createMockEntry({ slug: 'hello', content: { en: {}, fr: {} } }),
      },
    });

    const menu = await openMenu();

    await expect.element(menu.getByRole('menuitem', { name: 'View on Live Site' })).toBeEnabled();
    expect(menu.element().querySelectorAll('[role="separator"]')).toHaveLength(3);
  });

  test('offers the repository link in developer mode', async () => {
    prefs.devModeEnabled = true;

    await renderHeader({
      draftProps: { isNew: false, originalEntry: createMockEntry({ slug: 'hello' }) },
    });

    const menu = await openMenu();

    // The test backend has no repository
    await expect.element(menu.getByRole('menuitem', { name: 'View in Repository' })).toBeDisabled();
  });

  test('opens the entry file in the repository', async () => {
    prefs.devModeEnabled = true;
    backendName.current = 'github';
    Object.assign(repository, {
      label: 'GitHub',
      blobBaseURL: 'https://github.com/me/site/blob/main',
    });

    try {
      await renderHeader({
        draftProps: {
          isNew: false,
          originalEntry: createMockEntry({ slug: 'hello', content: { en: { title: 'Hello' } } }),
        },
      });

      const menu = await openMenu();

      await menu.getByRole('menuitem', { name: 'View on \u2068GitHub\u2069' }).click();
      expect(openNewTab).toHaveBeenCalledWith(
        'https://github.com/me/site/blob/main/content/posts/hello.md?plain=1',
      );
    } finally {
      Object.assign(repository, { label: '', blobBaseURL: '' });
    }
  });

  test('offers to check for the preview again once the checks have given up', async () => {
    deployPollTimedOut.current = true;

    await renderHeader({
      draftProps: { isNew: false, originalEntry: createMockEntry({ slug: 'hello' }) },
    });

    const menu = await openMenu();

    await menu.getByRole('menuitem', { name: 'Check for Preview' }).click();
    expect(recheckDeployments).toHaveBeenCalled();
  });

  test('passes the pull request on to the preview link with Editorial Workflow', async () => {
    await initTestConfig({
      backend: { name: 'github', repo: 'me/site' },
      publish_mode: 'editorial_workflow',
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          preview_path: 'posts/{{slug}}',
          fields,
        },
      ],
    });
    backendName.current = 'github';

    const entry = createMockEntry({ slug: 'hello' });

    allUnpublishedEntries.current = [
      /** @type {any} */ ({
        ...entry,
        workflow: {
          status: 'draft',
          collectionName: 'posts',
          pullRequest: { number: 1, branch: 'cms/posts/hello', url: 'https://github.com/pr/1' },
        },
      }),
    ];

    await renderHeader({
      i18nConfig: { i18nEnabled: false, allLocales: ['_default'], defaultLocale: '_default' },
      draftProps: { isNew: false, originalEntry: entry },
      thisPane: createRawState(/** @type {any} */ ({ mode: 'edit', locale: '_default' })),
    });

    const menu = await openMenu(null);

    await expect.element(menu.getByRole('menuitem', { name: 'View on Live Site' })).toBeVisible();
  });

  test('keeps the pull request after the slug has been edited', async () => {
    await initTestConfig({
      backend: { name: 'github', repo: 'me/site' },
      publish_mode: 'editorial_workflow',
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          preview_path: 'posts/{{slug}}',
          fields,
        },
      ],
    });
    backendName.current = 'github';

    // The slug was edited after the pull request was opened, so the branch still carries the old
    // slug while the entry has the new one
    const entry = /** @type {any} */ ({
      ...createMockEntry({ slug: 'renamed' }),
      workflow: {
        status: 'draft',
        collectionName: 'posts',
        pullRequest: { number: 1, branch: 'cms/posts/hello', url: 'https://github.com/pr/1' },
      },
    });

    allUnpublishedEntries.current = [entry];

    await renderHeader({
      i18nConfig: { i18nEnabled: false, allLocales: ['_default'], defaultLocale: '_default' },
      draftProps: { isNew: false, originalEntry: entry },
      thisPane: createRawState(/** @type {any} */ ({ mode: 'edit', locale: '_default' })),
    });

    const menu = await openMenu(null);

    await expect.element(menu.getByRole('menuitem', { name: 'View on Live Site' })).toBeVisible();
  });

  test('shows the mode without i18n on a large screen', async () => {
    // Without the preview, there’s nothing to switch to in a single pane
    entryEditorSettings.current = { showPreview: false };

    const { container } = await renderWithDraft(PaneHeader, {
      draft: createMockDraft({
        collectionName: 'pages',
        fields,
        values: { _default: { title: 'Hello' } },
        draft: { collection: getCollection('pages') },
      }),
      props: {
        id: 'pane-1-header',
        thisPane: createRawState({ mode: 'edit', locale: '_default' }),
        thatPane: createRawState({ mode: 'preview', locale: '_default' }),
      },
    });

    expect(container.querySelector('h3')).toHaveTextContent('Edit');

    const preview = await renderWithDraft(PaneHeader, {
      draft: createMockDraft({
        collectionName: 'pages',
        fields,
        values: { _default: { title: 'Hello' } },
        draft: { collection: getCollection('pages') },
      }),
      props: {
        id: 'pane-2-header',
        thisPane: createRawState({ mode: 'preview', locale: '_default' }),
      },
    });

    expect(preview.container.querySelector('h3')).toHaveTextContent('Preview');
    expect(page.getByRole('radiogroup').elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: /Translate/ }).elements()).toHaveLength(0);

    const menu = await openMenu(null);

    expect(
      menu
        .getByRole('menuitem')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual(['Revert Changes', 'Restore Default', 'Clear All']);
    // Nothing comes before them to separate them from
    expect(menu.element().querySelectorAll('[role="separator"]')).toHaveLength(0);
  });

  test('switches a single pane between the editor and the preview without i18n', async () => {
    entryEditorSettings.current = { showPreview: true };

    const thisPane = createRawState({ mode: 'edit', locale: '_default' });

    const { container } = await renderWithDraft(PaneHeader, {
      draft: createMockDraft({
        collectionName: 'pages',
        fields,
        values: { _default: { title: 'Hello' } },
        draft: { collection: getCollection('pages') },
      }),
      props: { id: 'pane-1-header', thisPane, thatPane: createRawState(null) },
    });

    expect(container.querySelector('h3')).toBeNull();

    await page.getByRole('radio', { name: 'Preview' }).click();
    expect(thisPane.current).toEqual({ mode: 'preview', locale: '_default' });
  });

  test('offers the preview in a single pane with i18n once the preview is shown', async () => {
    entryEditorSettings.current = { showPreview: false };

    await renderHeader({ thatPane: createRawState(null) });

    await expect.element(page.getByRole('radio', { name: 'French' })).toBeVisible();
    expect(page.getByRole('radio', { name: /^Preview/ }).elements()).toHaveLength(0);

    entryEditorSettings.current = { showPreview: true };
    await expect.element(page.getByRole('radio', { name: /^Preview/ })).toBeVisible();
  });

  test('offers the preview toggle with i18n on a medium screen', async () => {
    env.isMediumScreen = true;

    // The other pane is optional
    await renderWithDraft(PaneHeader, {
      draft: createMockDraft({
        fields,
        i18n,
        values: { en: { title: 'Hello' }, fr: { title: 'Bonjour' } },
        draft: { collection: getCollection('posts') },
      }),
      props: { id: 'pane-1-header', thisPane: createRawState({ mode: 'edit', locale: 'en' }) },
    });

    // The locale switcher is compact on a medium screen
    await expect.element(page.getByRole('combobox', { name: 'Switch Locale' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Preview' })).toBeVisible();
  });

  test('has no divider without a preview link', async () => {
    // The Pages collection has no preview path
    await renderWithDraft(PaneHeader, {
      draft: createMockDraft({
        collectionName: 'pages',
        fields,
        values: { _default: { title: 'Hello' } },
        draft: {
          collection: getCollection('pages'),
          isNew: false,
          originalEntry: createMockEntry({ slug: 'hello', folder: 'content/pages' }),
        },
      }),
      props: {
        id: 'pane-1-header',
        thisPane: createRawState({ mode: 'edit', locale: '_default' }),
      },
    });

    const menu = await openMenu(null);

    expect(menu.element().querySelectorAll('[role="separator"]')).toHaveLength(0);
  });

  test('shows nothing but the switcher on a small screen without a preview', async () => {
    env.isSmallScreen = true;

    const { container } = await renderWithDraft(PaneHeader, {
      draft: createMockDraft({
        collectionName: 'pages',
        fields,
        values: { _default: { title: 'Hello' } },
        draft: { collection: getCollection('pages'), canPreview: false },
      }),
      props: {
        id: 'pane-1-header',
        thisPane: createRawState({ mode: 'edit', locale: '_default' }),
      },
    });

    await expect.element(page.getByRole('toolbar', { name: 'Secondary' })).toBeVisible();
    expect(container.querySelector('h3')).toBeNull();
    expect(page.getByRole('button', { name: 'Preview' }).elements()).toHaveLength(0);
  });

  test('offers the preview toggle on a small screen', async () => {
    env.isSmallScreen = true;

    const thisPane = createRawState({ mode: 'edit', locale: '_default' });

    await renderWithDraft(PaneHeader, {
      draft: createMockDraft({
        collectionName: 'pages',
        fields,
        values: { _default: { title: 'Hello' } },
        draft: { collection: getCollection('pages') },
      }),
      props: { id: 'pane-1-header', thisPane, thatPane: createRawState(null) },
    });

    await page.getByRole('button', { name: 'Preview' }).click();
    expect(thisPane.current).toEqual({ mode: 'preview', locale: '_default' });
    // The content options are for editing
    expect(page.getByRole('button', { name: /Content Options/ }).elements()).toHaveLength(0);
  });

  test('only offers the links for a read-only entry', async () => {
    await renderHeader({
      draftProps: {
        collection: { ...getCollection('posts'), readonly: true },
        isNew: false,
        originalEntry: createMockEntry({ slug: 'hello', content: { en: {}, fr: {} } }),
      },
    });

    expect(page.getByRole('button', { name: /Translate/ }).elements()).toHaveLength(0);

    const menu = await openMenu();

    expect(menu.getByRole('menuitem').elements()).toHaveLength(1);
    await expect.element(menu.getByRole('menuitem', { name: 'View on Live Site' })).toBeEnabled();
    expect(menu.element().querySelectorAll('[role="separator"]')).toHaveLength(0);
  });

  test('offers no content options for a read-only entry without links', async () => {
    await renderHeader({
      draftProps: { collection: { ...getCollection('pages'), readonly: true } },
    });

    await expect.element(page.getByRole('toolbar')).toBeInTheDocument();
    expect(
      page.getByRole('button', { name: 'Show \u2068English\u2069 Content Options' }).elements(),
    ).toHaveLength(0);
  });

  test('disables the options for an entry awaiting deletion', async () => {
    await renderHeader({
      draftProps: {
        isNew: false,
        originalEntry: {
          ...createMockEntry({ slug: 'hello' }),
          workflow: { status: 'pending_deletion' },
        },
      },
    });

    await expect
      .element(page.getByRole('button', { name: 'Show \u2068English\u2069 Content Options' }))
      .toBeDisabled();
  });

  describe('responsive design mode', () => {
    const toggle = page.getByRole('button', { name: 'Responsive Design Mode' });
    /**
     * Create the state of a preview pane.
     * @returns {any} Pane.
     */
    const preview = () => createRawState(/** @type {any} */ ({ mode: 'preview', locale: 'en' }));

    beforeEach(() => {
      entryEditorSettings.current = {};
    });

    afterEach(() => {
      customPreviewStyleRegistry.clear();
      customPreviewTemplateRegistry.clear();
      env.isSmallScreen = false;
    });

    test('is offered in a preview pane with a custom preview style', async () => {
      customPreviewStyleRegistry.add({ url: 'style.css' });
      await renderHeader({ thisPane: preview() });

      await expect.element(toggle).toHaveAttribute('aria-pressed', 'false');
      await toggle.click();
      expect(entryEditorSettings.current?.previewViewport).toEqual({
        enabled: true,
        width: 390,
        height: 844,
        zoom: 'fit',
      });
      await expect.element(toggle).toHaveAttribute('aria-pressed', 'true');
      await toggle.click();
      expect(entryEditorSettings.current?.previewViewport?.enabled).toBe(false);
    });

    test('starts with the first configured size', async () => {
      customPreviewTemplateRegistry.set(
        'posts',
        vi.fn(() => null),
      );
      await renderHeader({
        thisPane: preview(),
        draftProps: { previewSizes: [{ label: 'Kiosk', width: 400, height: 500 }] },
      });

      await toggle.click();
      expect(entryEditorSettings.current?.previewViewport).toMatchObject({
        width: 400,
        height: 500,
      });
    });

    test('is not offered without a custom preview', async () => {
      await renderHeader({ thisPane: preview() });
      await expect.element(toggle).not.toBeInTheDocument();
    });

    test('is not offered in an edit pane', async () => {
      customPreviewStyleRegistry.add({ url: 'style.css' });
      await renderHeader();
      await expect.element(toggle).not.toBeInTheDocument();
    });

    test('is not offered for a disabled locale', async () => {
      customPreviewStyleRegistry.add({ url: 'style.css' });
      await renderHeader({
        draftProps: { currentLocales: { en: false, fr: true } },
        thisPane: preview(),
      });
      await expect.element(toggle).not.toBeInTheDocument();
    });

    test('is not offered on a small screen', async () => {
      customPreviewStyleRegistry.add({ url: 'style.css' });
      env.isSmallScreen = true;
      await renderHeader({ thisPane: preview() });
      await expect.element(toggle).not.toBeInTheDocument();
    });
  });
});
