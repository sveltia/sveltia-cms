import { addScripts, BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { getEditor } from '../../fixtures/ui.js';

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'rating', label: 'Rating', widget: 'rating', min: 3 },
          { name: 'score', label: 'Score', widget: 'rating', default: 7 },
          { name: 'tags', label: 'Tags', widget: 'tags' },
          {
            name: 'reviews',
            label: 'Reviews',
            widget: 'list',
            fields: [{ name: 'stars', label: 'Stars', widget: 'rating' }],
          },
        ],
      },
    ],
  },
});

/**
 * Script registering custom field types with a default value, the way the Decap CMS documentation
 * does: a function reading an option of the field, and an array.
 */
const REGISTRATION_SCRIPT = `
  const TextControl = createClass({
    render: function () {
      return h('output', {}, JSON.stringify(this.props.value));
    },
  });

  CMS.registerWidget({
    name: 'rating',
    controlComponent: TextControl,
    default: (field) => field.get('min', 1),
  });
  CMS.registerWidget({ name: 'tags', controlComponent: TextControl, default: ['a', 'b'] });
`;

test.beforeEach(async ({ cms, page }) => {
  await addScripts(page, { after: REGISTRATION_SCRIPT });

  await cms.open();
  await cms.signIn();
});

test('saves the default values of custom field types in a new entry and list item', async ({
  cms,
  page,
}) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('Defaults');
  await expect(editor.getByRole('status').filter({ hasText: '["a","b"]' })).toBeVisible();
  await editor.getByRole('button', { name: /^Add / }).click();
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/defaults.md'])
    .toBe(
      '---\ntitle: Defaults\nrating: 3\nscore: 7\ntags:\n  - a\n  - b\n' +
        'reviews:\n  - stars: 1\n---\n',
    );
});
