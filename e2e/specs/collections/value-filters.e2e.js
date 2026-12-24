import { expect, GITHUB_CONFIG, test } from '../../fixtures/test.js';
import { getEntryRows, openCollection } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * Articles with a multiple Relation field to their writers and a Select field, listed with value
 * filters for both. The view is stored per repository, which the `test-repo` backend doesn’t have,
 * so this needs a Git backend to remember the choices across a reload.
 */
const ARTICLES_CONFIG = {
  ...GITHUB_CONFIG,
  collections: [
    {
      name: 'articles',
      label: 'Articles',
      folder: 'content/articles',
      sortable_fields: ['title'],
      view_filters: [{ field: 'writers' }, { field: 'section', label: 'Section' }],
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'writers',
          label: 'Writers',
          widget: 'relation',
          collection: 'writers',
          value_field: '{{slug}}',
          display_fields: ['title'],
          multiple: true,
        },
        { name: 'section', label: 'Section', widget: 'select', options: ['news', 'essays'] },
      ],
    },
    {
      name: 'writers',
      label: 'Writers',
      folder: 'content/writers',
      fields: [{ name: 'title', label: 'Name' }],
    },
  ],
};

/**
 * Three writers, one of whom has written nothing, and four articles, one with no writer.
 */
const ARTICLES_FILES = {
  'content/writers/ann.md': '---\ntitle: Ann Archer\n---\n',
  'content/writers/ben.md': '---\ntitle: Ben Brook\n---\n',
  'content/writers/cy.md': '---\ntitle: Cy Cole\n---\n',
  'content/articles/bees.md': '---\ntitle: Bees\nwriters:\n  - ann\nsection: news\n---\n',
  'content/articles/compost.md': '---\ntitle: Compost\nwriters:\n  - ben\nsection: essays\n---\n',
  'content/articles/dahlias.md':
    '---\ntitle: Dahlias\nwriters:\n  - ann\n  - ben\nsection: essays\n---\n',
  'content/articles/frost.md': '---\ntitle: Frost\nwriters: []\nsection: news\n---\n',
};

/**
 * Recipes, more of which have a different cook than a submenu of the Filter menu lists.
 */
const RECIPES_CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  collections: [
    {
      name: 'recipes',
      label: 'Recipes',
      folder: 'content/recipes',
      sortable_fields: ['title'],
      view_filters: [{ field: 'cook', label: 'Cook' }],
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'cook', label: 'Cook' },
      ],
    },
  ],
};

/**
 * One recipe each by 22 cooks.
 */
const RECIPES_FILES = Object.fromEntries(
  Array.from({ length: 22 }, (_, index) => {
    const number = String(index + 1).padStart(2, '0');

    return [
      `content/recipes/recipe-${number}.md`,
      `---\ntitle: Recipe ${number}\ncook: Cook ${number}\n---\n`,
    ];
  }),
);

/**
 * Get the values picked in the value filters that the CMS has stored for the articles.
 * @param {Page} page Page.
 * @returns {Promise<Record<string, any[]> | undefined>} Values keyed by field.
 */
const readValueFilters = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('github:sveltia/e2e-site');

        open.addEventListener('success', () => {
          const db = open.result;

          if (!db.objectStoreNames.contains('ui-settings')) {
            db.close();
            resolve(undefined);

            return;
          }

          const get = db.transaction('ui-settings').objectStore('ui-settings').get('contents-view');

          get.addEventListener('success', () => {
            db.close();
            resolve(get.result?.articles?.valueFilters);
          });
        });
      }),
  );

