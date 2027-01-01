import { expect } from '@playwright/test';

/**
 * @import { FileChooser, Locator, Page, Request } from '@playwright/test';
 * @import { MockGitea } from './gitea.js';
 * @import { MockGitHub } from './github.js';
 * @import { CMS } from './test.js';
 */

/**
 * Get the content editor.
 * @param {Page} page Page.
 * @returns {Locator} Editor.
 */
export const getEditor = (page) => page.getByRole('group', { name: 'Content Editor' });

/**
 * Get a field in the default preview.
 * @param {Locator} editor Content editor, or its Preview Pane.
 * @param {string} label Field label.
 * @returns {Locator} Field.
 */
export const getPreviewField = (editor, label) =>
  editor
    .getByRole('document', { name: 'Content Preview' })
    .locator('section')
    .filter({ has: editor.page().getByRole('heading', { name: label }) });

/**
 * Save the entry open in the editor, which takes us back to the entry list.
 * @param {Locator} editor Content editor.
 */
export const saveEntry = async (editor) => {
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
};

/**
 * Wait for a file to be written with the given content, and check that the old one is gone.
 * @param {CMS} cms CMS fixture.
 * @param {string} path Path of the file to wait for.
 * @param {string} content Expected content.
 * @param {string} [oldPath] Path of the file that should be gone.
 */
export const expectFile = async (cms, path, content, oldPath) => {
  await expect.poll(async () => (await cms.readRepo())[path]).toBe(content);

  if (oldPath) {
    expect(await cms.readRepo()).not.toHaveProperty(oldPath);
  }
};

/**
 * Get the group of a field in the editor.
 * @param {Page | Locator} scope Page, to look in the content editor, or an element to look in, such
 * as the editor or one of its panes.
 * @param {string} label Field label.
 * @param {object} [options] Options.
 * @param {boolean} [options.exact] Whether to match the whole group name, `“label” Field` with the
 * label wrapped in bidi isolates, rather than any name with the label followed by `Field`.
 * @returns {Locator} Field group.
 */
export const getField = (scope, label, { exact = false } = {}) =>
  ('goto' in scope ? getEditor(scope) : scope).getByRole(
    'group',
    exact
      ? { name: `“\u2068${label}\u2069” Field`, exact: true }
      : { name: new RegExp(`${label}.*Field`) },
  );

/**
 * Get the radio buttons of a field, which a Select or Relation field with a few options shows.
 * @param {Page} page Page.
 * @param {string} label Field label.
 * @returns {Locator} Radio buttons.
 */
export const getRadioOptions = (page, label) =>
  getEditor(page).getByRole('radiogroup', { name: label, exact: true }).getByRole('radio');

/**
 * Check the options a field shows as radio buttons, in order. A radio button’s label is its
 * accessible name, not its text content.
 * @param {Page} page Page.
 * @param {string} label Field label.
 * @param {string[]} names Option labels.
 */
export const expectRadioOptions = async (page, label, names) => {
  const options = getRadioOptions(page, label);

  await expect(options).toHaveCount(names.length);
  await Promise.all(
    names.map((name, index) => expect(options.nth(index)).toHaveAccessibleName(name)),
  );
};

/**
 * Pick an option of a field that shows its options as radio buttons.
 * @param {Page} page Page.
 * @param {string} label Field label.
 * @param {string} name Option label.
 */
export const pickRadioOption = async (page, label, name) => {
  await getRadioOptions(page, label)
    .and(page.getByRole('radio', { name, exact: true }))
    .click();
};

/**
 * Open a collection from the sidebar.
 * @param {Page} page Page.
 * @param {string} name Collection label.
 * @returns {Promise<Locator>} Collection.
 */
export const openCollection = async (page, name) => {
  const collection = page.getByRole('main', { name: new RegExp(`${name}.*Collection`) });

  await page
    .getByRole('tree', { name: 'Collection List' })
    .getByRole('treeitem', { name: new RegExp(`^${name}\\b`) })
    .click();
  await expect(collection).toBeVisible();

  return collection;
};

