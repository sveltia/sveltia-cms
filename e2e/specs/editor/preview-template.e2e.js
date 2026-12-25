import { createPNG } from '../../fixtures/files.js';
import { addScripts, BASE_CONFIG, expect, GITHUB_CONFIG, test } from '../../fixtures/test.js';
import { getEditor } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

/**
 * Collection with an image field, previewed with a custom template.
 */
const COLLECTION = {
  ...BASE_CONFIG.collections[0],
  fields: [
    { name: 'title', label: 'Title' },
    { name: 'image', label: 'Image', widget: 'image', required: false },
  ],
};

/**
 * Script registering a preview template that shows the image with the URL `getAsset()` gives, the
 * way an admin page would after the CMS `<script>`.
 */
const REGISTRATION_SCRIPT = `
  const PostPreview = createClass({
    render: function () {
      const { entry, getAsset } = this.props;
      const image = entry.getIn(['data', 'image']);
      const asset = image ? getAsset(image) : undefined;

      return h('div', {},
        h('h1', {}, entry.getIn(['data', 'title'])),
        asset && h('img', { src: asset.url, alt: 'Featured' }),
      );
    },
  });

  CMS.registerPreviewTemplate('posts', PostPreview);
`;

/**
 * Serve the admin page with a registration script.
 * @param {Page} page Page.
 * @param {string} [script] Script registering the template.
 */
const registerTemplate = async (page, script = REGISTRATION_SCRIPT) => {
  await addScripts(page, { after: script });
};

test.describe('saved image', () => {
  test.use({ config: { ...BASE_CONFIG, collections: [COLLECTION] } });

  test('renders the template again once the image asset has a blob URL', async ({ cms, page }) => {
    await registerTemplate(page);
    await cms.open();
    await cms.seed({
      'static/images/cat.png': createPNG(),
      'content/posts/hello.md': '---\ntitle: Hello\nimage: /images/cat.png\n---\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Hello/ }).click();

    const preview = page.frameLocator('iframe').first();

    await expect(preview.locator('h1')).toHaveText('Hello');
    // The public path given at first doesn’t point to the file on the CMS site; the template is
    // rendered again with the blob URL once the file has been retrieved
    await expect(preview.getByRole('img', { name: 'Featured' })).toHaveAttribute('src', /^blob:/);
  });
});

test.describe('unsaved image', () => {
  test.use({ config: { ...GITHUB_CONFIG, collections: [COLLECTION] } });

  test('gives the asset of an image that hasn’t been saved yet', async ({ cms, github, page }) => {
    void github;
    await registerTemplate(page);
    await cms.open();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);

    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
    // The field refers to the file with its temporary blob URL until the entry is saved
    await editor
      .getByRole('group', { name: '“\u2068Image\u2069” Field' })
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: createPNG() });

    await expect(
      page.frameLocator('iframe').first().getByRole('img', { name: 'Featured' }),
    ).toHaveAttribute('src', /^blob:/);
  });
});

test.describe('click-to-highlight', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'items',
              label: 'Items',
              widget: 'list',
              collapsed: true,
              fields: [{ name: 'name', label: 'Name' }],
            },
          ],
        },
      ],
    },
  });

  test('highlights the field of an element marked with its key path', async ({ cms, page }) => {
    await registerTemplate(
      page,
      `
        const PostPreview = createClass({
          render: function () {
            const { entry } = this.props;
            const items = entry.getIn(['data', 'items']).toJS();

            return h('article', {},
              h('h1', { 'data-key-path': 'title', tabIndex: 0 }, entry.getIn(['data', 'title'])),
              h('ul', {}, items.map((item, index) =>
                h('li', { key: index, 'data-key-path': 'items.' + index + '.name' },
                  h('span', {}, item.name),
                ),
              )),
            );
          },
        });

        CMS.registerPreviewTemplate('posts', PostPreview);
      `,
    );
    await cms.open();
    await cms.seed({
      'content/posts/hello.md':
        '---\ntitle: Hello\nitems:\n  - name: First\n  - name: Second\n---\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Hello/ }).click();

    const preview = page.frameLocator('iframe').first();
    const editor = getEditor(page);

    // The collapsed item is expanded to reveal the field
    await preview.getByText('Second').click();
    await expect(editor.locator('input:focus')).toHaveValue('Second');

    await preview.getByRole('heading', { name: 'Hello' }).focus();
    await page.keyboard.press('Enter');
    await expect(editor.locator('input:focus')).toHaveValue('Hello');
  });
});

test.describe('setValue()', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'body', label: 'Body', widget: 'richtext' },
          ],
        },
      ],
    },
  });

  test('writes a value from the preview to the editor and the file', async ({ cms, page }) => {
    await registerTemplate(
      page,
      `
        const PostPreview = createClass({
          render: function () {
            const { entry, setValue } = this.props;

            return h('article', { 'data-key-path': 'body' },
              h('p', {}, entry.getIn(['data', 'body'])),
              h('button', {
                type: 'button',
                onClick: () => setValue('body', 'Written by the **preview**'),
              }, 'Rewrite'),
            );
          },
        });

        CMS.registerPreviewTemplate('posts', PostPreview);
      `,
    );
    await cms.open();
    await cms.seed({ 'content/posts/hello.md': '---\ntitle: Hello\n---\n\nOriginal text\n' });
    await cms.signIn();
    await page.getByRole('row', { name: /Hello/ }).click();

    const preview = page.frameLocator('iframe').first();
    const editor = getEditor(page);
    const textbox = editor.getByRole('textbox', { name: 'Body' });

    await expect(textbox).toHaveText('Original text');
    await preview.getByRole('button', { name: 'Rewrite' }).click();
    await expect(textbox).toHaveText('Written by the preview');
    await expect(textbox.locator('strong')).toHaveText('preview');
    await expect(preview.locator('p')).toHaveText('Written by the **preview**');
    // The focus stays in the preview
    await expect(preview.getByRole('button', { name: 'Rewrite' })).toBeFocused();

    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/hello.md'])
      .toBe('---\ntitle: Hello\n---\n\nWritten by the **preview**\n');
  });
});

