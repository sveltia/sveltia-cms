import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { customComponentRegistry, customEditorSyntaxRegistry } from '$lib/services/api/registries';
import { globalAssetFolder } from '$lib/services/assets/folders';
import { cmsConfig } from '$lib/services/config';
import { trackPendingFieldUpdate } from '$lib/services/contents/editor/pending';
import { processResource } from '$lib/services/contents/fields/file/process';
import { sanitizeImageCaption } from '$lib/services/contents/fields/rich-text/components/image-caption';
import { updateStatements } from '$lib/services/contents/fields/rich-text/statements';
import { allCloudStorageServices } from '$lib/services/integrations/media-libraries/cloud';
import { createMockEntry, createMockImageFile, initTestConfig, setEntries } from '$lib/test/config';
import { createMockDraft } from '$lib/test/draft';
import { createMockCloudService, createMockExternalAsset } from '$lib/test/factories';
import { renderFieldEditor } from '$lib/test/field.svelte';
import { shortcodeSyntax } from '$lib/test/shortcode-syntax';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import RichTextEditor from './rich-text-editor.svelte';

vi.mock('$lib/services/contents/fields/file/process', { spy: true });
vi.mock('$lib/services/contents/fields/rich-text/statements', { spy: true });
vi.mock('$lib/services/contents/editor/pending', () => ({
  trackPendingFieldUpdate: vi.fn(),
  awaitPendingFieldUpdates: vi.fn(),
  afterPendingFieldUpdates: vi.fn(async (fn) => fn()),
}));

/**
 * @import { RichTextField } from '$lib/types/public';
 */

/**
 * Render the editor within a draft.
 * @param {string} currentValue Markdown.
 * @param {Partial<RichTextField>} [config] Field options.
 * @param {object} [options] Options.
 * @param {string} [options.collectionName] Collection name.
 * @param {Record<string, any>} [options.context] Field editor context to override.
 * @param {Record<string, any>} [options.props] Props to override.
 * @param {Record<string, string>} [options.otherValues] Values in other locales, keyed by locale,
 * for an entry in multiple locales.
 * @returns {Promise<{
 * props: any,
 * container: HTMLElement,
 * draft: any,
 * entryDraft: any,
 * createDraft: (value: string) => any,
 * }>} Props, container, draft, the draft state, whose `current` can be replaced to open another
 * entry, and a function creating another draft for the field.
 */
const renderEditor = async (
  currentValue,
  config = {},
  { collectionName = 'posts', context = {}, props: extra = {}, otherValues = {} } = {},
) => {
  /** @type {RichTextField} */
  const fieldConfig = { name: 'body', widget: 'richtext', ...config };

  /**
   * Create a draft holding the given value in the default locale.
   * @param {string} value Markdown.
   * @returns {any} Draft.
   */
  const createDraft = (value) =>
    createMockDraft({
      collectionName,
      fields: [fieldConfig],
      i18n: { defaultLocale: 'en', allLocales: ['en', ...Object.keys(otherValues)] },
      values: {
        en: { body: value },
        ...Object.fromEntries(Object.entries(otherValues).map(([k, v]) => [k, { body: v }])),
      },
    });

  const draft = createDraft(currentValue);

  const { props, container, entryDraft } = await renderFieldEditor(RichTextEditor, {
    fieldConfig,
    fieldLabel: 'Body',
    currentValue,
    props: extra,
    draft,
    // The editor is always rendered within a field editor
    context: {
      'field-editor': { parentComponentNames: [], valueStoreKey: 'currentValues', ...context },
    },
  });

  return { props, container, draft, entryDraft, createDraft };
};

/**
 * Load a configuration with a rich text field, so the Select Image dialog can open.
 */
const initPostsConfig = async () => {
  await initTestConfig({
    collections: [
      {
        name: 'posts',
        label: 'Posts',
        folder: 'content/posts',
        fields: [{ name: 'body', widget: 'richtext' }],
      },
    ],
  });
};

