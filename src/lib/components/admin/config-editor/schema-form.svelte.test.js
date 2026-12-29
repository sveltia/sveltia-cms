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
    Deep: { properties: { one: { $ref: '#/definitions/Level1' } } },
    Level1: { type: 'object', properties: { two: { $ref: '#/definitions/Level2' } } },
    Level2: { type: 'object', properties: { three: { $ref: '#/definitions/Level3' } } },
    Level3: {
      type: 'object',
      properties: {
        leaf: { type: 'string' },
        // Refers back to an ancestor
        back: { $ref: '#/definitions/Level1' },
      },
    },
    Choices: {
      properties: {
        collapsed: { anyOf: [{ type: 'boolean' }, { type: 'string', const: 'auto' }] },
        date_format: { type: ['string', 'boolean'] },
        center: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
        length: {
          anyOf: [
            { type: 'boolean', const: false },
            { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
          ],
        },
        step: { anyOf: [{ type: 'number' }, { type: 'string', const: 'any' }] },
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

    // An object doesn’t get a form again inside its own
    await expect.element(page.getByRole('button', { name: 'inner' })).not.toBeInTheDocument();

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
    const target = $state({ count: 3 });

    await render(SchemaForm, { props: { definitionName: 'Thing', target } });

    const count = page.getByRole('spinbutton', { name: 'count' });
    const ratio = page.getByRole('spinbutton', { name: 'ratio' });

    await expect.element(count).toHaveValue('3');
    await expect.element(ratio).toHaveValue('');

    await ratio.fill('0.5');
    expect(target.ratio).toBe(0.5);

    await count.clear();
    await expect.poll(() => target).not.toHaveProperty('count');
  });

  test('leaves out a number option of another type, keeping its value', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ ratio: 'half' });

    await render(SchemaForm, { props: { definitionName: 'Thing', target } });

    await expect.element(page.getByRole('spinbutton', { name: 'count' })).toBeVisible();
    await expect.element(page.getByRole('spinbutton', { name: 'ratio' })).not.toBeInTheDocument();
    expect(target).toEqual({ ratio: 'half' });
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

  test('nests forms as deep as the schema, rendering each once opened', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({});

    await render(SchemaForm, { props: { definitionName: 'Deep', target } });

    // Nothing inside is rendered until opened
    expect(document.querySelectorAll('button.header')).toHaveLength(1);

    await page.getByRole('button', { name: 'one' }).click();
    await page.getByRole('button', { name: 'two' }).click();
    await page.getByRole('button', { name: 'three' }).click();
    await page.getByRole('textbox', { name: 'leaf' }).fill('x');
    expect(target).toEqual({ one: { two: { three: { leaf: 'x' } } } });
    // `back` would nest without end
    await expect.element(page.getByRole('button', { name: 'back' })).not.toBeInTheDocument();

    // It stays rendered when closed
    await page.getByRole('button', { name: 'one' }).click();
    await expect
      .element(page.getByRole('button', { name: 'one' }))
      .toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelectorAll('button.header')).toHaveLength(3);
  });

  test('opens the groups set several levels deep', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(SchemaForm, {
      props: { definitionName: 'Deep', target: { one: { two: { three: { leaf: 'y' } } } } },
    });

    await expect.element(page.getByRole('textbox', { name: 'leaf' })).toHaveValue('y');
  });

  test('chooses a boolean or a constant string, keeping booleans', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ collapsed: 'auto' });

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    const collapsed = page.getByRole('combobox', { name: 'collapsed' });

    await expect.element(collapsed).toHaveTextContent('auto');
    await collapsed.click();
    await page.getByRole('option', { name: 'false' }).click();
    await expect.poll(() => target.collapsed).toBe(false);
    await collapsed.click();
    await page.getByRole('option', { name: 'Default' }).click();
    await expect.poll(() => target).toEqual({});
  });

  test('chooses a string or a boolean', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ date_format: 'true' });

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    const format = page.getByRole('combobox', { name: 'date_format' });
    const text = page.getByRole('textbox', { name: 'date_format' });

    // A string is kept as text, not turned into a boolean
    await expect.element(format).toHaveTextContent('Text');
    await expect.element(text).toHaveValue('true');
    expect(target.date_format).toBe('true');

    await text.fill('YYYY');
    expect(target.date_format).toBe('YYYY');
    await format.click();
    await page.getByRole('option', { name: 'false' }).click();
    await expect.poll(() => target.date_format).toBe(false);
  });

  test('saves a pair of numbers only once both are entered', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({});

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    const first = page.getByRole('spinbutton', { name: 'center 1' });
    const second = page.getByRole('spinbutton', { name: 'center 2' });

    await first.fill('-79.5');
    expect(target).toEqual({});
    await second.fill('43');
    await expect.poll(() => target.center).toEqual([-79.5, 43]);

    await second.clear();
    await expect.poll(() => target).toEqual({});
    await expect.element(first).toHaveValue('-79.5');
    await second.fill('44');
    await expect.poll(() => target.center).toEqual([-79.5, 44]);
  });

  test('keeps a pair set in the file as it is', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    const center = [1.5, 2];
    /** @type {Record<string, any>} */
    const target = $state({ center, length: [10, 60], step: 5 });

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    await expect.element(page.getByRole('spinbutton', { name: 'center 1' })).toHaveValue('1.5');
    await expect.element(page.getByRole('spinbutton', { name: 'length 2' })).toHaveValue('60');
    await expect.element(page.getByRole('spinbutton', { name: 'step' })).toHaveValue('5');
    expect($state.snapshot(target)).toEqual({ center: [1.5, 2], length: [10, 60], step: 5 });
  });

  test('chooses no length, or a pair', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ length: false });

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    const length = page.getByRole('combobox', { name: 'length' });

    await expect.element(length).toHaveTextContent('false');
    await length.click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await expect.poll(() => target).toEqual({});

    await page.getByRole('spinbutton', { name: 'length 1' }).fill('10');
    expect(target).toEqual({});
    // Still chosen while the pair is incomplete
    await expect.element(length).toHaveTextContent('Custom');
    await page.getByRole('spinbutton', { name: 'length 2' }).fill('60');
    await expect.poll(() => target.length).toEqual([10, 60]);
    await length.click();
    await page.getByRole('option', { name: 'Default' }).click();
    await expect.poll(() => target).toEqual({});
  });

  test('chooses a number or a constant string', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ step: 'any' });

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    const step = page.getByRole('combobox', { name: 'step' });
    const input = page.getByRole('spinbutton', { name: 'step' });

    await expect.element(step).toHaveTextContent('any');
    await step.click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await expect.poll(() => target).toEqual({});
    await input.fill('15');
    expect(target.step).toBe(15);
    await input.clear();
    await expect.poll(() => target).toEqual({});
    await expect.element(input).toBeVisible();
  });

  test('leaves out values it can’t show, keeping them', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const values = {
      collapsed: 'true',
      date_format: 5,
      center: [1],
      length: true,
      step: 'x',
    };

    const target = $state(structuredClone(values));

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    await expect.element(page.getByText('There is nothing to edit here.')).toBeVisible();
    expect($state.snapshot(target)).toEqual(values);
  });

  test('offers options left blank in the file, keeping them until set', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ collapsed: null, center: null, step: null });

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    await expect
      .element(page.getByRole('combobox', { name: 'collapsed' }))
      .toHaveTextContent('Default');
    await expect.element(page.getByRole('spinbutton', { name: 'center 1' })).toHaveValue('');
    expect($state.snapshot(target)).toEqual({ collapsed: null, center: null, step: null });
  });

  test('keeps a boolean or a value to choose left blank in the file', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ enabled: null, mode: null });

    await render(SchemaForm, { props: { definitionName: 'Thing', target } });

    const mode = page.getByRole('combobox', { name: 'mode' });

    await expect.element(mode).toHaveTextContent('Default');
    expect($state.snapshot(target)).toEqual({ enabled: null, mode: null });
    await mode.click();
    await page.getByRole('option', { name: 'fast' }).click();
    await expect.poll(() => target.mode).toBe('fast');
    expect(target.enabled).toBeNull();
  });

  test('keeps a number option left blank in the file', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ count: null });

    await render(SchemaForm, { props: { definitionName: 'Thing', target } });

    const count = page.getByRole('spinbutton', { name: 'count' });

    await expect.element(count).toHaveValue('');
    expect(target).toEqual({ count: null });
    await count.fill('2');
    expect(target.count).toBe(2);
  });

  test('offers lists and groups left blank in the file, keeping them until set', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ tags: null });

    await render(SchemaForm, { props: { definitionName: 'Lists', target } });

    const tags = page.getByRole('textbox', { name: 'tags' });

    await expect.element(tags).toHaveValue('');
    expect(target).toEqual({ tags: null });
    await tags.fill('a');
    expect(target.tags).toEqual(['a']);
  });

  test('offers a group left blank in the file', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ one: null });

    await render(SchemaForm, { props: { definitionName: 'Deep', target } });

    await page.getByRole('button', { name: 'one' }).click();
    await page.getByRole('button', { name: 'two' }).click();
    await page.getByRole('button', { name: 'three' }).click();
    expect(target).toEqual({ one: null });
    await page.getByRole('textbox', { name: 'leaf' }).fill('x');
    expect(target).toEqual({ one: { two: { three: { leaf: 'x' } } } });
  });

  test('leaves out a typed number that isn’t finite', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ step: 5 });

    await render(SchemaForm, { props: { definitionName: 'Choices', target } });

    const input = page.getByRole('spinbutton', { name: 'step' });

    await input.fill('Infinity');
    await expect.poll(() => target).toEqual({});
    await expect.element(input).toBeVisible();
  });
});

