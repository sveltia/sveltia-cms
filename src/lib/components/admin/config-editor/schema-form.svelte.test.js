import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';
import { entryTemplateFiles } from '$lib/services/contents/templates';
import { dragOnto } from '$lib/test/drag';

import SchemaForm from './schema-form.svelte';

vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

/**
 * A schema whose `Thing` definition has an option of each kind.
 */
const SCHEMA = {
  definitions: {
    Thing: {
      properties: {
        title: { type: 'string' },
        count: { type: 'integer' },
        ratio: { type: 'number' },
        mode: { $ref: '#/definitions/Mode' },
        enabled: { type: 'boolean' },
        hidden: { type: 'string' },
        nested: { type: 'object' },
        name: { type: 'string' },
      },
    },
    Mode: { enum: ['fast', 'slow'] },
    Required: {
      properties: {
        name: { type: 'string' },
        title: { type: 'string' },
        count: { type: 'integer' },
        mode: { $ref: '#/definitions/Mode' },
      },
      required: ['name', 'count', 'mode'],
    },
    Empty: { properties: { nested: { type: 'object' } } },
    Root: {
      properties: {
        i18n: { $ref: '#/definitions/I18n' },
        logo: { $ref: '#/definitions/I18n' },
      },
    },
    I18n: {
      type: 'object',
      properties: {
        default_locale: { type: 'string' },
        // Refers to itself, which stops after a few levels
        inner: { $ref: '#/definitions/I18n' },
      },
    },
    Collection: {
      properties: {
        i18n: { anyOf: [{ type: 'boolean' }, { $ref: '#/definitions/I18n' }] },
        slug: { anyOf: [{ type: 'string' }, { $ref: '#/definitions/I18n' }] },
        thumbnail: {
          anyOf: [
            { type: 'string' },
            { type: 'boolean' },
            { type: 'array', items: { type: 'string' } },
          ],
        },
        // Its object has nothing to show, so it can only be chosen as a boolean
        empty: { anyOf: [{ type: 'boolean' }, { $ref: '#/definitions/Nothing' }] },
      },
    },
    Nothing: { type: 'object', properties: {} },
    Picture: {
      properties: {
        fields: {
          type: 'array',
          items: { anyOf: [{ $ref: '#/definitions/Name' }, { $ref: '#/definitions/Property' }] },
        },
      },
    },
    Page: {
      properties: {
        fields: {
          type: 'array',
          items: {
            anyOf: [
              { $ref: '#/definitions/AnyField' },
              { $ref: '#/definitions/PageName' },
              { $ref: '#/definitions/PageProperty' },
              { $ref: '#/definitions/Include' },
            ],
          },
        },
      },
    },
    AnyField: { anyOf: [{ $ref: '#/definitions/Property' }] },
    PageName: { enum: ['title', 'description', 'image', 'noindex'] },
    PageProperty: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        property: { $ref: '#/definitions/PageName' },
        fallback: { type: 'string' },
        media_folder: { type: 'string' },
      },
    },
    Include: { type: 'object', properties: { include: { type: 'string' } } },
    Name: { enum: ['src', 'alt', 'title'] },
    Property: {
      type: 'object',
      properties: { name: { type: 'string' }, hint: { type: 'string' } },
    },
    Lists: {
      properties: {
        tags: { type: 'array', items: { type: 'string' } },
        choices: { type: 'array', items: { type: 'string' } },
      },
    },
  },
};

