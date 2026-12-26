import { createElement } from 'react';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { editors } from '$lib/components/contents/details/fields';
import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { expandSeoField } from '$lib/services/config/seo-fields';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import FieldEditor from './field-editor.svelte';

/**
 * @import { EntryDraft } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Render the editor of a field within a draft.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {Record<string, any>} [args.values] Flattened values in the current locale.
 * @param {string} [args.locale] Current locale.
 * @param {boolean} [args.i18nEnabled] Whether the collection has i18n enabled.
 * @param {string[]} [args.locales] Locales, when i18n is enabled.
 * @param {boolean} [args.fallbackPlaceholders] Whether the `fallback_placeholders` i18n option is
 * enabled.
 * @param {Partial<EntryDraft>} [args.draft] Extra draft properties.
 * @returns {Promise<{ container: HTMLElement, draft: any }>} Container and draft.
 */
const renderEditor = async ({
  fieldConfig,
  values = {},
  locale = 'en',
  i18nEnabled = false,
  locales = ['en', 'ja'],
  fallbackPlaceholders = false,
  draft: draftProps = {},
}) => {
  const allLocales = i18nEnabled ? locales : ['en'];

  const draft = createMockDraft({
    fields: [fieldConfig],
    i18n: { i18nEnabled, defaultLocale: 'en', allLocales, fallbackPlaceholders },
    values: Object.fromEntries(allLocales.map((l) => [l, l === 'en' ? values : {}])),
    draft: draftProps,
  });

  const { container } = await renderWithDraft(FieldEditor, {
    draft,
    props: { locale, keyPath: fieldConfig.name, typedKeyPath: fieldConfig.name, fieldConfig },
  });

  return { container, draft };
};

/**
 * Component that throws while it’s rendered, standing in for a field editor or preview with a bug.
 * @throws {TypeError} Always.
 */
const BrokenComponent = () => {
  throw new TypeError('boom');
};