/**
 * Get the grid in a collection’s entry list.
 * @param {Page} page Page.
 * @returns {Locator} Grid.
 */
export const getEntryList = (page) =>
  page.getByRole('group', { name: 'Entry List' }).getByRole('grid');

/**
 * Get the rows of a collection’s entry list, leaving out the header row of the table view. The
 * captions of the row groups, such as “Unpublished Entries”, are rows too, and included.
 * @param {Page | Locator} scope Page, to look in the entry list, or an element to look in, such as
 * the collection or a row group.
 * @returns {Locator} Rows.
 */
export const getEntryRows = (scope) => {
  const page = 'goto' in scope ? scope : scope.page();

  return ('goto' in scope ? getEntryList(scope) : scope)
    .getByRole('row')
    .and(page.locator(':not(.grid-head) > [role="row"]'));
};

/**
 * Get the row groups of a collection’s entry list, leaving out the header of the table view.
 * @param {Page} page Page.
 * @returns {Locator} Row groups.
 */
export const getEntryGroups = (page) =>
  getEntryList(page).getByRole('rowgroup').and(page.locator(':not(.grid-head)'));

/**
 * Open an entry in the editor by clicking its row, and wait until its title is shown.
 * @param {Page} page Page.
 * @param {string} title Entry title.
 * @param {object} [options] Options.
 * @param {string} [options.collection] Label of the collection to open from the sidebar first.
 * @param {boolean} [options.exact] Whether the row name is the title alone, rather than starting
 * with it.
 * @param {boolean} [options.checkTitle] Whether to wait until the Title field shows the title.
 * Turn it off for an entry whose title is in another field.
 * @returns {Promise<Locator>} Editor.
 */
export const openEntry = async (
  page,
  title,
  { collection, exact = false, checkTitle = true } = {},
) => {
  if (collection) {
    await openCollection(page, collection);
  }

  await page
    .getByRole('row', exact ? { name: title, exact: true } : { name: new RegExp(`^${title}`) })
    .click();

  const editor = getEditor(page);

  if (checkTitle) {
    await expect(editor.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(title);
  }

  return editor;
};

/**
 * Open the “First Post” entry the Git backend mocks start with, and wait until its body is shown.
 * @param {Page} page Page.
 * @returns {Promise<Locator>} Editor.
 */
export const openFirstPost = async (page) => {
  const editor = getEditor(page);

  await page.getByRole('row', { name: /First Post/ }).click();
  await expect(editor.getByRole('textbox', { name: 'Body' })).toHaveValue('Hello, world!');

  return editor;
};

/**
 * Click a control and get the URL of the tab it opens, once loaded. Answer the request for the URL
 * with `page.route()`, so no real site is loaded.
 * @param {Page} page Page.
 * @param {Locator | (() => Promise<void>)} control Control to click, or a function clicking it.
 * @returns {Promise<string>} URL.
 */
export const getOpenedURL = async (page, control) => {
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    typeof control === 'function' ? control() : control.click(),
  ]);

  await popup.waitForLoadState();

  const url = popup.url();

  await popup.close();

  return url;
};

/**
 * Turn on Developer Mode. Call it before the CMS is opened.
 * @param {Page} page Page.
 */
export const enableDeveloperMode = async (page) => {
  await page.addInitScript(() => {
    localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ devModeEnabled: true }));
  });
};

/**
 * Open the Revisions dialog from a commit in the History panel and get the URL of the commit on the
 * Git hosting service, which is only linked to in Developer Mode.
 * @param {Page} page Page.
 * @param {Locator} commit Commit in the History panel.
 * @param {string} hostPattern Glob of the hosting service, to answer the page it opens.
 * @returns {Promise<string>} URL.
 */
export const getCommitURL = async (page, commit, hostPattern) => {
  await page.context().route(hostPattern, (route) => route.fulfill({ body: '' }));
  await commit.getByRole('button').click();

  return getOpenedURL(
    page,
    page.getByRole('dialog', { name: /^Revisions of/ }).getByRole('link', { name: /^View on/ }),
  );
};

