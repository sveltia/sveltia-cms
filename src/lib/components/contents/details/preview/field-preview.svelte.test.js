import { createElement } from 'react';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { previews } from '$lib/components/contents/details/fields';
import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { highlightEditorField } from '$lib/services/contents/editor/fields';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import FieldPreview from './field-preview.svelte';

/**
 * @import { Field } from '$lib/types/public';
 */

vi.mock('$lib/services/contents/editor/fields', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  highlightEditorField: vi.fn(),
}));

/**
 * Render the preview of a field within a draft.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {Record<string, any>} [args.values] Flattened values in the current locale.
 * @param {string} [args.locale] Current locale.
 * @param {boolean} [args.i18nEnabled] Whether the collection has i18n enabled.
 * @param {boolean} [args.showLabel] Whether to show the label.
 * @returns {Promise<HTMLElement>} Container.
 */
const renderPreview = async ({
  fieldConfig,
  values = {},
  locale = 'en',
  i18nEnabled = false,
  showLabel = undefined,
}) => {
  const { container } = await renderWithDraft(FieldPreview, {
    draft: createMockDraft({
      fields: [fieldConfig],
      i18n: { i18nEnabled, defaultLocale: 'en', allLocales: i18nEnabled ? ['en', 'ja'] : ['en'] },
      values: { en: values, ...(i18nEnabled ? { ja: values } : {}) },
    }),
    props: {
      locale,
      keyPath: fieldConfig.name,
      typedKeyPath: fieldConfig.name,
      fieldConfig,
      showLabel,
    },
  });

  return container;
};

/**
 * Component that throws while it’s rendered, standing in for a field editor or preview with a bug.
 * @throws {TypeError} Always.
 */
const BrokenComponent = () => {
  throw new TypeError('boom');
};

