import { expect, test } from '../../fixtures/test.js';
import {
  expectFile,
  getEditor,
  getEntryList,
  getEntryRows,
  getField,
  openEntry,
  saveEntry,
} from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * Events whose start is stored with the time zone picked next to it, with the `fields` option of
 * the DateTime field.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  collections: [
    {
      name: 'events',
      label: 'Events',
      label_singular: 'Event',
      folder: 'content/events',
      extension: 'yml',
      create: true,
      slug: '{{title}}',
      sortable_fields: ['title', 'start'],
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'start',
          label: 'Start',
          widget: 'datetime',
          input_timezone: 'America/New_York',
          fields: ['datetime', 'timezone'],
        },
      ],
    },
  ],
};

const PATH = 'content/events/conference.yml';

/**
 * Get the content of an event file.
 * @param {string} title Title.
 * @param {string} datetime Stored date.
 * @param {string} timezone Stored time zone.
 * @returns {string} File content.
 */
const getEvent = (title, datetime, timezone) =>
  [`title: ${title}`, 'start:', `  datetime: ${datetime}`, `  timezone: ${timezone}`, ''].join(
    '\n',
  );

/**
 * Get the date input and time zone dropdown of the Start field.
 * @param {Locator} editor Content editor.
 * @returns {{ date: Locator, zone: Locator }} Controls.
 */
const getControls = (editor) => {
  const field = getField(editor, 'Start');

  return {
    date: field.getByRole('textbox', { name: 'Start' }),
    zone: field.getByRole('combobox'),
  };
};

/**
 * Pick a time zone by typing a city in the dropdown.
 * @param {Page} page Page.
 * @param {Locator} zone Dropdown.
 * @param {string} city City.
 * @param {string} name Time zone name, as listed.
 */
const pickZone = async (page, zone, city, name) => {
  await zone.click();

  const popup = page.locator('dialog.modal:not([inert])');

  await popup.getByRole('searchbox').fill(city);
  await popup.getByRole('option', { name: new RegExp(name) }).click();
};

test.use({ config: CONFIG, viewport: { width: 1280, height: 900 } });

test.describe('in a browser in London', () => {
  test.use({ timezoneId: 'Europe/London' });

  test('saves the date with the offset and name of the picked zone', async ({ cms, page }) => {
    await cms.start();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);
    const { date, zone } = getControls(editor);

    await editor.getByRole('textbox', { name: 'Title' }).fill('Conference');
    await date.fill('2027-03-01T14:30');
    // The zone of the field comes with the first date
    await expect(zone).toContainText('America/New York');
    await pickZone(page, zone, 'Tokyo', 'Asia/Tokyo');
    await expect(zone).toContainText('(+09:00) Asia/Tokyo');
    await expect(date).toHaveValue('2027-03-01T14:30');
    await saveEntry(editor);

    await expectFile(cms, PATH, getEvent('Conference', '2027-03-01T14:30:00+09:00', 'Asia/Tokyo'));
  });

  test('leaves an old entry holding a plain string unchanged', async ({ cms, page }) => {
    const content = 'title: Old\nstart: 2027-03-01T14:30:00+09:00\n';

    await cms.start({ 'content/events/old.yml': content });

    const editor = await openEntry(page, 'Old');
    const { date, zone } = getControls(editor);

    // The stored instant in the zone of the field, without a zone picked
    await expect(date).toHaveValue('2027-03-01T00:30');
    await expect(zone).not.toContainText('America');
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
    await editor.getByRole('button', { name: 'Cancel Editing' }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await openEntry(page, 'Old');
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect((await cms.readRepo())['content/events/old.yml']).toBe(content);
  });

  test('sorts the entry list by the instant of the start', async ({ cms, page }) => {
    await cms.start({
      // 14:00 UTC, though its wall time is the later one
      'content/events/a.yml': getEvent('Alpha', '2027-03-01T23:00:00+09:00', 'Asia/Tokyo'),
      // 15:00 UTC
      'content/events/b.yml': getEvent('Bravo', '2027-03-01T10:00:00-05:00', 'America/New_York'),
      'content/events/c.yml': 'title: Charlie\nstart: 2027-01-01T00:00:00Z\n',
    });

    const rows = getEntryRows(page);

    await expect(getEntryList(page)).toBeVisible();
    await cms.chooseMenuItem(
      page.getByRole('button', { name: 'Sort', exact: true }),
      page.getByRole('menuitemradio', { name: /Start.*, old to new/ }),
    );
    await expect(rows).toHaveText([/Charlie/, /Alpha/, /Bravo/]);
    await cms.chooseMenuItem(
      page.getByRole('button', { name: 'Sort', exact: true }),
      page.getByRole('menuitemradio', { name: /Start.*, new to old/ }),
    );
    await expect(rows).toHaveText([/Bravo/, /Alpha/, /Charlie/]);
  });
});

test.describe('in a browser in Los Angeles', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test.beforeEach(async ({ cms }) => {
    await cms.start({
      [PATH]: getEvent('Conference', '2027-03-01T14:30:00+09:00', 'Asia/Tokyo'),
    });
  });

  test('shows the wall time and zone of the stored value', async ({ page }) => {
    const editor = await openEntry(page, 'Conference');
    const { date, zone } = getControls(editor);

    await expect(date).toHaveValue('2027-03-01T14:30');
    await expect(zone).toContainText('(+09:00) Asia/Tokyo');
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  test('keeps the wall time when the zone is changed', async ({ cms, page }) => {
    const editor = await openEntry(page, 'Conference');
    const { date, zone } = getControls(editor);

    await pickZone(page, zone, 'Kolkata', 'Asia/Kolkata');
    await expect(date).toHaveValue('2027-03-01T14:30');
    await saveEntry(editor);

    await expectFile(
      cms,
      PATH,
      getEvent('Conference', '2027-03-01T14:30:00+05:30', 'Asia/Kolkata'),
    );
  });
});

test.describe('with a default date', () => {
  const [collection] = CONFIG.collections;
  const [title, start] = collection.fields;

  test.use({
    config: {
      ...CONFIG,
      collections: [
        {
          ...collection,
          fields: [title, { ...start, required: false, default: '{{now}}' }],
        },
      ],
    },
  });

  test('doesn’t fill in an old entry holding an empty string', async ({ cms, page }) => {
    const content = "title: Undated\nstart: ''\n";

    await cms.start({ 'content/events/undated.yml': content });

    const editor = await openEntry(page, 'Undated');

    await expect(getControls(editor).date).toHaveValue('');
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect((await cms.readRepo())['content/events/undated.yml']).toBe(content);
  });
});