/**
 * Get the color of the center pixel of an image, with each channel rounded to 0 or 255, as a
 * thumbnail can be slightly off the original color. A preview sets its `src` once it has been
 * looked up, which takes a frame or two, so this returns `null` until the image has loaded instead
 * of throwing, which would stop `expect.poll()` rather than have it try again. `decode()` isn’t
 * used for the same reason: Chrome rejects it for an image whose loading is still settling.
 * @param {Locator} image Image.
 * @returns {Promise<number[] | null>} Red, green and blue values, or `null` if not loaded yet.
 */
export const getColor = (image) =>
  image.evaluate((/** @type {HTMLImageElement} */ img) => {
    if (!img.complete || !img.naturalWidth) {
      return null;
    }

    const canvas = document.createElement('canvas');
    const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));

    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    context.drawImage(img, 0, 0);

    return Array.from(
      context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data.slice(0, 3),
    ).map((value) => (value < 128 ? 0 : 255));
  });

/**
 * Get the names of the assets listed in the Asset Library, in order.
 * @param {Page} page Page.
 * @returns {Promise<string[]>} File names.
 */
export const listedAssets = (page) =>
  page
    .getByRole('grid', { name: 'Assets' })
    .getByRole('row')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label') ?? ''));

/**
 * Click a button that opens the browser’s file picker, and choose the given files in it.
 * @param {Locator} button Button.
 * @param {Parameters<FileChooser['setFiles']>[0]} files Files.
 * @returns {Promise<FileChooser>} File picker, e.g. to check whether it accepted several files.
 */
export const chooseFiles = async (button, files) => {
  const [chooser] = await Promise.all([button.page().waitForEvent('filechooser'), button.click()]);

  await chooser.setFiles(files);

  return chooser;
};

/**
 * Choose files to upload with the Upload New Assets button of the Asset Library, and get the
 * dialog that lists them before they are uploaded.
 * @param {Page} page Page.
 * @param {Parameters<FileChooser['setFiles']>[0]} files Files.
 * @returns {Promise<Locator>} Upload dialog.
 */
export const chooseAssetsToUpload = async (page, files) => {
  // An empty asset list has an Upload button of its own besides the one in the toolbar
  await page.getByRole('button', { name: 'Upload New Assets' }).first().click();
  await chooseFiles(
    page.getByRole('dialog', { name: 'Upload New Assets' }).getByRole('button', {
      name: 'Choose Files',
    }),
    files,
  );

  return page.getByRole('alertdialog', { name: 'Upload New Assets' });
};

/**
 * Upload files with the Upload New Assets button of the Asset Library, and wait for the dialog to
 * close. The files may still be on their way to the repository.
 * @param {Page} page Page.
 * @param {Parameters<FileChooser['setFiles']>[0]} files Files.
 */
export const uploadAssets = async (page, files) => {
  const dialog = await chooseAssetsToUpload(page, files);

  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(dialog).toBeHidden();
};

/**
 * Open an asset folder from the folder list in the Asset Library.
 * @param {Page} page Page.
 * @param {RegExp} name Folder name, followed by the number of assets.
 */
export const openFolder = async (page, name) => {
  const option = page.getByRole('listbox', { name: 'Asset Folder List' }).getByRole('option', {
    name,
  });

  await option.click();
  await expect(option).toHaveAttribute('aria-selected', 'true');
};

/**
 * Open the Editorial Workflow board.
 * @param {Page} page Page.
 * @returns {Promise<Locator>} Board.
 */
export const openBoard = async (page) => {
  await page.getByRole('radio', { name: 'Editorial Workflow' }).click();

  return page.getByRole('group', { name: 'Editorial Workflow' });
};

/**
 * Get the card of an entry on the Editorial Workflow board.
 * @param {Locator} board Board, or one of its columns.
 * @param {string} title Entry title.
 * @returns {Locator} Card.
 */
export const getCard = (board, title) =>
  board.getByRole('listitem').filter({ has: board.page().getByRole('button', { name: title }) });