describe('FieldEditor', () => {
  test('shows a message in place of an editor that fails, keeping the header', async () => {
    const { string } = editors;
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    editors.string = /** @type {any} */ (BrokenComponent);

    try {
      const { container } = await renderEditor({
        fieldConfig: { name: 'title', widget: 'string', label: 'Title' },
      });

      const group = page.getByRole('group', { name: /“.Title.” Field/ });

      await expect
        .element(group.getByRole('alert'))
        .toMatchTextContent(/this field can’t be displayed\. .*boom/);
      expect(container.querySelector('h4')).toHaveTextContent('Title');
    } finally {
      editors.string = string;
      consoleErrorSpy.mockRestore();
    }
  });

  test('renders the editor for the field type under a labelled header', async () => {
    const { container } = await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', label: 'Title', hint: 'Keep it *short*' },
      values: { title: 'Hello' },
    });

    const group = page.getByRole('group', { name: /“.Title.” Field/ });

    await expect.element(group).toHaveAttribute('data-field-type', 'string');
    await expect.element(group).toHaveAttribute('data-key-path', 'title');
    await expect.element(group.getByRole('textbox')).toHaveValue('Hello');
    await expect
      .element(group.getByRole('textbox'))
      .toHaveAttribute('aria-labelledby', container.querySelector('h4')?.id ?? '');
    expect(container.querySelector('h4')).toHaveTextContent('Title');
    expect(container.querySelector('.required')).toHaveTextContent('*');
    expect(container.querySelector('.hint')?.innerHTML).toBe('Keep it <em>short</em>');
    // The label and the hint can be selected to copy
    expect(container.querySelector('h4')).toHaveClass('selectable-text');
    expect(container.querySelector('.hint')?.parentElement).toHaveClass(
      'footer',
      'selectable-text',
    );
  });

  test('shows the label and hint in the locale of the pane', async () => {
    /** @type {Field} */
    const fieldConfig = {
      name: 'title',
      widget: 'string',
      i18n: true,
      label: 'Title',
      label_localized: { ja: 'タイトル' },
      hint: 'Keep it short',
      hint_localized: { ja: '短くしてください' },
    };

    const { container } = await renderEditor({ fieldConfig, locale: 'ja', i18nEnabled: true });

    await expect.element(page.getByRole('group', { name: /“.タイトル.” Field/ })).toBeVisible();
    expect(container.querySelector('.hint')).toHaveTextContent('短くしてください');

    // The default locale has no localized values, so the options themselves are used
    const { container: container2 } = await renderEditor({ fieldConfig, i18nEnabled: true });

    expect(container2.querySelector('h4')).toHaveTextContent('Title');
    expect(container2.querySelector('.hint')).toHaveTextContent('Keep it short');
  });

  test('writes an edited value to the draft', async () => {
    const { draft } = await renderEditor({
      fieldConfig: { name: 'title', widget: 'string' },
      values: { title: 'Hello' },
    });

    await page.getByRole('textbox').fill('Hi');

    await expect.poll(() => draft.currentValues.en.title).toBe('Hi');
  });

  test('marks an optional field without showing its comment', async () => {
    const { container } = await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', required: false, comment: 'Optional' },
    });

    expect(container.querySelector('.required')).toBeNull();
    // Like Netlify/Decap CMS, a comment is written to the YAML file rather than shown in the UI
    expect(container).not.toHaveTextContent('Optional');
    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-required', 'false');
  });

  test('shows the prefix, suffix and extra labels around the input', async () => {
    const { container } = await renderEditor({
      fieldConfig: {
        name: 'handle',
        widget: 'string',
        prefix: '@',
        suffix: '.eth',
        before_input: 'Owner:',
        after_input: '(ENS)',
      },
    });

    expect(container.querySelector('.before-input')).toHaveTextContent('Owner:');
    expect(container.querySelector('.prefix')).toHaveTextContent('@');
    expect(container.querySelector('.suffix')).toHaveTextContent('.eth');
    expect(container.querySelector('.after-input')).toHaveTextContent('(ENS)');
    expect(container.querySelector('.field-wrapper')).toHaveClass('has-extra-labels');
  });

  test('shows a validation error', async () => {
    const { container } = await renderEditor({
      fieldConfig: { name: 'title', widget: 'string' },
      draft: {
        validities: { en: { title: { valid: false, valueMissing: true } } },
        validationMessages: { en: { title: ['This field is required.'] } },
      },
    });

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('error This field is required.');
    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    await expect
      .element(page.getByRole('textbox'))
      .toHaveAttribute('aria-errormessage', container.querySelector('[role="alert"]')?.id ?? '');
  });

  test('reverts the changes from the field options', async () => {
    const { draft } = await renderEditor({
      fieldConfig: { name: 'title', widget: 'string' },
      values: { title: 'Hello' },
    });

    const optionsButton = page.getByRole('button', { name: 'Show Field Options' });

    await optionsButton.click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');
    await page.getByRole('textbox').fill('Hi');
    await expect.poll(() => draft.currentValues.en.title).toBe('Hi');

    await optionsButton.click();
    await page.getByRole('menuitem', { name: 'Revert Changes' }).click();

    await expect.poll(() => draft.currentValues.en.title).toBe('Hello');
    await expect.element(page.getByRole('textbox')).toHaveValue('Hello');
  });

  test('clears a field with multiple inputs from the field options', async () => {
    const { draft } = await renderEditor({
      fieldConfig: { name: 'tags', widget: 'list' },
      values: { 'tags.0': 'a', 'tags.1': 'b' },
    });

    const optionsButton = page.getByRole('button', { name: 'Show Field Options' });

    await optionsButton.click();
    await page.getByRole('menuitem', { name: 'Clear' }).click();
    await expect.poll(() => draft.currentValues.en).toEqual({ tags: [] });
    await expect.element(page.getByRole('textbox')).toHaveValue('');

    // There’s nothing left to clear, but the change can be reverted
    await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
    await optionsButton.click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Clear' }))
      .toHaveAttribute('aria-disabled', 'true');
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'false');
  });

  test('clears a KeyValue field, leaving a blank row', async () => {
    const { draft } = await renderEditor({
      fieldConfig: { name: 'meta', widget: 'keyvalue' },
      values: { 'meta.a': '1', 'meta.b': '2' },
    });

    await page.getByRole('button', { name: 'Show Field Options' }).click();
    await page.getByRole('menuitem', { name: 'Clear' }).click();

    await expect.poll(() => draft.currentValues.en).toEqual({ meta: null });
    await expect.element(page.getByRole('textbox', { name: 'Key' })).toHaveValue('');
    await expect.element(page.getByRole('textbox', { name: 'Value' })).toHaveValue('');
  });

  test('restores the default value of a field from the field options', async () => {
    const { draft } = await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', default: 'Untitled' },
      values: { title: 'Hi' },
    });

    const optionsButton = page.getByRole('button', { name: 'Show Field Options' });

    await optionsButton.click();
    // Every field can be cleared as well, with no separator above the items when nothing precedes
    await expect.element(page.getByRole('menuitem', { name: 'Clear' })).toBeVisible();
    expect(document.querySelectorAll('[role="menu"] [role="separator"]')).toHaveLength(0);
    await page.getByRole('menuitem', { name: 'Restore Default' }).click();
    await expect.poll(() => draft.currentValues.en.title).toBe('Untitled');

    await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
    await optionsButton.click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Restore Default' }))
      .toHaveAttribute('aria-disabled', 'true');
  });

  test('doesn’t offer to clear a KeyValue field whose keys follow the default locale', async () => {
    await renderEditor({
      fieldConfig: { name: 'meta', widget: 'keyvalue', i18n: 'duplicate_keys' },
      locale: 'ja',
      i18nEnabled: true,
    });

    await page.getByRole('button', { name: 'Show Field Options' }).click();
    await expect.element(page.getByRole('menuitem', { name: 'Revert Changes' })).toBeVisible();
    expect(page.getByRole('menuitem', { name: 'Clear' }).elements()).toHaveLength(0);
  });

  test('renders nothing for a hidden field or a non-translatable field in another locale', async () => {
    expect(
      (await renderEditor({ fieldConfig: { name: 'secret', widget: 'hidden' } })).container
        .children,
    ).toHaveLength(0);
    expect(
      (
        await renderEditor({
          fieldConfig: { name: 'title', widget: 'string', i18n: false },
          locale: 'ja',
          i18nEnabled: true,
        })
      ).container.children,
    ).toHaveLength(0);
  });

  test('locks a field duplicated from the default locale', async () => {
    await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', i18n: 'duplicate' },
      locale: 'ja',
      i18nEnabled: true,
    });

    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
    // Nothing can be copied or reverted
    expect(page.getByRole('button', { name: 'Show Field Options' }).elements()).toHaveLength(0);
  });

  test('can’t add an optional Object field duplicated from the default locale', async () => {
    await renderEditor({
      fieldConfig: {
        name: 'author',
        widget: 'object',
        required: false,
        i18n: 'duplicate',
        fields: [{ name: 'name', widget: 'string' }],
      },
      locale: 'ja',
      i18nEnabled: true,
    });

    await expect.element(page.getByRole('checkbox', { name: /Add\W+author/ })).toBeDisabled();
  });

  test('locks every field of a read-only entry', async () => {
    const fieldConfig = { name: 'title', widget: 'string', i18n: true };

    const draft = createMockDraft({
      fields: [fieldConfig],
      i18n: { i18nEnabled: true, defaultLocale: 'en', allLocales: ['en', 'ja'] },
      values: { en: { title: 'Hello' }, ja: {} },
    });

    // The collection is a static property of the draft, so the flag is set on the object itself
    /** @type {any} */ (draft.collection).readonly = true;

    await renderWithDraft(FieldEditor, {
      draft,
      props: { locale: 'en', keyPath: 'title', typedKeyPath: 'title', fieldConfig },
    });

    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
    // Nothing can be translated, copied or reverted
    expect(page.getByRole('button', { name: /Translate/ }).elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Show Field Options' }).elements()).toHaveLength(0);
  });

  test('locks a UUID field unless the `readonly` option unlocks it', async () => {
    await renderEditor({
      fieldConfig: { name: 'id', widget: 'uuid' },
      values: { id: 'abc' },
    });

    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');

    const { container } = await renderEditor({
      fieldConfig: { name: 'key', widget: 'uuid', readonly: false },
      values: { key: 'def' },
    });

    await expect
      .element(/** @type {HTMLElement} */ (container.querySelector('[role="textbox"], input')))
      .not.toHaveAttribute('aria-readonly', 'true');
  });

  test('lets the `read_only` option unlock a UUID field, but not a locked one', async () => {
    /** @type {Field} */
    const fieldConfig = { name: 'id', widget: 'uuid', read_only: false };
    const { container } = await renderEditor({ fieldConfig, values: { id: 'abc' } });

    await expect
      .element(/** @type {HTMLElement} */ (container.querySelector('[role="textbox"], input')))
      .not.toHaveAttribute('aria-readonly', 'true');

    const draft = createMockDraft({
      fields: [fieldConfig],
      i18n: { i18nEnabled: false, defaultLocale: 'en', allLocales: ['en'] },
      values: { en: { id: 'def' } },
    });

    /** @type {any} */ (draft.collection).readonly = true;

    const { container: locked } = await renderWithDraft(FieldEditor, {
      draft,
      props: { locale: 'en', keyPath: 'id', typedKeyPath: 'id', fieldConfig },
    });

    await expect
      .element(/** @type {HTMLElement} */ (locked.querySelector('[role="textbox"], input')))
      .toHaveAttribute('aria-readonly', 'true');
  });

  test.each([
    [
      'List',
      { name: 'items', widget: 'list', fields: [{ name: 'name', widget: 'string' }] },
      { 'items.0.name': 'Hello' },
    ],
    [
      'Object',
      { name: 'author', widget: 'object', fields: [{ name: 'name', widget: 'string' }] },
      { 'author.name': 'Hello' },
    ],
  ])('locks the subfields of a read-only %s field', async (_type, config, values) => {
    // A subfield can’t opt out of it
    const fieldConfig = /** @type {Field} */ ({
      ...config,
      readonly: true,
      fields: [{ name: 'name', widget: 'string', readonly: false }],
    });

    await renderEditor({ fieldConfig, values });

    await expect.element(page.getByRole('textbox')).toHaveValue('Hello');
    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
  });

  test('compares against nothing in a locale that was enabled later', async () => {
    // The original values only cover the locales enabled when the draft was created
    const draft = { originalValues: { en: {} } };

    await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', i18n: true },
      locale: 'ja',
      i18nEnabled: true,
      draft,
    });

    const optionsButton = page.getByRole('button', { name: 'Show Field Options' });

    // A value entered there has no original value to match, so it can be reverted
    await page.getByRole('textbox').fill('Konnichiwa');
    await optionsButton.click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'false');
    await userEvent.keyboard('{Escape}');

    await renderEditor({
      fieldConfig: { name: 'tags', widget: 'list', i18n: true },
      locale: 'ja',
      i18nEnabled: true,
      draft,
    });
    await optionsButton.nth(1).click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');

    await renderEditor({
      fieldConfig: {
        name: 'colors',
        widget: 'select',
        multiple: true,
        options: ['red'],
        i18n: true,
      },
      locale: 'ja',
      i18nEnabled: true,
      draft,
    });
    await optionsButton.nth(2).click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'true');
  });

  test('hides the compute field but keeps it in the DOM', async () => {
    const { container } = await renderEditor({
      fieldConfig: { name: 'slug', widget: 'compute', value: '{{title}}' },
    });

    expect(container.querySelector('section')).toHaveAttribute('hidden');
  });

  test('hides a DateTime field set automatically on save while the entry is new', async () => {
    const { container } = await renderEditor({
      fieldConfig: { name: 'updated', widget: 'datetime', auto_now: true },
      values: { updated: '' },
    });

    expect(container.querySelector('section')).toHaveAttribute('hidden');
  });

  test('shows a DateTime field set automatically on save as text once saved', async () => {
    const { container } = await renderEditor({
      fieldConfig: {
        name: 'created',
        label: 'Created',
        widget: 'datetime',
        input_timezone: 'utc',
        auto_now: ['create'],
      },
      values: { created: '2026-09-28T12:34:56Z' },
      draft: { isNew: false },
    });

    const group = page.getByRole('group', { name: /“.Created.” Field/ });

    await expect.element(group).toBeVisible();
    await expect.element(group).toMatchTextContent('Sep 28, 2026, 12:34 PM — UTC');
    expect(container.querySelector('input')).toBeNull();
    // Nothing to fill in, so it isn’t marked as required
    expect(container.querySelector('.required')).toBeNull();
  });

  test('hides a Number field numbered automatically on save while the entry is new', async () => {
    const { container } = await renderEditor({
      fieldConfig: { name: 'number', widget: 'number', auto_increment: true },
      values: { number: null },
    });

    expect(container.querySelector('section')).toHaveAttribute('hidden');
  });

  test('shows a Number field numbered automatically on save as read-only once saved', async () => {
    const { container } = await renderEditor({
      fieldConfig: {
        name: 'number',
        label: 'Number',
        widget: 'number',
        required: true,
        auto_increment: true,
      },
      values: { number: 42 },
      draft: { isNew: false },
    });

    const group = page.getByRole('group', { name: /“.Number.” Field/ });

    await expect.element(group).toBeVisible();
    await expect.element(group.getByRole('spinbutton')).toHaveValue('42');
    await expect.element(group.getByRole('spinbutton')).toHaveAttribute('aria-readonly', 'true');
    // Nothing to fill in, so it isn’t marked as required
    expect(container.querySelector('.required')).toBeNull();
  });

  test('ignores `auto_increment` on a Number field in a rich text editor component', async () => {
    const draft = createMockDraft({
      fields: [{ name: 'body', widget: 'richtext' }],
      i18n: { i18nEnabled: false, defaultLocale: 'en', allLocales: ['en'] },
      values: { en: {} },
    });

    await renderWithDraft(FieldEditor, {
      draft,
      props: {
        locale: 'en',
        keyPath: 'number',
        typedKeyPath: 'number',
        fieldConfig: { name: 'number', label: 'Number', widget: 'number', auto_increment: true },
        context: 'rich-text-editor-component',
        valueStoreKey: 'extraValues',
      },
    });

    await expect.element(page.getByRole('spinbutton')).toBeVisible();
    await expect.element(page.getByRole('spinbutton')).not.toHaveAttribute('aria-readonly', 'true');
  });

  test('ignores `auto_now` on a DateTime field in a rich text editor component', async () => {
    const draft = createMockDraft({
      fields: [{ name: 'body', widget: 'richtext' }],
      i18n: { i18nEnabled: false, defaultLocale: 'en', allLocales: ['en'] },
      values: { en: {} },
    });

    await renderWithDraft(FieldEditor, {
      draft,
      props: {
        locale: 'en',
        keyPath: 'published',
        typedKeyPath: 'published',
        fieldConfig: { name: 'published', label: 'Published', widget: 'datetime', auto_now: true },
        context: 'rich-text-editor-component',
        valueStoreKey: 'extraValues',
      },
    });

    // The field isn’t set on save there, so it stays an editable input, shown even in a new entry
    await expect.element(page.getByRole('textbox')).toBeVisible();
    await expect.element(page.getByRole('textbox')).not.toHaveAttribute('aria-readonly', 'true');
  });

  test('ignores `auto_now` under a single-subfield List in a rich text editor component', async () => {
    const draft = createMockDraft({
      fields: [{ name: 'body', widget: 'richtext' }],
      i18n: { i18nEnabled: false, defaultLocale: 'en', allLocales: ['en'] },
      values: { en: {} },
      draft: { extraValues: { en: { 'body:c1:dates.0': '' } } },
    });

    // The List gives its only subfield a context of its own, which mustn’t hide the component
    await renderWithDraft(FieldEditor, {
      draft,
      props: {
        locale: 'en',
        keyPath: 'body:c1:dates',
        typedKeyPath: 'body:c1:dates',
        fieldConfig: {
          name: 'dates',
          label: 'Dates',
          widget: 'list',
          field: { name: 'date', label: 'Date', widget: 'datetime', auto_now: true },
        },
        context: 'rich-text-editor-component',
        valueStoreKey: 'extraValues',
      },
    });

    await expect.element(page.getByRole('textbox')).toBeVisible();
    await expect.element(page.getByRole('textbox')).not.toHaveAttribute('aria-readonly', 'true');
  });

  test('warns about an unsupported field type', async () => {
    await renderEditor({
      fieldConfig: /** @type {any} */ ({ name: 'stars', widget: 'rating' }),
    });

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('warning Warning Unsupported field type: \u2068rating\u2069');
  });

  test('offers to copy a translatable field from the other locales', async () => {
    await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', i18n: true },
      locale: 'ja',
      i18nEnabled: true,
      values: { title: 'Hello' },
    });

    await page.getByRole('button', { name: 'Show Field Options' }).click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Copy from \u2068English\u2069' }))
      .toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    // The locales are grouped in a submenu when there are several
    await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', i18n: true },
      locale: 'ja',
      i18nEnabled: true,
      locales: ['en', 'ja', 'fr'],
      values: { title: 'Hello' },
    });

    await page.getByRole('button', { name: 'Show Field Options' }).nth(1).click();

    const parent = page.getByRole('menuitem', { name: 'Copy from…' });

    await expect.element(parent).toBeInTheDocument();
    await parent.click();
    await expect.element(page.getByRole('menuitem', { name: 'English' })).toBeInTheDocument();
  });

  test('shows the default locale’s value in an empty optional field in another locale', async () => {
    const { draft } = await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', i18n: true, required: false },
      locale: 'ja',
      i18nEnabled: true,
      fallbackPlaceholders: true,
      values: { title: 'Hello' },
    });

    const input = page.getByRole('textbox');

    await expect.element(input).toHaveValue('');
    await expect.element(input).toHaveAttribute('placeholder', 'Hello');

    // The hint follows the default locale’s value
    draft.currentValues.en.title = 'Hi';
    await expect.element(input).toHaveAttribute('placeholder', 'Hi');

    // A value of the locale’s own replaces the hint, which isn’t copied into the draft
    await input.fill('Konnichiwa');
    await expect.poll(() => draft.currentValues.ja.title).toBe('Konnichiwa');
    await expect.element(input).not.toHaveAttribute('placeholder');
  });

  test('shows and measures what the site falls back to in an empty SEO property', async () => {
    const [fieldConfig] = expandSeoField({ name: 'seo', widget: 'seo' }).fields;

    const { container, draft } = await renderEditor({
      // The field is rendered on its own, so the entry’s title has to have another name
      fieldConfig: /** @type {any} */ ({ ...fieldConfig, fallback: 'heading' }),
      values: { heading: 'a'.repeat(55) },
    });

    const input = page.getByRole('textbox');

    await expect.element(input).toHaveAttribute('placeholder', 'a'.repeat(55));
    expect(container).toMatchTextContent(/Good length/);

    await input.fill('Hello');
    await expect.poll(() => draft.currentValues.en.title).toBe('Hello');
    await expect.element(input).not.toHaveAttribute('placeholder');
    await expect.element(container).toMatchTextContent(/Too short/);
  });

  test('shows a button to generate an SEO property with the `use_ai` option', async () => {
    const [titleField, descriptionField] = expandSeoField({
      name: 'seo',
      widget: 'seo',
      fields: [{ name: 'title', use_ai: true }, 'description'],
    }).fields;

    await renderEditor({ fieldConfig: titleField });
    await expect
      .element(page.getByRole('button', { name: 'Generate \u2068Title\u2069 with AI' }))
      .toBeDisabled();

    await renderEditor({ fieldConfig: descriptionField });
    expect(page.getByRole('button', { name: /Generate/ }).elements()).toHaveLength(1);

    await renderEditor({ fieldConfig: { ...titleField, readonly: true } });
    expect(page.getByRole('button', { name: /Generate/ }).elements()).toHaveLength(1);
  });

  test('shows the default locale’s value in an empty Text or Number field', async () => {
    await renderEditor({
      fieldConfig: { name: 'body', widget: 'text', i18n: true, required: false },
      locale: 'ja',
      i18nEnabled: true,
      fallbackPlaceholders: true,
      values: { body: 'Hello' },
    });

    await expect.element(page.getByRole('textbox')).toHaveAttribute('placeholder', 'Hello');

    await renderEditor({
      fieldConfig: { name: 'count', widget: 'number', i18n: true, required: false },
      locale: 'ja',
      i18nEnabled: true,
      fallbackPlaceholders: true,
      values: { count: 3 },
    });

    await expect.element(page.getByRole('spinbutton')).toHaveAttribute('placeholder', '3');
  });

  test('shows no hint in a read-only field, where it would read like a saved value', async () => {
    const fieldConfig = { name: 'title', widget: 'string', i18n: true, required: false };

    const draft = createMockDraft({
      fields: [fieldConfig],
      i18n: {
        i18nEnabled: true,
        defaultLocale: 'en',
        allLocales: ['en', 'ja'],
        fallbackPlaceholders: true,
      },
      values: { en: { title: 'Hello' }, ja: {} },
    });

    /** @type {any} */ (draft.collection).readonly = true;

    await renderWithDraft(FieldEditor, {
      draft,
      props: { locale: 'ja', keyPath: 'title', typedKeyPath: 'title', fieldConfig },
    });

    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
    await expect.element(page.getByRole('textbox')).not.toHaveAttribute('placeholder');
  });

  test('shows no hint without the `fallback_placeholders` option', async () => {
    await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', i18n: true, required: false },
      locale: 'ja',
      i18nEnabled: true,
      values: { title: 'Hello' },
    });

    await expect.element(page.getByRole('textbox')).not.toHaveAttribute('placeholder');
  });

  test('shows no hint in a required field, which can’t be saved empty', async () => {
    await renderEditor({
      fieldConfig: { name: 'title', widget: 'string', i18n: true },
      locale: 'ja',
      i18nEnabled: true,
      fallbackPlaceholders: true,
      values: { title: 'Hello' },
    });

    await expect.element(page.getByRole('textbox')).not.toHaveAttribute('placeholder');
  });

  test('compares the items of a list field to tell whether it has changed', async () => {
    const { draft } = await renderEditor({
      fieldConfig: { name: 'tags', widget: 'list' },
      values: { 'tags.0': 'a', 'tags.1': 'b' },
    });

    await page.getByRole('button', { name: 'Show Field Options' }).click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');

    draft.currentValues.en['tags.1'] = 'c';
    await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
    await page.getByRole('button', { name: 'Show Field Options' }).click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'false');
  });

  test('compares the subfields of an object field to tell whether it has changed', async () => {
    const { draft } = await renderEditor({
      fieldConfig: {
        name: 'author',
        widget: 'object',
        label: 'Author',
        fields: [{ name: 'name', widget: 'string', label: 'Name' }],
      },
      values: { 'author.name': 'Alice' },
    });

    const optionsButton = page
      .getByRole('group', { name: /“.Author.” Field/ })
      .getByRole('button', { name: 'Show Field Options' })
      .first();

    await optionsButton.click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');

    await page.getByRole('textbox').fill('Bob');
    await expect.poll(() => draft.currentValues.en['author.name']).toBe('Bob');
    await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
    await optionsButton.click();
    await page.getByRole('menuitem', { name: 'Revert Changes' }).click();

    await expect.poll(() => draft.currentValues.en['author.name']).toBe('Alice');
    await expect.element(page.getByRole('textbox')).toHaveValue('Alice');
  });

  test('renders a custom field type with its own control', async () => {
    const control = vi.fn(({ value, forID }) =>
      createElement('input', { id: forID, value: value ?? '', readOnly: true }),
    );

    customFieldTypeRegistry.set('rating', /** @type {any} */ ({ control }));

    try {
      await renderEditor({
        fieldConfig: { name: 'stars', widget: 'rating' },
        values: { stars: 3 },
      });

      await expect.element(page.getByRole('textbox')).toHaveValue('3');
      // The comparison with the original value uses the custom value as well
      await page.getByRole('button', { name: 'Show Field Options' }).click();
      await expect
        .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
        .toHaveAttribute('aria-disabled', 'true');
    } finally {
      customFieldTypeRegistry.delete('rating');
    }
  });

  test('compares the values of a multiple select field to tell whether it has changed', async () => {
    const { draft } = await renderEditor({
      fieldConfig: { name: 'tags', widget: 'select', multiple: true, options: ['a', 'b', 'c'] },
      values: { 'tags.0': 'a' },
    });

    await page.getByRole('button', { name: 'Show Field Options' }).click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');

    draft.currentValues.en['tags.1'] = 'b';
    await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
    await page.getByRole('button', { name: 'Show Field Options' }).click();
    await expect
      .element(page.getByRole('menuitem', { name: 'Revert Changes' }))
      .toHaveAttribute('aria-disabled', 'false');
  });
});