describe('SchemaForm', () => {
  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  test('lists the options with a simple value, the name first, leaving out the excluded', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(SchemaForm, {
      props: { definitionName: 'Thing', target: {}, exclude: ['hidden'] },
    });

    await expect.element(page.getByRole('textbox', { name: 'name', exact: true })).toBeVisible();
    expect([...document.querySelectorAll('code')].map((code) => code.textContent)).toEqual([
      'name',
      'title',
      'count',
      'ratio',
      'mode',
      'enabled',
    ]);
  });

  test('edits the collections of a Relation field, leaving a list with options alone', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue({
      definitions: {
        RelationField: {
          properties: {
            collection: { type: 'string' },
            file: { type: 'string' },
            collections: {
              type: 'array',
              items: {
                anyOf: [{ type: 'string' }, { $ref: '#/definitions/RelationFieldCollection' }],
              },
            },
          },
        },
        RelationFieldCollection: { type: 'object', properties: {} },
      },
    });

    const target = $state(/** @type {Record<string, any>} */ ({ collections: ['posts'] }));

    await render(SchemaForm, { props: { definitionName: 'RelationField', target } });

    const list = page.getByRole('textbox', { name: 'collections' });

    await expect.element(list).toHaveValue('posts');
    expect(page.getByRole('textbox', { name: 'collection', exact: true }).elements()).toHaveLength(
      0,
    );

    await userEvent.fill(list, 'posts\npages');
    expect(target.collections).toEqual(['posts', 'pages']);

    const withOptions = $state({ collections: ['posts', { collection: 'pages' }] });

    await render(SchemaForm, { props: { definitionName: 'RelationField', target: withOptions } });

    // Only the form above has the input
    expect(page.getByRole('textbox', { name: 'collections' }).elements()).toHaveLength(1);
    expect(withOptions.collections).toEqual(['posts', { collection: 'pages' }]);
  });

  test('marks the required options', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(SchemaForm, { props: { definitionName: 'Required', target: {} } });

    await expect.element(page.getByRole('textbox', { name: 'name', exact: true })).toBeVisible();
    expect(
      [...document.querySelectorAll('.option > .label')].map((label) => [
        label.querySelector('code')?.textContent,
        !!label.querySelector('.required'),
      ]),
    ).toEqual([
      ['name', true],
      ['title', false],
      ['count', true],
      ['mode', true],
    ]);
    await expect
      .element(page.getByRole('textbox', { name: 'name', exact: true }))
      .toHaveAttribute('aria-required', 'true');
    await expect
      .element(page.getByRole('textbox', { name: 'title', exact: true }))
      .not.toHaveAttribute('aria-required', 'true');
    await expect
      .element(page.getByRole('combobox', { name: 'mode', exact: true }))
      .toHaveAttribute('aria-required', 'true');
  });

  test('edits a string option, which is removed when emptied', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ title: 'Blog', name: 5 });

    await render(SchemaForm, { props: { definitionName: 'Thing', target } });

    const title = page.getByRole('textbox', { name: 'title' });

    await expect.element(title).toHaveValue('Blog');
    // A value of another type is shown as empty
    await expect.element(page.getByRole('textbox', { name: 'name' })).toHaveValue('');

    await title.fill('News');
    expect(target.title).toBe('News');

    await title.clear();
    expect(target).not.toHaveProperty('title');
  });

  test('edits a list of strings, one per line, leaving out a list it can’t show', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ tags: ['news', 'blog'], choices: [{ label: 'A' }] });

    await render(SchemaForm, { props: { definitionName: 'Lists', target } });

    const tags = page.getByRole('textbox', { name: 'tags' });

    await expect.element(tags).toHaveValue('news\nblog');
    await expect.element(tags).toHaveAttribute('placeholder', 'One value per line');
    await expect.element(page.getByRole('textbox', { name: 'choices' })).not.toBeInTheDocument();

    // The value is set as it’s typed, keeping the blank line until the input loses focus
    await tags.fill(' news \n\nevents');
    await expect.poll(() => target.tags).toEqual(['news', 'events']);
    await expect.element(tags).toHaveValue(' news \n\nevents');
    await userEvent.tab();
    await expect.element(tags).toHaveValue('news\nevents');

    await tags.clear();
    await userEvent.tab();
    await expect.poll(() => target).not.toHaveProperty('tags');
    await expect.element(tags).toHaveValue('');
  });

  test('edits an object option in a nested form, created and removed as needed', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ logo: 'x' });

    await render(SchemaForm, { props: { definitionName: 'Root', target } });

    // A value that isn’t an object can’t be shown
    await expect.element(page.getByRole('button', { name: 'logo' })).not.toBeInTheDocument();

    await expect
      .element(page.getByRole('button', { name: 'i18n' }))
      .toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'i18n' }).click();

    const locale = page.getByRole('textbox', { name: 'default_locale' }).first();

    await locale.fill('en');
    expect(target.i18n).toEqual({ default_locale: 'en' });

    // The forms nest two levels deep at most
    await page.getByRole('button', { name: 'inner' }).click();
    await expect
      .poll(() => page.getByRole('textbox', { name: 'default_locale' }).elements())
      .toHaveLength(2);
    expect(page.getByRole('button', { name: 'inner' }).elements()).toHaveLength(1);

    await locale.clear();
    expect(target).toEqual({ logo: 'x' });
    // The group stays open as its last value is cleared
    await expect
      .element(page.getByRole('button', { name: 'i18n' }))
      .toHaveAttribute('aria-expanded', 'true');
  });

  test('chooses a value or an object, which gets a form kept even when emptied', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ empty: { a: 1 } });

    await render(SchemaForm, { props: { definitionName: 'Collection', target } });

    // An object that can’t be shown leaves the option out
    await expect.element(page.getByRole('combobox', { name: 'empty' })).not.toBeInTheDocument();

    const i18n = page.getByRole('combobox', { name: 'i18n' });

    await i18n.click();
    await page.getByRole('option', { name: 'true' }).click();
    expect(target.i18n).toBe(true);
    await expect
      .element(page.getByRole('textbox', { name: 'default_locale' }))
      .not.toBeInTheDocument();

    await i18n.click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await expect.poll(() => target.i18n).toEqual({});
    await expect.element(page.getByRole('group', { name: 'i18n' })).toBeVisible();

    const locale = page.getByRole('textbox', { name: 'default_locale' }).first();

    await locale.fill('en');
    expect(target.i18n).toEqual({ default_locale: 'en' });
    await locale.clear();
    expect(target.i18n).toEqual({});

    await i18n.click();
    await page.getByRole('option', { name: 'Default' }).click();
    await expect.poll(() => target).not.toHaveProperty('i18n');
  });

  test('chooses to enter any text, kept chosen while the text is emptied', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({});

    await render(SchemaForm, { props: { definitionName: 'Collection', target } });

    const slug = page.getByRole('combobox', { name: 'slug' });
    const template = page.getByRole('textbox', { name: 'slug' });

    await expect.element(template).not.toBeInTheDocument();
    await slug.click();
    await page.getByRole('option', { name: 'Text' }).click();
    await expect.element(template).toHaveValue('');
    expect(target).toEqual({});

    await template.fill('{{year}}-{{slug}}');
    expect(target.slug).toBe('{{year}}-{{slug}}');
    await template.clear();
    expect(target).toEqual({});
    await expect.element(template).toBeVisible();

    await slug.click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await expect.poll(() => target.slug).toEqual({});
    await expect.element(template).not.toBeInTheDocument();
    // Choosing text again leaves the object out, and its form with it
    await slug.click();
    await page.getByRole('option', { name: 'Text' }).click();
    await expect.poll(() => target).toEqual({});
    await expect.element(template).toHaveValue('');
    await expect.element(page.getByRole('group', { name: 'slug' })).not.toBeInTheDocument();
  });

  test('chooses to enter a list of strings, kept chosen while the list is emptied', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ thumbnail: 'image' });

    await render(SchemaForm, { props: { definitionName: 'Collection', target } });

    const thumbnail = page.getByRole('combobox', { name: 'thumbnail' });
    const lines = page.getByRole('textbox', { name: 'thumbnail' });

    await expect.element(lines).toHaveValue('image');
    await thumbnail.click();
    await page.getByRole('option', { name: 'List' }).click();
    // The text, which isn’t a list, is left out
    await expect.poll(() => target).toEqual({});
    await expect.element(lines).toHaveValue('');
    await expect.element(lines).toHaveAttribute('placeholder', 'One value per line');

    await lines.fill('image\ncover');
    expect(target.thumbnail).toEqual(['image', 'cover']);
    await lines.clear();
    expect(target).toEqual({});
    await expect.element(lines).toBeVisible();

    await thumbnail.click();
    await page.getByRole('option', { name: 'true' }).click();
    expect(target.thumbnail).toBe(true);
    await expect.element(lines).not.toBeInTheDocument();
  });

  test('shows a list set in the file as a list', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(SchemaForm, {
      props: { definitionName: 'Collection', target: { thumbnail: ['image', 'cover'] } },
    });

    await expect
      .element(page.getByRole('combobox', { name: 'thumbnail' }))
      .toHaveTextContent('List');
    await expect
      .element(page.getByRole('textbox', { name: 'thumbnail' }))
      .toHaveValue('image\ncover');
  });

  test('shows text set in the file as text', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(SchemaForm, {
      props: { definitionName: 'Collection', target: { slug: '{{slug}}' } },
    });

    await expect.element(page.getByRole('combobox', { name: 'slug' })).toHaveTextContent('Text');
    await expect.element(page.getByRole('textbox', { name: 'slug' })).toHaveValue('{{slug}}');
  });

  test('keeps the options of a chosen object as the list reports its value', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ empty: false, i18n: { default_locale: 'fr' } });

    await render(SchemaForm, { props: { definitionName: 'Collection', target } });

    await expect.element(page.getByRole('combobox', { name: 'i18n' })).toHaveTextContent('Custom');
    // The list of a boolean whose object can’t be shown has no Custom choice
    await page.getByRole('combobox', { name: 'empty' }).click();
    await expect.element(page.getByRole('option', { name: 'Custom' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(target.i18n).toEqual({ default_locale: 'fr' });
  });

  test('opens a group the configuration already sets', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(SchemaForm, {
      props: { definitionName: 'Root', target: { i18n: { default_locale: 'en' } } },
    });

    await expect
      .element(page.getByRole('button', { name: 'i18n' }))
      .toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(page.getByRole('textbox', { name: 'default_locale' }).first())
      .toHaveValue('en');
  });

  test('edits a number option, which is removed when emptied', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ count: 3, ratio: 'half' });

    await render(SchemaForm, { props: { definitionName: 'Thing', target } });

    const count = page.getByRole('spinbutton', { name: 'count' });
    const ratio = page.getByRole('spinbutton', { name: 'ratio' });

    await expect.element(count).toHaveValue('3');
    // A value of another type is shown as empty
    await expect.element(ratio).toHaveValue('');

    await ratio.fill('0.5');
    expect(target.ratio).toBe(0.5);

    await count.clear();
    await expect.poll(() => target).not.toHaveProperty('count');
  });

  test('chooses the value of an option with a list of values, or its default', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({});

    await render(SchemaForm, { props: { definitionName: 'Thing', target } });

    const mode = page.getByRole('combobox', { name: 'mode' });

    await expect.element(mode).toHaveTextContent('Default');
    await mode.click();
    await page.getByRole('option', { name: 'slow' }).click();
    await expect.poll(() => target.mode).toBe('slow');
    await expect.element(mode).toHaveTextContent('slow');

    await mode.click();
    await page.getByRole('option', { name: 'Default' }).click();
    await expect.poll(() => target).not.toHaveProperty('mode');
  });

  test('chooses a boolean value, or the default', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ enabled: true });

    await render(SchemaForm, { props: { definitionName: 'Thing', target } });

    const enabled = page.getByRole('combobox', { name: 'enabled' });

    await expect.element(enabled).toHaveTextContent('true');
    await enabled.click();
    await page.getByRole('option', { name: 'false' }).click();
    await expect.poll(() => target.enabled).toBe(false);
  });

  test('tells when there is nothing to edit', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(SchemaForm, { props: { definitionName: 'Empty', target: {} } });

    await expect.element(page.getByText('There is nothing to edit here.')).toBeVisible();
  });

  test('tells when the build has no schema', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(undefined);
    await render(SchemaForm, { props: { definitionName: 'Thing', target: {} } });

    await expect
      .element(page.getByText(/this build of the CMS doesn’t include the configuration schema/))
      .toBeVisible();
  });

  test('edits a list of image properties', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({});

    await render(SchemaForm, { props: { definitionName: 'Picture', target } });

    const group = page.getByRole('group', { name: 'fields', exact: true });
    const add = group.getByRole('button', { name: 'Add' });

    /**
     * Add a property.
     * @param {string} name Name.
     */
    const addProperty = async (name) => {
      await add.click();
      await page.getByRole('menuitem', { name }).click();
    };

    await expect.element(group.getByRole('button', { name: 'Delete' })).toBeDisabled();

    // The image itself comes along, and the new property is selected
    await addProperty('alt');
    await expect.poll(() => target.fields).toEqual(['src', 'alt']);
    await expect
      .element(group.getByRole('option', { name: 'alt' }))
      .toHaveAttribute('aria-selected', 'true');

    await addProperty('title');
    await expect.poll(() => target.fields).toEqual(['src', 'alt', 'title']);
    // Each can be listed once
    await expect.element(add).toBeDisabled();

    await group.getByRole('button', { name: 'Move Up' }).click();
    await expect.poll(() => target.fields).toEqual(['src', 'title', 'alt']);

    // The options are only there once asked for
    expect(group.getByRole('textbox', { name: 'hint' }).elements()).toHaveLength(0);
    await group.getByRole('combobox', { name: 'title' }).click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await group.getByRole('textbox', { name: 'hint' }).fill('Short');
    await expect
      .poll(() => target.fields)
      .toEqual(['src', { name: 'title', hint: 'Short' }, 'alt']);

    await group.getByRole('combobox', { name: 'title' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await expect.poll(() => target.fields).toEqual(['src', 'title', 'alt']);

    await dragOnto(
      /** @type {HTMLElement} */ (group.getByRole('option', { name: 'alt' }).element()),
      /** @type {HTMLElement} */ (group.getByRole('option', { name: 'src' }).element()),
    );
    await expect.poll(() => target.fields).toEqual(['alt', 'src', 'title']);
    // The selection follows
    await expect
      .element(group.getByRole('option', { name: 'title' }))
      .toHaveAttribute('aria-selected', 'true');

    await group.getByRole('button', { name: 'Delete' }).click();
    await expect
      .element(page.getByRole('alertdialog', { name: 'Delete' }))
      .toMatchTextContent('Delete “\u2068title\u2069”?');
    await page
      .getByRole('alertdialog', { name: 'Delete' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();

    // Leaves the option out once nothing is left
    for (let count = 3; count; count -= 1) {
      // eslint-disable-next-line no-await-in-loop
      await group.getByRole('option').first().click();
      // eslint-disable-next-line no-await-in-loop
      await group.getByRole('button', { name: 'Delete' }).click();
      // eslint-disable-next-line no-await-in-loop
      await page
        .getByRole('alertdialog', { name: 'Delete' })
        .getByRole('button', { name: 'Delete' })
        .click();
      // eslint-disable-next-line no-await-in-loop
      await expect.poll(() => target.fields?.length ?? 0).toBe(count - 1);
      // eslint-disable-next-line no-await-in-loop
      await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
    }

    expect(target).toEqual({});
  });

  test('edits a list of SEO properties, which can have fields as well', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({});

    await render(SchemaForm, { props: { definitionName: 'Page', target } });

    const group = page.getByRole('group', { name: 'fields', exact: true });

    // The default properties are kept, and the one added is selected wherever it is
    await group.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: 'title' }).click();
    await expect.poll(() => target.fields).toEqual(['title', 'description']);
    await expect
      .element(group.getByRole('option', { name: 'title' }))
      .toHaveAttribute('aria-selected', 'true');

    // Only the options the property uses are shown
    await group.getByRole('combobox', { name: 'title' }).click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await group.getByRole('textbox', { name: 'fallback' }).fill('heading');
    expect(group.getByRole('textbox', { name: 'media_folder' }).elements()).toHaveLength(0);
    await expect
      .poll(() => target.fields)
      .toEqual([{ name: 'title', fallback: 'heading' }, 'description']);

    // A field and a fieldset are edited elsewhere
    target.fields.push({ name: 'creator', widget: 'string' }, { include: 'social' });

    await group.getByRole('option', { name: 'creator' }).click();
    await expect.element(group.getByText(/select it in the list of fields/)).toBeVisible();
    expect(group.getByRole('combobox').elements()).toHaveLength(0);
    await group.getByRole('option', { name: 'social' }).click();
    await expect.element(group.getByText(/select it in the list of fields/)).toBeVisible();
    await group.getByRole('button', { name: 'Move Up' }).click();
    await expect
      .poll(() => target.fields.slice(2))
      .toEqual([{ include: 'social' }, { name: 'creator', widget: 'string' }]);
  });

  test('lets a blank image property be deleted', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ fields: ['src', ''] });

    await render(SchemaForm, { props: { definitionName: 'Picture', target } });

    const group = page.getByRole('group', { name: 'fields', exact: true });

    await group.getByRole('option').nth(1).click();
    await group.getByRole('button', { name: 'Delete' }).click();
    await page
      .getByRole('alertdialog', { name: 'Delete' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await expect.poll(() => target.fields).toEqual(['src']);
  });

  test('leaves out a list of image properties it can’t show', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(SchemaForm, {
      props: { definitionName: 'Picture', target: { fields: [1] } },
    });

    await expect.element(page.getByText('There is nothing to edit here.')).toBeVisible();
  });

  test('offers the templates of an entry collection for its default template', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue({
      definitions: { EntryCollection: { properties: { default_template: { type: 'string' } } } },
    });

    entryTemplateFiles.current = /** @type {any[]} */ ([
      { path: '.sveltia/templates/posts/review.json', text: '{"content":{}}' },
    ]);
    onTestFinished(() => {
      entryTemplateFiles.current = [];
    });

    /** @type {Record<string, any>} */
    const target = $state({ name: 'posts', default_template: 'review' });

    await render(SchemaForm, { props: { definitionName: 'EntryCollection', target } });

    const list = page.getByRole('combobox', { name: 'default_template' });

    await expect.element(list).toHaveTextContent('review');
    await list.click();
    await page.getByRole('option', { name: 'Default' }).click();
    await expect.poll(() => target).toEqual({ name: 'posts' });
  });
});