/**
 * Turn developer mode on before the CMS loads, which offers the CMS Configuration section.
 * @param {Page} page Page.
 */
export const enableDevMode = async (page) => {
  await page.addInitScript(() => {
    localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ devModeEnabled: true }));
  });
};

/**
 * Open the CMS Configuration section of the Administration page.
 * @param {Page} page Page.
 */
export const openConfigSection = async (page) => {
  // Sveltia UI animates every scroll, so the page may still be moving when Playwright clicks an
  // element it has just scrolled into view, and a popup opened by the click then closes
  await page.addStyleTag({ content: '* { scroll-behavior: auto !important; }' });
  await page.evaluate(() => {
    window.location.hash = '/admin/config';
  });
  await expect(page.getByRole('main', { name: 'CMS Configuration' })).toBeVisible();
};

/**
 * Open the History panel of the entry open in the Content Editor, then the Revisions dialog on its
 * newest commit.
 * @param {Page} page Page.
 * @param {object} [options] Options.
 * @param {number} [options.commitCount] Number of commits the panel should list, checked before
 * opening the dialog.
 * @returns {Promise<Locator>} Dialog.
 */
export const openRevisionsDialog = async (page, { commitCount } = {}) => {
  await page
    .getByRole('radiogroup', { name: 'Sidebar Panels' })
    .getByRole('radio', { name: 'History' })
    .click();

  const commits = page.getByRole('group', { name: 'History', exact: true }).getByRole('listitem');

  if (commitCount !== undefined) {
    await expect(commits).toHaveCount(commitCount);
  }

  await commits.first().getByRole('button').click();

  const dialog = page.getByRole('dialog', { name: /^Revisions of/ });

  await expect(dialog).toBeVisible();

  return dialog;
};

/**
 * Open the Revisions dialog of the first post from its History panel, check the diff of the
 * newest commit, which changed “world” to “Sveltia” in the body, then restore the revision before
 * it. The first post has to be saved twice: first with “Hello, world!”, then with “Hello,
 * Sveltia!”, the latter with the given commit message.
 * @param {Page} page Page.
 * @param {string} message Message of the newest commit.
 * @returns {Promise<Locator>} Content editor, holding the restored revision as unsaved changes.
 */
export const restoreFirstRevision = async (page, message) => {
  const editor = getEditor(page);

  await page.getByRole('row', { name: /First Post/ }).click();
  await expect(editor.getByRole('textbox', { name: 'Body' })).toHaveValue('Hello, Sveltia!');

  // The newest commit opens with the change it made
  const dialog = await openRevisionsDialog(page, { commitCount: 2 });
  const body = dialog.getByRole('region', { name: 'Body' });

  await expect(dialog).toHaveAccessibleName(/^Revisions of “\u2068First Post\u2069”$/);
  await expect(dialog).toContainText(message);
  await expect(dialog).toContainText('Current revision');
  await expect(body.locator('del')).toHaveText('world');
  await expect(body.locator('ins')).toHaveText('Sveltia');
  // The unchanged title is only shown on demand
  await expect(dialog.getByRole('region', { name: 'Title' })).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Next' })).toBeDisabled();
  // The current revision can’t be restored
  await expect(dialog.getByRole('button', { name: 'Restore This Revision' })).toBeDisabled();

  await dialog.getByRole('button', { name: 'Previous' }).click();
  await expect(dialog).toContainText('This is the first revision of the entry.');
  await dialog.getByRole('button', { name: 'Restore This Revision' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('status').filter({ hasText: 'The revision has been restored.' }),
  ).toBeVisible();
  // Restored as unsaved changes
  await expect(editor.getByRole('textbox', { name: 'Body' })).toHaveValue('Hello, world!');

  return editor;
};

/**
 * Choose what a search is limited to, with the dropdown next to the Search Results heading.
 * @param {Page} page Page.
 * @param {string} name Name of the option, e.g. `All Contents` or a collection label.
 */
export const selectSearchTarget = async (page, name) => {
  await page.getByRole('combobox', { name: 'Search In' }).click();
  // The Asset Library sidebar has options of the same names
  await page.getByRole('listbox', { name: 'Search In' }).getByRole('option', { name }).click();
};

/**
 * Get the rows of the search results, leaving out the headings of the result groups, which are
 * rows too.
 * @param {Page} page Page.
 * @param {'Entries' | 'Assets'} [name] Name of the results grid.
 * @returns {Locator} Rows.
 */
export const getSearchResults = (page, name = 'Entries') =>
  page
    .getByRole('main')
    .getByRole('grid', { name })
    .getByRole('row')
    .and(page.locator(':not(.row-group-caption)'));

/**
 * Get the groups of the search results: the matches in the collection or folder the search started
 * from, and the others. There’s none when the results aren’t grouped.
 * @param {Page} page Page.
 * @param {'Entries' | 'Assets'} [name] Name of the results grid.
 * @returns {Locator} Row groups.
 */
export const getSearchGroups = (page, name = 'Entries') =>
  page.getByRole('main').getByRole('grid', { name }).getByRole('rowgroup');

/**
 * Give the entry open in the editor another slug, without saving it.
 * @param {CMS} cms CMS fixture.
 * @param {Page} page Page.
 * @param {string} slug New slug.
 */
export const editSlug = async (cms, page, slug) => {
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Edit Slug' }),
  );

  const panel = page.getByRole('group', { name: 'Slug', exact: true });

  await panel.getByRole('button', { name: 'Edit Slug' }).click();
  await panel.getByRole('textbox', { name: 'Slug' }).fill(slug);
  await panel.getByRole('textbox', { name: 'Slug' }).press('Enter');
  await expect(panel.getByText(slug, { exact: true })).toBeVisible();
};

