import { addMessages, locale as appLocale } from '@sveltia/i18n';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { getConversationCount } from '$lib/services/additions/conversation.svelte';
import { loadAdditions } from '$lib/services/app/additions';
import { backendName } from '$lib/services/backends';
import { cmsConfig } from '$lib/services/config';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { createMockEntry, initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import Sidebar from './sidebar.svelte';

vi.mock('$lib/services/contents/entry/history', () => ({
  fetchEntryHistory: vi.fn(async () => ({ commits: [], loading: false, error: false })),
  clearEntryHistoryCache: vi.fn(),
}));

vi.mock('$lib/services/additions/conversation.svelte', async (importOriginal) => ({
  ...(await importOriginal()),
  getConversationCount: vi.fn(() => 0),
  loadConversation: vi.fn(),
}));

/**
 * Turn on Sveltia CMS Additions, which keeps the comments, and load its chunk.
 */
const enableAdditions = async () => {
  cmsConfig.current = /** @type {any} */ ({
    ...cmsConfig.current,
    backend: { name: 'github', repo: 'me/site', auth_type: 'additions' },
  });
  await loadAdditions();
};

describe('Sidebar', () => {
  /** @type {typeof cmsConfig.current} */
  let config;

  beforeAll(async () => {
    await initTestConfig({
      collections: [
        {
          name: 'tags',
          label: 'Tags',
          folder: 'content/tags',
          fields: [{ name: 'name', widget: 'string' }],
        },
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'tag', widget: 'relation', collection: 'tags', value_field: '{{slug}}' },
          ],
        },
      ],
    });
    config = cmsConfig.current;
  });

  beforeEach(() => {
    backendName.current = undefined;
    entryEditorSettings.current = { ...entryEditorSettings.current, sidebarPanel: null };
  });

  afterEach(() => {
    cmsConfig.current = config;
  });

  test('offers the panels as tabs, remembering the choice', async () => {
    backendName.current = 'github';

    await renderWithDraft(Sidebar, {
      draft: createMockDraft({
        collectionName: 'tags',
        draft: { isNew: false, originalEntry: createMockEntry({ slug: 'svelte' }) },
      }),
    });

    const tabs = page.getByRole('radiogroup', { name: 'Sidebar Panels' });

    // No panel exists yet, so there is nothing for the tabs to control
    await expect.element(tabs).not.toHaveAttribute('aria-controls');
    expect(
      tabs
        .getByRole('radio')
        .elements()
        .map((el) => el.getAttribute('aria-label')),
    ).toEqual(['Validation', 'History', 'Slug', 'Backlinks', 'AI Assistant']);
    // No panel is open by default
    expect(page.getByRole('group', { name: 'Validation' }).elements()).toHaveLength(0);

    await tabs.getByRole('radio', { name: 'History' }).click();
    await expect.element(page.getByRole('group', { name: 'History' })).toBeInTheDocument();
    await expect.element(tabs).toHaveAttribute('aria-controls', 'entry-sidebar-content');
    expect(entryEditorSettings.current?.sidebarPanel).toBe('history');

    await tabs.getByRole('radio', { name: 'Backlinks' }).click();
    await expect.element(page.getByRole('group', { name: 'Backlinks' })).toBeInTheDocument();

    // Clicking the active tab closes the panel
    await tabs.getByRole('radio', { name: 'Backlinks' }).click();
    await expect.poll(() => page.getByRole('group').elements().length).toBe(0);
    expect(entryEditorSettings.current?.sidebarPanel).toBeNull();
  });

  test('offers the AI Assistant panel unless the option turns it off', async () => {
    const { entryDraft } = await renderWithDraft(Sidebar, { draft: createMockDraft() });

    await page.getByRole('radio', { name: 'AI Assistant' }).click();
    await expect.element(page.getByRole('group', { name: 'AI Assistant' })).toBeInTheDocument();

    entryDraft.current = createMockDraft({ draft: { canUseAssistant: false } });
    await expect.element(page.getByRole('radio', { name: 'AI Assistant' })).not.toBeInTheDocument();
  });

  test('can be resized with the pointer and the keyboard', async () => {
    await page.viewport(1280, 720);
    entryEditorSettings.current = { sidebarPanel: 'validation' };
    await renderWithDraft(Sidebar, { draft: createMockDraft() });

    const handle = page.getByRole('separator', { name: 'Validation' });
    const element = /** @type {HTMLElement} */ (handle.element());
    const content = /** @type {HTMLElement} */ (document.getElementById('entry-sidebar-content'));

    expect(content.getBoundingClientRect().width).toBe(320);
    await expect.element(handle).toHaveAttribute('aria-valuenow', '320');

    /**
     * Dispatch a pointer event.
     * @param {string} type Event type.
     * @param {number} clientX Position.
     * @param {number} [button] Button.
     */
    const point = (type, clientX, button = 0) => {
      element.dispatchEvent(new PointerEvent(type, { clientX, button, bubbles: true }));
    };

    vi.spyOn(element, 'setPointerCapture').mockImplementation(() => {});

    // Not with the secondary button, nor without one
    point('pointerdown', 500, 2);
    point('pointermove', 400);
    point('pointerup', 400);
    expect(entryEditorSettings.current).not.toHaveProperty('sidebarWidth');

    // Nor without moving
    point('pointerdown', 500);
    point('pointerup', 500);
    expect(entryEditorSettings.current).not.toHaveProperty('sidebarWidth');

    point('pointerdown', 500);
    expect(element.setPointerCapture).toHaveBeenCalledTimes(2);
    point('pointermove', 540);
    await expect.element(handle).toHaveAttribute('aria-valuenow', '280');
    expect(content.getBoundingClientRect().width).toBe(280);
    // It’s only saved at the end
    expect(entryEditorSettings.current).not.toHaveProperty('sidebarWidth');
    point('pointerup', 540);
    expect(entryEditorSettings.current).toEqual({ sidebarPanel: 'validation', sidebarWidth: 280 });

    element.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(entryEditorSettings.current?.sidebarWidth).toBe(290);
    await userEvent.keyboard('{End}');
    expect(entryEditorSettings.current?.sidebarWidth).toBe(640);
    await userEvent.keyboard('{Home}{Enter}');
    expect(entryEditorSettings.current?.sidebarWidth).toBe(240);

    // It has to fit in a smaller window
    await userEvent.keyboard('{End}');
    await page.viewport(800, 720);
    await expect.element(handle).toHaveAttribute('aria-valuenow', '400');
  });

  test('is resized the other way around in a right-to-left layout', async () => {
    await page.viewport(1280, 720);
    // The strings fall back to English
    addMessages('ar', {});
    await appLocale.set('ar');
    onTestFinished(async () => {
      await appLocale.set('en-US');
    });
    entryEditorSettings.current = { sidebarPanel: 'validation' };
    await renderWithDraft(Sidebar, { draft: createMockDraft() });

    const handle = page.getByRole('separator', { name: 'Validation' });
    const element = /** @type {HTMLElement} */ (handle.element());

    vi.spyOn(element, 'setPointerCapture').mockImplementation(() => {});
    element.dispatchEvent(new PointerEvent('pointerdown', { clientX: 500, bubbles: true }));
    element.dispatchEvent(new PointerEvent('pointermove', { clientX: 540, bubbles: true }));
    await expect.element(handle).toHaveAttribute('aria-valuenow', '360');
    element.dispatchEvent(new PointerEvent('pointerup', { clientX: 540, bubbles: true }));
    expect(entryEditorSettings.current?.sidebarWidth).toBe(360);
  });

  test('opens the Slug panel for a new entry whose slug has to be typed in', async () => {
    entryEditorSettings.current = { ...entryEditorSettings.current, sidebarPanel: 'validation' };

    const draft = createMockDraft({
      collectionName: 'tags',
      draft: { slugEditor: { _default: true }, currentSlugs: { _default: '' } },
    });

    /** @type {any} */ (draft.collection).slug = { editable: true };

    await renderWithDraft(Sidebar, { draft });

    const tabs = page.getByRole('radiogroup', { name: 'Sidebar Panels' });

    await expect.element(page.getByRole('group', { name: 'Slug' })).toBeInTheDocument();
    await expect.element(tabs.getByRole('radio', { name: 'Slug' })).toBeChecked();
    // Without being remembered
    expect(entryEditorSettings.current?.sidebarPanel).toBe('validation');

    // Choosing a panel takes over
    await tabs.getByRole('radio', { name: 'Validation' }).click();
    await expect.element(page.getByRole('group', { name: 'Validation' })).toBeInTheDocument();

    // So does opening a panel elsewhere, once the Slug panel is shown again
    await tabs.getByRole('radio', { name: 'Slug' }).click();
    await expect.element(page.getByRole('group', { name: 'Slug' })).toBeInTheDocument();
    entryEditorSettings.current = { ...entryEditorSettings.current, sidebarPanel: 'validation' };
    await expect.element(page.getByRole('group', { name: 'Validation' })).toBeInTheDocument();
  });

  test('closes the Slug panel opened for a new entry with its tab', async () => {
    entryEditorSettings.current = { ...entryEditorSettings.current, sidebarPanel: null };

    const draft = createMockDraft({
      collectionName: 'tags',
      draft: { slugEditor: { _default: true }, currentSlugs: { _default: '' } },
    });

    /** @type {any} */ (draft.collection).slug = { editable: true };

    await renderWithDraft(Sidebar, { draft });

    const tabs = page.getByRole('radiogroup', { name: 'Sidebar Panels' });

    await expect.element(page.getByRole('group', { name: 'Slug' })).toBeInTheDocument();
    await tabs.getByRole('radio', { name: 'Slug' }).click();
    await expect.poll(() => page.getByRole('group', { name: 'Slug' }).elements()).toHaveLength(0);
  });

  test('opens the remembered panel', async () => {
    entryEditorSettings.current = { ...entryEditorSettings.current, sidebarPanel: 'validation' };

    await renderWithDraft(Sidebar, { draft: createMockDraft() });
    await expect.element(page.getByRole('group', { name: 'Validation' })).toBeInTheDocument();
  });

  test('opens the panel chosen elsewhere', async () => {
    await renderWithDraft(Sidebar, { draft: createMockDraft() });
    expect(page.getByRole('group').elements()).toHaveLength(0);

    // E.g. with the Show Errors button on the validation toast
    entryEditorSettings.current = { ...entryEditorSettings.current, sidebarPanel: 'validation' };
    await expect.element(page.getByRole('group', { name: 'Validation' })).toBeInTheDocument();
    await expect.element(page.getByRole('radio', { name: 'Validation' })).toBeChecked();
  });

  test('disables the panels that don’t apply', async () => {
    // A new entry in a collection nothing refers to, with a backend that has no history
    await renderWithDraft(Sidebar, { draft: createMockDraft() });

    await expect.element(page.getByRole('radio', { name: 'Validation' })).toBeEnabled();
    await expect.element(page.getByRole('radio', { name: 'History' })).toBeDisabled();
    await expect.element(page.getByRole('radio', { name: 'Backlinks' })).toBeDisabled();
  });

  test('falls back to the Validation panel when the remembered one is unknown', async () => {
    entryEditorSettings.current = { ...entryEditorSettings.current, sidebarPanel: 'unknown' };

    await renderWithDraft(Sidebar, { draft: createMockDraft() });
    await expect.element(page.getByRole('group', { name: 'Validation' })).toBeInTheDocument();
  });

  test('falls back to the Validation panel when the remembered one doesn’t apply', async () => {
    // History, for a new entry, which has none yet
    entryEditorSettings.current = { ...entryEditorSettings.current, sidebarPanel: 'history' };

    await renderWithDraft(Sidebar, { draft: createMockDraft() });
    await expect.element(page.getByRole('radio', { name: 'History' })).toBeDisabled();
    await expect.element(page.getByRole('group', { name: 'Validation' })).toBeInTheDocument();
    // Still remembered for the next entry that has a history
    expect(entryEditorSettings.current?.sidebarPanel).toBe('history');
  });

  test('shows how many comments an entry has on the Conversation tab', async () => {
    await enableAdditions();
    vi.mocked(getConversationCount).mockReturnValue(3);

    await renderWithDraft(Sidebar, {
      draft: createMockDraft({
        collectionName: 'tags',
        draft: { isNew: false, originalEntry: createMockEntry({ slug: 'svelte' }) },
      }),
    });

    const tab = page.getByRole('radio', { name: /^.Conversation. \(3\)$/ });

    await expect.element(tab).toBeEnabled();
    expect(tab.element().querySelector('.badge')?.textContent).toBe('3');
  });

  test('caps the comment count shown on the tab', async () => {
    await enableAdditions();
    vi.mocked(getConversationCount).mockReturnValue(120);

    await renderWithDraft(Sidebar, { draft: createMockDraft() });

    const tab = page.getByRole('radio', { name: /^.Conversation. \(120\)$/ });

    // A new entry can’t have comments yet
    await expect.element(tab).toBeDisabled();
    expect(tab.element().querySelector('.badge')?.textContent).toBe('99+');
  });
});
