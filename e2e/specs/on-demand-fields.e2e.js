import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, getEntryRows } from '../fixtures/ui.js';

const onDemand = { required: false, on_demand: true };
const file = 'content/posts/first-post.json';

test.use({
  config: {
    ...BASE_CONFIG,
    output: { unset_optional_fields: true },
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        format: 'json',
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'subtitle', label: 'Subtitle', ...onDemand },
          {
            name: 'image',
            label: 'Image',
            widget: 'object',
            fields: [
              { name: 'src', label: 'Source' },
              { name: 'alt', label: 'Alt', ...onDemand },
              { name: 'width', label: 'Width', widget: 'number', value_type: 'int', ...onDemand },
            ],
          },
          {
            name: 'links',
            label: 'Links',
            widget: 'list',
            fields: [
              { name: 'url', label: 'URL' },
              { name: 'note', label: 'Note', ...onDemand },
            ],
          },
        ],
      },
    ],
  },
});

test('adds the on-demand fields with a button, and takes them back', async ({ cms, page }) => {
  await cms.start({
    [file]: '{ "title": "First Post", "image": { "src": "a.png" }, "links": [{ "url": "b" }] }',
  });
  await getEntryRows(page).filter({ hasText: 'First Post' }).click();

  const editor = getEditor(page);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const addButtons = editor.getByRole('button', { name: 'Add Field' });
  const subtitle = editor.getByRole('group', { name: /Subtitle.* Field/ });
  const alt = editor.getByRole('group', { name: /Alt.* Field/ });
  const note = editor.getByRole('group', { name: /Note.* Field/ });

  /**
   * Choose a field from the Add Field menu listing it.
   * @param {import('@playwright/test').Locator} button Add Field button.
   * @param {string} name Field label.
   */
  const addField = async (button, name) => {
    await button.click();
    await page.getByRole('menuitem', { name }).click();
  };

  // One for the Object field, one for the list item and one for the entry, in this order
  await expect(addButtons).toHaveCount(3);
  await expect(subtitle).toHaveCount(0);
  await expect(alt).toHaveCount(0);
  await expect(note).toHaveCount(0);
  // Opening the entry changes nothing
  await expect(save).toBeDisabled();

  await addField(addButtons.nth(2), 'Subtitle');
  await expect(subtitle.getByRole('textbox')).toBeFocused();
  await subtitle.getByRole('textbox').fill('Hello');

  await addField(addButtons.nth(0), 'Alt');
  await expect(alt.getByRole('textbox')).toBeFocused();
  await alt.getByRole('textbox').fill('A picture');

  // The last one to add takes the button with it
  await addField(addButtons.nth(1), 'Note');
  await expect(note.getByRole('textbox')).toBeFocused();
  await note.getByRole('textbox').fill('A note');

  await save.click();

  await expect
    .poll(async () => JSON.parse(String(await cms.readRepoFile(file))))
    .toEqual({
      title: 'First Post',
      subtitle: 'Hello',
      image: { src: 'a.png', alt: 'A picture' },
      links: [{ url: 'b', note: 'A note' }],
    });

  await getEntryRows(page).filter({ hasText: 'First Post' }).click();
  await alt.getByRole('button', { name: 'Show Field Options' }).click();
  await page.getByRole('menuitem', { name: 'Unset' }).click();
  await expect(alt).toHaveCount(0);
  await expect(addButtons.nth(0)).toBeFocused();
  await addButtons.nth(0).click();
  await expect(page.getByRole('menuitem', { name: 'Alt' })).toBeVisible();
  await page.keyboard.press('Escape');

  await save.click();

  await expect
    .poll(async () => JSON.parse(String(await cms.readRepoFile(file))).image)
    .toEqual({ src: 'a.png' });
});