describe('FieldPreview', () => {
  test('shows a message in place of a preview that fails, keeping the label', async () => {
    const { string } = previews;
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    previews.string = /** @type {any} */ (BrokenComponent);

    try {
      const container = await renderPreview({
        fieldConfig: { name: 'title', widget: 'string', label: 'Title' },
        values: { title: 'Hello' },
      });

      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/this field can’t be displayed\. .*boom/);
      expect(container.querySelector('h4')).toHaveTextContent('Title');
    } finally {
      previews.string = string;
      consoleErrorSpy.mockRestore();
    }
  });

  test('renders the preview for the field type under its label', async () => {
    const container = await renderPreview({
      fieldConfig: { name: 'title', widget: 'string', label: 'Title' },
      values: { title: 'Hello' },
    });

    const section = container.querySelector('section');

    expect(section).toHaveAttribute('data-field-type', 'string');
    expect(section).toHaveAttribute('data-key-path', 'title');
    expect(section?.querySelector('h4')).toHaveTextContent('Title');
    expect(section?.querySelector('p')).toHaveTextContent('Hello');
  });

  test('makes an image or an embedded video full-width on a small screen', async () => {
    // The default viewport of the component tests
    await page.viewport(414, 896);

    const container = await renderPreview({
      fieldConfig: { name: 'title', widget: 'string' },
      values: { title: 'Hello' },
    });

    const section = /** @type {HTMLElement} */ (container.querySelector('section'));

    container.classList.add('entry-preview');
    container.style.setProperty('--entry-preview-padding-inline', '16px');
    section.insertAdjacentHTML('beforeend', '<p id="image"><img alt=""></p>');
    section.insertAdjacentHTML('beforeend', '<p id="video"><iframe title="Video"></iframe></p>');

    /**
     * Get the inline margins of an element in the section.
     * @param {string} selector Selector.
     * @returns {string[]} Margins.
     */
    const getMargins = (selector) => {
      const style = getComputedStyle(/** @type {Element} */ (section.querySelector(selector)));

      return [style.marginInlineStart, style.marginInlineEnd];
    };

    expect(getMargins('#image')).toEqual(['-16px', '-16px']);
    expect(getMargins('#video')).toEqual(['-16px', '-16px']);
    // A paragraph of text keeps the padding
    expect(getMargins('p:not([id])')).not.toEqual(['-16px', '-16px']);
  });

  test('makes the YouTube player of a Video field full-width on a small screen', async () => {
    await page.viewport(414, 896);

    const container = await renderPreview({
      fieldConfig: { name: 'intro', widget: 'video' },
      values: { intro: 'dQw4w9WgXcQ' },
    });

    // The markup around a top-level field
    const parent = /** @type {HTMLElement} */ (container.parentElement);

    container.setAttribute('data-lazy-key-path', 'intro');
    parent.classList.add('entry-preview');
    parent.style.setProperty('--entry-preview-padding-inline', '16px');
    onTestFinished(() => parent.classList.remove('entry-preview'));

    await expect.poll(() => container.querySelector('section > p iframe')).not.toBeNull();

    const section = /** @type {HTMLElement} */ (container.querySelector('section'));
    const paragraph = /** @type {HTMLElement} */ (section.querySelector('p'));

    expect(getComputedStyle(paragraph).marginInlineStart).toBe('-16px');
    expect(getComputedStyle(section).overflow).toBe('visible');
  });

  test('tints only the innermost field under the pointer', async () => {
    const container = await renderPreview({
      fieldConfig: {
        name: 'author',
        widget: 'object',
        label: 'Author',
        fields: [{ name: 'name', widget: 'string', label: 'Name' }],
      },
      values: { 'author.name': 'Jane' },
    });

    container.classList.add('entry-preview');
    container.style.setProperty('--sui-color-background-hover', 'black');
    container.style.setProperty('--entry-preview-padding-inline', '16px');

    const outer = page.elementLocator(
      /** @type {Element} */ (container.querySelector('section[data-key-path="author"]')),
    );

    await expect
      .poll(() => container.querySelector('section[data-key-path="author.name"]'))
      .not.toBeNull();

    const inner = page.elementLocator(
      /** @type {Element} */ (container.querySelector('section[data-key-path="author.name"]')),
    );

    /**
     * Get the background color of a field preview.
     * @param {string} keyPath Key path of the field.
     * @returns {string} Color.
     */
    const getBackground = (keyPath) =>
      getComputedStyle(
        /** @type {Element} */ (container.querySelector(`section[data-key-path="${keyPath}"]`)),
      ).backgroundColor;

    await inner.hover();
    await expect.poll(() => getBackground('author.name')).toBe('color(srgb 0 0 0 / 0.5)');
    await expect.poll(() => getBackground('author')).toBe('rgba(0, 0, 0, 0)');

    await outer.getByRole('heading', { name: 'Author' }).hover();
    await expect.poll(() => getBackground('author')).toBe('color(srgb 0 0 0 / 0.5)');
    await expect.poll(() => getBackground('author.name')).toBe('rgba(0, 0, 0, 0)');

    // The subfields have the inline padding of their own, so the box has none
    expect(
      getComputedStyle(/** @type {Element} */ (container.querySelector('.items'))).paddingInline,
    ).toBe('0px');

    // A section in the content isn’t a field, so the field around it is tinted, and it isn’t padded
    // like a field
    container
      .querySelector('section[data-key-path="author.name"]')
      ?.insertAdjacentHTML('beforeend', '<section id="content">Content</section>');
    await page.getByText('Content', { exact: true }).hover();
    await expect.poll(() => getBackground('author.name')).toBe('color(srgb 0 0 0 / 0.5)');
    expect(
      getComputedStyle(/** @type {Element} */ (container.querySelector('#content')))
        .backgroundColor,
    ).toBe('rgba(0, 0, 0, 0)');
    expect(
      getComputedStyle(/** @type {Element} */ (container.querySelector('#content'))).paddingInline,
    ).toBe('0px');
  });

  test('falls back to the field name as the label, or hides it', async () => {
    expect(
      (await renderPreview({ fieldConfig: { name: 'title', widget: 'string' } })).querySelector(
        'h4',
      ),
    ).toHaveTextContent('title');
    expect(
      (
        await renderPreview({
          fieldConfig: { name: 'title', widget: 'string' },
          showLabel: false,
        })
      ).querySelector('h4'),
    ).toBeNull();
  });

  test('shows the label in the locale of the pane', async () => {
    const container = await renderPreview({
      fieldConfig: {
        name: 'title',
        widget: 'string',
        i18n: true,
        label: 'Title',
        label_localized: { ja: 'タイトル' },
      },
      values: { title: 'Hello' },
      locale: 'ja',
      i18nEnabled: true,
    });

    expect(container.querySelector('h4')).toHaveTextContent('タイトル');
  });

  test('passes the items of a multi-value field', async () => {
    const container = await renderPreview({
      fieldConfig: { name: 'tags', widget: 'list' },
      values: { 'tags.0': 'a', 'tags.1': 'b' },
    });

    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['a', 'b']);
  });

  test('renders nothing for a hidden field or a field without preview', async () => {
    expect(
      (await renderPreview({ fieldConfig: { name: 'secret', widget: 'hidden' } })).children,
    ).toHaveLength(0);
    expect(
      (await renderPreview({ fieldConfig: { name: 'title', widget: 'string', preview: false } }))
        .children,
    ).toHaveLength(0);
  });

  test('renders nothing without a field configuration', async () => {
    const { container } = await renderWithDraft(FieldPreview, {
      draft: createMockDraft({
        fields: [{ name: 'title', widget: 'string' }],
        values: { en: { title: 'Hello' } },
      }),
      props: {
        locale: 'en',
        keyPath: 'missing',
        typedKeyPath: 'missing',
        fieldConfig: /** @type {any} */ (undefined),
      },
    });

    expect(container.querySelector('section')).toBeNull();
  });

  test('renders a non-translatable field in the default locale only', async () => {
    /** @type {Field} */
    const fieldConfig = { name: 'title', widget: 'string', i18n: false };

    expect(
      (await renderPreview({ fieldConfig, locale: 'en', i18nEnabled: true })).children,
    ).toHaveLength(1);
    expect(
      (await renderPreview({ fieldConfig, locale: 'ja', i18nEnabled: true })).children,
    ).toHaveLength(0);
    expect(
      (
        await renderPreview({
          fieldConfig: { ...fieldConfig, i18n: 'duplicate' },
          locale: 'ja',
          i18nEnabled: true,
        })
      ).children,
    ).toHaveLength(1);
  });

  test('renders a subfield duplicated along with its ancestor in another locale', async () => {
    /** @type {Field} */
    const venueField = {
      name: 'venue',
      widget: 'object',
      i18n: 'duplicate',
      fields: [{ name: 'name', widget: 'string', label: 'Name' }],
    };

    // The ancestors of a subfield are looked up in the configuration
    await initTestConfig({
      i18n: { structure: 'multiple_files', locales: ['en', 'ja'], default_locale: 'en' },
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          i18n: true,
          fields: [venueField],
        },
      ],
    });

    const { container } = await renderWithDraft(FieldPreview, {
      draft: createMockDraft({
        fields: [venueField],
        i18n: { i18nEnabled: true, defaultLocale: 'en', allLocales: ['en', 'ja'] },
        values: { en: { 'venue.name': 'Hall' }, ja: { 'venue.name': 'Hall' } },
      }),
      props: {
        locale: 'ja',
        keyPath: 'venue.name',
        typedKeyPath: 'venue.name',
        fieldConfig: /** @type {any} */ (venueField).fields[0],
      },
    });

    // Like the editor, which shows it read-only, rather than leaving the Object field empty
    expect(container.children).toHaveLength(1);
    await expect.element(page.getByText('Hall')).toBeVisible();
  });

  test('highlights the editor field when clicked', async () => {
    const container = await renderPreview({
      fieldConfig: { name: 'title', widget: 'string' },
      values: { title: 'Hello' },
    });

    const section = page.elementLocator(
      /** @type {HTMLElement} */ (container.querySelector('section')),
    );

    await section.click();
    expect(highlightEditorField).toHaveBeenCalledWith({ locale: 'en', keyPath: 'title' });
  });

  test('is neither a tab stop nor an unnamed group', async () => {
    const container = await renderPreview({
      fieldConfig: { name: 'title', widget: 'string', label: 'Title' },
      values: { title: 'Hello' },
    });

    const section = /** @type {HTMLElement} */ (container.querySelector('section'));

    expect(section.tabIndex).toBe(-1);
    expect(page.getByRole('group').elements()).toHaveLength(0);
    await expect.element(page.getByRole('heading', { name: 'Title' })).toBeVisible();
  });

  test('leaves selected text alone instead of highlighting the editor field', async () => {
    const container = await renderPreview({
      fieldConfig: { name: 'title', widget: 'string' },
      values: { title: 'Hello world' },
    });

    const section = /** @type {HTMLElement} */ (container.querySelector('section'));
    const label = /** @type {HTMLElement} */ (section.querySelector('h4'));
    const text = /** @type {Text} */ (page.getByText('Hello world').element().firstChild);
    const selection = /** @type {Selection} */ (window.getSelection());

    /**
     * Press the mouse button on an element and release it, selecting text in between if a range
     * is given, as the browser does.
     * @param {HTMLElement} element Element.
     * @param {[number, number]} [range] Start and end offsets of the text to select.
     */
    const click = (element, range) => {
      element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, view: window }));

      if (range) {
        selection.setBaseAndExtent(text, range[0], text, range[1]);
      }

      element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, view: window }));
    };

    try {
      // A drag to select text
      click(section, [0, 5]);

      expect(highlightEditorField).not.toHaveBeenCalled();
      expect(selection.toString()).toBe('Hello');

      // A click on the non-selectable label or the space around the text keeps the selection, but
      // still highlights the field
      click(label);
      click(section);

      expect(highlightEditorField).toHaveBeenCalledTimes(2);
      expect(highlightEditorField).toHaveBeenCalledWith({ locale: 'en', keyPath: 'title' });
      expect(selection.toString()).toBe('Hello');
    } finally {
      selection.removeAllRanges();
    }
  });

  test('renders a custom field type with its own preview', async () => {
    const preview = vi.fn(({ value }) => `Custom: ${value}`);

    customFieldTypeRegistry.set('rating', /** @type {any} */ ({ preview }));

    try {
      const container = await renderPreview({
        fieldConfig: /** @type {any} */ ({ name: 'stars', widget: 'rating' }),
        values: { stars: 5 },
      });

      await expect.poll(() => container.textContent?.trim()).toMatch(/^stars\s*Custom: 5$/);

      // A custom field type without a preview shows nothing
      customFieldTypeRegistry.set('rating', /** @type {any} */ ({}));

      const another = await renderPreview({
        fieldConfig: /** @type {any} */ ({ name: 'stars', widget: 'rating' }),
        values: { stars: 5 },
      });

      await expect.poll(() => another.textContent?.trim()).toBe('stars');
    } finally {
      customFieldTypeRegistry.delete('rating');
    }
  });
});

