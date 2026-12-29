import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import {
  customPreviewStyleRegistry,
  customPreviewTemplateRegistry,
} from '$lib/services/api/registries';
import { selectFieldGroup } from '$lib/services/contents/editor/field-groups.svelte';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import EntryPreview from './entry-preview.svelte';

/**
 * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
 */

vi.mock('$lib/services/contents/editor/live-preview/draft-data', () => ({
  getPreviewData: vi.fn(() => new Promise(() => {})),
  buildEntryMessage: vi.fn(),
}));

vi.mock('$lib/services/app/dependencies', () => ({
  getUnpkgURL: vi.fn((name) => `https://unpkg.com/${name}`),
  getLeafletMarkerIconURL: vi.fn(
    async () => 'https://unpkg.com/leaflet/dist/images/marker-icon-2x.png',
  ),
  loadModule: vi.fn(() => import('immutable')),
  getChunkURLs: vi.fn(() => []),
  loadChunk: vi.fn((name) => {
    if (name === 'live-preview') {
      return import('$lib/chunks/live-preview.js');
    }

    // The test configuration is validated against the schema
    return name === 'config-schema'
      ? import('$lib/chunks/config-schema')
      : import('$lib/chunks/react-dom.js');
  }),
}));

const fields = [
  { name: 'title', label: 'Title', widget: 'string' },
  { name: 'body', label: 'Body', widget: 'text' },
];

/**
 * Render the preview.
 * @returns {Promise<{ container: HTMLElement, entryDraft: EntryDraftState }>} Container and
 * draft state.
 */
const renderPreview = async () => {
  const draft = createMockDraft({
    fields,
    values: { _default: { title: 'Hello', body: 'World' } },
  });

  return renderWithDraft(EntryPreview, { draft, props: { locale: '_default' } });
};

