// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetByInternalPath } from '$lib/services/assets';
import { createDisplayBlobURL, getAssetBlob } from '$lib/services/assets/info';
import { cmsConfig } from '$lib/services/config';
import {
  createAssetURLResolver,
  getAssetPath,
} from '$lib/services/contents/editor/live-preview/asset-urls';

vi.mock('$lib/services/assets', () => ({ getAssetByInternalPath: vi.fn() }));
vi.mock('$lib/services/assets/info', () => ({
  createDisplayBlobURL: vi.fn(),
  getAssetBlob: vi.fn(),
}));

const PREFIX = '/@sveltia-cms/asset/';
let count = 0;
/**
 * Parse an HTML body.
 * @param {string} body Body.
 * @returns {Document} Document.
 */
const parse = (body) => new DOMParser().parseFromString(`<body>${body}</body>`, 'text/html');

beforeEach(() => {
  count = 0;
  vi.mocked(getAssetByInternalPath).mockReset();
  vi.mocked(createDisplayBlobURL).mockImplementation(async () => {
    count += 1;

    return `blob:${count}`;
  });
  vi.mocked(getAssetBlob).mockResolvedValue(new Blob(['saved']));
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

describe('getAssetPath()', () => {
  test('decodes each segment', () => {
    expect(getAssetPath(`${PREFIX}static/a%20b.png`)).toBe('static/a b.png');
    expect(getAssetPath(`${PREFIX}%E0%A4%A`)).toBeUndefined();
  });
});

describe('createAssetURLResolver()', () => {
  test('replaces the URLs of new and saved files, and revokes the unused ones', async () => {
    const file = new Blob(['new']);
    const asset = /** @type {any} */ ({ path: 'static/saved.png', sha: '1' });

    vi.mocked(getAssetByInternalPath).mockImplementation((path) =>
      path === 'static/saved.png' ? asset : undefined,
    );

    const resolver = createAssetURLResolver();

    const doc = parse(
      `<img src="${PREFIX}static/new.png" srcset="` +
        `${PREFIX}static/saved.png 1x, ${PREFIX}static/saved.png 2x">` +
        `<a href="${PREFIX}static/missing.png">x</a>` +
        `<div style="background: url(${PREFIX}static/saved.png)"></div>` +
        `<style>a { background: url('${PREFIX}static/new.png') }</style>` +
        `<img src="${PREFIX}%E0%A4%A">` +
        `<p title="${PREFIX}">x</p>`,
    );

    const release = await resolver.resolve({
      doc,
      assets: [{ path: 'static/new.png', file }],
      movedFolders: new Map(),
    });

    const [img, broken] = doc.querySelectorAll('img');

    expect(img.getAttribute('src')).toBe('blob:1');
    expect(img.getAttribute('srcset')).toBe('blob:2 1x, blob:2 2x');
    expect(doc.querySelector('a')?.getAttribute('href')).toBe(`${PREFIX}static/missing.png`);
    expect(doc.querySelector('div')?.getAttribute('style')).toBe('background: url(blob:2)');
    expect(doc.querySelector('style')?.textContent).toBe("a { background: url('blob:1') }");
    expect(broken.getAttribute('src')).toBe(`${PREFIX}%E0%A4%A`);
    release();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    // The blob URL of the file still shown is kept, the other one is revoked
    const next = parse(`<img src="${PREFIX}static/saved.png">`);

    (await resolver.resolve({ doc: next, assets: [], movedFolders: new Map() }))();
    expect(next.querySelector('img')?.getAttribute('src')).toBe('blob:2');
    expect(createDisplayBlobURL).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);

    resolver.dispose();
    await Promise.resolve();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:2');
  });

  test('replaces the URLs in shadow roots', async () => {
    const doc = parse(
      `<div><template shadowrootmode="open"><img src="${PREFIX}a.png">` +
        `<style>a { background: url(${PREFIX}a.png) }</style></template></div>`,
    );

    await createAssetURLResolver().resolve({
      doc,
      assets: [{ path: 'a.png', file: new Blob(['a']) }],
      movedFolders: new Map(),
    });

    const { content } = /** @type {HTMLTemplateElement} */ (doc.querySelector('template'));

    expect(content.querySelector('img')?.getAttribute('src')).toBe('blob:1');
    expect(content.querySelector('style')?.textContent).toBe('a { background: url(blob:1) }');
  });

  test('leaves the unused URLs to a later document', async () => {
    const resolver = createAssetURLResolver();
    const assets = [{ path: 'a.png', file: new Blob(['a']) }];
    const doc = parse(`<img src="${PREFIX}a.png">`);
    const release = await resolver.resolve({ doc, assets, movedFolders: new Map() });

    await resolver.resolve({ doc: parse(''), assets, movedFolders: new Map() });
    release();
    await Promise.resolve();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  test('finds a file in the folder the entry is leaving', async () => {
    const asset = /** @type {any} */ ({ path: 'posts/old/a(1).png', sha: '1' });

    vi.mocked(getAssetByInternalPath).mockImplementation((path) =>
      path === 'posts/old/a(1).png' ? asset : undefined,
    );

    const doc = parse(`<style>a { background: url(${PREFIX}posts/new/a(1).png) }</style>`);

    await createAssetURLResolver().resolve({
      doc,
      assets: [],
      movedFolders: new Map([['posts/old', 'posts/new']]),
    });

    expect(doc.querySelector('style')?.textContent).toBe('a { background: url(blob:1) }');
  });

  test('finds a file renamed on the way, listed by itself', async () => {
    const asset = /** @type {any} */ ({ path: 'posts/old/a.png', sha: '1' });

    vi.mocked(getAssetByInternalPath).mockImplementation((path) =>
      path === asset.path ? asset : undefined,
    );

    const doc = parse(`<img src="${PREFIX}posts/new/a-1.png">`);

    await createAssetURLResolver().resolve({
      doc,
      assets: [],
      movedFolders: new Map([
        ['posts/old/a.png', 'posts/new/a-1.png'],
        ['posts/old', 'posts/new'],
      ]),
    });

    expect(doc.querySelector('img')?.getAttribute('src')).toBe('blob:1');
  });

  test('finds a URL followed by other CSS', async () => {
    const assets = [{ path: 'a.png', file: new Blob(['a']) }];

    const doc = parse(
      `<div style="background: url(${PREFIX}a.png);"></div>` +
        `<style>a{background:url(${PREFIX}a.png);color:red}</style>`,
    );

    await createAssetURLResolver().resolve({ doc, assets, movedFolders: new Map() });

    expect(doc.querySelector('div')?.getAttribute('style')).toBe('background: url(blob:1);');
    expect(doc.querySelector('style')?.textContent).toBe('a{background:url(blob:1);color:red}');
  });

  test('gives up soon on a long text that isn’t a URL', async () => {
    const doc = parse(
      `<a href="${PREFIX}${'a/;'.repeat(50000)}"></a><a href="${PREFIX}${"')".repeat(50000)}"></a>`,
    );

    const { innerHTML } = doc.body;
    const start = performance.now();

    await createAssetURLResolver().resolve({ doc, assets: [], movedFolders: new Map() });

    // It took minutes when cut back one character at a time
    expect(performance.now() - start).toBeLessThan(3000);
    expect(doc.body.innerHTML).toBe(innerHTML);
  });

  test('replaces every URL in minified CSS, and drops query strings', async () => {
    const assets = [
      { path: 'a.png', file: new Blob(['a']) },
      { path: 'b.png', file: new Blob(['b']) },
    ];

    const doc = parse(
      `<style>.a{background:url(${PREFIX}a.png)}.b{background:url(${PREFIX}b.png?v=1)}</style>` +
        `<img src="${PREFIX}a.png?w=800&h=600">` +
        `<img src="${PREFIX}missing.png?w=800">`,
    );

    await createAssetURLResolver().resolve({ doc, assets, movedFolders: new Map() });

    const [first, missing] = doc.querySelectorAll('img');

    expect(doc.querySelector('style')?.textContent).toBe(
      '.a{background:url(blob:1)}.b{background:url(blob:2)}',
    );
    expect(first.getAttribute('src')).toBe('blob:1');
    expect(missing.getAttribute('src')).toBe(`${PREFIX}missing.png?w=800`);
  });

  test('leaves the URL of a file that can’t be read, and tries again later', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const asset = /** @type {any} */ ({ path: 'a.png', sha: '1' });

    vi.mocked(getAssetByInternalPath).mockReturnValue(asset);
    vi.mocked(getAssetBlob).mockRejectedValueOnce(new Error('no'));

    const resolver = createAssetURLResolver();
    const args = { assets: [], movedFolders: new Map() };
    const doc = parse(`<img src="${PREFIX}a.png">`);

    await resolver.resolve({ doc, ...args });
    expect(doc.querySelector('img')?.getAttribute('src')).toBe(`${PREFIX}a.png`);
    expect(error).toHaveBeenCalled();

    const next = parse(`<img src="${PREFIX}a.png">`);

    await resolver.resolve({ doc: next, ...args });
    expect(next.querySelector('img')?.getAttribute('src')).toBe('blob:1');
  });

  test('revokes what it made while being disposed', async () => {
    const resolver = createAssetURLResolver();

    const promise = resolver.resolve({
      doc: parse(`<img src="${PREFIX}a.png">`),
      assets: [{ path: 'a.png', file: new Blob(['a']) }],
      movedFolders: new Map(),
    });

    resolver.dispose();
    await promise;
    await Promise.resolve();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  });
});

describe('createAssetURLResolver() with the `root_dir` option', () => {
  test('takes the paths from the repository root', async () => {
    const file = new Blob(['new']);
    const doc = parse(`<img src="${PREFIX}site/a.png">`);

    cmsConfig.current = /** @type {any} */ ({ backend: { root_dir: 'site' } });

    await createAssetURLResolver().resolve({
      doc,
      assets: [{ path: 'a.png', file }],
      movedFolders: new Map(),
    });
    cmsConfig.current = undefined;

    expect(doc.querySelector('img')?.getAttribute('src')).toBe('blob:1');
  });
});

describe('assets of another entry’s workflow branch', () => {
  test('uses the version the previewed entry has', async () => {
    const published = { path: 'a.png', sha: 'published' };

    vi.mocked(getAssetByInternalPath).mockImplementation(
      (path) =>
        /** @type {any} */ (
          path === 'a.png'
            ? { path, sha: 'draft', workflow: { branch: 'cms/other', replacedAsset: published } }
            : { path, sha: 'draft', workflow: { branch: 'cms/other' } }
        ),
    );

    const doc = parse(`<img src="${PREFIX}a.png"><img src="${PREFIX}b.png">`);

    await createAssetURLResolver().resolve({ doc, assets: [], movedFolders: new Map() });

    const [first, second] = [...doc.querySelectorAll('img')];

    expect(getAssetBlob).toHaveBeenCalledExactlyOnceWith(published);
    expect(first.getAttribute('src')).toMatch(/^blob:/);
    expect(second.getAttribute('src')).toBe(`${PREFIX}b.png`);
  });
});