describe('FieldPreview with the unset_optional_fields option', () => {
  test('shows nothing for a field left unset', async () => {
    await initTestConfig({ output: { unset_optional_fields: true } });

    const container = await renderPreview({
      fieldConfig: { name: 'featured', widget: 'boolean', label: 'Featured', required: false },
    });

    expect(container.querySelector('section')).toBeNull();
  });
});

describe('FieldPreview with a condition', () => {
  /** @type {Field} */
  const fieldConfig = {
    name: 'note',
    widget: 'string',
    label: 'Note',
    condition: { field: 'show', eq: true },
  };

  test('renders nothing while the condition isn’t met', async () => {
    const draft = createMockDraft({
      fields: [{ name: 'show', widget: 'boolean' }, fieldConfig],
      i18n: { i18nEnabled: false, defaultLocale: 'en', allLocales: ['en'] },
      values: { en: { show: false, note: 'Hidden words' } },
    });

    await renderWithDraft(FieldPreview, {
      draft,
      props: { locale: 'en', keyPath: 'note', typedKeyPath: 'note', fieldConfig },
    });

    await expect.element(page.getByText('Hidden words')).not.toBeInTheDocument();

    draft.currentValues.en.show = true;
    await expect.element(page.getByText('Hidden words')).toBeInTheDocument();
  });
});