test.describe('with a few choices, on GitHub', () => {
  test.use({ config: ARTICLES_CONFIG });

  test('filters by the values picked from the entries and remembers them', async ({
    cms,
    github,
    page,
  }) => {
    const rows = getEntryRows(page);
    const filterButton = page.getByRole('button', { name: 'Filter', exact: true });
    const clear = page.getByRole('menuitem', { name: 'Clear Filters' });
    const writers = page.getByRole('menuitem', { name: /Writers/ });
    const section = page.getByRole('menuitem', { name: /Section/ });
    /**
     * Get a choice of the open submenu.
     * @param {string} name Choice label.
     * @returns {Locator} Menu item.
     */
    const choice = (name) => page.getByRole('menuitemcheckbox', { name, exact: true });

    /**
     * Pick or unpick a value in one of the submenus. The menu closes afterwards.
     * @param {Locator} item Menu item opening the submenu.
     * @param {string} name Choice label.
     */
    const pick = async (item, name) => {
      await cms.openPopup(filterButton, item);
      await cms.chooseMenuItem(item, choice(name));
      await expect(item).toBeHidden();
    };

    github.commit(ARTICLES_FILES);
    await cms.open();
    await expect(rows).toHaveText([/Bees/, /Compost/, /Dahlias/, /Frost/]);

    // The submenu lists the writers the articles have, by name, and “None” for the article without
    await cms.openPopup(filterButton, clear);
    await expect(clear).toBeDisabled();
    await cms.openPopup(writers, choice('Ann Archer'));
    await expect(page.getByRole('menuitemcheckbox')).toHaveText([
      /Ann Archer/,
      /Ben Brook/,
      /None/,
    ]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(clear).toBeHidden();

    // An article matches if it has any of the picked writers
    await pick(writers, 'Ann Archer');
    await expect(rows).toHaveText([/Bees/, /Dahlias/]);
    await pick(writers, 'Ben Brook');
    await expect(rows).toHaveText([/Bees/, /Compost/, /Dahlias/]);

    // It has to match the other field as well
    await pick(section, 'essays');
    await expect(rows).toHaveText([/Compost/, /Dahlias/]);
    await cms.openPopup(filterButton, clear);
    await expect(writers).toHaveAccessibleName(/Writers.*\(2\)/);
    await expect(section).toHaveAccessibleName(/Section.*\(1\)/);
    await page.keyboard.press('Escape');

    // The view settings are written to IndexedDB in the background
    await expect
      .poll(() => readValueFilters(page))
      .toEqual({ writers: ['ann', 'ben'], section: ['essays'] });
    await page.reload();
    await expect(rows).toHaveText([/Compost/, /Dahlias/]);

    await cms.openPopup(filterButton, clear);
    await cms.openPopup(writers, choice('Ann Archer'));
    await expect(choice('Ann Archer')).toBeChecked();
    await expect(choice('None')).not.toBeChecked();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await cms.chooseMenuItem(filterButton, clear);
    await expect(rows).toHaveCount(4);
  });
});

test.describe('with many choices', () => {
  test.use({ config: RECIPES_CONFIG });

  test.beforeEach(async ({ cms }) => {
    await cms.open();
    await cms.seed(RECIPES_FILES);
    await cms.signIn();
  });

  test('searches the choices in a dialog and picks some', async ({ cms, page }) => {
    const rows = getEntryRows(page);
    const filterButton = page.getByRole('button', { name: 'Filter', exact: true });
    const item = page.getByRole('menuitem', { name: /Cook/ });
    const dialog = page.getByRole('dialog', { name: 'Cook' });
    const search = dialog.getByRole('searchbox', { name: 'Search Values' });
    /**
     * Get a choice in the dialog.
     * @param {string} name Choice label.
     * @returns {Locator} Option.
     */
    const choice = (name) => dialog.getByRole('option', { name, exact: true });

    await openCollection(page, 'Recipes');
    await expect(rows).toHaveCount(22);

    await cms.openPopup(filterButton, item);
    await item.click();
    await expect(search).toBeFocused();

    await search.fill('21');
    await choice('Cook 21').click();
    await search.fill('04');
    await choice('Cook 04').click();
    // The choice hidden by the search stays ticked
    await expect(dialog.getByRole('status')).toHaveText('2 of 22 selected');
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect(dialog).toBeHidden();
    await expect(rows).toHaveText([/Recipe 04/, /Recipe 21/]);

    await cms.openPopup(filterButton, item);
    await expect(item).toHaveAccessibleName(/Cook.*\(2\).*…$/);
    await item.click();
    await expect(choice('Cook 04')).toHaveAttribute('aria-selected', 'true');
    await search.fill('cook 21');
    await expect(choice('Cook 21')).toHaveAttribute('aria-selected', 'true');

    // Escape discards the changes
    await choice('Cook 21').click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(rows).toHaveCount(2);
  });
});