test.describe('nested list', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'about',
              label: 'About',
              widget: 'object',
              fields: [
                {
                  name: 'links',
                  label: 'Links',
                  label_singular: 'Link',
                  widget: 'list',
                  fields: [{ name: 'text', label: 'Text' }],
                },
              ],
            },
          ],
        },
      ],
    },
  });

  test('renders a list in an object with `widgetsFor()`', async ({ cms, page }) => {
    await registerTemplate(
      page,
      `
        const PostPreview = createClass({
          render: function () {
            const links = this.props.widgetsFor('about.links') || [];

            return h('ul', {}, links.map((link, index) =>
              h('li', { key: index },
                h('strong', {}, link.getIn(['data', 'text'])),
                h('div', { className: 'widget' }, link.getIn(['widgets', 'text'])),
              ),
            ));
          },
        });

        CMS.registerPreviewTemplate('posts', PostPreview);
      `,
    );
    await cms.open();
    await cms.seed({
      'content/posts/hello.md':
        '---\ntitle: Hello\nabout:\n  links:\n    - text: First\n    - text: Second\n---\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Hello/ }).click();

    const preview = page.frameLocator('iframe').first();
    const editor = getEditor(page);

    await expect(preview.locator('strong')).toHaveText(['First', 'Second']);
    await expect(preview.locator('.widget')).toHaveText(['First', 'Second']);

    await editor.getByRole('button', { name: 'Add \u2068Link\u2069' }).click();
    await expect(preview.locator('li')).toHaveCount(3);
    await editor.getByRole('textbox', { name: 'Text' }).last().fill('Third');

    await expect(preview.locator('strong')).toHaveText(['First', 'Second', 'Third']);
    await expect(preview.locator('.widget')).toHaveText(['First', 'Second', 'Third']);
  });
});

/**
 * Script registering a preview template that only uses the plain-JavaScript props.
 */
const PLAIN_TEMPLATE_SCRIPT = `
  const PostPreview = createClass({
    render: function () {
      const { data, renderField, getReference } = this.props;
      const author = getReference('author');

      return h('article', {},
        h('h1', {}, data.title),
        h('div', { className: 'widget' }, renderField('title')),
        h('p', { className: 'author' }, author ? author.name : 'No author'),
      );
    },
  });

  CMS.registerPreviewTemplate('posts', PostPreview);
`;

test.describe('plain props', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'author',
              label: 'Author',
              widget: 'relation',
              collection: 'authors',
              value_field: '{{slug}}',
              display_fields: ['name'],
              required: false,
            },
          ],
        },
        {
          name: 'authors',
          label: 'Authors',
          folder: 'content/authors',
          create: true,
          identifier_field: 'name',
          fields: [{ name: 'name', label: 'Name' }],
        },
      ],
    },
  });

  test('renders `data`, `renderField()` and `getReference()`', async ({ cms, page }) => {
    await registerTemplate(page, PLAIN_TEMPLATE_SCRIPT);
    await cms.open();
    await cms.seed({
      'content/authors/jane.md': '---\nname: Jane Doe\n---\n',
      'content/posts/hello.md': '---\ntitle: Hello\nauthor: jane\n---\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Hello/ }).click();

    const preview = page.frameLocator('iframe').first();

    await expect(preview.locator('h1')).toHaveText('Hello');
    await expect(preview.locator('.widget')).toHaveText('Hello');
    await expect(preview.locator('.author')).toHaveText('Jane Doe');

    await getEditor(page).getByRole('textbox', { name: 'Title' }).fill('Updated');

    await expect(preview.locator('h1')).toHaveText('Updated');
    await expect(preview.locator('.widget')).toHaveText('Updated');
    await expect(preview.locator('.author')).toHaveText('Jane Doe');
  });

  test('gives an entry created from the Relation field before it’s saved', async ({
    cms,
    page,
  }) => {
    await registerTemplate(page, PLAIN_TEMPLATE_SCRIPT);
    await cms.open();
    await cms.seed({ 'content/posts/hello.md': '---\ntitle: Hello\n---\n' });
    await cms.signIn();
    await page.getByRole('row', { name: /Hello/ }).click();

    const preview = page.frameLocator('iframe').first();

    await expect(preview.locator('.author')).toHaveText('No author');
    await getEditor(page)
      .getByRole('button', { name: /Add.*Author/ })
      .click();

    const dialog = page.getByRole('dialog', { name: /Creating.*Author/ });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('Ada');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(preview.locator('.author')).toHaveText('Ada');
  });
});
