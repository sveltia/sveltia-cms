import { beforeEach, describe, expect, test, vi } from 'vitest';

import { searchWeb } from './firecrawl-api';
import { createWebSearchTool } from './tool';

vi.mock('./firecrawl-api', () => ({ searchWeb: vi.fn() }));

const results = [{ url: 'https://example.com/', title: 'Example', description: 'About' }];

describe('createWebSearchTool()', () => {
  const onSearch = vi.fn();
  const onResults = vi.fn();
  const { signal } = new AbortController();
  const tool = createWebSearchTool({ apiKey: 'fc-key', onSearch, onResults });

  beforeEach(() => {
    vi.mocked(searchWeb).mockResolvedValue(results);
  });

  test('describes a tool with a query, limited to a few calls', () => {
    expect(tool.name).toBe('web_search');
    expect(tool.maxCalls).toBe(5);
    expect(tool.parameters.required).toEqual(['query']);
  });

  test('searches and gives the model results marked as untrusted', async () => {
    const answer = JSON.parse(await tool.run({ query: ' news ' }, { signal }));

    expect(searchWeb).toHaveBeenCalledWith({ query: 'news', apiKey: 'fc-key', signal });
    expect(onSearch).toHaveBeenCalledWith('news');
    expect(onResults).toHaveBeenCalledWith(results);
    expect(answer.results).toEqual(results);
    expect(answer.note).toMatch(/untrusted/);
  });

  test('rejects an empty or missing query', async () => {
    await Promise.all(
      [{}, { query: '  ' }, { query: 1 }, undefined].map((args) =>
        expect(tool.run(/** @type {any} */ (args), {})).rejects.toThrow('non-empty string'),
      ),
    );
    expect(searchWeb).not.toHaveBeenCalled();
    expect(onSearch).not.toHaveBeenCalled();
  });

  test('ends the search even if it fails', async () => {
    vi.mocked(searchWeb).mockRejectedValue(new Error('Down'));
    await expect(tool.run({ query: 'news' }, {})).rejects.toThrow('Down');
    expect(onResults).toHaveBeenCalledWith([]);
  });
});
