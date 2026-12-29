import { expect, test } from '../fixtures/test.js';

const ANTHROPIC_KEY = `sk-ant-api03-${'a'.repeat(80)}`;
const FIRECRAWL_KEY = `fc-${'a'.repeat(32)}`;
const SOURCE = { url: 'https://example.com/night-markets', title: 'Night Markets Guide' };

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.signIn();
});

test('searches the web for an answer, and shows its sources', async ({ page }) => {
  /** @type {Record<string, any>[]} */
  const modelRequests = [];
  /** @type {{ key?: string, body: Record<string, any> }[]} */
  const searches = [];

  await page.route('https://api.anthropic.com/v1/messages', (route) => {
    modelRequests.push(route.request().postDataJSON());

    // The model asks for a search, then answers with what it has found
    return route.fulfill({
      json:
        modelRequests.length === 1
          ? {
              stop_reason: 'tool_use',
              content: [
                {
                  type: 'tool_use',
                  id: 'toolu_1',
                  name: 'web_search',
                  input: { query: 'night markets' },
                },
              ],
            }
          : {
              stop_reason: 'end_turn',
              content: [{ type: 'text', text: `See [the guide](${SOURCE.url}).` }],
            },
    });
  });
  await page.route('https://api.firecrawl.dev/v2/search', (route) => {
    const request = route.request();

    searches.push({ key: request.headers().authorization, body: request.postDataJSON() });

    return route.fulfill({
      json: { success: true, data: { web: [{ ...SOURCE, description: 'Where to eat.' }] } },
    });
  });

  await page.getByRole('button', { name: 'Create New Entry' }).first().click();
  await page.getByRole('radio', { name: 'AI Assistant' }).click();

  const toggle = page.getByRole('button', { name: 'Search the web' });

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('textbox', { name: 'Message' }).fill('What are night markets?');
  await page.getByRole('button', { name: 'Send' }).click();

  // The model’s API key is asked for first, then the search service’s
  const modelDialog = page.getByRole('alertdialog', { name: 'AI Assistant' });

  await modelDialog.getByRole('textbox', { name: 'API Key' }).fill(ANTHROPIC_KEY);
  await modelDialog.getByRole('button', { name: 'OK' }).click();

  const searchDialog = page.getByRole('alertdialog', { name: 'Web Search' });

  await searchDialog.getByRole('textbox', { name: 'API Key' }).fill(FIRECRAWL_KEY);
  await searchDialog.getByRole('button', { name: 'OK' }).click();

  const sources = page.getByRole('list', { name: 'Sources' });

  await expect(sources.getByRole('link', { name: SOURCE.title })).toHaveAttribute(
    'href',
    SOURCE.url,
  );
  expect(searches).toEqual([
    { key: `Bearer ${FIRECRAWL_KEY}`, body: { query: 'night markets', limit: 5 } },
  ]);
  expect(modelRequests[0].tools).toEqual([expect.objectContaining({ name: 'web_search' })]);
  expect(JSON.stringify(modelRequests[1].messages)).toContain(SOURCE.url);
});
