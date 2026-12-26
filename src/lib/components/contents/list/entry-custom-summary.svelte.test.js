/* eslint-disable jsdoc/require-jsdoc, jsdoc/require-returns */

import { addMessages, locale as appLocale } from '@sveltia/i18n';
import { createElement, forwardRef, memo, useState } from 'react';
import { createRawSnippet, flushSync } from 'svelte';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { _resetReactDom, loadReactDom } from '$lib/services/api/react-dom';
import { customEntrySummaryRegistry } from '$lib/services/api/registries';
import { cmsConfigVersion } from '$lib/services/config';
import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { selectedEntries } from '$lib/services/contents/collection/entries';
import { currentView, entryListSettings } from '$lib/services/contents/collection/view/settings';
import { getBackups } from '$lib/services/contents/draft/backup/storage';
import { _resetSummaryErrors } from '$lib/services/contents/entry/custom-summary-boundary';
import { env } from '$lib/services/user/env.svelte';
import {
  createMockEntry,
  createMockImageFile,
  initTestConfig,
  setAssets,
  setEntries,
} from '$lib/test/config';
import { createMockAsset } from '$lib/test/factories';

import EntryCustomSummary from './entry-custom-summary.svelte';
import EntryList from './entry-list.svelte';

vi.mock('$lib/services/api/react-dom', async (importOriginal) => {
  const actual = /** @type {any} */ (await importOriginal());

  return { ...actual, loadReactDom: vi.fn(actual.loadReactDom) };
});

vi.mock('$lib/services/contents/draft/backup/storage', async (importOriginal) => ({
  ...(await importOriginal()),
  getBackups: vi.fn(async () => []),
}));

/**
 * Text summary given to the component.
 */
const children = createRawSnippet(() => ({
  /**
   * Render the fallback.
   * @returns {string} Markup.
   */
  render: () => '<span class="fallback">Text summary</span>',
}));

/**
 * A summary showing the props it gets.
 * @param {any} props Props.
 * @returns {import('react').ReactElement} Element.
 */
const Summary = ({ data, summary, collection, slug, locale, viewType }) =>
  createElement(
    'strong',
    { className: 'custom' },
    `${data.title}|${summary}|${collection}|${slug}|${locale}|${viewType}`,
  );

/**
 * A summary that throws for a title starting with `Bad`.
 * @param {any} props Props.
 * @returns {import('react').ReactElement} Element.
 * @throws {Error} If the title starts with `Bad`.
 */
const Fragile = ({ data }) => {
  if (data.title.startsWith('Bad')) {
    throw new Error('broken');
  }

  return createElement('strong', { className: 'custom' }, data.title);
};

/**
 * Get a mock entry.
 * @param {string} title Title.
 * @param {string} [slug] Slug.
 * @returns {any} Entry.
 */
const getEntry = (title, slug = 'ann') =>
  createMockEntry({ slug, folder: 'content/people', content: { _default: { title } } });

/**
 * Render the component for an entry.
 * @param {any} component React component.
 * @param {any} [entry] Entry.
 * @param {object} [props] Other props.
 * @returns {Promise<Awaited<ReturnType<typeof render>>>} Rendered component.
 */
const renderSummary = (component, entry = getEntry('Ann'), props = {}) =>
  render(EntryCustomSummary, {
    collection: /** @type {any} */ (getCollection('people')),
    entry,
    viewType: 'list',
    component,
    children,
    ...props,
  });