describe('RichTextEditor', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({});
  });

  test('shows the Markdown as rich text with the formatting toolbar', async () => {
    await renderEditor('# Title\n\nSome **bold** text.');

    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().querySelector('h1')?.textContent).toBe('Title');
    expect(editor.element().querySelector('strong')).toHaveTextContent('bold');
    await expect.element(page.getByRole('button', { name: 'Bold' })).toBeVisible();
  });

  test('moves the items of the `toolbar_menus` option into the menus', async () => {
    await renderEditor('Some text.', {
      toolbar_menus: [{ label: 'More', items: ['strikethrough', 'code'] }],
    });

    await expect.element(page.getByRole('button', { name: 'Bold' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Strikethrough' }))
      .not.toBeInTheDocument();

    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect
      .element(page.getByRole('menuitemcheckbox', { name: 'Strikethrough' }))
      .toBeVisible();
    await expect.element(page.getByRole('menuitemcheckbox', { name: 'Code' })).toBeVisible();
  });

  test('opens the equation dialog from a toolbar menu', async () => {
    await renderEditor('Some text.', {
      math: true,
      toolbar_menus: [{ label: 'More', items: ['math'] }],
    });

    await expect
      .element(page.getByRole('button', { name: 'Insert Equation' }))
      .not.toBeInTheDocument();

    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Insert Equation' }).click();

    await expect.element(page.getByRole('dialog', { name: 'Insert Equation' })).toBeVisible();
  });

  test('opens the Select Image dialog from a toolbar menu', async () => {
    await initPostsConfig();
    await renderEditor('Some text.', {
      toolbar_menus: [{ label: 'More', items: ['image'] }],
    });

    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Image' }).click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await expect.element(dialog).toBeVisible();
    // The menu gives the focus back to its button as it closes, which mustn’t take it away
    await expect.poll(() => dialog.element().contains(document.activeElement)).toBe(true);
  });

  test('lets each paragraph take the direction of its own text without i18n', async () => {
    // An Arabic paragraph, “Hello”, followed by an English one
    const value = 'مرحبا\n\nHello'; // cspell:disable-line
    const { container } = await renderEditor(value, {}, { props: { locale: '_default' } });
    const editor = page.getByRole('textbox');

    await expect
      .poll(() =>
        [...editor.element().querySelectorAll('p')].map((p) => getComputedStyle(p).direction),
      )
      .toEqual(['rtl', 'ltr']);

    const textarea = /** @type {HTMLTextAreaElement} */ (container.querySelector('textarea'));

    // The hidden `<textarea>` gets the value on every change, which `dir="auto"` would make slow
    expect(textarea.dir).toBe('');
  });

  test('applies the direction of the locale', async () => {
    const { container } = await renderEditor('Hello', {}, { props: { locale: 'ar' } });
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().getAttribute('dir')).toBe('rtl');

    const textarea = /** @type {HTMLTextAreaElement} */ (container.querySelector('textarea'));

    expect(textarea.dir).toBe('rtl');
  });

  test('suggests the pages of the site for a link', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          preview_path: 'blog/{{slug}}',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'body', widget: 'richtext' },
          ],
        },
      ],
    });
    setEntries([
      createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello World' } } }),
    ]);
    onTestFinished(() => {
      setEntries([]);
    });

    const { props } = await renderEditor('');

    await page.getByRole('textbox').click();
    await page.getByRole('button', { name: 'Link' }).click();

    const url = page.getByRole('combobox', { name: 'URL' });

    await expect.element(url).toHaveFocus();
    await url.fill('world');
    await page.getByRole('option', { name: /Hello World/ }).click();
    await expect.element(url).toHaveValue('/blog/hello');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect.poll(() => props.currentValue).toBe('[Hello World](/blog/hello)');
  });

  test.each([
    ['the field option', { link_format: 'file' }, undefined],
    ['the field default', {}, 'file'],
    ['the field option over the default', { link_format: 'file' }, 'url'],
  ])('suggests the files of the pages with %s', async (_name, options, defaultFormat) => {
    await initTestConfig({
      ...(defaultFormat && {
        field_defaults: {
          richtext: { link_format: /** @type {'url' | 'file'} */ (defaultFormat) },
        },
      }),
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          preview_path: 'about-us/{{slug}}',
          fields: [{ name: 'title', widget: 'string' }],
        },
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'body', widget: 'richtext' }],
        },
      ],
    });
    setEntries([
      createMockEntry({
        slug: 'team',
        folder: 'content/pages',
        content: { _default: { title: 'Our Team' } },
      }),
    ]);
    onTestFinished(() => {
      setEntries([]);
    });

    const { props, draft } = await renderEditor(
      '',
      /** @type {Partial<RichTextField>} */ (options),
    );

    // The path of the file being edited is worked out from the collection’s file configuration
    draft.collection._file = { basePath: 'content/posts', extension: 'md', format: 'frontmatter' };

    await page.getByRole('textbox').click();
    await page.getByRole('button', { name: 'Link' }).click();

    const url = page.getByRole('combobox', { name: 'URL' });

    await url.fill('team');
    await page.getByRole('option', { name: /Our Team/ }).click();
    await expect.element(url).toHaveValue('../pages/team.md');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect.poll(() => props.currentValue).toBe('[Our Team](../pages/team.md)');
  });

  test('has a plain URL field for a link without pages to suggest', async () => {
    await renderEditor('');
    await page.getByRole('textbox').click();
    await page.getByRole('button', { name: 'Link' }).click();
    await expect.element(page.getByRole('textbox', { name: 'URL' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('keeps the equations of a field with the `math` option as written', async () => {
    const { props } = await renderEditor('Let $a_1 * b_2$ be', { math: true });
    const editor = page.getByRole('textbox');

    await expect.element(editor).toMatchTextContent('$a_1 * b_2$');
    await editor.click();
    await userEvent.keyboard('{End}!');

    await expect.poll(() => props.currentValue).toBe('Let $a_1 * b_2$ be!');
  });

  test('writes and changes equations in a dialog', async () => {
    const { props } = await renderEditor('Let', { math: true });
    const editor = page.getByRole('textbox');
    const tex = page.getByRole('textbox', { name: 'TeX' });

    await editor.click();
    await userEvent.keyboard('{End} ');
    await page.getByRole('button', { name: 'Insert Equation' }).click();
    await tex.fill('x^2');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect.poll(() => props.currentValue).toBe('Let $x^2$');

    await userEvent.click(/** @type {Element} */ (editor.element().querySelector('.syntax-node')));
    await expect.element(tex).toHaveValue('x^2');
    await tex.fill('y');
    await page.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => props.currentValue).toBe('Let $y$');
  });

  test('stores the edited content as Markdown', async () => {
    const { props } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');
    await editor.fill('Hello, world!');
    await expect.poll(() => props.currentValue).toBe('Hello, world!');
  });

  test('shows an HTML value as rich text, and stores the edited content as HTML', async () => {
    const { props } = await renderEditor('<h2>Title</h2><p>Some <strong>bold</strong> text.</p>', {
      format: 'html',
    });

    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().querySelector('h2')?.textContent).toBe('Title');
    expect(editor.element().querySelector('strong')).toHaveTextContent('bold');

    // Replacing the whole content keeps the block type of the first block
    await editor.fill('Hello, world!');
    await expect.poll(() => props.currentValue).toBe('<h2>Hello, world!</h2>');
  });

  test('offers only the components with HTML syntax in the HTML format', async () => {
    customComponentRegistry.set('youtube', {
      id: 'youtube',
      label: 'YouTube',
      trigger: 'button',
      fields: [{ name: 'id', label: 'ID' }],
      pattern: /^youtube (\S+)$/,
      // eslint-disable-next-line jsdoc/require-jsdoc
      toBlock: ({ id }) => `youtube ${id}`,
    });

    try {
      await renderEditor('<p>Hello</p>', { format: 'html' });
      await expect.element(page.getByRole('button', { name: /Image/ })).toBeVisible();
      expect(page.getByRole('button', { name: /YouTube/ }).elements()).toHaveLength(0);
    } finally {
      customComponentRegistry.delete('youtube');
    }
  });

  test('reads and writes images as HTML in the HTML format', async () => {
    const { props } = await renderEditor(
      '<p>Hello <a href="/about"><img src="/a.png" alt="A &amp; B"></a></p>',
      { format: 'html' },
    );

    const editor = page.getByRole('textbox');

    // The linked image is shown as a component, not as a link
    await expect
      .poll(() => editor.element().querySelector('[data-key-path-prefix]'))
      .not.toBeNull();
    expect(editor.element().querySelector('a')).toBeNull();

    // An image from another site is inserted as HTML, keeping the existing one
    const dataTransfer = new DataTransfer();

    dataTransfer.setData('text/html', '<img src="https://example.com/photo.png" alt="Photo">');
    editor
      .element()
      .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    await expect
      .poll(() => props.currentValue)
      .toContain('<img src="https://example.com/photo.png" alt="Photo">');
    expect(props.currentValue).toContain('<a href="/about"><img src="/a.png" alt="A &amp; B"></a>');
  });

  test('keeps a pasted link as a link with a component rendering a link (#1225)', async () => {
    // The File Link example in the documentation, which has no HTML syntax
    customComponentRegistry.set('file-link', {
      id: 'file-link',
      label: 'File Link',
      fields: [
        { name: 'file', label: 'File', widget: 'file' },
        { name: 'text', label: 'Text to Display' },
      ],
      pattern: /<a href="([^"]+?)" data-file-link>([^\n]+?)<\/a>/,
      // eslint-disable-next-line jsdoc/require-jsdoc
      fromBlock: (match) => ({ file: decodeURI(match[1]), text: match[2] }),
      // eslint-disable-next-line jsdoc/require-jsdoc
      toBlock: (data) => `<a href="${data.file}" data-file-link>${data.text}</a>`,
      // eslint-disable-next-line jsdoc/require-jsdoc
      toPreview: (/** @type {Record<string, any>} */ data) =>
        `<a href="${data.file}" data-file-link>${data.text}</a>`,
    });

    try {
      const { props } = await renderEditor('Hello');
      const editor = page.getByRole('textbox');

      await expect.poll(() => editor.element().textContent).toBe('Hello');
      await userEvent.click(editor);
      await userEvent.keyboard('{End}');

      const clipboardData = new DataTransfer();

      clipboardData.setData('text/html', '<p>See <a href="https://example.com/">Example</a></p>');
      editor
        .element()
        .dispatchEvent(
          new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
        );
      await expect.poll(() => props.currentValue).toContain('[Example](https://example.com/)');
      expect(props.currentValue).not.toContain('data-file-link');
    } finally {
      customComponentRegistry.delete('file-link');
    }
  });

  /**
   * Paste HTML into an empty editor, and wait for the image in it to be saved.
   * @param {string} html HTML.
   * @param {Partial<RichTextField>} [config] Field options.
   * @returns {Promise<string>} Value.
   */
  const pasteImage = async (html, config = {}) => {
    const { props } = await renderEditor('Hello', config);
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');
    await userEvent.click(editor);
    await userEvent.keyboard('{End}');

    const clipboardData = new DataTransfer();

    clipboardData.setData('text/html', html);
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
      );
    await expect.poll(() => props.currentValue).toContain('https://example.com/a.png');

    return props.currentValue;
  };

  const IMG = '<img src="https://example.com/a.png" alt="alt">';
  // eslint-disable-next-line no-script-url
  const SCRIPT_URL = 'javascript:';

  test.each([
    ['linked image', `<p><a href="javascript:void(0)">${IMG}</a></p>`, {}],
    [
      'linked image in a figure',
      `<figure><a href="javascript:void(0)">${IMG}</a><figcaption>Cap</figcaption></figure>`,
      {},
    ],
    ['linked image as HTML', `<p><a href="javascript:void(0)">${IMG}</a></p>`, { format: 'html' }],
  ])('drops the script link of a pasted %s', async (_name, html, config) => {
    const value = await pasteImage(html, /** @type {Partial<RichTextField>} */ (config));

    expect(value).not.toContain(SCRIPT_URL);
  });

  test('sanitizes the caption of a pasted figure', async () => {
    const value = await pasteImage(
      `<figure>${IMG}<figcaption>Cap<img src="x" onerror="void 0">` +
        '<b data-é="<i>">b</b></figcaption></figure>',
    );

    expect(value).toContain('<figcaption>Cap');
    expect(value).not.toContain('onerror');
    // Markdown doesn’t take a tag with such an attribute name as one
    expect(value).not.toContain('data-é');
  });

  test('keeps a pasted image source from breaking out of the image', async () => {
    const value = await pasteImage(
      '<p><img src="https://example.com/a.png) [click](javascript:void" alt="alt"></p>',
    );

    expect(value).toContain('![alt](https://example.com/a.png%29%20%5Bclick%5D%28javascript:void)');
  });

  test.each([
    ['caption', `<figure>${IMG}<figcaption>Cap {alert(1)}</figcaption></figure>`],
    ['title', '<p><img src="https://example.com/a.png b" alt="alt" title="{alert(1)}"></p>'],
  ])('keeps a brace in a pasted %s from starting an MDX expression', async (_name, html) => {
    const value = await pasteImage(html, { format: 'mdx' });

    expect(value).toContain('alert(1)');
    // Every brace is escaped or written as a character reference
    expect(value).not.toMatch(/(?<![\\#\d])[{}]/);
  });

  test('keeps the braces of a pasted caption in HTML', async () => {
    const value = await pasteImage(
      `<figure>${IMG}<figcaption>{{ x }} [a](b)</figcaption></figure>`,
      { format: 'html' },
    );

    expect(value).toContain('<figcaption>{{ x }} [a](b)</figcaption>');
  });

  test('keeps the caption of an existing figure in HTML as it is', async () => {
    const figure =
      '<figure><img src="/a.png" alt=""><figcaption>{{ x }} [a](b)</figcaption></figure>';

    const { props } = await renderEditor(`<p>Hello</p>\n${figure}`, { format: 'html' });
    const editor = page.getByRole('textbox').first();

    await expect.poll(() => editor.element().textContent).toContain('Hello');
    await userEvent.click(/** @type {Element} */ (editor.element().querySelector('p')));
    await userEvent.keyboard('{End}!');
    await expect.poll(() => props.currentValue).toContain('Hello!');
    expect(props.currentValue).toContain('<figcaption>{{ x }} [a](b)</figcaption>');
  });

  test('follows an external change to the value', async () => {
    const { props } = await renderEditor('Hello');

    props.currentValue = 'Changed';

    await expect.poll(() => page.getByRole('textbox').element().textContent).toBe('Changed');
  });

  test('limits the toolbar to the configured buttons and modes', async () => {
    const { container } = await renderEditor('Hi', {
      buttons: ['bold'],
      modes: ['raw'],
      minimal: true,
    });

    await expect.element(page.getByRole('button', { name: 'Bold' })).toBeVisible();
    // Sveltia UI makes the editor compact
    expect(container.querySelector('.sui.text-editor')).toHaveClass('minimal');
    expect(page.getByRole('button', { name: 'Italic' }).elements()).toHaveLength(0);
  });

  test('keeps a single-line field on one line, with the inline buttons only', async () => {
    const { props, container } = await renderEditor('One', {
      multiline: false,
      buttons: ['bold', 'heading-one', 'quote'],
    });

    const editor = page.getByRole('textbox');

    await expect.element(editor).toHaveTextContent('One');
    expect(container.querySelector('.sui.text-editor')).toHaveClass('single-line');
    await expect.element(editor).toHaveAttribute('aria-multiline', 'false');
    await expect.element(page.getByRole('button', { name: 'Bold' })).toBeVisible();
    expect(page.getByRole('button', { name: 'Show Text Style Options' }).elements()).toHaveLength(
      0,
    );

    await userEvent.click(editor);
    await userEvent.keyboard('{End}{Enter} two');
    await expect.poll(() => props.currentValue).toBe('One two');
  });

  test('takes the compact and single-line options from the field defaults', async () => {
    cmsConfig.current = /** @type {any} */ ({
      field_defaults: { richtext: { minimal: true, multiline: false } },
    });

    const { container } = await renderEditor('One');

    await expect.element(page.getByRole('textbox')).toHaveTextContent('One');

    const wrapper = container.querySelector('.sui.text-editor');

    expect(wrapper).toHaveClass('minimal');
    expect(wrapper).toHaveClass('single-line');
  });

  test('tracks a pending update while typing', async () => {
    const { props } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');
    await editor.click();
    await userEvent.keyboard('{End}!');

    // A save waits for the update, which is settled once the Markdown is written back
    await vi.waitFor(() => expect(trackPendingFieldUpdate).toHaveBeenCalledOnce());
    await expect(vi.mocked(trackPendingFieldUpdate).mock.calls[0][0]).resolves.toBeUndefined();
    expect(props.currentValue).toBe('Hello!');
  });

  test('tracks a pending update for a change made with the toolbar', async () => {
    const { props } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    // An attribute change on the editor’s root element doesn’t change the content
    props.invalid = true;
    await expect.poll(() => editor.element().getAttribute('aria-invalid')).toBe('true');

    // Select the text, and let the editor pick up the selection, then make it bold with the toolbar
    const range = document.createRange();

    range.selectNodeContents(editor.element());
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    expect(trackPendingFieldUpdate).not.toHaveBeenCalled();
    await page.getByRole('button', { name: 'Bold' }).click();

    await vi.waitFor(() => expect(trackPendingFieldUpdate).toHaveBeenCalledOnce());
    await expect(vi.mocked(trackPendingFieldUpdate).mock.calls[0][0]).resolves.toBeUndefined();
    expect(props.currentValue).toBe('**Hello**');
  });

  test('neither tracks an update nor writes back a value in another style when it’s loaded', async () => {
    const { props } = await renderEditor('Some *italic* text.');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Some italic text.');
    // Give the editor time to convert the content, which it would write as `_italic_`
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(trackPendingFieldUpdate).not.toHaveBeenCalled();
    expect(props.currentValue).toBe('Some *italic* text.');

    // A change made by the user is written, in the editor’s style
    await editor.click();
    await userEvent.keyboard('{End}!');
    await expect.poll(() => props.currentValue).toBe('Some _italic_ text.!');
  });

  test('writes a change typed in the Markdown mode', async () => {
    const { props } = await renderEditor('Hello', { modes: ['raw'] });
    const source = page.getByRole('textbox');

    await expect.element(source).toHaveValue('Hello');
    await source.click();
    await userEvent.keyboard('{End}!');
    await expect.poll(() => props.currentValue).toBe('Hello!');
  });

  test('inserts a dropped image', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'body', widget: 'richtext' }],
        },
      ],
    });

    const { props, draft } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'photo.png' }));
    editor
      .element()
      .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));

    // The file is held in the draft under a temporary URL
    await expect.poll(() => props.currentValue).toMatch(/!\[\]\(blob:[^)]+\)/);
    expect(Object.values(draft.files)[0]).toEqual(
      expect.objectContaining({ folder: globalAssetFolder.current }),
    );

    // A file that isn’t a valid image is skipped, and reported like in the Image field
    const broken = new DataTransfer();

    broken.items.add(new File(['x'], 'broken.png', { type: 'image/png' }));
    editor
      .element()
      .dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: broken }),
      );

    const alert = page.getByRole('alertdialog');

    await expect.element(alert).toMatchTextContent(/broken\.png/);
    await alert.getByRole('button', { name: 'OK' }).click();
    await expect.element(alert).not.toBeInTheDocument();
    expect(Object.keys(draft.files)).toHaveLength(1);
  });

  /**
   * Drop an image onto the editor, holding its processing until the returned function is called.
   * @returns {Promise<(value: string) => void>} Function finishing the processing with the given
   * value.
   */
  const dropImageHeldInProcessing = async () => {
    /**
     * Finish processing the dropped image.
     * @type {(value: any) => void}
     */
    let resolve = () => undefined;

    vi.mocked(processResource).mockImplementationOnce(
      () =>
        new Promise((_resolve) => {
          resolve = _resolve;
        }),
    );

    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'photo.png' }));
    page
      .getByRole('textbox')
      .element()
      .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    await vi.waitFor(() => expect(processResource).toHaveBeenCalledOnce());

    return (value) => resolve({ value });
  };

  test('tracks a pending update while a dropped image is processed', async () => {
    const { props } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    const finish = await dropImageHeldInProcessing();

    // A save or a locale switch made while the image is processed waits for it to be inserted
    await vi.waitFor(() => expect(trackPendingFieldUpdate).toHaveBeenCalledOnce());

    let settled = false;

    vi.mocked(trackPendingFieldUpdate).mock.calls[0][0].then(() => {
      settled = true;
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(settled).toBe(false);
    finish('blob:held');
    await expect.poll(() => props.currentValue).toContain('![](blob:held)');
    await Promise.all(vi.mocked(trackPendingFieldUpdate).mock.calls.map(([promise]) => promise));
  });

  test('inserts no image processed after the locale has changed', async () => {
    const { props } = await renderEditor('Hello', {}, { otherValues: { fr: 'Bonjour' } });
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    const finish = await dropImageHeldInProcessing();

    expect(vi.mocked(processResource).mock.calls[0][0].locale).toBe('en');
    // The editor is reused for another locale while the image is being processed
    props.locale = 'fr';
    props.currentValue = 'Bonjour';
    await expect.poll(() => editor.element().textContent).toBe('Bonjour');
    finish('blob:late');
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(props.currentValue).toBe('Bonjour');
    expect(editor.element().querySelector('img')).toBeNull();
  });

  test('inserts no image processed after another entry has been opened', async () => {
    const { props, entryDraft, createDraft } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    const finish = await dropImageHeldInProcessing();

    entryDraft.current = createDraft('Other');
    props.currentValue = 'Other';
    await expect.poll(() => editor.element().textContent).toBe('Other');
    finish('blob:late');
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(props.currentValue).toBe('Other');
    expect(editor.element().querySelector('img')).toBeNull();
  });

  test('inserts a pasted image, and ignores other content', async () => {
    const { props } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'pasted.png' }));
    editor.element().dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer,
      }),
    );

    await expect.poll(() => props.currentValue).toMatch(/!\[\]\(blob:[^)]+\)/);

    // Plain text is left to the editor
    const text = new DataTransfer();

    text.setData('text/plain', 'plain');
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: text }),
      );
    await expect.poll(() => props.currentValue).not.toContain('plain');
  });

  test('inserts a pasted image into a table cell', async () => {
    await initPostsConfig();

    const { props } = await renderEditor('| A |\n| --- |\n| B |');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().querySelector('td')?.textContent).toBe('B');

    const cell = /** @type {HTMLElement} */ (editor.element().querySelector('td'));

    await userEvent.click(cell);
    await userEvent.keyboard('{End}');

    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'pasted.png' }));
    /** @type {HTMLElement} */ (cell.querySelector('span')).dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dataTransfer }),
    );

    // The image stays within the cell, without a new paragraph that would break the table
    await expect
      .poll(() => props.currentValue)
      .toMatch(/^\| A \|\n\| --- \|\n\| B!\[\]\(blob:[^)]+\) \|$/);
  });

  test('inserts a pasted image within the paragraph of a single-line field', async () => {
    const { props } = await renderEditor('Hello', { multiline: false });
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');
    await userEvent.click(editor);
    await userEvent.keyboard('{End}');

    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'pasted.png' }));
    editor.element().dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer,
      }),
    );

    await expect.poll(() => props.currentValue).toMatch(/^Hello!\[\]\(blob:[^)]+\)$/);
    expect(editor.element().querySelectorAll('p')).toHaveLength(1);
  });

  test('inserts no dropped or pasted image into a read-only field', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'body', widget: 'richtext' }],
        },
      ],
    });

    const { props, draft } = await renderEditor('Hello', {}, { props: { readonly: true } });
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    const dropped = new DataTransfer();

    dropped.items.add(await createMockImageFile({ name: 'photo.png' }));
    editor
      .element()
      .dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dropped }),
      );

    const pasted = new DataTransfer();

    pasted.items.add(await createMockImageFile({ name: 'pasted.png' }));
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: pasted }),
      );

    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(props.currentValue).toBe('Hello');
    expect(Object.keys(draft.files)).toHaveLength(0);
  });

  /**
   * Select an image by its URL in the Select Image dialog.
   * @param {string} url Image URL.
   */
  const selectImageByURL = async (url) => {
    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('option', { name: /Enter URL/ }).click();
    await dialog.getByRole('textbox').last().fill(url);
    await dialog.getByRole('button', { name: 'Insert' }).click();
  };

  test('asks for an image with the Image button before inserting it', async () => {
    await initPostsConfig();

    const { props } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');
    const imageButton = page.getByRole('button', { name: 'Image', exact: true });

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    // Nothing is inserted when the dialog is cancelled
    await imageButton.click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(editor.element().querySelector('[data-key-path-prefix]')).toBeNull();
    expect(props.currentValue).toBe('Hello');

    // The selected image is inserted with its source
    await imageButton.click();
    await selectImageByURL('https://example.com/selected.png');
    await expect.poll(() => props.currentValue).toContain('![](https://example.com/selected.png)');
    expect(editor.element().querySelectorAll('[data-key-path-prefix]')).toHaveLength(1);
  });

  test('reports a rejected file, and inserts the alternative text of a selected asset', async () => {
    await initPostsConfig();

    const { props } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');
    const imageButton = page.getByRole('button', { name: 'Image', exact: true });

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    // A file that can’t be used is reported, like the Image field does
    vi.mocked(processResource).mockResolvedValueOnce(
      /** @type {any} */ ({ value: undefined, oversizedFileName: 'huge.png' }),
    );
    await imageButton.click();
    await selectImageByURL('https://example.com/huge.png');

    const alert = page.getByRole('alertdialog');

    await expect.element(alert).toBeVisible();
    await expect.element(alert).toMatchTextContent(/huge\.png/);
    await alert.getByRole('button', { name: 'OK' }).click();
    await expect.element(alert).not.toBeInTheDocument();
    expect(props.currentValue).not.toContain('huge.png');

    // An existing asset comes with the alternative text its metadata has
    vi.mocked(processResource).mockResolvedValueOnce(
      /** @type {any} */ ({ value: 'https://example.com/cat.png', alt: { _default: 'A cat' } }),
    );
    await imageButton.click();
    await selectImageByURL('https://example.com/cat.png');
    await expect.poll(() => props.currentValue).toContain('![A cat](https://example.com/cat.png)');
  });

  test('shows the credit of a selected stock photo once it’s inserted', async () => {
    await initPostsConfig();

    const { props, draft } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');
    vi.mocked(processResource).mockResolvedValueOnce(
      /** @type {any} */ ({
        value: 'https://example.com/photo.jpg',
        credit: 'Photo by <a href="https://example.com/a">A</a>',
      }),
    );
    await page.getByRole('button', { name: 'Image', exact: true }).click();
    await selectImageByURL('https://example.com/photo.jpg');

    const dialog = page.getByRole('alertdialog', { name: 'Photo Credit' });

    await expect.element(dialog).toBeVisible();
    expect(props.currentValue).toContain('![](https://example.com/photo.jpg)');

    // The credit goes into the field. The field editor isn’t there to pass the image on to the
    // draft, so it only holds the original text
    await dialog.getByRole('button', { name: /^Insert to / }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect
      .poll(() => draft.currentValues.en.body)
      .toBe('Hello\n\nPhoto by [A](https://example.com/a)');
  });

  describe('HEIC photos offered with the Image button', () => {
    /**
     * Render the editor, open the Select Image dialog with the Image button, and get the file types
     * its file picker accepts.
     * @returns {Promise<string>} Accepted types.
     */
    const getAccept = async () => {
      await renderEditor('Hello');
      await expect.poll(() => page.getByRole('textbox').element().textContent).toBe('Hello');
      await page.getByRole('button', { name: 'Image', exact: true }).click();
      await expect.element(page.getByRole('dialog', { name: 'Select Image' })).toBeVisible();

      return /** @type {HTMLInputElement} */ (document.querySelector('input[type="file"]')).accept;
    };

    test('are left out unless they’re converted on upload', async () => {
      await initPostsConfig();

      const accept = await getAccept();

      // Listing the HEIC types would make iOS Safari hand over raw HEIC photos, which nothing
      // else could display
      expect(accept).toContain('image/png');
      expect(accept).not.toContain('image/heic');
    });

    test('are offered when they’re converted on upload, like in the Image field', async () => {
      await initTestConfig({
        media_libraries: { default: { config: { transformations: { raster_image: {} } } } },
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'body', widget: 'richtext' }],
          },
        ],
      });

      expect(await getAccept()).toContain('image/heic');
    });
  });

  test('asks for an image with the Image button in the Markdown mode', async () => {
    await initPostsConfig();

    const { props } = await renderEditor('Hello', { modes: ['raw'] });
    const source = page.getByRole('textbox');

    await expect.element(source).toHaveValue('Hello');
    await source.click();
    await userEvent.keyboard('{End}');
    await page.getByRole('button', { name: 'Image', exact: true }).click();
    await selectImageByURL('https://example.com/selected.png');
    await expect.poll(() => props.currentValue).toBe('Hello![](https://example.com/selected.png)');
  });

  test('inserts a dropped image in the Markdown mode where it’s dropped', async () => {
    await initPostsConfig();

    const { props, draft } = await renderEditor('Hello\n\nWorld', { modes: ['raw'] });

    await expect.element(page.getByRole('textbox')).toHaveValue('Hello\n\nWorld');

    const source = /** @type {HTMLTextAreaElement} */ (page.getByRole('textbox').element());
    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'photo.png' }));

    const dragOver = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer });
    const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });

    // Drop the image right after “Hello”
    vi.spyOn(document, 'caretPositionFromPoint').mockReturnValue(
      /** @type {any} */ ({ offsetNode: source, offset: 5 }),
    );
    source.dispatchEvent(dragOver);
    source.dispatchEvent(drop);
    expect(document.caretPositionFromPoint).toHaveBeenCalledWith(drop.clientX, drop.clientY);
    vi.mocked(document.caretPositionFromPoint).mockRestore();

    // The `<textarea>` neither rejects the file, nor inserts anything on its own
    expect(dragOver.defaultPrevented).toBe(true);
    expect(drop.defaultPrevented).toBe(true);
    await expect.poll(() => props.currentValue).toMatch(/^Hello\n\n!\[\]\(blob:[^)]+\)\n\nWorld$/);
    expect(Object.keys(draft.files)).toHaveLength(1);

    // Dropped text is left to the `<textarea>`
    const text = new DataTransfer();

    text.setData('text/plain', 'plain');

    const textDragOver = new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      dataTransfer: text,
    });

    const textDrop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: text });

    source.dispatchEvent(textDragOver);
    source.dispatchEvent(textDrop);
    expect(textDragOver.defaultPrevented).toBe(false);
    expect(textDrop.defaultPrevented).toBe(false);

    // A dropped file that isn’t an image is neither inserted nor opened by the browser
    const pdf = new DataTransfer();

    pdf.items.add(new File(['%PDF'], 'doc.pdf', { type: 'application/pdf' }));

    const pdfDrop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: pdf });

    source.dispatchEvent(pdfDrop);
    expect(pdfDrop.defaultPrevented).toBe(true);
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(props.currentValue).toMatch(/^Hello\n\n!\[\]\(blob:[^)]+\)\n\nWorld$/);
    expect(Object.keys(draft.files)).toHaveLength(1);
  });

  test('inserts a pasted image in the Markdown mode at the caret', async () => {
    await initPostsConfig();

    const { props } = await renderEditor('Hello', { modes: ['raw'], multiline: false });
    const source = page.getByRole('textbox');

    await expect.element(source).toHaveValue('Hello');
    await source.click();
    await userEvent.keyboard('{End}');

    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'pasted.png' }));

    const paste = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer,
    });

    source.element().dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    // A single-line field keeps the image inline
    await expect.poll(() => props.currentValue).toMatch(/^Hello!\[\]\(blob:[^)]+\)$/);

    // Spreadsheet cells come with an image of them, but the text is pasted
    const cells = new DataTransfer();

    cells.items.add(await createMockImageFile({ name: 'cells.png' }));
    cells.setData('text/plain', 'A B');
    cells.setData('text/html', '<table><tr><td>A</td><td>B</td></tr></table>');

    const cellsPaste = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: cells,
    });

    source.element().dispatchEvent(cellsPaste);
    expect(cellsPaste.defaultPrevented).toBe(false);
  });

  test('leaves images dropped or pasted into a nested editor’s Markdown mode to that editor', async () => {
    await initPostsConfig();

    const { props, container, draft } = await renderEditor('Hello', { modes: ['raw'] });

    await expect.element(page.getByRole('textbox')).toHaveValue('Hello');

    // Stand in for the `<textarea>` of an editor nested in an editor component
    const nested = document.createElement('div');
    const textArea = document.createElement('textarea');

    nested.className = 'text-editor';
    nested.append(textArea);
    /** @type {HTMLElement} */ (container.querySelector('.text-editor')).append(nested);

    // A pasted image copied from a web page reaches the nested editor, which handles it after this
    // one, as the paste is captured
    const onPaste = vi.fn();
    const pasted = new DataTransfer();

    pasted.items.add(await createMockImageFile({ name: 'pasted.png' }));
    pasted.setData('text/html', '<img src="https://example.com/pasted.png" alt="Pasted">');
    textArea.addEventListener('paste', onPaste);
    textArea.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: pasted }),
    );
    expect(onPaste).toHaveBeenCalledOnce();

    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'photo.png' }));

    const dragOver = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer });
    const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });

    textArea.dispatchEvent(dragOver);
    textArea.dispatchEvent(drop);
    expect(dragOver.defaultPrevented).toBe(false);
    expect(drop.defaultPrevented).toBe(false);
    // Nor is anything inserted when the image is dropped elsewhere than an editor
    nested.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(textArea.value).toBe('');
    expect(props.currentValue).toBe('Hello');
    expect(Object.keys(draft.files)).toHaveLength(0);
    nested.remove();
  });

  test('inserts no images into HTML source', async () => {
    await initPostsConfig();

    const { props } = await renderEditor('<p>Hello</p>', { modes: ['raw'], format: 'html' });
    const source = page.getByRole('textbox');

    await expect.element(source).toHaveValue('<p>Hello</p>');

    // A pasted image is left to the `<textarea>`, as its Markdown doesn’t belong in HTML
    const pasted = new DataTransfer();

    pasted.items.add(await createMockImageFile({ name: 'pasted.png' }));

    const paste = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: pasted,
    });

    source.element().dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(false);

    // A dropped file is kept from being opened in the browser, but isn’t inserted either
    const dropped = new DataTransfer();

    dropped.items.add(await createMockImageFile({ name: 'dropped.png' }));

    const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dropped });

    source.element().dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    await new Promise((resolve) => {
      setTimeout(resolve, 500);
    });
    expect(props.currentValue).toBe('<p>Hello</p>');
  });

  test('leaves images dropped into a read-only Markdown mode alone', async () => {
    const { props } = await renderEditor(
      'Hello',
      { modes: ['raw'] },
      { props: { readonly: true } },
    );

    await expect.element(page.getByRole('textbox')).toHaveValue('Hello');

    const source = page.getByRole('textbox').element();
    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'photo.png' }));

    const dragOver = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer });

    source.dispatchEvent(dragOver);
    expect(dragOver.defaultPrevented).toBe(false);
    expect(props.currentValue).toBe('Hello');
  });

  describe('with a cloud storage service', () => {
    /** @type {any} */
    const services = allCloudStorageServices;

    /**
     * Load the configuration with the given media library options, and drop an image onto the
     * editor.
     * @param {Record<string, any>} mediaLibraries Site-level `media_libraries` option.
     * @returns {Promise<{ props: any, draft: any }>} Editor props and draft.
     */
    const dropImage = async (mediaLibraries) => {
      await initTestConfig({
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'body', widget: 'richtext' }],
          },
        ],
      });
      // Set after the validation, which only knows the actual services
      /** @type {any} */ (cmsConfig.current).media_libraries = mediaLibraries;

      const { props, draft } = await renderEditor('Hello');
      const editor = page.getByRole('textbox');

      await expect.poll(() => editor.element().textContent).toBe('Hello');

      const dataTransfer = new DataTransfer();

      dataTransfer.items.add(await createMockImageFile({ name: 'up.png' }));
      editor
        .element()
        .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));

      return { props, draft };
    };

    beforeEach(() => {
      // Register a service that needs no network access
      services.test_cloud = createMockCloudService({
        upload: vi.fn(async (/** @type {File[]} */ files) =>
          files.map(({ name }) => createMockExternalAsset({ fileName: name })),
        ),
      });
    });

    afterEach(() => {
      delete services.test_cloud;
    });

    test.each([
      ['marked as the default', { test_cloud: { default: true } }],
      ['when the repository is disabled', { default: false }],
    ])('uploads a dropped image to the service %s', async (_label, mediaLibraries) => {
      const { props, draft } = await dropImage(mediaLibraries);
      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      // The dialog opens on the service to upload the file there, and selects the uploaded image
      await expect.element(dialog).toBeInTheDocument();
      await vi.waitFor(() =>
        expect(services.test_cloud.upload).toHaveBeenCalledWith(
          [expect.objectContaining({ name: 'up.png' })],
          expect.anything(),
        ),
      );
      await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeEnabled();
      await dialog.getByRole('button', { name: 'Insert' }).click();

      // The image is inserted with its URL on the service, and nothing goes to the repository
      await expect
        .poll(() => props.currentValue)
        .toContain('![](https://cdn.example.com/images/up.png)');
      expect(draft.files).toEqual({});
    });

    test('rejects a dropped image when no location can take it', async () => {
      delete services.test_cloud.upload;

      const { props, draft } = await dropImage({ default: false });

      await expect.poll(() => getShownToastText('error')).toBe('error Error Upload failed.');
      expect(page.getByRole('dialog', { name: 'Select Image' }).query()).toBeNull();
      expect(props.currentValue).toBe('Hello');
      expect(draft.files).toEqual({});
      await waitForToastsToHide();
    });
  });

  test('locks the components in a read-only field', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'body', widget: 'richtext' }],
        },
      ],
    });

    const { props } = await renderEditor('![Cat](/cat.png)', {}, { props: { readonly: true } });
    const component = page.getByRole('group', { name: 'Image', exact: true });

    // The component learns that the field is read-only once it’s in place
    await expect.element(component).toBeVisible();
    await expect
      .poll(() => component.getByRole('button', { name: 'Remove' }).elements())
      .toEqual([]);

    // The component isn’t removed with the Backspace key either
    component
      .element()
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(props.currentValue).toBe('![Cat](/cat.png)');
  });

  // A List with a single subfield gives it a context of its own, which mustn’t hide the component
  test.each([
    ['rich-text-editor-component', 'nested-off', 'body:c1:content', 'body:c1:content'],
    ['single-subfield-list-field', 'nested-off-list', 'body:c1:notes.0', 'body:c1:notes.*'],
  ])(
    'offers no components when nested ones are disabled by the parent field (%s)',
    async (fieldContext, collectionName, keyPath, typedKeyPath) => {
      await initTestConfig({
        collections: [
          {
            name: collectionName,
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'body', widget: 'richtext', allow_nested_components: false }],
          },
        ],
      });

      await renderEditor(
        'Hi',
        {},
        {
          // The field config is cached per collection, so each test uses its own one
          collectionName,
          context: {
            fieldContext,
            parentComponentNames: ['card'],
            valueStoreKey: 'extraValues',
          },
          props: { keyPath, typedKeyPath },
        },
      );

      await expect.element(page.getByRole('button', { name: 'Bold' })).toBeVisible();
      expect(page.getByRole('button', { name: /Insert|Image/ }).elements()).toHaveLength(0);
    },
  );

  test('leaves the current component out of the nested ones', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'nested-self',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'body', widget: 'richtext', allow_nested_components: 'exclude_self' }],
        },
      ],
    });

    await renderEditor(
      'Hi',
      {},
      {
        collectionName: 'nested-self',
        // The parent component name is the definition ID, which is `linked-image` for an image
        // while linked images are enabled
        context: {
          fieldContext: 'rich-text-editor-component',
          parentComponentNames: ['linked-image'],
          valueStoreKey: 'extraValues',
        },
        props: { keyPath: 'body:c1:content', typedKeyPath: 'body:c1:content' },
      },
    );

    await expect.element(page.getByRole('button', { name: 'Bold' })).toBeVisible();
    // Other components are still offered; the code block is a text style
    await page.getByRole('button', { name: 'Show Text Style Options' }).click();
    await expect.element(page.getByRole('menuitemcheckbox', { name: 'Code Block' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(page.getByRole('button', { name: /Image/ }).elements()).toHaveLength(0);

    // The image component is left out, so a dropped image goes nowhere
    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(await createMockImageFile({ name: 'photo.png' }));

    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hi');
    editor
      .element()
      .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    await expect.poll(() => editor.element().textContent).toBe('Hi');
  });

  test('leaves the current custom component out of the nested ones', async () => {
    customComponentRegistry.set('youtube', {
      id: 'youtube',
      label: 'YouTube',
      // Show a toolbar button instead of an item in the Insert menu
      trigger: 'button',
      fields: [{ name: 'id', label: 'ID' }],
      pattern: /^youtube (\S+)$/,
      // eslint-disable-next-line jsdoc/require-jsdoc
      toBlock: ({ id }) => `youtube ${id}`,
    });

    try {
      await initTestConfig({
        collections: [
          {
            name: 'nested-self-custom',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'body', widget: 'richtext', allow_nested_components: 'exclude_self' }],
          },
        ],
      });

      await renderEditor(
        'Hi',
        {},
        {
          collectionName: 'nested-self-custom',
          // The parent component name is the prefixed definition ID
          context: {
            fieldContext: 'rich-text-editor-component',
            parentComponentNames: ['x-youtube'],
            valueStoreKey: 'extraValues',
          },
          props: { keyPath: 'body:c1:content', typedKeyPath: 'body:c1:content' },
        },
      );

      await expect.element(page.getByRole('button', { name: 'Bold' })).toBeVisible();
      // The image component is still offered
      await expect.element(page.getByRole('button', { name: /Image/ })).toBeVisible();
      expect(page.getByRole('button', { name: /YouTube/ }).elements()).toHaveLength(0);
    } finally {
      customComponentRegistry.delete('youtube');
    }
  });

  test('cleans up the values of removed components', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      const { props, draft } = await renderEditor('Hello');

      draft.extraValues.en['body:c1:title'] = 'gone';
      // Values of other fields, and those without a component prefix, are left alone
      draft.extraValues.en['summary:c1:title'] = 'kept';
      draft.extraValues.en.plain = 'kept';
      props.currentValue = 'Changed';
      await vi.advanceTimersByTimeAsync(600);
      expect(draft.extraValues.en['body:c1:title']).toBeUndefined();
      expect(draft.extraValues.en['summary:c1:title']).toBe('kept');
      expect(draft.extraValues.en.plain).toBe('kept');
    } finally {
      vi.useRealTimers();
    }
  });

  test('shows an empty editor when the value is not a string', async () => {
    const { props } = await renderEditor(/** @type {any} */ (undefined));
    const editor = page.getByRole('textbox');

    await expect.element(editor).toBeVisible();
    expect(editor.element().textContent).toBe('');

    props.currentValue = /** @type {any} */ (42);
    await expect.poll(() => editor.element().textContent).toBe('');
  });

  test('offers the code block type only when the component is enabled', async () => {
    await renderEditor('Hi', { buttons: [], editor_components: ['image'] });
    await expect.element(page.getByRole('textbox')).toBeVisible();
    // Only paragraphs are left, so there’s no text style menu
    expect(page.getByRole('button', { name: 'Show Text Style Options' }).elements()).toHaveLength(
      0,
    );
  });

  test('inserts a dropped external image, and ignores dropped text', async () => {
    const { props } = await renderEditor('Hello');
    const editor = page.getByRole('textbox');

    await expect.poll(() => editor.element().textContent).toBe('Hello');

    const text = new DataTransfer();

    text.setData('text/plain', 'plain');
    editor
      .element()
      .dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: text }),
      );
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(props.currentValue).toBe('Hello');

    // An image from another site is linked as is
    const html = new DataTransfer();

    html.setData('text/html', '<img src="https://example.com/photo.png" alt="Photo">');
    editor
      .element()
      .dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: html }),
      );
    await expect
      .poll(() => props.currentValue)
      .toContain('![Photo](https://example.com/photo.png)');
  });

  test('edits and inserts a pattern-based inline component', async () => {
    const onEdit = vi.fn(async () => ({ page: 'About' }));
    const onInsert = vi.fn(async () => ({ page: 'Now' }));

    customComponentRegistry.set('wikilink', {
      id: 'wikilink',
      label: 'Wikilink',
      type: 'inline',
      pattern: /\[\[(?<page>[^\]]+)\]\]/,
      trigger: '[[',
      // eslint-disable-next-line jsdoc/require-jsdoc
      toInline: ({ page: name = '' }) => `[[${name}]]`,
      // eslint-disable-next-line jsdoc/require-jsdoc
      toPreview: ({ page: name = '' }) => `<a href="/${name}">${name}</a>`,
      onEdit,
      onInsert,
    });

    try {
      const { props } = await renderEditor('See [[Home]] now');
      const editor = page.getByRole('textbox');
      // The button is named after its preview, which changes, and described with the label
      const wikilink = editor.getByTitle('Wikilink');

      await expect.element(wikilink).toHaveTextContent('Home');

      // Clicking the component edits its data
      await wikilink.click();
      await expect.element(wikilink).toHaveTextContent('About');
      expect(onEdit).toHaveBeenCalledExactlyOnceWith({ data: { page: 'Home' } });
      await expect.poll(() => props.currentValue).toBe('See [[About]] now');

      // Select the last word, and let the editor pick up the selection
      const textNode = /** @type {Text} */ (
        [...editor.element().querySelectorAll('span[data-lexical-text]')].at(-1)?.firstChild
      );

      const range = document.createRange();

      range.setStart(textNode, 1);
      range.setEnd(textNode, 4);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      await new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });

      // The component inserted from the toolbar replaces the selected text
      await page.getByRole('button', { name: 'Insert' }).click();
      await page.getByRole('menuitem', { name: 'Wikilink' }).click();
      await vi.waitFor(() =>
        expect(onInsert).toHaveBeenCalledExactlyOnceWith({
          selectedText: 'now',
          selectedMarkdown: 'now',
        }),
      );
      await expect.poll(() => props.currentValue).toBe('See [[About]] [[Now]]');
    } finally {
      customComponentRegistry.delete('wikilink');
    }
  });

  test('gives the formatting and components in the selected content to `onInsert`', async () => {
    const onInsert = vi.fn(({ selectedMarkdown }) => ({ text: selectedMarkdown }));

    customComponentRegistry.set('page-link', {
      id: 'page-link',
      type: 'inline',
      pattern: /\[\[(?<page>[^\]]+)\]\]/,
      // eslint-disable-next-line jsdoc/require-jsdoc
      toInline: ({ page: name = '' }) => `[[${name}]]`,
    });
    customComponentRegistry.set('badge', {
      id: 'badge',
      fields: [{ name: 'label' }],
      pattern: /<badge>(?<label>[^<]*)<\/badge>/,
      // eslint-disable-next-line jsdoc/require-jsdoc
      toBlock: ({ label = '' }) => `<badge>${label}</badge>`,
    });
    customComponentRegistry.set('note', {
      id: 'note',
      label: 'Note',
      fields: [{ name: 'text', widget: 'markdown' }],
      pattern: /^<note>(?<text>[\s\S]*?)<\/note>$/m,
      // eslint-disable-next-line jsdoc/require-jsdoc
      toBlock: ({ text = '' }) => `<note>${text}</note>`,
      onInsert,
    });

    try {
      const markdown = '**See** [[Home]] and <badge>New</badge> now';

      await renderEditor(markdown);

      const editor = page.getByRole('textbox').first();

      await expect.element(editor.getByTitle('page-link')).toBeVisible();

      const textNodes = editor.element().querySelectorAll('[data-lexical-text]');
      const range = document.createRange();

      range.setStart(/** @type {Text} */ (textNodes[0].firstChild), 0);
      range.setEnd(/** @type {Text} */ ([...textNodes].at(-1)?.firstChild), 4);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      await new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });

      await page.getByRole('button', { name: 'Insert' }).first().click();
      await page.getByRole('menuitem', { name: 'Note' }).click();
      await vi.waitFor(() => expect(onInsert).toHaveBeenCalledOnce());
      expect(onInsert.mock.calls[0][0].selectedMarkdown).toBe(markdown);
    } finally {
      ['page-link', 'badge', 'note'].forEach((name) => {
        customComponentRegistry.delete(name);
      });
    }
  });

  describe('with MDX', () => {
    /**
     * Load a configuration with a rich text field holding MDX.
     */
    const initMdxConfig = async () => {
      await initTestConfig({
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'body', widget: 'richtext', format: 'mdx' }],
          },
        ],
      });
    };

    const mdx = 'Hello\n\n<Counter start={1 * 2 * 3} />';

    test('keeps the syntax while the text around it is edited', async () => {
      const { props } = await renderEditor(mdx, { format: 'mdx' });
      const editor = page.getByRole('textbox');

      await expect
        .poll(() => editor.element().querySelector('.syntax-node')?.textContent)
        .toBe('<Counter start={1 * 2 * 3} />');
      await userEvent.click(/** @type {Element} */ (editor.element().querySelector('p')));
      await userEvent.keyboard('{End} {{a}');
      await expect.poll(() => props.currentValue).toBe(mdx.replace('Hello', 'Hello \\{a\\}'));
    });

    test('imports a component being inserted, unless the field has a single line', async () => {
      const jsx = { name: 'Icon', import: "import Icon from './icon'", inline: true };

      customComponentRegistry.set('icon', { id: 'icon', label: 'Icon', fields: [], jsx });
      onTestFinished(() => {
        customComponentRegistry.delete('icon');
      });

      /**
       * Insert the component in a new editor.
       * @param {Partial<RichTextField>} [config] Field options.
       * @returns {Promise<any>} Draft.
       */
      const insert = async (config) => {
        const { props, draft } = await renderEditor('Hello', { format: 'mdx', ...config });

        await page.getByRole('textbox').last().click();
        await page.getByRole('button', { name: 'Insert' }).last().click();
        await page.getByRole('menuitem', { name: 'Icon' }).last().click();
        await expect.poll(() => props.currentValue).toContain('<Icon />');

        return draft;
      };

      const draft = await insert();

      expect(updateStatements).toHaveBeenCalledExactlyOnceWith({
        syntax: expect.objectContaining({ name: 'mdx' }),
        component: expect.objectContaining({ id: 'x-icon', jsx }),
        draft,
        locale: 'en',
        keyPath: 'body',
      });
      await insert({ multiline: false });
      expect(updateStatements).toHaveBeenCalledOnce();
    });

    test('escapes the alt text of an image', async () => {
      const image = '![a \\{b\\}](/b.png)';
      const { props } = await renderEditor(`Hello\n\n${image}`, { format: 'mdx' });
      const editor = page.getByRole('textbox').first();

      await expect.poll(() => editor.element().querySelector('p')?.textContent).toBe('Hello');
      await userEvent.click(/** @type {Element} */ (editor.element().querySelector('p')));
      await userEvent.keyboard('{End}!');
      await expect.poll(() => props.currentValue).toBe(`Hello!\n\n${image}`);
    });

    test('warns of a tag that isn’t closed, unless the field is read-only', async () => {
      const { props } = await renderEditor('<Callout>\n\nHello', { format: 'mdx' });

      await expect.element(page.getByRole('alert')).toMatchTextContent(/<Callout>/);
      props.readonly = true;
      await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    });

    test('leaves the HTML format of a field in a component alone', async () => {
      await initMdxConfig();
      await renderEditor(
        '<p>Hello</p>',
        { format: 'html' },
        { context: { valueStoreKey: 'extraValues', parentComponentNames: ['x-note'] } },
      );

      const editor = page.getByRole('textbox');

      await expect.poll(() => editor.element().querySelector('p')?.textContent).toBe('Hello');
      expect(editor.element().querySelector('.syntax-node')).toBeNull();
    });

    test('reads a field in a component the same way as the field the component is in', async () => {
      await initMdxConfig();
      await renderEditor(
        mdx,
        {},
        { context: { valueStoreKey: 'extraValues', parentComponentNames: ['x-note'] } },
      );

      await expect
        .poll(() => page.getByRole('textbox').element().querySelector('.syntax-node'))
        .not.toBeNull();
    });
  });

  describe('More Tag', () => {
    const config = { editor_components: ['more'] };

    /**
     * Insert a More Tag from the Insert menu after the given number of characters.
     * @param {number} offset Number of characters.
     */
    const insertMoreTag = async (offset) => {
      const editor = page.getByRole('textbox');

      await userEvent.click(/** @type {Element} */ (editor.element().querySelector('p')));
      await userEvent.keyboard(`{Home}{ArrowRight>${offset}}`);
      await page.getByRole('button', { name: 'Insert' }).click();
      await page.getByRole('menuitem', { name: 'More Tag' }).click();
    };

    test('is inserted as a divider, leaving the caret after it', async () => {
      const { props } = await renderEditor('HelloWorld', config);

      await expect.element(page.getByRole('textbox')).toBeVisible();
      await insertMoreTag(5);
      await expect.element(page.getByRole('group', { name: 'More Tag' })).toBeVisible();
      await userEvent.keyboard('Big ');

      await expect.poll(() => props.currentValue).toBe('Hello\n\n<!--more-->\n\nBig World');
    });

    test('goes after the selected text rather than replacing it', async () => {
      const { props } = await renderEditor('Hello World end', config);
      const editor = page.getByRole('textbox');

      await expect.element(editor).toMatchTextContent('Hello World end');
      await userEvent.click(/** @type {Element} */ (editor.element().querySelector('p')));
      await userEvent.keyboard('{Home}{ArrowRight>6}{Shift>}{ArrowRight>5}{/Shift}');
      // The editor picks up the selection a moment later
      await new Promise((resolve) => {
        setTimeout(resolve, 100);
      });
      await page.getByRole('button', { name: 'Insert' }).click();
      await page.getByRole('menuitem', { name: 'More Tag' }).click();

      await expect.poll(() => props.currentValue).toBe('Hello World\n\n<!--more-->\n\n end');
    });

    test('leaves the MDX form as text in Markdown', async () => {
      await renderEditor('A\n\n{/* more */}\n\nB', config);

      await expect.element(page.getByRole('textbox')).toMatchTextContent('{/* more */}');
      await expect.element(page.getByRole('group', { name: 'More Tag' })).not.toBeInTheDocument();
    });

    test('is written as an MDX comment in MDX', async () => {
      const { props } = await renderEditor('HelloWorld', { ...config, format: 'mdx' });

      await expect.element(page.getByRole('textbox')).toBeVisible();
      await insertMoreTag(5);

      await expect.poll(() => props.currentValue).toBe('Hello\n\n{/* more */}\n\nWorld');
    });

    test('keeps the tag as written, and removes it from the keyboard', async () => {
      const { props } = await renderEditor('A\n\n<!-- more -->\n\nB', config);
      const divider = page.getByRole('group', { name: 'More Tag' });

      await expect.element(divider).toBeVisible();
      await userEvent.click(
        /** @type {Element} */ (page.getByRole('textbox').element().querySelector('p')),
      );
      await userEvent.keyboard('{Home}X');
      await expect.poll(() => props.currentValue).toBe('XA\n\n<!-- more -->\n\nB');

      /** @type {HTMLElement} */ (divider.element()).focus();
      await userEvent.keyboard('{Delete}');

      await expect.poll(() => props.currentValue).toBe('XA\n\nB');
    });

    test.each([
      ['a code block', '```html\n<!--more-->\n```\n\nB'],
      ['an HTML block', '<div>\n<!--more-->\n</div>\n\nB'],
      ['a `pre` element', '<pre>\na\n<!--more-->\nb\n</pre>\n\nB'],
    ])('leaves a tag within %s as is', async (_name, body) => {
      const { props } = await renderEditor(body, config);
      const editor = page.getByRole('textbox');

      await expect.element(editor).toMatchTextContent('<!--more-->');
      await expect.element(page.getByRole('group', { name: 'More Tag' })).not.toBeInTheDocument();
      await userEvent.click(
        /** @type {Element} */ (editor.element().querySelector('p:last-child')),
      );
      await userEvent.keyboard('{End}X');

      await expect.poll(() => props.currentValue).toBe(`${body}X`);
    });

    test('can be brought back after it’s removed from the keyboard', async () => {
      const { props } = await renderEditor('A\n\n<!--more-->\n\nB', config);
      const divider = page.getByRole('group', { name: 'More Tag' });

      await divider.click();
      await userEvent.keyboard('{Backspace}');
      await expect.poll(() => props.currentValue).toBe('A\n\nB');
      // The editor has the focus again, so the removal can be undone right away
      await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');

      await expect.poll(() => props.currentValue).toBe('A\n\n<!--more-->\n\nB');
    });

    test.each([
      ['alone in the field', '<!--more-->', 'X'],
      ['at the start', '<!--more-->\n\nB', 'XB'],
      ['at the end', 'A\n\n<!--more-->', 'AX'],
    ])('leaves the caret to type at when removed %s', async (_name, body, expected) => {
      const { props } = await renderEditor(body, config);

      await page.getByRole('group', { name: 'More Tag' }).click();
      await userEvent.keyboard('{Delete}');
      await expect.element(page.getByRole('group', { name: 'More Tag' })).not.toBeInTheDocument();
      await userEvent.keyboard('X');

      await expect.poll(() => props.currentValue).toBe(expected);
    });

    test('is highlighted while an arrow key has selected it', async () => {
      await renderEditor('A\n\n<!--more-->\n\nB', config);

      const editor = page.getByRole('textbox');
      const divider = page.getByRole('group', { name: 'More Tag' });

      await expect.element(divider).toBeVisible();
      // The theme isn’t loaded in the tests, so give the outline a color
      document.documentElement.style.setProperty('--sui-focus-ring-color', 'red');
      onTestFinished(() => {
        document.documentElement.style.removeProperty('--sui-focus-ring-color');
      });

      /**
       * Get the outline color of the divider, which is transparent without the highlight.
       * @returns {string} Color.
       */
      const getOutline = () => getComputedStyle(divider.element()).outlineColor;

      await userEvent.click(/** @type {Element} */ (editor.element().querySelector('p')));
      await userEvent.keyboard('{End}{ArrowDown}');
      await expect.element(divider).toHaveClass('selected');
      expect(getOutline()).toBe('rgb(255, 0, 0)');
      // The selection stays once the editor loses the focus, but the outline doesn’t
      /** @type {HTMLElement} */ (editor.element()).blur();
      expect(getOutline()).toBe('rgba(0, 0, 0, 0)');
      /** @type {HTMLElement} */ (editor.element()).focus();
      await userEvent.keyboard('{ArrowDown}');
      await expect.element(divider).not.toHaveClass('selected');
    });

    test('is left as text unless enabled', async () => {
      await renderEditor('A\n\n<!--more-->\n\nB');

      await expect.element(page.getByRole('textbox')).toBeVisible();
      await expect.element(page.getByRole('group', { name: 'More Tag' })).not.toBeInTheDocument();
    });
  });

  describe('with a syntax registered with `CMS.registerEditorSyntax()`', () => {
    /** @type {any} */
    const liquid = {
      name: 'liquid',
      startCharacters: '{',
      escapeCharacters: '{',
      allowSplitTags: true,
      /**
       * Read a tag like `{% note %}`, `{% endnote %}` or an expression like `{{ a }}`.
       * @param {string} text Text.
       * @param {number} index Index.
       * @returns {any} Token.
       */
      readToken: (text, index) => {
        const match = /\{(?:\{[^}]*\}\}|%\s*(end)?(\w+)\s*%\})/y;

        match.lastIndex = index;

        const [source, isClose, name] = match.exec(text) ?? [];

        if (!source) {
          return null;
        }

        const end = index + source.length;

        return name
          ? { type: 'tag', start: index, end, name, kind: isClose ? 'close' : 'open' }
          : { type: 'expression', start: index, end };
      },
    };

    beforeEach(() => {
      customEditorSyntaxRegistry.set('liquid', liquid);
    });

    afterEach(() => {
      customEditorSyntaxRegistry.clear();
    });

    test('keeps the syntax while the text around it is edited', async () => {
      const value = 'Hello\n\n{{ page.title }}';
      const { props } = await renderEditor(value, { format: 'liquid' });
      const editor = page.getByRole('textbox');

      await expect
        .poll(() => editor.element().querySelector('.syntax-node')?.textContent)
        .toBe('{{ page.title }}');
      await userEvent.click(/** @type {Element} */ (editor.element().querySelector('p')));
      await userEvent.keyboard('{End} {{a}');
      await expect.poll(() => props.currentValue).toBe(value.replace('Hello', 'Hello \\{a}'));
    });

    test('warns of a tag that isn’t closed, in the format of the syntax', async () => {
      await renderEditor('{% note %}\n\nHello', { format: 'liquid' });
      await expect.element(page.getByRole('alert')).toMatchTextContent(/<note>/);
    });

    test('offers a component written as a tag of the syntax, only in a field with it', async () => {
      customEditorSyntaxRegistry.set('shortcode', /** @type {any} */ (shortcodeSyntax));
      customComponentRegistry.set('note', {
        id: 'note',
        label: 'Note',
        fields: [{ name: 'title' }, { name: 'children' }],
        tag: { syntax: 'shortcode', name: 'note', variant: '%', positional: ['title'] },
      });
      onTestFinished(() => {
        customComponentRegistry.delete('note');
      });

      const value = 'Hello\n\n{{% note "A" %}}\nB\n{{% /note %}}';
      const { props } = await renderEditor(value, { format: 'shortcode' });

      await page.getByRole('button', { name: 'Insert' }).first().click();
      await expect.element(page.getByRole('menuitem', { name: 'Note' })).toBeVisible();
      await userEvent.keyboard('{Escape}');
      // The component is written back as it was when something else is edited
      await userEvent.click(
        /** @type {Element} */ (page.getByRole('textbox').first().element().querySelector('p')),
      );
      await userEvent.keyboard('{End} !');
      await expect.poll(() => props.currentValue).toBe(value.replace('Hello', 'Hello !'));
    });

    test('doesn’t offer a component written as a tag in a field with another syntax', async () => {
      customComponentRegistry.set('note', {
        id: 'note',
        label: 'Note',
        fields: [],
        tag: { syntax: 'shortcode', name: 'note' },
      });
      onTestFinished(() => {
        customComponentRegistry.delete('note');
      });

      await renderEditor('Hello', { format: 'liquid' });
      await expect.element(page.getByRole('textbox').first()).toBeVisible();
      expect(page.getByRole('menuitem', { name: 'Note' }).elements()).toHaveLength(0);
    });

    test('offers a component with the `jsx` option in a field of any syntax', async () => {
      customComponentRegistry.set('callout', {
        id: 'callout',
        label: 'Callout',
        fields: [{ name: 'children' }],
        jsx: { name: 'Callout' },
      });
      onTestFinished(() => {
        customComponentRegistry.delete('callout');
      });

      await renderEditor('Hello', { format: 'liquid' });
      await page.getByRole('button', { name: 'Insert' }).first().click();
      await expect.element(page.getByRole('menuitem', { name: 'Callout' })).toBeVisible();
      await userEvent.keyboard('{Escape}');
    });

    test('edits the value as plain Markdown for a syntax that isn’t registered', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      onTestFinished(() => warn.mockRestore());
      await renderEditor('{{ a }}', { format: 'unregistered' });
      await expect.poll(() => page.getByRole('textbox').element().textContent).toContain('{{ a }}');
      expect(page.getByRole('textbox').element().querySelector('.syntax-node')).toBeNull();
      expect(page.getByRole('alert').elements()).toHaveLength(0);
    });
  });
});

describe('image captions read by the browser', () => {
  test('drops a frame set, which leaves no body', () => {
    expect(sanitizeImageCaption('<frameset onload="alert(1)">')).toBe('');
  });

  // The browser drops `<body>` and `<html>` tags within content, and makes an element of `</br>`,
  // so the number of tags can stay the same
  test.each([
    '<body onload="alert(1)">x</br>',
    '<html onclick="alert(1)">x</br>',
    '<body onpageshow="alert(1)"><table><tr><td>x</td></tr></table>',
    '<body onload="alert(1)"/><table><tr><td>x</td></tr></table>',
    'x</figcaption></figure><div>',
  ])('sanitizes %s', (caption) => {
    expect(sanitizeImageCaption(caption)).not.toMatch(/\son|<\/fig/i);
  });

  test.each(['a<br />b & c', '<a title="a b" href="/?a=1&b=2">c</a><br/>'])(
    'keeps %s as written',
    (caption) => {
      expect(sanitizeImageCaption(caption)).toBe(caption);
    },
  );
});