describe('FieldEditor (nested in a duplicated field)', () => {
  /** @type {Field} */
  const venueField = {
    name: 'venue',
    widget: 'object',
    i18n: 'duplicate',
    fields: [
      { name: 'name', widget: 'string' },
      { name: 'note', widget: 'string', i18n: true },
      {
        name: 'address',
        widget: 'object',
        required: false,
        fields: [{ name: 'street', widget: 'string' }],
      },
    ],
  };

  beforeAll(async () => {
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
  });

  /**
   * Render the editor of a subfield of the Venue field in Japanese.
   * @param {Field} fieldConfig Subfield configuration.
   * @returns {Promise<void>}
   */
  const renderSubField = async (fieldConfig) => {
    const draft = createMockDraft({
      fields: [venueField],
      i18n: { i18nEnabled: true, defaultLocale: 'en', allLocales: ['en', 'ja'] },
      values: {
        en: { 'venue.name': 'Hall', 'venue.note': 'Big' },
        ja: { 'venue.name': 'Hall', 'venue.note': '大' },
      },
    });

    const keyPath = `venue.${fieldConfig.name}`;

    await renderWithDraft(FieldEditor, {
      draft,
      props: { locale: 'ja', keyPath, typedKeyPath: keyPath, fieldConfig },
    });
  };

  test('shows a subfield duplicated along with its ancestor read-only in another locale', async () => {
    await renderSubField(venueField.fields[0]);

    // Rather than hiding it, which would leave the Object field empty there
    await expect.element(page.getByRole('textbox')).toHaveValue('Hall');
    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
    expect(page.getByRole('button', { name: 'Show Field Options' }).elements()).toHaveLength(0);
  });

  test('locks a duplicated subfield of a rich text editor component in another locale', async () => {
    const draft = createMockDraft({
      fields: [venueField],
      i18n: { i18nEnabled: true, defaultLocale: 'en', allLocales: ['en', 'ja'] },
      values: { en: {}, ja: {} },
    });

    // A component’s subfield isn’t one of the entry’s fields, so only its own option counts
    await renderWithDraft(FieldEditor, {
      draft,
      props: {
        locale: 'ja',
        keyPath: 'caption',
        typedKeyPath: 'caption',
        fieldConfig: { name: 'caption', widget: 'string', i18n: 'duplicate' },
        context: 'rich-text-editor-component',
        valueStoreKey: 'extraValues',
      },
    });

    await expect.element(page.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
  });

  test('can’t add an optional Object subfield duplicated along with its ancestor', async () => {
    await renderSubField(venueField.fields[2]);

    await expect.element(page.getByRole('checkbox', { name: /Add\W+address/ })).toBeDisabled();
  });

  // The parent is read-only there, but only because its value follows the default locale
  test('lets a translatable subfield of a duplicated field be edited within it', async () => {
    const draft = createMockDraft({
      fields: [venueField],
      i18n: { i18nEnabled: true, defaultLocale: 'en', allLocales: ['en', 'ja'] },
      values: {
        en: { 'venue.name': 'Hall', 'venue.note': 'Big' },
        ja: { 'venue.name': 'Hall', 'venue.note': '大' },
      },
    });

    await renderWithDraft(FieldEditor, {
      draft,
      props: { locale: 'ja', keyPath: 'venue', typedKeyPath: 'venue', fieldConfig: venueField },
    });

    const name = page.getByRole('group', { name: /“.name.” Field/ }).getByRole('textbox');
    const note = page.getByRole('group', { name: /“.note.” Field/ }).getByRole('textbox');

    await expect.element(name).toHaveAttribute('aria-readonly', 'true');
    await expect.element(note).toHaveValue('大');
    await expect.element(note).not.toHaveAttribute('aria-readonly', 'true');
  });

  test('lets a subfield with its own translatable option be edited in another locale', async () => {
    await renderSubField(venueField.fields[1]);

    await expect.element(page.getByRole('textbox')).toHaveValue('大');
    await expect.element(page.getByRole('textbox')).not.toHaveAttribute('aria-readonly', 'true');
  });
});

describe('FieldEditor (fallback placeholder in a List item)', () => {
  /** @type {Field[]} */
  const subFields = [{ name: 'title', widget: 'string', i18n: true, required: false }];
  /** @type {Field} */
  const alignedField = { name: 'aligned', widget: 'list', i18n: 'duplicate', fields: subFields };
  /** @type {Field} */
  const separateField = { name: 'separate', widget: 'list', i18n: true, fields: subFields };

  beforeAll(async () => {
    // The List field an item belongs to is looked up in the configuration
    await initTestConfig({
      i18n: { structure: 'multiple_files', locales: ['en', 'ja'], fallback_placeholders: true },
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          i18n: true,
          fields: [alignedField, separateField],
        },
      ],
    });
  });

  /**
   * Render the editor of a List field with an item left empty in Japanese.
   * @param {Field} fieldConfig Field configuration.
   * @returns {Promise<any>} Draft.
   */
  const renderList = async (fieldConfig) => {
    const { name } = fieldConfig;

    const draft = createMockDraft({
      fields: [alignedField, separateField],
      i18n: {
        i18nEnabled: true,
        defaultLocale: 'en',
        allLocales: ['en', 'ja'],
        fallbackPlaceholders: true,
      },
      values: { en: { [`${name}.0.title`]: 'Hello' }, ja: { [`${name}.0.title`]: '' } },
    });

    await renderWithDraft(FieldEditor, {
      draft,
      props: { locale: 'ja', keyPath: name, typedKeyPath: name, fieldConfig },
    });

    return draft;
  };

  test('shows the value of the same item if the List field is duplicated', async () => {
    const draft = await renderList(alignedField);
    const input = page.getByRole('textbox');

    await expect.element(input).toHaveAttribute('placeholder', 'Hello');
    draft.currentValues.en['aligned.0.title'] = 'Hi';
    await expect.element(input).toHaveAttribute('placeholder', 'Hi');
  });

  test('shows no hint if each locale has its own items', async () => {
    await renderList(separateField);

    await expect.element(page.getByRole('textbox')).toBeInTheDocument();
    await expect.element(page.getByRole('textbox')).not.toHaveAttribute('placeholder');
  });
});

