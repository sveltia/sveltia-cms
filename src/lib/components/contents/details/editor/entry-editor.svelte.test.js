import { flushSync } from 'svelte';
import { beforeAll, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { getCollection } from '$lib/services/contents/collection';
import { selectFieldGroup } from '$lib/services/contents/editor/field-groups.svelte';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import EntryEditor from './entry-editor.svelte';

const fields = [
  { name: 'title', label: 'Title', widget: 'string' },
  { name: 'body', label: 'Body', widget: 'text' },
];

describe('EntryEditor', () => {
  test('renders an editor for each field', async () => {
    const draft = createMockDraft({
      fields,
      values: { _default: { title: 'Hello', body: 'World' } },
    });

    await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

    const groups = page.getByRole('group');

    // The fields are rendered once visible
    await expect
      .poll(() => groups.elements().map((el) => el.getAttribute('data-key-path')))
      .toEqual(['title', 'body']);
    await expect.element(groups.nth(0).getByRole('textbox')).toHaveValue('Hello');
    await expect.element(groups.nth(1).getByRole('textbox')).toHaveValue('World');
    expect(page.getByRole('textbox', { name: 'Slug' }).elements()).toHaveLength(0);
  });

  test('leaves out the fields of a hidden field group', async () => {
    const draft = createMockDraft({
      fields: [
        { name: 'title', label: 'Title', widget: 'string', _fieldGroup: 'content' },
        {
          name: 'legacy_id',
          label: 'Legacy ID',
          widget: 'string',
          _fieldGroup: 'internal',
          _fieldGroupHidden: true,
        },
        { name: 'body', label: 'Body', widget: 'text', _fieldGroup: 'content' },
      ],
      values: { _default: { title: 'Hello', legacy_id: '42', body: 'World' } },
    });

    await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

    await expect
      .poll(() =>
        page
          .getByRole('group')
          .elements()
          .map((el) => el.getAttribute('data-key-path')),
      )
      .toEqual(['title', 'body']);
    expect(page.getByRole('textbox', { name: 'Legacy ID' }).elements()).toHaveLength(0);
  });

  test('leaves the slug editor to the Slug panel', async () => {
    const draft = createMockDraft({
      fields,
      values: { _default: { title: 'Hello', body: '' } },
      draft: { slugEditor: { _default: true }, currentSlugs: { _default: '' } },
    });

    await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

    await expect
      .poll(() =>
        page
          .getByRole('group')
          .elements()
          .map((el) => el.getAttribute('data-key-path')),
      )
      .toEqual(['title', 'body']);
    expect(page.getByRole('textbox', { name: 'Slug' }).elements()).toHaveLength(0);
  });

  test('adds the path editor for a collection with nested entries', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'pages',
          label: 'Pages',
          folder: 'content/pages',
          nested: { depth: 3 },
          meta: { path: { index_file: 'index' } },
          fields,
        },
      ],
    });
    setEntries([
      createMockEntry({
        slug: 'docs/index',
        folder: 'content/pages',
        content: { _default: { title: 'Documentation' } },
      }),
    ]);

    const draft = createMockDraft({
      collectionName: 'pages',
      fields,
      values: { _default: { title: 'Hello', body: '' } },
      draft: { collection: getCollection('pages'), currentPath: 'docs' },
    });

    await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

    await expect.element(page.getByRole('button', { name: 'Parent Folder' })).toBeVisible();
  });

  describe('with field groups', () => {
    const groupedFields = [
      { name: 'title', label: 'Title', widget: 'string', _fieldGroup: 'content' },
      { name: 'body', label: 'Body', widget: 'text', _fieldGroup: 'content' },
      { name: 'author', label: 'Author', widget: 'string', _fieldGroup: 'meta' },
      {
        name: 'legacy_id',
        label: 'Legacy ID',
        widget: 'string',
        _fieldGroup: 'internal',
        _fieldGroupHidden: true,
      },
    ];

    const fieldGroups = [
      { name: 'content', label: 'Content', hidden: false, readonly: false },
      { name: 'meta', label: 'Metadata', hidden: false, readonly: false },
      { name: 'internal', label: 'Internal', hidden: true, readonly: false },
    ];

    /**
     * Create a draft of a collection with field groups. Each test uses a collection of its own,
     * as the selected group is kept for the collection.
     * @param {string} collectionName Collection name.
     * @param {Record<string, any>} [draft] Draft properties to override.
     * @returns {any} Draft.
     */
    const createGroupedDraft = (collectionName, draft = {}) => {
      const entryDraft = /** @type {any} */ (
        createMockDraft({
          collectionName,
          fields: groupedFields,
          values: { _default: { title: 'Hello', body: 'World', author: 'Kohei' } },
          draft,
        })
      );

      entryDraft.collection._fieldGroups = fieldGroups;

      return entryDraft;
    };

    /**
     * Get the key paths of the rendered fields.
     * @returns {(string | null)[]} Key paths.
     */
    const getKeyPaths = () =>
      page
        .getByRole('group')
        .elements()
        .map((el) => el.getAttribute('data-key-path'));

    test('shows a tab for each group, with the fields of the selected one', async () => {
      const draft = createGroupedDraft('tabs');

      await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

      const tabList = page.getByRole('tablist', { name: 'Field Groups' });
      const content = tabList.getByRole('tab', { name: 'Content' });
      const meta = tabList.getByRole('tab', { name: 'Metadata' });

      await expect.element(content).toHaveAttribute('aria-selected', 'true');
      // A hidden group has no tab
      expect(tabList.getByRole('tab').elements()).toHaveLength(2);
      await expect.poll(getKeyPaths).toEqual(['title', 'body']);

      const panel = page.getByRole('tabpanel');

      await expect.element(panel).toHaveAttribute('aria-labelledby', content.element().id);

      await meta.click();

      await expect.element(meta).toHaveAttribute('aria-selected', 'true');
      await expect.poll(getKeyPaths).toEqual(['author']);
      await expect.element(panel).toHaveAttribute('aria-labelledby', meta.element().id);
    });

    test('lets the user edit the fields of any group, however it’s selected', async () => {
      const draft = createGroupedDraft('editable');

      await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

      const panel = page.getByRole('tabpanel');

      /**
       * Type in the first field shown, the way a user does, which an inert panel ignores.
       * @param {string} keyPath Key path of the field.
       * @param {string} text Text to add.
       */
      const typeInField = async (keyPath, text) => {
        await expect.poll(() => getKeyPaths()[0]).toBe(keyPath);
        // The tab list updates its panels shortly after it’s rendered or a tab is selected
        await new Promise((resolve) => {
          setTimeout(resolve, 300);
        });
        expect(panel.element().closest('[inert], [aria-hidden="true"]')).toBeNull();

        const input = page.getByRole('group').nth(0).getByRole('textbox');

        await userEvent.click(input);
        await expect.element(input).toHaveFocus();
        await userEvent.keyboard(text);
        expect(draft.currentValues._default[keyPath]).toContain(text);
      };

      await typeInField('title', 'A');
      await page.getByRole('tab', { name: 'Metadata' }).click();
      await typeInField('author', 'B');
      await page.getByRole('tab', { name: 'Content' }).click();
      await typeInField('title', 'C');
      selectFieldGroup(draft, 'meta');
      await typeInField('author', 'D');
      selectFieldGroup(draft, 'content');
      await typeInField('title', 'E');
    });

    test('keeps the fields of a group once shown, only hidden', async () => {
      const { container } = await renderWithDraft(EntryEditor, {
        draft: createGroupedDraft('kept'),
        props: { locale: '_default' },
      });

      await expect.poll(getKeyPaths).toEqual(['title', 'body']);

      const title = /** @type {Element} */ (container.querySelector('[data-key-path="title"]'));

      // The fields of a group not selected yet aren’t rendered
      expect(container.querySelector('[data-key-path="author"]')).toBeNull();

      await page.getByRole('tab', { name: 'Metadata' }).click();
      await expect.poll(getKeyPaths).toEqual(['author']);
      // The same element, with whatever the field editor holds
      expect(container.querySelector('[data-key-path="title"]')).toBe(title);
      expect(title.getClientRects()).toHaveLength(0);

      await page.getByRole('tab', { name: 'Content' }).click();
      await expect.poll(getKeyPaths).toEqual(['title', 'body']);
      expect(container.querySelector('[data-key-path="title"]')).toBe(title);
    });

    test('leaves no gap between the tabs and the fields', async () => {
      await renderWithDraft(EntryEditor, {
        draft: createGroupedDraft('gap'),
        props: { locale: '_default' },
      });

      const tabList = page.getByRole('tablist');

      await expect.element(tabList).toBeVisible();
      expect(getComputedStyle(tabList.element()).marginBottom).toBe('0px');
    });

    test('switches the group with the arrow keys', async () => {
      const draft = createGroupedDraft('keys');

      await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

      const content = page.getByRole('tab', { name: 'Content' });
      const meta = page.getByRole('tab', { name: 'Metadata' });

      await expect.element(content).toHaveAttribute('aria-selected', 'true');
      await userEvent.click(content);
      await userEvent.keyboard('{ArrowRight}');

      await expect.element(meta).toHaveAttribute('aria-selected', 'true');
      await expect.element(meta).toHaveFocus();
      await expect.poll(getKeyPaths).toEqual(['author']);
    });

    test('gives each editor tabs of its own', async () => {
      await renderWithDraft(EntryEditor, {
        draft: createGroupedDraft('ids'),
        props: { locale: '_default' },
      });
      await renderWithDraft(EntryEditor, {
        draft: createGroupedDraft('ids2'),
        props: { locale: '_default' },
      });

      const ids = page
        .getByRole('tab')
        .elements()
        .map(({ id }) => id);

      expect(ids).toHaveLength(4);
      expect(new Set(ids).size).toBe(4);
    });

    test('marks a group with an invalid field in the pane’s locale', async () => {
      const draft = createGroupedDraft('errors', {
        validities: { _default: { author: { valid: false } } },
      });

      await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

      const meta = page.getByRole('tab', { name: 'Metadata (error)' });

      await expect.element(meta).toHaveClass('error');
      await expect.element(page.getByRole('tab', { name: 'Content' })).not.toHaveClass('error');
    });

    test('follows a group selected elsewhere, and brings its tab into view', async () => {
      const draft = createGroupedDraft('reveal');

      await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });
      await expect.poll(getKeyPaths).toEqual(['title', 'body']);

      const meta = page.getByRole('tab', { name: 'Metadata' });
      const { scrollIntoView } = HTMLElement.prototype;
      /** @type {Element[]} */
      const scrolled = [];

      /**
       * Record the element scrolled into view.
       */
      HTMLElement.prototype.scrollIntoView = function scrollIntoViewSpy() {
        scrolled.push(this);
      };

      try {
        selectFieldGroup(draft, 'meta');
        flushSync();

        await expect.element(meta).toHaveAttribute('aria-selected', 'true');
        await expect.poll(getKeyPaths).toEqual(['author']);
        expect(scrolled).toContain(meta.element());
      } finally {
        HTMLElement.prototype.scrollIntoView = scrollIntoView;
      }
    });

    test('shows no tabs for a single group', async () => {
      const draft = createGroupedDraft('single');

      draft.collection._fieldGroups = [fieldGroups[0], fieldGroups[2]];
      draft.fields = groupedFields.filter(({ _fieldGroup }) => _fieldGroup !== 'meta');

      await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

      await expect.poll(getKeyPaths).toEqual(['title', 'body']);
      expect(page.getByRole('tablist').elements()).toHaveLength(0);
      expect(page.getByRole('tabpanel').elements()).toHaveLength(0);
    });

    test('shows the path editor in the first group only', async () => {
      await initTestConfig({
        collections: [
          {
            name: 'nested',
            label: 'Nested',
            folder: 'content/nested',
            nested: { depth: 3 },
            meta: { path: { index_file: 'index' } },
            fields,
          },
        ],
      });

      setEntries([
        createMockEntry({
          slug: 'docs/index',
          folder: 'content/nested',
          content: { _default: { title: 'Documentation' } },
        }),
      ]);

      const draft = createGroupedDraft('nested', {
        collection: getCollection('nested'),
        currentPath: 'docs',
      });

      await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

      const parentFolder = page.getByRole('button', { name: 'Parent Folder' });

      await expect.element(parentFolder).toBeVisible();
      await page.getByRole('tab', { name: 'Metadata' }).click();
      await expect.element(parentFolder).not.toBeInTheDocument();
    });
  });

  test('renders nothing without a draft', async () => {
    const { container } = await renderWithDraft(EntryEditor, {
      draft: /** @type {any} */ (null),
      props: { locale: '_default' },
    });

    expect(container.querySelectorAll('[role="group"]')).toHaveLength(0);
  });
});

