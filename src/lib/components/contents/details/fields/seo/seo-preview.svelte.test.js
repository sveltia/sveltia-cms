import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import FieldPreview from '$lib/components/contents/details/preview/field-preview.svelte';
import { cmsConfig } from '$lib/services/config';
import { expandSeoField } from '$lib/services/config/seo-fields';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft } from '$lib/test/draft';
import { renderFieldPreview } from '$lib/test/field.svelte';

import SeoPreview from './seo-preview.svelte';

const fieldConfig = expandSeoField({
  name: 'seo',
  widget: 'seo',
  label: 'SEO',
  fields: ['title', 'description', 'noindex'],
});

/**
 * Render the preview within a draft.
 * @param {Record<string, any>} values Flattened values.
 * @param {any} [Component] Component to render.
 * @returns {Promise<any>} Render result.
 */
const renderPreview = async (values, Component = SeoPreview) =>
  renderFieldPreview(Component, {
    fieldConfig,
    locale: '_default',
    draft: createMockDraft({ fields: [fieldConfig], values: { _default: values } }),
  });

describe('SeoPreview', () => {
  beforeAll(async () => {
    await initTestConfig({ site_url: 'https://www.example.com' });
  });

  test('shows a search result in place of the subfields', async () => {
    const { container } = await renderPreview(
      { 'seo.title': 'Meta title', 'seo.description': 'Meta description' },
      FieldPreview,
    );

    const card = page.getByRole('group', { name: 'Search result preview' });

    await expect.element(card).toBeVisible();
    expect(card.element().querySelector('.name')).toHaveTextContent('www.example.com');
    expect(card.element().querySelector('.url')).toHaveTextContent('https://www.example.com');
    expect(card.element().querySelector('.title')).toHaveTextContent('Meta title');
    expect(card.element().querySelector('.description')).toHaveTextContent('Meta description');
    expect(container.querySelectorAll('section')).toHaveLength(1);
  });

  test('follows the entry’s own fields while the properties are empty', async () => {
    const { container, entryDraft } = await renderPreview({ title: 'Own title' });

    expect(container.querySelector('.title')).toHaveTextContent('Own title');
    expect(container.querySelector('.description')).toHaveTextContent('No description');

    entryDraft.current.currentValues._default.title = '';
    await expect.element(container.querySelector('.title')).toHaveTextContent('No title');

    // The editor is being closed
    entryDraft.current = null;
    await expect.poll(() => container.querySelector('.card')).toBeNull();
  });

  test('tells that the page is hidden from search engines', async () => {
    const { container } = await renderPreview({ 'seo.title': 'Title', 'seo.noindex': true });

    expect(container).toMatchTextContent(/hidden from search engines/);
    expect(container.querySelector('.card')).toBeNull();
  });

  test('leaves out the site without its URL', async () => {
    cmsConfig.current = /** @type {any} */ ({ ...cmsConfig.current, _baseURL: '' });

    const { container } = await renderPreview({ 'seo.title': 'Title' });

    expect(container.querySelector('.title')).toHaveTextContent('Title');
    expect(container.querySelector('.site')).toBeNull();
  });
});
