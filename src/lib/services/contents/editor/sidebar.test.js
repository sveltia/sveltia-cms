import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { backend } from '$lib/services/backends';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import {
  getSidebarPanelLabel,
  getSidebarPanels,
  showSidebarPanel,
  sidebarSheetPanel,
} from '$lib/services/contents/editor/sidebar';
import { hasEntrySlug } from '$lib/services/contents/editor/slug';
import { getReferencingRelationFields } from '$lib/services/contents/entry/relations';
import { env } from '$lib/services/user/env.svelte';
import { getUnpublishedEntryByDraft, isWorkflowEnabled } from '$lib/services/workflow';
import { getUnresolvedCount } from '$lib/services/workflow/reviews/timeline';
import { getWorkflowStages } from '$lib/services/workflow/stages';

vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((key, { values } = {}) => (values ? `${key} ${JSON.stringify(values)}` : key)),
}));
vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));

const { additions } = vi.hoisted(() => ({ additions: { getConversationCount: vi.fn(() => 0) } }));

vi.mock('$lib/services/app/additions', () => ({
  isAdditionsEnabled: vi.fn(() => false),
  requireAdditions: vi.fn(() => additions),
}));
vi.mock('$lib/services/contents/editor/settings', () => ({
  entryEditorSettings: { current: undefined },
}));
vi.mock('$lib/services/contents/editor/slug', () => ({ hasEntrySlug: vi.fn(() => false) }));
vi.mock('$lib/services/contents/entry/relations', () => ({
  getReferencingRelationFields: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/entry/relations/components', () => ({
  getReferencingRichTextFields: vi.fn(() => []),
}));
vi.mock('$lib/services/user/env.svelte', () => ({ env: { isSmallScreen: false } }));
vi.mock('$lib/services/workflow', () => ({
  getUnpublishedEntryByDraft: vi.fn(),
  isWorkflowEnabled: vi.fn(() => false),
}));
vi.mock('$lib/services/workflow/reviews/timeline', () => ({ getUnresolvedCount: vi.fn(() => 0) }));
vi.mock('$lib/services/workflow/stages', () => ({
  getWorkflowStages: vi.fn(() => ['draft', 'pending_review']),
}));

/** The backend store is read-only outside its module. */
const mockBackend = /** @type {{ current: any }} */ (backend);

/**
 * Get the keys of the disabled panels.
 * @param {any} draft Entry draft.
 * @returns {string[]} Keys.
 */
const getDisabledKeys = (draft) =>
  getSidebarPanels(draft)
    .filter(({ disabled }) => disabled)
    .map(({ key }) => key);