/**
 * Read what the file cache in IndexedDB, which all the tabs of a browser share, holds for a file.
 * @param {Page} page Page.
 * @param {string} path File path.
 * @returns {Promise<{ head?: string, sha?: string }>} Commit the cache is recorded at, and blob SHA
 * of the cached file.
 */
const readFileCache = (page, path) =>
  page.evaluate(async (filePath) => {
    /**
     * Get the result of an IndexedDB request.
     * @param {IDBRequest} request Request.
     * @returns {Promise<any>} Result.
     */
    const getResult = (request) =>
      new Promise((resolve, reject) => {
        request.addEventListener('success', () => resolve(request.result));
        request.addEventListener('error', () => reject(request.error));
      });

    /** @type {{ head?: string, sha?: string }} */
    const cache = {};

    await Promise.all(
      (await indexedDB.databases()).map(async ({ name }) => {
        const db = await getResult(indexedDB.open(/** @type {string} */ (name)));
        const storeNames = ['meta', 'file-cache'];

        if (storeNames.every((storeName) => db.objectStoreNames.contains(storeName))) {
          const transaction = db.transaction(storeNames);

          const [head, file] = await Promise.all([
            getResult(transaction.objectStore('meta').get('last_commit_hash')),
            getResult(transaction.objectStore('file-cache').get(filePath)),
          ]);

          Object.assign(cache, { head, sha: file?.sha });
        }

        db.close();
      }),
    );

    return cache;
  }, path);

/**
 * Open the first post of a mocked Git repository in one tab, ready to be edited, then open the CMS
 * in a second tab of the same browser. The first tab has finished its own check for changes by the
 * time this returns, and any check it makes from then on is recorded, so a test can tell that it
 * hasn’t learned of a change by itself. Other requests, e.g. for the deploy status, don’t matter.
 * @param {object} args Arguments.
 * @param {CMS} args.cms CMS fixture.
 * @param {Page} args.page First tab.
 * @param {MockGitHub | MockGitea} args.host Mocked Git service.
 * @param {string} args.path Path of the first post in the repository.
 * @param {(request: Request) => boolean} args.isHeadRequest Whether a request asks for the head of
 * the branch, which is how a check for changes starts.
 * @returns {Promise<{ editor: Locator, otherPage: Page, requests: string[] }>} Content editor in
 * the first tab, the second tab, and the requests the first tab has checked for changes with.
 */