describe('EntryEditor with on_demand fields', () => {
  const onDemand = { required: false, on_demand: true };

  /** @type {any[]} */
  const onDemandFields = [
    { name: 'title', label: 'Title', widget: 'string' },
    { name: 'subtitle', label: 'Subtitle', widget: 'string', ...onDemand },
    {
      name: 'image',
      label: 'Image',
      widget: 'object',
      ...onDemand,
      fields: [{ name: 'alt', label: 'Alt', widget: 'string', ...onDemand }],
    },
    {
      name: 'block',
      label: 'Block',
      widget: 'object',
      ...onDemand,
      types: [{ name: 'text', label: 'Text', fields: [{ name: 'body', widget: 'string' }] }],
    },
  ];

  beforeAll(async () => {
    await initTestConfig({ output: { unset_optional_fields: true } });
  });

  /**
   * Choose a field from an Add Field menu.
   * @param {string} name Field label.
   * @param {number} [index] Index of the button.
   */
  const addField = async (name, index = 0) => {
    await page.getByRole('button', { name: 'Add Field' }).nth(index).click();
    await page.getByRole('menuitem', { name }).click();
  };

  test('adds fields, moving the focus to them, and takes them back', async () => {
    const draft = createMockDraft({
      fields: onDemandFields,
      values: { _default: { title: 'Hello' } },
    });

    await renderWithDraft(EntryEditor, { draft, props: { locale: '_default' } });

    const subtitle = page.getByRole('group', { name: /Subtitle.* Field/ });
    const button = page.getByRole('button', { name: 'Add Field' });

    await expect.element(button).toBeVisible();
    await expect.element(subtitle).not.toBeInTheDocument();

    await addField('Subtitle');
    await expect.element(subtitle.getByRole('textbox')).toHaveFocus();

    await subtitle.getByRole('button', { name: 'Show Field Options' }).click();
    await page.getByRole('menuitem', { name: 'Unset' }).click();
    await expect.element(subtitle).not.toBeInTheDocument();
    await expect.element(button).toHaveFocus();
    expect(draft.currentValues._default).toEqual({ title: 'Hello' });

    // An Object field, whose subfields have a menu of their own
    await addField('Image');
    await expect.element(page.getByRole('button', { name: 'Add Field' }).nth(1)).toBeVisible();
    await addField('Alt');
    await expect.element(page.getByRole('textbox', { name: 'Alt' })).toHaveFocus();
    expect(draft.currentValues._default).toMatchObject({ 'image.alt': '' });

    // Only the menu of the entry is left
    await addField('Block');
    await expect.element(page.getByRole('button', { name: /Add .Block/ })).toBeVisible();
    expect(draft.currentValues._default.block).toBeNull();
  });
});
