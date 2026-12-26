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
          { name: 'geo', label: 'Geo', widget: 'geo', tags: ['a', 'b'] },
          {
            name: 'place',
            label: 'Place',
            widget: 'object',
            fields: [{ name: 'geo', label: 'Geo', widget: 'geo', tags: ['c'] }],
          },
          { name: 'echo', label: 'Echo', widget: 'geo', tags: [], echo: true, required: false },
          {
            name: 'stops',
            label: 'Stops',
            widget: 'list',
            fields: [
              { name: 'name', label: 'Name' },
              { name: 'geo', label: 'Geo', widget: 'geo', tags: ['d'] },
            ],
          },
        ],
      },
    ],
  },
});

/**
 * Script registering a custom field type whose control and preview give Immutable collections, as a
 * widget written for Netlify/Decap CMS may do. They’re made from the `field` prop, so the library
 * doesn’t have to be loaded. With the `echo` option, the control turns any plain value it receives
 * into a Map again, the way a widget expecting to get its Map back would.
 */
const REGISTRATION_SCRIPT = `
  window.changeCount = 0;

  const GeoControl = createClass({
    toMap: function (value) {
      return this.props.field.clear().merge(value);
    },

    change: function (value) {
      window.changeCount += 1;
      this.props.onChange(value);
    },

    componentDidUpdate: function () {
      const { field, value } = this.props;

      if (field.get('echo') && value && !value.toJS) {
        this.change(this.toMap(value));
      }
    },

    render: function () {
      const { field, value } = this.props;

      return h('div', {},
        h('button', {
          type: 'button',
          onClick: () => this.change(
            this.toMap({ lng: 7, lat: 6 }).set('tags', field.get('tags')),
          ),
        }, 'Set Map'),
        h('button', {
          type: 'button',
          onClick: () => this.change({
            points: [this.toMap({ lng: 1, lat: 2 })],
            tags: field.get('tags'),
          }),
        }, 'Set Nested'),
        h('output', {}, JSON.stringify(value)),
      );
    },
  });

  const GeoPreview = ({ field, value, onChange }) => h('div', {},
    h('code', {}, JSON.stringify(value)),
    h('button', {
      type: 'button',
      onClick: () => onChange(field.clear().merge({ lng: 9, lat: 8 })),
    }, 'Move'),
  );

  CMS.registerFieldType('geo', GeoControl, GeoPreview);
`;

test.beforeEach(async ({ cms, page }) => {
  await addScripts(page, { after: REGISTRATION_SCRIPT });
  await cms.open();
  await cms.seed({
    'content/posts/trip.md':
      '---\ntitle: Trip\ngeo:\n  lng: 0\n  lat: 0\nplace:\n  geo:\n    lng: 0\n    lat: 0\n' +
      'stops:\n  - name: First\n    geo:\n      lng: 0\n      lat: 0\n---\n',
  });
  await cms.signIn();
  await page.getByRole('row', { name: /Trip/ }).click();
});

test('stores Immutable collections given by a control or preview as plain data', async ({
  cms,
  page,
}) => {
  const editor = getEditor(page);
  const preview = editor.getByRole('document', { name: 'Content Preview' });
  const values = editor.locator('output');
  const previewValues = preview.locator('code');

  await editor.getByRole('button', { name: 'Set Map' }).nth(0).click();
  await expect(values.nth(0)).toHaveText('{"lat":6,"lng":7,"tags":["a","b"]}');
  await expect(previewValues.nth(0)).toHaveText('{"lat":6,"lng":7,"tags":["a","b"]}');

  await editor.getByRole('button', { name: 'Set Map' }).nth(1).click();
  await expect(values.nth(1)).toHaveText('{"lat":6,"lng":7,"tags":["c"]}');

  await editor.getByRole('button', { name: 'Set Nested' }).nth(3).click();
  await expect(values.nth(3)).toHaveText('{"points":[{"lat":2,"lng":1}],"tags":["d"]}');
  await expect(previewValues.nth(3)).toHaveText('{"points":[{"lat":2,"lng":1}],"tags":["d"]}');

  await preview.getByRole('button', { name: 'Move' }).nth(1).click();
  await expect(values.nth(1)).toHaveText('{"lat":8,"lng":9}');

  await editor.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => (await cms.readRepo())['content/posts/trip.md'])
    .toBe(
      '---\ntitle: Trip\ngeo:\n  lng: 7\n  lat: 6\n  tags:\n    - a\n    - b\nplace:\n  geo:\n' +
        "    lng: 9\n    lat: 8\necho: ''\nstops:\n  - name: First\n    geo:\n      points:\n" +
        '        - lng: 1\n          lat: 2\n      tags:\n        - d\n---\n',
    );
});

test('stops updating a control that gives back a Map whenever it receives a plain value', async ({
  page,
}) => {
  const editor = getEditor(page);

  await editor.getByRole('button', { name: 'Set Map' }).nth(2).click();
  await expect(editor.locator('output').nth(2)).toHaveText('{"lat":6,"lng":7,"tags":[]}');

  /**
   * Get the number of times the control has called `onChange`.
   * @returns {Promise<number>} Count.
   */
  const getCount = () => page.evaluate(() => /** @type {any} */ (window).changeCount);

  // Updating another field makes the control call it a few more times, but not without end
  await editor.getByRole('textbox', { name: 'Title' }).fill('Journey');
  await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Journey');
  expect(await getCount()).toBeLessThan(20);
});