describe('FieldPreview with a custom preview', () => {
  test('lets a custom preview change the value and be interacted with', async () => {
    const noteField = /** @type {any} */ ({ name: 'note', widget: 'editable-preview' });

    /**
     * A preview with controls.
     * @param {any} props Props.
     * @returns {any} React element.
     */
    const preview = ({ value, onChange }) => {
      /**
       * Change the value.
       */
      const onClick = () => {
        onChange('clicked');
      };

      return createElement(
        'div',
        null,
        createElement('p', null, `Value: ${value}`),
        createElement('button', { type: 'button', onClick }, 'Set'),
        createElement('input', { 'aria-label': 'Draft note', defaultValue: '' }),
        createElement('span', { role: 'slider', tabIndex: 0 }, 'Slide'),
        createElement('a', { href: '#top' }, 'Link'),
      );
    };

    customFieldTypeRegistry.set('editable-preview', /** @type {any} */ ({ preview }));

    try {
      await initTestConfig({
        collections: [
          { name: 'posts', label: 'Posts', folder: 'content/posts', fields: [noteField] },
        ],
      });

      await renderPreview({ fieldConfig: noteField, values: { note: 'old' } });
      await expect.element(page.getByText('Value: old')).toBeVisible();

      await page.getByRole('button', { name: 'Set' }).click();
      await expect.element(page.getByText('Value: clicked')).toBeVisible();
      await page.getByRole('textbox', { name: 'Draft note' }).click();
      await page.getByRole('slider').click();
      expect(highlightEditorField).not.toHaveBeenCalled();

      // The text and links of the preview still highlight the field
      await page.getByText('Value: clicked').click();
      await page.getByRole('link', { name: 'Link' }).click();
      expect(highlightEditorField).toHaveBeenCalledTimes(2);
    } finally {
      customFieldTypeRegistry.delete('editable-preview');
    }
  });
});