describe('getSidebarPanels()', () => {
  beforeEach(() => {
    mockBackend.current = undefined;
  });

  test('lists the panels in order', () => {
    expect(getSidebarPanels(undefined)).toEqual([
      { key: 'validation', icon: 'check_circle', disabled: false },
      { key: 'history', icon: 'history', disabled: true },
      { key: 'slug', icon: 'label', disabled: true },
      { key: 'backlinks', icon: 'article_shortcut', disabled: true },
    ]);
    expect(getReferencingRelationFields).not.toHaveBeenCalled();
  });

  test('offers the conversation with Sveltia CMS Additions, for an existing entry', () => {
    vi.mocked(isAdditionsEnabled).mockReturnValue(true);
    additions.getConversationCount.mockReturnValue(3);

    try {
      expect(getSidebarPanels(undefined)).toContainEqual({
        key: 'conversation',
        icon: 'forum',
        disabled: true,
        badge: 3,
      });
      // Listed after History
      expect(getSidebarPanels(undefined).map(({ key }) => key)).toEqual([
        'validation',
        'history',
        'conversation',
        'slug',
        'backlinks',
      ]);
      expect(
        getDisabledKeys({ collectionName: 'posts', originalEntry: { subPath: 'hello' } }),
      ).not.toContain('conversation');
    } finally {
      vi.mocked(isAdditionsEnabled).mockReturnValue(false);
    }
  });

  test('offers the review panel for a reviewed collection or an unpublished entry', () => {
    const draft = /** @type {any} */ ({ collectionName: 'posts', collection: {} });
    /**
     * Get the panel.
     * @returns {any} Panel.
     */
    const getPanel = () => getSidebarPanels(draft).find(({ key }) => key === 'review');

    expect(getPanel()).toBeUndefined();

    vi.mocked(isWorkflowEnabled).mockReturnValue(true);
    vi.mocked(getWorkflowStages).mockReturnValue(['draft']);
    expect(getPanel()).toBeUndefined();

    vi.mocked(getWorkflowStages).mockReturnValue(['draft', 'pending_review']);
    expect(getPanel()).toEqual({ key: 'review', icon: 'rate_review', disabled: true, badge: 0 });
    expect(getSidebarPanels(draft).map(({ key }) => key)[2]).toBe('review');

    vi.mocked(isWorkflowEnabled).mockReturnValue(false);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(
      /** @type {any} */ ({ workflow: { pullRequest: { number: 1 } } }),
    );
    vi.mocked(getUnresolvedCount).mockReturnValue(2);
    expect(getPanel()).toEqual({ key: 'review', icon: 'rate_review', disabled: false, badge: 2 });

    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(
      /** @type {any} */ ({ workflow: { pullRequest: {} } }),
    );
    expect(getPanel()?.disabled).toBe(true);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(undefined);
  });

  test('offers the AI Assistant unless the `editor.assistant` option turns it off', () => {
    /**
     * Get the panel keys for a draft.
     * @param {any} draft Draft.
     * @returns {string[]} Keys.
     */
    const getKeys = (draft) => getSidebarPanels(draft).map(({ key }) => key);

    expect(getKeys({ collectionName: 'posts', canUseAssistant: true })).toEqual([
      'validation',
      'history',
      'slug',
      'backlinks',
      'assistant',
    ]);
    expect(getDisabledKeys({ collectionName: 'posts', canUseAssistant: true })).not.toContain(
      'assistant',
    );
    expect(getKeys({ collectionName: 'posts', canUseAssistant: false })).not.toContain('assistant');
  });

  test('offers the slug of an entry that has one', () => {
    const draft = { collectionName: 'posts' };

    expect(getDisabledKeys(draft)).toContain('slug');
    expect(hasEntrySlug).toHaveBeenCalledWith(draft);

    vi.mocked(hasEntrySlug).mockReturnValueOnce(true);
    expect(getDisabledKeys(draft)).not.toContain('slug');
  });

  test('offers the history of a saved entry on a Git backend', () => {
    const saved = { collectionName: 'posts', isNew: false };

    expect(getDisabledKeys(saved)).toContain('history');

    mockBackend.current = { isGit: true };
    expect(getDisabledKeys(saved)).not.toContain('history');
    expect(getDisabledKeys({ ...saved, isNew: true })).toContain('history');
  });

  test('offers the backlinks of an entry that can be referenced', () => {
    const draft = { collectionName: 'settings', fileName: 'general' };

    expect(getDisabledKeys(draft)).toContain('backlinks');
    expect(getReferencingRelationFields).toHaveBeenCalledWith({
      collectionName: 'settings',
      fileName: 'general',
    });

    vi.mocked(getReferencingRelationFields).mockReturnValueOnce([/** @type {any} */ ({})]);
    expect(getDisabledKeys(draft)).not.toContain('backlinks');
  });
});

describe('showSidebarPanel()', () => {
  beforeEach(() => {
    sidebarSheetPanel.current = null;
    entryEditorSettings.current = /** @type {any} */ ({ showPreview: true });
  });

  test('opens the panel in the sidebar', () => {
    env.isSmallScreen = false;
    showSidebarPanel('validation');
    expect(entryEditorSettings.current).toEqual({ showPreview: true, sidebarPanel: 'validation' });
    expect(sidebarSheetPanel.current).toBeNull();
  });

  test('opens the panel in the sheet on a small screen, without remembering it', () => {
    env.isSmallScreen = true;
    showSidebarPanel('validation');
    expect(sidebarSheetPanel.current).toBe('validation');
    expect(entryEditorSettings.current).toEqual({ showPreview: true });
  });
});

describe('getSidebarPanelLabel()', () => {
  test('adds the count on the badge, if any, to the title', () => {
    expect(getSidebarPanelLabel({ key: 'history', icon: 'history', disabled: false })).toBe(
      'entry_sidebar.history.title',
    );
    expect(
      getSidebarPanelLabel({ key: 'conversation', icon: 'forum', disabled: false, badge: 0 }),
    ).toBe('additions.conversation.title');
    expect(
      getSidebarPanelLabel({ key: 'conversation', icon: 'forum', disabled: false, badge: 3 }),
    ).toBe('entry_sidebar.title_with_count {"title":"additions.conversation.title","count":3}');
  });
});