/**
 * The shapes of the options described inline in the configuration schema.
 */
const INLINE_SCHEMA = {
  definitions: {
    FileField: {
      type: 'object',
      properties: {
        media_libraries: { $ref: '#/definitions/FieldMediaLibraries' },
        keys: {
          type: 'object',
          properties: { code: { type: 'string' }, lang: { type: 'string' } },
          required: ['code', 'lang'],
        },
      },
    },
    FieldMediaLibraries: {
      type: 'object',
      properties: {
        imagekit: {
          anyOf: [
            { type: 'boolean', const: false },
            {
              type: 'object',
              properties: {
                url_endpoint: { type: 'string' },
                config: { type: 'object' },
              },
            },
          ],
        },
      },
    },
    ImageProperty: {
      type: 'object',
      properties: {
        options: {
          type: 'array',
          items: {
            anyOf: [
              { type: 'string' },
              {
                type: 'object',
                properties: { label: { type: 'string' }, value: { type: 'string' } },
                required: ['label', 'value'],
              },
            ],
          },
        },
      },
    },
  },
};

describe('SchemaForm with options described inline', () => {
  test('chooses a media library, keeping the free-form options', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(INLINE_SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({
      media_libraries: { imagekit: { config: { initialView: {} } } },
    });

    await render(SchemaForm, { props: { definitionName: 'FileField', target } });

    const input = page.getByRole('textbox', { name: 'url_endpoint' });

    await input.fill('https://ik.imagekit.io/x');
    expect(target.media_libraries.imagekit).toEqual({
      config: { initialView: {} },
      url_endpoint: 'https://ik.imagekit.io/x',
    });
  });

  test('creates an empty object for a media library, and keeps it once emptied', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(INLINE_SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({});

    await render(SchemaForm, { props: { definitionName: 'FileField', target } });

    // The group is only rendered once opened
    expect(page.getByRole('combobox', { name: 'imagekit' }).query()).toBeNull();
    await page.getByRole('button', { name: 'media_libraries' }).click();
    expect(target).toEqual({});

    await page.getByRole('combobox', { name: 'imagekit' }).click();
    await page.getByRole('option', { name: 'Custom' }).click();
    expect(target).toEqual({ media_libraries: { imagekit: {} } });

    const input = page.getByRole('textbox', { name: 'url_endpoint' });

    await input.fill('a');
    await input.fill('');
    await expect.poll(() => target).toEqual({ media_libraries: { imagekit: {} } });
  });

  test('edits an inline object in a group', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(INLINE_SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({});

    await render(SchemaForm, { props: { definitionName: 'FileField', target } });

    await page.getByRole('button', { name: 'keys' }).click();
    await page.getByRole('textbox', { name: 'code' }).fill('body');
    expect(target).toEqual({ keys: { code: 'body' } });
  });

  test('switches a string option to a label and value, and back', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(INLINE_SCHEMA);

    /** @type {Record<string, any>} */
    const target = $state({ options: ['wide'] });

    await render(SchemaForm, { props: { definitionName: 'ImageProperty', target } });
    await page.getByRole('option', { name: 'wide' }).click();
    expect(target).toEqual({ options: ['wide'] });

    await page.getByRole('combobox', { name: 'wide' }).click();
    await page.getByRole('option', { name: 'Custom' }).click();
    expect(target).toEqual({ options: [{ label: 'wide', value: 'wide' }] });

    await page.getByRole('combobox', { name: 'wide' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    expect(target).toEqual({ options: ['wide'] });
  });
});
