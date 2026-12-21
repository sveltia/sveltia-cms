import { parse } from 'yaml';

import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, getEntryRows, getField } from '../fixtures/ui.js';

const FIRST_POST = `---
title: First Post
cta:
  label: Read more
  url: /more
blocks:
  - type: hero
    heading: Welcome
    label: Start
    url: /start
description: A short summary
---
`;

/**
 * Get a config whose collection uses the given fields.
 * @param {object[]} fields Fields.
 * @param {Record<string, object[]>} [fieldsets] More fieldsets.
 * @param {object} [options] More options of the collection.
 * @returns {object} Config.
 */
const getConfig = (fields, fieldsets, options) => ({
  ...BASE_CONFIG,
  fieldsets: {
    link: [
      { name: 'label', label: 'Link Label' },
      { name: 'url', label: 'Link URL' },
    ],
    seo: [{ name: 'description', label: 'Description', widget: 'text' }],
    sections: [
      {
        name: 'hero',
        label: 'Hero',
        widget: 'object',
        fields: [{ name: 'heading', label: 'Heading' }, { include: 'link' }],
      },
    ],
    ...fieldsets,
  },
  collections: [{ ...BASE_CONFIG.collections[0], fields, ...options }],
});

test.describe('fields included from fieldsets', () => {
  test.use({
    // An include is accepted wherever fields are defined, or the CMS would show an error
    config: getConfig(
      [
        { name: 'title', label: 'Title' },
        { name: 'cta', label: 'CTA', widget: 'object', fields: [{ include: 'link' }] },
        {
          name: 'blocks',
          label: 'Blocks',
          widget: 'list',
          types: [{ include: 'sections' }, { name: 'button', fields: [{ include: 'link' }] }],
        },
        { include: 'seo' },
      ],
      {},
      { index_file: { name: '_index', fields: [{ include: 'seo' }] } },
    ),
  });

  test('are edited and saved like any other fields', async ({ cms, page }) => {
    await cms.start({ 'content/posts/first-post.md': FIRST_POST });
    await getEntryRows(page).filter({ hasText: 'First Post' }).click();

    const editor = getEditor(page);
    const cta = getField(editor, 'CTA');
    const block = editor.getByRole('group', { name: 'Item 1 of 1' });

    await expect(block.getByRole('textbox', { name: 'Heading' })).toHaveValue('Welcome');
    await expect(block.getByRole('textbox', { name: 'Link Label' })).toHaveValue('Start');
    await cta.getByRole('textbox', { name: 'Link URL' }).fill('/about');
    await editor.getByRole('textbox', { name: 'Description' }).fill('A longer summary');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => {
        const content = (await cms.readRepo())['content/posts/first-post.md'];

        return parse(content.split('---\n')[1]);
      })
      .toEqual({
        title: 'First Post',
        cta: { label: 'Read more', url: '/about' },
        blocks: [{ type: 'hero', heading: 'Welcome', label: 'Start', url: '/start' }],
        description: 'A longer summary',
      });
  });
});

test.describe('invalid includes', () => {
  test.use({
    config: getConfig([{ name: 'title' }, { include: 'nope' }, { include: 'loop' }], {
      loop: [{ include: 'loop' }],
    }),
  });

  test('are reported', async ({ cms, page }) => {
    await cms.open();

    const alert = page.getByRole('alert');

    await expect(alert).toContainText('fieldset is included, but it’s not defined');
    await expect(alert).toContainText('A fieldset can’t include itself');
  });
});