describe('EntryCustomSummary', () => {
  beforeAll(async () => {
    await initTestConfig({
      public_folder: '/uploads',
      collections: [
        {
          name: 'people',
          label: 'People',
          folder: 'content/people',
          thumbnail: false,
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'portrait', widget: 'image' },
          ],
        },
      ],
    });
    await loadReactDom();
  });

  beforeEach(() => {
    _resetSummaryErrors();
    customEntrySummaryRegistry.clear();
  });

  afterEach(() => {
    setAssets([]);
    vi.restoreAllMocks();
  });

  test('replaces the text summary, and renders again when the props change', async () => {
    const screen = await renderSummary(Summary);
    const custom = () => screen.container.querySelector('.custom');

    await expect.poll(() => custom()?.textContent).toBe('Ann|Ann|people|ann|undefined|list');
    expect(screen.container.querySelector('.fallback')).toBeNull();

    await screen.rerender({ viewType: 'grid' });
    await expect.poll(() => custom()?.textContent).toBe('Ann|Ann|people|ann|undefined|grid');

    await screen.rerender({ entry: getEntry('Bea') });
    await expect.poll(() => custom()?.textContent).toBe('Bea|Bea|people|ann|undefined|grid');

    await screen.rerender({ component: memo(() => createElement('em', null, 'Other')) });
    await expect.poll(() => screen.container.querySelector('em')?.textContent).toBe('Other');
  });

  test('renders a memoized or forwarded component again when the app locale changes', async () => {
    let renders = 0;

    /**
     * Count the renders.
     * @returns {import('react').ReactElement} Element.
     */
    const Count = () => {
      renders += 1;

      return createElement('em', null, 'x');
    };

    const Counter = memo(forwardRef(Count));
    const { container } = await renderSummary(Counter);

    await expect.poll(() => container.querySelector('em')).not.toBeNull();

    const before = renders;

    try {
      addMessages('ja', {});
      await appLocale.set('ja');
      flushSync();
      await expect.poll(() => renders).toBeGreaterThan(before);
    } finally {
      await appLocale.set('en-US');
    }
  });

  test('shows the text summary when the component throws, and logs it once', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = await renderSummary(Fragile, getEntry('Bad one'));
    const second = await renderSummary(Fragile, getEntry('Bad two', 'bob'));

    await expect.poll(() => first.container.textContent?.trim()).toBe('Bad one');
    await expect.poll(() => second.container.textContent?.trim()).toBe('Bad two');
    expect(log.mock.calls.filter(([error]) => error?.message === 'broken')).toHaveLength(1);

    // It’s tried again with a new entry
    await first.rerender({ entry: getEntry('Good') });
    await expect.poll(() => first.container.querySelector('.custom')?.textContent).toBe('Good');

    // And fails back to the text again after an update
    await first.rerender({ entry: getEntry('Bad again') });
    await expect.poll(() => first.container.textContent?.trim()).toBe('Bad again');

    await first.rerender({ component: Summary });
    await expect.poll(() => first.container.querySelector('.custom')).not.toBeNull();
  });

  test('keeps the text summary if `react-dom` can’t be loaded', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    _resetReactDom();
    vi.mocked(loadReactDom).mockRejectedValueOnce(new Error('offline'));

    try {
      const { container } = await renderSummary(Summary);

      await expect.poll(() => log.mock.calls.length).toBe(1);
      expect(container.querySelector('.fallback')).not.toBeNull();
      expect(container.querySelector('.custom')).toBeNull();
    } finally {
      await loadReactDom();
    }
  });

  test('gives assets once shown, and renders again with the blob URL', async () => {
    const file = await createMockImageFile();

    setAssets([createMockAsset({ name: 'photo.png', file })]);

    /** @type {(string | undefined)[]} */
    const urls = [];

    /**
     * A summary showing an image.
     * @param {any} props Props.
     * @returns {import('react').ReactElement} Element.
     */
    const Portrait = ({ data, getAsset }) => {
      const url = getAsset(data.portrait)?.url;

      urls.push(url);

      return createElement('img', { src: url, alt: '' });
    };

    const { container } = await renderSummary(
      Portrait,
      createMockEntry({
        slug: 'ann',
        folder: 'content/people',
        content: { _default: { title: 'Ann', portrait: '/uploads/photo.png' } },
      }),
    );

    await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/);
    expect(urls[0]).toBeUndefined();

    const count = urls.length;

    // The asset is kept, so rendering it doesn’t settle into a loop
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(urls).toHaveLength(count);
  });

  describe('in the entry list', () => {
    beforeEach(() => {
      env.isSmallScreen = false;
      env.isMediumScreen = false;
      env.isLargeScreen = true;
      entryListSettings.current = {};
      currentView.current = {};
      selectedEntries.current = [];
      window.location.hash = '#/collections/people';
      setEntries([getEntry('Ann')]);
      selectedCollection.current = /** @type {any} */ (getCollection('people'));
      flushSync();
    });

    /**
     * A summary with interactive content.
     * @returns {import('react').ReactElement} Element.
     */
    const Interactive = () => {
      const [count, setCount] = useState(0);

      return createElement(
        'div',
        null,
        createElement('a', { href: '#/elsewhere' }, 'Website'),
        createElement(
          'button',
          {
            type: 'button',
            /**
             * Count a click.
             */
            onClick: () => setCount(count + 1),
          },
          `Clicks: ${count}`,
        ),
        createElement('p', null, 'Plain text'),
      );
    };

    test('leaves interactive content to the element itself', async () => {
      customEntrySummaryRegistry.set('people', Interactive);
      await render(EntryList);

      const button = page.getByRole('button', { name: /Clicks/ });
      const row = page.getByRole('row', { name: 'Ann' });

      await button.click();
      await expect.element(button).toHaveTextContent('Clicks: 1');
      /** @type {HTMLElement} */ (button.element()).focus();
      await userEvent.keyboard('{Enter}');
      await expect.element(button).toHaveTextContent('Clicks: 2');
      await userEvent.keyboard(' ');
      await expect.element(button).toHaveTextContent('Clicks: 3');
      expect(window.location.hash).toBe('#/collections/people');
      await expect.element(row).toHaveAttribute('aria-selected', 'false');

      await page.getByRole('link', { name: 'Website' }).click();
      await expect.poll(() => window.location.hash).toBe('#/elsewhere');

      window.location.hash = '#/collections/people';
      await page.getByText('Plain text').click();
      await expect.poll(() => window.location.hash).toBe('#/collections/people/entries/ann');
    });

    test('is applied when registered late, and offers the grid view', async () => {
      const { container } = await render(EntryList);
      const title = () => container.querySelector('.title .label');

      await expect.poll(() => title()?.textContent?.trim()).toBe('Ann');
      expect(title()).not.toHaveClass('custom-summary');

      customEntrySummaryRegistry.set('people', Summary);
      await expect.poll(() => title()?.textContent).toMatch('Ann|Ann|people|ann|undefined|list');
      expect(title()).toHaveClass('custom-summary');

      currentView.current = { type: 'grid' };
      await expect.poll(() => title()?.textContent).toMatch('|grid');
      expect(container.querySelector('.grid-view')).not.toBeNull();
      expect(container.querySelector('.grid-cell.image')).toBeNull();

      // The checkbox over the corner doesn’t cover the content
      const checkbox = /** @type {Element} */ (container.querySelector('.grid-body .checkbox'));
      const label = /** @type {Element} */ (title());

      expect(label.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        checkbox.getBoundingClientRect().bottom,
      );
    });

    test('lines up the tiles of the local drafts with the others in the grid view', async () => {
      customEntrySummaryRegistry.set('people', Summary);
      vi.mocked(getBackups).mockResolvedValue(
        /** @type {any} */ ([
          {
            collectionName: 'people',
            cmsConfigVersion: cmsConfigVersion.current,
            slug: '?_draft=abc',
            timestamp: new Date(2026, 11, 2),
            currentValues: { _default: { title: 'Unsaved' } },
          },
        ]),
      );
      currentView.current = { type: 'grid' };

      const { container } = await render(EntryList);
      const labels = () => [...container.querySelectorAll('.grid-body .title .label')];

      try {
        await expect.poll(() => labels().length).toBe(2);
        await expect.poll(() => container.querySelector('.custom')).not.toBeNull();

        const [draft, entry] = labels().map((label) => {
          const row = /** @type {Element} */ (label.closest('.grid-row'));

          return label.getBoundingClientRect().top - row.getBoundingClientRect().top;
        });

        expect(draft).toBe(entry);
        // A draft keeps its text title
        expect(labels()[0]).toHaveTextContent('Unsaved');
        expect(labels()[0]).not.toHaveClass('custom-summary');
      } finally {
        vi.mocked(getBackups).mockResolvedValue([]);
      }
    });

    test('takes the height it needs', async () => {
      /**
       * A tall summary.
       * @returns {import('react').ReactElement} Element.
       */
      const Tall = () => createElement('div', { style: { height: '120px' } }, 'Tall');

      customEntrySummaryRegistry.set('people', Tall);

      const { container } = await render(EntryList);
      const title = () => container.querySelector('.title .label');
      const height = () => title()?.getBoundingClientRect().height ?? 0;

      await expect.poll(height).toBeGreaterThanOrEqual(120);
      currentView.current = { type: 'grid' };
      await expect.poll(() => container.querySelector('.grid-view')).not.toBeNull();
      await expect.poll(height).toBeGreaterThanOrEqual(120);
    });
  });
});