describe('FieldEditor with the unset_optional_fields option', () => {
  /** @type {Field} */
  const fieldConfig = { name: 'subtitle', widget: 'string', label: 'Subtitle', required: false };

  beforeAll(async () => {
    await initTestConfig({ output: { unset_optional_fields: true } });
  });

  test('shows an unset field as such, and gives it a value or removes it', async () => {
    const { draft } = await renderEditor({ fieldConfig });
    const group = page.getByRole('group', { name: /“.Subtitle.” Field/ });

    await expect.element(group.getByText('Not set')).toBeVisible();
    await expect.element(group.getByRole('textbox')).not.toBeInTheDocument();

    await group.getByRole('button', { name: 'Set Value' }).click();

    await expect.element(group.getByRole('textbox')).toHaveValue('');
    // The keyboard doesn’t lose its place along with the button
    await expect.element(group.getByRole('textbox')).toHaveFocus();
    expect(draft.currentValues.en.subtitle).toBe('');

    await group.getByRole('button', { name: 'Show Field Options' }).click();
    await page.getByRole('menuitem', { name: 'Unset' }).click();

    await expect.element(group.getByText('Not set')).toBeVisible();
    expect(draft.currentValues.en).not.toHaveProperty('subtitle');
  });

  test('hides an unset on_demand field only where it can be added', async () => {
    const onDemand = /** @type {Field} */ ({ ...fieldConfig, on_demand: true });

    // Without the Add Field button, the field is shown like any other
    await renderEditor({ fieldConfig: onDemand });
    await expect.element(page.getByText('Not set')).toBeVisible();

    const draft = createMockDraft({
      fields: [onDemand],
      i18n: { i18nEnabled: false, defaultLocale: 'en', allLocales: ['en'] },
      values: { en: {} },
    });

    const { container } = await renderWithDraft(FieldEditor, {
      draft,
      props: {
        locale: 'en',
        keyPath: 'subtitle',
        typedKeyPath: 'subtitle',
        fieldConfig: onDemand,
        hasAddFieldMenu: true,
      },
    });

    expect(container.querySelector('.field')).toBeNull();

    draft.currentValues.en.subtitle = 'Hello';
    await expect.poll(() => container.querySelector('input')?.value).toBe('Hello');

    delete draft.currentValues.en.subtitle;
    await expect.poll(() => container.querySelector('.field')).toBeNull();

    // A field with an error is never out of sight
    draft.validities.en.subtitle = /** @type {any} */ ({ valid: false });
    await expect.poll(() => container.querySelector('.field')).not.toBeNull();
  });

  test('doesn’t offer to give a read-only field a value', async () => {
    await renderEditor({ fieldConfig: { ...fieldConfig, readonly: true } });

    const group = page.getByRole('group', { name: /“.Subtitle.” Field/ });

    await expect.element(group.getByText('Not set')).toBeVisible();
    expect(group.getByRole('button', { name: 'Set Value' }).elements()).toHaveLength(0);
  });
});

describe('FieldEditor with a condition', () => {
  /** @type {Field} */
  const fieldConfig = {
    name: 'note',
    widget: 'string',
    label: 'Note',
    condition: { field: 'show', eq: true },
  };

  test('renders the field only while the condition is met', async () => {
    const draft = createMockDraft({
      fields: [{ name: 'show', widget: 'boolean' }, fieldConfig],
      i18n: { i18nEnabled: false, defaultLocale: 'en', allLocales: ['en'] },
      values: { en: { show: false, note: 'kept' } },
    });

    const { container } = await renderWithDraft(FieldEditor, {
      draft,
      props: { locale: 'en', keyPath: 'note', typedKeyPath: 'note', fieldConfig },
    });

    expect(container.querySelector('h4')).toBeNull();

    draft.currentValues.en.show = true;
    await expect.element(page.getByRole('textbox')).toHaveValue('kept');

    draft.currentValues.en.show = false;
    await expect.element(page.getByRole('textbox')).not.toBeInTheDocument();
    expect(draft.currentValues.en.note).toBe('kept');
  });
});