describe('EntryPreview', () => {
  beforeAll(async () => {
    // A custom template looks the fields up in the site configuration
    await initTestConfig({
      collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields }],
    });
  });

  afterEach(() => {
    customPreviewStyleRegistry.clear();
    customPreviewTemplateRegistry.clear();
  });

  test('renders a preview of each field', async () => {
    await renderPreview();

    const document = page.getByRole('document', { name: 'Content Preview' });

    expect(
      [...document.element().querySelectorAll('[data-key-path]')].map((el) =>
        el.getAttribute('data-key-path'),
      ),
    ).toEqual(['title', 'body']);
    await expect.element(document.getByText('Hello')).toBeInTheDocument();
    await expect.element(document.getByText('World')).toBeInTheDocument();
    // The whole preview, field labels, lists and tables included, can be selected to copy
    await expect.element(document).toHaveClass('selectable-text');
    // What the styles of the field previews and the check for a text selection look for
    await expect.element(document).toHaveClass('entry-preview');
  });

  test('shows the live preview when it’s on', async () => {
    const draft = createMockDraft({
      fields,
      values: { _default: { title: 'Hello', body: 'World' } },
      draft: { canLivePreview: true },
    });

    await renderWithDraft(EntryPreview, { draft, props: { locale: '_default' } });

    await expect.poll(() => document.querySelector('iframe[title="Content Preview"]')).toBeTruthy();
  });

  test('leaves out the fields of a hidden field group', async () => {
    const draft = createMockDraft({
      fields: [
        ...fields,
        {
          name: 'legacy_id',
          label: 'Legacy ID',
          widget: 'string',
          _fieldGroup: 'internal',
          _fieldGroupHidden: true,
        },
      ],
      values: { _default: { title: 'Hello', body: 'World', legacy_id: '42' } },
    });

    await renderWithDraft(EntryPreview, { draft, props: { locale: '_default' } });

    const document = page.getByRole('document', { name: 'Content Preview' });

    await expect.element(document.getByText('World')).toBeInTheDocument();
    expect(
      [...document.element().children].map((el) => el.getAttribute('data-lazy-key-path')),
    ).toEqual(['title', 'body']);
    expect(document.getByText('42').elements()).toHaveLength(0);
  });

  test('follows the field group selected in the editor', async () => {
    const draft = /** @type {any} */ (
      createMockDraft({
        collectionName: 'grouped',
        fields: [
          { name: 'title', label: 'Title', widget: 'string', _fieldGroup: 'content' },
          { name: 'body', label: 'Body', widget: 'text', _fieldGroup: 'meta' },
        ],
        values: { _default: { title: 'Hello', body: 'World' } },
      })
    );

    draft.collection._fieldGroups = [
      { name: 'content', label: 'Content', hidden: false, readonly: false },
      { name: 'meta', label: 'Metadata', hidden: false, readonly: false },
    ];

    await renderWithDraft(EntryPreview, { draft, props: { locale: '_default' } });

    const document = page.getByRole('document', { name: 'Content Preview' });

    /**
     * Get the key paths of the fields in the preview.
     * @returns {(string | null)[]} Key paths.
     */
    const getKeyPaths = () =>
      [...document.element().children].map((el) => el.getAttribute('data-lazy-key-path'));

    await expect.element(document.getByText('Hello')).toBeInTheDocument();
    expect(getKeyPaths()).toEqual(['title']);

    selectFieldGroup(draft, 'meta');

    await expect.element(document.getByText('World')).toBeInTheDocument();
    expect(getKeyPaths()).toEqual(['body']);
  });

  test('is a single named tab stop', async () => {
    await renderPreview();

    const document = page.getByRole('document', { name: 'Content Preview' });

    await expect.element(document.getByText('World')).toBeInTheDocument();
    // The preview can be scrolled with the keyboard, but the fields in it are skipped
    expect(document.element()).toHaveProperty('tabIndex', 0);
    expect(document.element().querySelectorAll('[tabindex]')).toHaveLength(0);
  });

  test('marks each field outside its lazily rendered preview', async () => {
    await renderPreview();

    const document = page.getByRole('document', { name: 'Content Preview' });

    await expect.element(document.getByText('World')).toBeInTheDocument();

    const wrappers = [...document.element().children];

    // For the Edit Pane to scroll to a field before it’s rendered. The wrapper isn’t padded like
    // the field, and doesn’t take the key path Scroll Sync and Click-to-Highlight look for
    expect(wrappers.map((el) => el.getAttribute('data-lazy-key-path'))).toEqual(['title', 'body']);
    expect(wrappers.map((el) => el.querySelector('section')?.dataset.keyPath)).toEqual([
      'title',
      'body',
    ]);
    expect(wrappers.every((el) => !el.hasAttribute('data-key-path'))).toBe(true);
    expect(getComputedStyle(wrappers[0]).padding).toBe('0px');
    // The field has the inline padding, so its hover background covers the width of the preview
    expect(getComputedStyle(document.element()).padding).toBe('8px 0px');
    expect(
      getComputedStyle(/** @type {Element} */ (wrappers[0].querySelector('section'))).padding,
    ).toBe('12px 16px');
  });

  test('confines the field previews to the preview box', async () => {
    await renderPreview();

    const document = page.getByRole('document', { name: 'Content Preview' });

    await expect.element(document).toBeInTheDocument();
    // A positioned element in the content written by other users can’t cover the app
    expect(getComputedStyle(document.element()).contain).toBe('paint');
  });

  test('renders the preview in a frame with the custom styles', async () => {
    customPreviewStyleRegistry.add({ url: 'https://example.com/preview.css' });

    const { container } = await renderPreview();
    const iframe = /** @type {HTMLIFrameElement} */ (container.querySelector('iframe.preview'));

    expect(iframe).not.toBeNull();
    expect(iframe.title).toBe('Content Preview');

    await expect
      .poll(() =>
        iframe.contentDocument?.querySelector('link[rel="stylesheet"]')?.getAttribute('href'),
      )
      .toBe('https://example.com/preview.css');
    await expect
      .poll(
        () => iframe.contentDocument?.body.querySelector('[data-key-path="title"]')?.textContent,
      )
      .toContain('Hello');
    // The fields are marked in the frame too, for the Edit Pane to scroll to them
    expect(
      [...(iframe.contentDocument?.querySelectorAll('[data-lazy-key-path]') ?? [])].map((el) =>
        el.getAttribute('data-lazy-key-path'),
      ),
    ).toEqual(['title', 'body']);
  });

  test('renders the preview in a frame with the styles for the entry’s collection only', async () => {
    customPreviewStyleRegistry.add({ url: 'https://example.com/posts.css', collection: 'posts' });
    customPreviewStyleRegistry.add({ url: 'https://example.com/pages.css', collection: 'pages' });

    const { container } = await renderPreview();
    const iframe = /** @type {HTMLIFrameElement} */ (container.querySelector('iframe.preview'));

    await expect
      .poll(() =>
        [...(iframe.contentDocument?.querySelectorAll('link[rel="stylesheet"]') ?? [])].map(
          (link) => link.getAttribute('href'),
        ),
      )
      .toEqual(['https://example.com/posts.css']);
  });

  test('doesn’t use a frame when the custom styles are for other collections', async () => {
    customPreviewStyleRegistry.add({ url: 'https://example.com/pages.css', collection: 'pages' });

    const { container } = await renderPreview();

    await expect
      .element(page.getByRole('document', { name: 'Content Preview' }).getByText('Hello'))
      .toBeInTheDocument();
    expect(container.querySelector('iframe')).toBeNull();
  });

  test('renders a custom preview template', async () => {
    /**
     * A Netlify/Decap CMS-compatible preview template.
     * @param {any} props Props.
     * @returns {any} React element.
     */
    const Template = ({ entry, widgetFor }) =>
      createElement(
        'article',
        null,
        createElement('h1', null, entry.getIn(['data', 'title'])),
        widgetFor('body'),
      );

    customPreviewTemplateRegistry.set('posts', Template);

    const { container } = await renderPreview();

    /**
     * Get the body of the frame, which appears once the Immutable library is loaded.
     * @returns {HTMLElement | undefined} Body.
     */
    const getBody = () =>
      /** @type {HTMLIFrameElement | null} */ (container.querySelector('iframe.preview'))
        ?.contentDocument?.body;

    await expect.poll(() => getBody()?.querySelector('h1')?.textContent).toBe('Hello');
    await expect.poll(() => getBody()?.querySelector('article')?.textContent).toContain('World');
  });

  test('leaves out the values of hidden fields in a custom preview template', async () => {
    /**
     * A preview template writing the body as is.
     * @param {any} props Props.
     * @returns {any} React element.
     */
    const Template = ({ entry }) =>
      createElement('article', null, `Body: ${entry.getIn(['data', 'body']) ?? 'none'}`);

    customPreviewTemplateRegistry.set('posts', Template);

    const draft = createMockDraft({
      fields: [fields[0], { ...fields[1], condition: { field: 'title', eq: 'Shown' } }],
      values: { _default: { title: 'Hello', body: 'World' } },
    });

    const { container } = await renderWithDraft(EntryPreview, {
      draft,
      props: { locale: '_default' },
    });

    /**
     * Get the text of the frame.
     * @returns {string | null | undefined} Text.
     */
    const getText = () =>
      /** @type {HTMLIFrameElement | null} */ (
        container.querySelector('iframe.preview')
      )?.contentDocument?.body.querySelector('article')?.textContent;

    await expect.poll(getText).toBe('Body: none');
    draft.currentValues._default.title = 'Shown';
    await expect.poll(getText).toBe('Body: World');
  });

  test('renders a custom preview template calling `widgetFor()` with an unknown field', async () => {
    /**
     * A template asking for a field that isn’t configured, which gets `null` as in Netlify/Decap
     * CMS, rather than the whole preview failing.
     * @param {any} props Props.
     * @returns {any} React element.
     */
    const Template = ({ entry, widgetFor }) =>
      createElement(
        'article',
        null,
        createElement('h1', null, entry.getIn(['data', 'title'])),
        createElement('p', null, String(widgetFor('missing'))),
        widgetFor('body'),
      );

    customPreviewTemplateRegistry.set('posts', Template);

    const { container } = await renderPreview();

    /**
     * Get the body of the frame, which appears once the Immutable library is loaded.
     * @returns {HTMLElement | undefined} Body.
     */
    const getBody = () =>
      /** @type {HTMLIFrameElement | null} */ (container.querySelector('iframe.preview'))
        ?.contentDocument?.body;

    await expect.poll(() => getBody()?.querySelector('h1')?.textContent).toBe('Hello');
    await expect.poll(() => getBody()?.querySelector('p')?.textContent).toBe('null');
    await expect.poll(() => getBody()?.querySelector('article')?.textContent).toContain('World');
  });

  test('keeps the field previews of a custom preview template mounted as the entry changes', async () => {
    /**
     * A template showing a field with `widgetFor()`.
     * @param {any} props Props.
     * @returns {any} React element.
     */
    const Template = ({ entry, widgetFor }) =>
      createElement(
        'article',
        null,
        createElement('h1', null, entry.getIn(['data', 'title'])),
        widgetFor('body'),
      );

    customPreviewTemplateRegistry.set('posts', Template);

    const { container, entryDraft } = await renderPreview();

    /**
     * Get the body of the frame, which appears once the Immutable library is loaded.
     * @returns {HTMLElement | undefined} Body.
     */
    const getBody = () =>
      /** @type {HTMLIFrameElement | null} */ (container.querySelector('iframe.preview'))
        ?.contentDocument?.body;

    /**
     * Get the preview of the Body field in the frame.
     * @returns {Element | null | undefined} Preview.
     */
    const getBodyPreview = () => getBody()?.querySelector('article [data-key-path="body"]');

    await expect.poll(() => getBodyPreview()?.textContent).toContain('World');

    const bodyPreview = getBodyPreview();

    /** @type {any} */ (entryDraft.current).currentValues._default.title = 'Hi';
    /** @type {any} */ (entryDraft.current).currentValues._default.body = 'Everyone';

    // The template renders again, but the field preview follows the draft by itself, rather than
    // being mounted again, which would make an image flash or a map reinitialize
    await expect.poll(() => getBody()?.querySelector('h1')?.textContent).toBe('Hi');
    await expect.poll(() => getBodyPreview()?.textContent).toContain('Everyone');
    expect(getBodyPreview()).toBe(bodyPreview);
  });

  test('lets a custom preview template change a value with `setValue()`', async () => {
    const postMessage = vi.spyOn(window, 'postMessage');

    /**
     * A template with a button changing the body.
     * @param {any} props Props.
     * @returns {any} React element.
     */
    const Template = ({ entry, setValue }) => {
      /**
       * Change the body.
       */
      const onClick = () => {
        setValue('body', 'Changed');
      };

      return createElement(
        'article',
        { 'data-key-path': 'body' },
        createElement('p', null, entry.getIn(['data', 'body'])),
        createElement('button', { type: 'button', onClick }, 'Change'),
      );
    };

    customPreviewTemplateRegistry.set('posts', Template);

    const draft = createMockDraft({
      fields,
      values: { _default: { title: 'Hello', body: 'World' } },
    });

    const { container } = await renderWithDraft(EntryPreview, {
      draft,
      props: { locale: '_default' },
    });

    /**
     * Get an element in the frame.
     * @param {string} selector Selector.
     * @returns {HTMLElement | null | undefined} Element.
     */
    const query = (selector) =>
      /** @type {HTMLIFrameElement | null} */ (
        container.querySelector('iframe.preview')
      )?.contentDocument?.body.querySelector(selector);

    try {
      await expect.poll(() => query('p')?.textContent).toBe('World');
      query('button')?.click();
      await expect.poll(() => query('p')?.textContent).toBe('Changed');
      expect(draft.currentValues._default.body).toBe('Changed');
      // A button doesn’t move the focus to the Edit Pane, unlike the rest of the preview
      expect(postMessage).not.toHaveBeenCalled();
      query('p')?.click();
      await expect.poll(() => postMessage.mock.calls.length).toBe(1);
    } finally {
      postMessage.mockRestore();
    }
  });

  test('renders nothing without a draft', async () => {
    const { container } = await renderWithDraft(EntryPreview, {
      draft: null,
      props: { locale: '_default' },
    });

    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(container.querySelectorAll('[data-key-path]')).toHaveLength(0);
  });
});