const openFirstPostWithOtherTab = async ({ cms, page, host, path, isHeadRequest }) => {
  await cms.open();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  // The first tab is done writing the cache, so it can’t write over what the second one writes
  await expect
    .poll(() => readFileCache(page, path))
    .toEqual({ head: host.head.oid, sha: host.head.tree.get(path) });

  // Opening an entry checks for changes
  const checked = page.waitForResponse((response) => isHeadRequest(response.request()));
  const editor = await openFirstPost(page);

  await (await checked).finished();

  /** @type {string[]} */
  const requests = [];

  page.on('request', (request) => {
    if (isHeadRequest(request)) {
      requests.push(`${request.method()} ${request.url()}`);
    }
  });

  const otherPage = await page.context().newPage();

  // The session is in `localStorage`, which the tabs share, so this one signs in on its own
  await otherPage.goto(cms.adminPath);
  await expect(otherPage.getByRole('row', { name: /First Post/ })).toBeVisible();

  return { editor, otherPage, requests };
};

/**
 * Check that saving the first post in one tab warns about a colleague’s change that another tab has
 * loaded, and that it can be saved anyway.
 * @param {Parameters<typeof openFirstPostWithOtherTab>[0]} args Arguments.
 */
export const checkWarningAfterOtherTabLoads = async (args) => {
  const { page, host, path } = args;
  const { editor, otherPage, requests } = await openFirstPostWithOtherTab(args);

  host.commit({ [path]: '---\ntitle: First Post\n---\n\nHello from Alex!\n' });
  await otherPage.reload();
  // The other tab has put the colleague’s version in the shared cache
  await expect
    .poll(() => readFileCache(otherPage, path))
    .toEqual({ head: host.head.oid, sha: host.head.tree.get(path) });

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello from Mona!');
  // The first tab hasn’t checked for changes by itself
  expect(requests).toEqual([]);
  await editor.getByRole('button', { name: 'Save' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Entry Changed by Someone Else' });

  await expect(dialog).toBeVisible();
  expect(host.received).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Save Anyway' }).click();

  await expect
    .poll(() => host.readFile(path))
    .toBe('---\ntitle: First Post\n---\n\nHello from Mona!\n');
};

/**
 * Check that saving the first post in one tab warns about a change saved in another tab, and
 * doesn’t write over it.
 * @param {Parameters<typeof openFirstPostWithOtherTab>[0]} args Arguments.
 */
export const checkWarningAfterOtherTabSaves = async (args) => {
  const { page, host, path } = args;
  const { editor, otherPage, requests } = await openFirstPostWithOtherTab(args);
  const otherEditor = await openFirstPost(otherPage);

  await otherEditor.getByRole('textbox', { name: 'Body' }).fill('Hello from the other tab!');
  await saveEntry(otherEditor);
  expect(host.received).toHaveLength(1);
  // The other tab has put its version in the shared cache
  await expect
    .poll(async () => (await readFileCache(otherPage, path)).sha)
    .toBe(host.head.tree.get(path));

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello from Mona!');
  // The first tab hasn’t checked for changes by itself
  expect(requests).toEqual([]);
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect(
    page.getByRole('alertdialog', { name: 'Entry Changed by Someone Else' }),
  ).toBeVisible();
  expect(host.received).toHaveLength(1);
  expect(host.readFile(path)).toBe('---\ntitle: First Post\n---\n\nHello from the other tab!\n');
};

/**
 * Confirm that an entry is to be marked ready, in the dialog listing what’s published along with
 * it. Without anything to list, there’s no such dialog.
 * @param {Page} page Page.
 * @param {string | string[]} path Path of the only file listed, or the texts of all the items.
 */
export const confirmMarkingAsReady = async (page, path) => {
  const dialog = page.getByRole('alertdialog', { name: 'Mark as Ready' });

  await expect(dialog.getByRole('listitem')).toContainText(path);
  await dialog.getByRole('button', { name: 'Mark as Ready' }).click();
};
