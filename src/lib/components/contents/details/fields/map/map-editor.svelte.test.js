import { sleep } from '@sveltia/utils/misc';
import { TerraDraw } from 'terra-draw';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { mapServices } from '$lib/services/contents/fields/map/services';

import MapEditor from './map-editor.svelte';

// Create the mock up front rather than importing the mocked module, so the test always holds the
// mock function. Browser mode occasionally leaves a module mock unapplied on a loaded CI runner,
// which handed the test the real function, failing every test before the map was even rendered
const { searchLocations } = vi.hoisted(() => ({ searchLocations: vi.fn() }));

vi.mock('$lib/services/app/dependencies', () => ({
  getUnpkgURL: vi.fn((name) => `https://unpkg.com/${name}`),
  getLeafletMarkerIconURL: vi.fn(
    async () => 'https://unpkg.com/leaflet/dist/images/marker-icon-2x.png',
  ),
  loadModule: vi.fn((library) => {
    if (library === 'leaflet') {
      return import('leaflet/dist/leaflet-src.esm.js');
    }

    return import('terra-draw');
  }),
  getChunkURLs: vi.fn(() => []),
  loadChunk: vi.fn(() => import('$lib/chunks/map')),
}));
vi.mock('$lib/services/contents/fields/map/geocoding', () => ({ searchLocations }));

/**
 * Render the editor.
 * @param {Record<string, any>} [config] Field options.
 * @param {string} [currentValue] Field value.
 * @param {Record<string, any>} [props] Props to override.
 * @returns {Promise<{ props: any, container: HTMLElement, unmount: () => void }>} Props,
 * container and a function to unmount the editor.
 */
const renderEditor = async (config = {}, currentValue = '', props = {}) => {
  const _props = $state({
    fieldConfig: { name: 'location', widget: 'map', ...config },
    currentValue,
    ...props,
  });

  const { container, unmount } = await render(MapEditor, /** @type {any} */ (_props));

  return { props: _props, container, unmount };
};

/**
 * Wait for the drawing tools to be ready.
 * @param {HTMLElement} container Container.
 * @returns {Promise<void>}
 */
const waitForMap = async (container) => {
  await expect.poll(() => container.querySelector('.leaflet-container')).not.toBeNull();
  // The drawing library is loaded after the map
  await sleep(300);
};

describe('MapEditor', () => {
  beforeEach(() => {
    // Load the services again for each test, as some of them make the loading fail
    mapServices.reset();
    vi.mocked(searchLocations).mockResolvedValue([]);
  });

  test('shows the map with the tools, clearing the value on request', async () => {
    const { props, container } = await renderEditor(
      {},
      JSON.stringify({ type: 'Point', coordinates: [139.6917, 35.6895] }),
    );

    await waitForMap(container);

    await expect
      .element(page.getByRole('combobox', { name: 'Find a Place' }))
      .toHaveAttribute('placeholder', 'Find a Place');
    await expect.element(page.getByRole('button', { name: 'Use Your Location' })).toBeEnabled();

    const clear = page.getByRole('button', { name: 'Clear' });

    await expect.element(clear).toBeEnabled();
    await clear.click();
    expect(props.currentValue).toBe('');
    await expect.element(clear).toBeDisabled();
    // The disabled button can’t keep the focus, so the search box takes it
    await expect.element(page.getByRole('combobox', { name: 'Find a Place' })).toHaveFocus();
  });

  test('places a point at a searched location', async () => {
    vi.mocked(searchLocations).mockResolvedValue([
      /** @type {any} */ ({
        place_id: 1,
        display_name: 'Tokyo, Japan',
        lat: '35.6895',
        lon: '139.6917',
      }),
    ]);

    const { props, container } = await renderEditor({ decimals: 2 });

    await waitForMap(container);
    await page.getByRole('combobox').fill('Tokyo');

    const listbox = page.getByRole('listbox', { name: 'Find a Place' });

    await expect.element(listbox.getByRole('option', { name: 'Tokyo, Japan' })).toBeInTheDocument();
    expect(searchLocations).toHaveBeenCalledWith('Tokyo');

    await listbox.getByRole('option', { name: 'Tokyo, Japan' }).click();

    await expect
      .poll(() => props.currentValue)
      .toBe(JSON.stringify({ type: 'Point', coordinates: [139.69, 35.69] }));
  });

  test('picks a searched location with the keyboard, keeping its name in the box', async () => {
    vi.mocked(searchLocations).mockResolvedValue([
      /** @type {any} */ ({ place_id: 1, display_name: 'Paris, France', lat: '48.9', lon: '2.4' }),
      /** @type {any} */ ({ place_id: 2, display_name: 'Paris, Texas', lat: '33.7', lon: '-95.6' }),
    ]);

    const { props, container } = await renderEditor({ decimals: 1 });
    const searchBox = page.getByRole('combobox', { name: 'Find a Place' });

    await waitForMap(container);
    await searchBox.click();
    await userEvent.keyboard('Paris');
    // The results show up as they arrive, while the search box keeps the focus
    await expect.element(searchBox).toHaveAttribute('aria-expanded', 'true');
    await expect.element(searchBox).toHaveFocus();
    expect(searchLocations).toHaveBeenCalledOnce();
    await expect.element(page.getByRole('option', { name: 'Paris, Texas' })).toBeInTheDocument();
    await expect
      .poll(async () => {
        await userEvent.keyboard('{ArrowDown}');

        return searchBox.element().getAttribute('aria-activedescendant');
      })
      .toBe(page.getByRole('option', { name: 'Paris, Texas' }).element().id);
    await userEvent.keyboard('{Enter}');
    await expect
      .poll(() => props.currentValue)
      .toBe(JSON.stringify({ type: 'Point', coordinates: [-95.6, 33.7] }));
    await expect.element(searchBox).toHaveValue('Paris, Texas');
    await expect.element(searchBox).toHaveAttribute('aria-expanded', 'false');
    // The name of the place picked is not searched for again
    await sleep(500);
    expect(searchLocations).toHaveBeenCalledOnce();
  });

  test('does not search for what was typed just before a place is picked', async () => {
    vi.mocked(searchLocations).mockResolvedValue([
      /** @type {any} */ ({ place_id: 1, display_name: 'Paris, France', lat: '48.9', lon: '2.4' }),
    ]);

    const { props, container } = await renderEditor({ decimals: 1 });
    const searchBox = page.getByRole('combobox', { name: 'Find a Place' });

    await waitForMap(container);
    await searchBox.click();
    await userEvent.keyboard('Paris');
    await expect.element(page.getByRole('option', { name: 'Paris, France' })).toBeInTheDocument();
    // Pick it before the search for the new text starts
    await userEvent.keyboard(', F{ArrowDown}{Enter}');
    await expect
      .poll(() => props.currentValue)
      .toBe(JSON.stringify({ type: 'Point', coordinates: [2.4, 48.9] }));
    await sleep(500);
    expect(searchLocations).toHaveBeenCalledOnce();
    expect(page.getByRole('alert').query()).toBeNull();
  });

  test('reports a search without results', async () => {
    const { container } = await renderEditor();

    await waitForMap(container);
    await page.getByRole('combobox').fill('Nowhere');
    await expect.element(page.getByRole('alert')).toHaveTextContent('No results found.');
  });

  test('loads the services again once the map is ready if fetching them early fails', async () => {
    const { loadChunk } = await import('$lib/services/app/dependencies');

    vi.mocked(loadChunk).mockRejectedValueOnce(new Error('Failed to load the map chunk.'));

    const { container } = await renderEditor();

    await waitForMap(container);
    expect(loadChunk).toHaveBeenCalledTimes(2);
    // The drawing tools are ready
    await expect
      .poll(
        () =>
          /** @type {HTMLElement} */ (container.querySelector('.leaflet-container')).style.cursor,
      )
      .toBe('crosshair');
  });

  test('reports no results if the services fail to load', async () => {
    const { loadChunk } = await import('$lib/services/app/dependencies');
    const { container } = await renderEditor();

    await waitForMap(container);
    // Forget the services loaded with the map
    mapServices.reset();
    vi.mocked(loadChunk).mockRejectedValueOnce(new Error('Failed to load the map chunk.'));
    await page.getByRole('combobox').fill('Tokyo');
    await expect.element(page.getByRole('alert')).toHaveTextContent('No results found.');
    expect(searchLocations).not.toHaveBeenCalled();
  });

  test('shows the results for the latest query only, even if an earlier one finishes last', async () => {
    /** @type {Record<string, (results: any[]) => void>} */
    const resolvers = {};

    vi.mocked(searchLocations).mockImplementation(
      (query) =>
        new Promise((resolve) => {
          resolvers[query] = resolve;
        }),
    );

    const { container } = await renderEditor();
    const searchBox = page.getByRole('combobox');
    const listbox = page.getByRole('listbox', { name: 'Find a Place' });

    await waitForMap(container);
    await searchBox.fill('Par');
    await expect.poll(() => resolvers.Par).toBeDefined();
    await searchBox.fill('Paris');
    await expect.poll(() => resolvers.Paris).toBeDefined();

    // The earlier query finishes first: the latest one is still being searched
    resolvers.Par([{ place_id: 1, display_name: 'Parma, Italy', lat: '44.8', lon: '10.3' }]);
    await sleep(100);
    await expect.element(page.getByRole('alert')).toHaveTextContent('Searching…');
    await expect.element(listbox).not.toBeInTheDocument();

    resolvers.Paris([{ place_id: 2, display_name: 'Paris, France', lat: '48.9', lon: '2.4' }]);
    await expect
      .element(listbox.getByRole('option', { name: 'Paris, France' }))
      .toBeInTheDocument();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('ignores the results of an earlier query that finishes last', async () => {
    /** @type {Record<string, (results: any[]) => void>} */
    const resolvers = {};

    vi.mocked(searchLocations).mockImplementation(
      (query) =>
        new Promise((resolve) => {
          resolvers[query] = resolve;
        }),
    );

    const { container } = await renderEditor();
    const searchBox = page.getByRole('combobox');
    const listbox = page.getByRole('listbox', { name: 'Find a Place' });

    await waitForMap(container);
    await searchBox.fill('Par');
    await expect.poll(() => resolvers.Par).toBeDefined();
    await searchBox.fill('Paris');
    await expect.poll(() => resolvers.Paris).toBeDefined();

    resolvers.Paris([{ place_id: 2, display_name: 'Paris, France', lat: '48.9', lon: '2.4' }]);
    await expect
      .element(listbox.getByRole('option', { name: 'Paris, France' }))
      .toBeInTheDocument();

    resolvers.Par([{ place_id: 1, display_name: 'Parma, Italy', lat: '44.8', lon: '10.3' }]);
    await sleep(100);
    await expect
      .element(listbox.getByRole('option', { name: 'Paris, France' }))
      .toBeInTheDocument();
    await expect
      .element(listbox.getByRole('option', { name: 'Parma, Italy' }))
      .not.toBeInTheDocument();
  });

  test('does not offer the places found for an earlier query', async () => {
    vi.mocked(searchLocations).mockResolvedValueOnce([
      /** @type {any} */ ({ place_id: 1, display_name: 'Parma, Italy', lat: '44.8', lon: '10.3' }),
    ]);

    const { container } = await renderEditor();
    const searchBox = page.getByRole('combobox', { name: 'Find a Place' });

    await waitForMap(container);
    await searchBox.fill('Par');
    await expect.element(page.getByRole('option', { name: 'Parma, Italy' })).toBeInTheDocument();
    await searchBox.fill('');
    await sleep(500);
    // The next search never finishes
    vi.mocked(searchLocations).mockImplementation(() => new Promise(() => {}));
    await userEvent.keyboard('Lon');
    await expect.element(page.getByRole('alert')).toHaveTextContent('Searching…');
    await expect.element(searchBox).toHaveAttribute('aria-expanded', 'false');
    expect(page.getByRole('option', { name: 'Parma, Italy' }).query()).toBeNull();
  });

  test('stops searching once the query is cleared', async () => {
    vi.mocked(searchLocations).mockImplementation(() => new Promise(() => {}));

    const { container } = await renderEditor();
    const searchBox = page.getByRole('combobox');

    await waitForMap(container);
    await searchBox.fill('Par');
    await expect.element(page.getByRole('alert')).toHaveTextContent('Searching…');
    await searchBox.fill('');
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('uses the current location', async () => {
    const { props, container } = await renderEditor();

    await waitForMap(container);

    vi.spyOn(navigator.geolocation, 'getCurrentPosition').mockImplementation((success) => {
      success(/** @type {any} */ ({ coords: { latitude: 48.8566, longitude: 2.3522 } }));
    });

    await page.getByRole('button', { name: 'Use Your Location' }).click();
    await expect
      .poll(() => props.currentValue)
      .toBe(JSON.stringify({ type: 'Point', coordinates: [2.3522, 48.8566] }));
  });

  test('reports a failure to get the location', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { container } = await renderEditor();

    await waitForMap(container);

    vi.spyOn(navigator.geolocation, 'getCurrentPosition').mockImplementation((_success, error) => {
      error?.(/** @type {any} */ ({ code: 1, message: 'Denied' }));
    });

    await page.getByRole('button', { name: 'Use Your Location' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Geolocation Error' });

    await expect
      .element(dialog)
      .toHaveTextContent('Geolocation Error There was an error while retrieving your location. OK');
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect.poll(() => document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  test('reports a failure to load the services as a failure to get the location', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { loadChunk } = await import('$lib/services/app/dependencies');
    const { container } = await renderEditor();

    await waitForMap(container);
    // Forget the services loaded with the map
    mapServices.reset();
    vi.mocked(loadChunk).mockRejectedValueOnce(new Error('Failed to load the map chunk.'));
    await page.getByRole('button', { name: 'Use Your Location' }).click();
    await expect
      .element(page.getByRole('alertdialog', { name: 'Geolocation Error' }))
      .toHaveTextContent('Geolocation Error There was an error while retrieving your location. OK');
    await page.getByRole('button', { name: 'OK' }).click();
    await expect.poll(() => document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  test('reports a browser without geolocation', async () => {
    const { container } = await renderEditor();

    await waitForMap(container);

    Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });

    try {
      await page.getByRole('button', { name: 'Use Your Location' }).click();
      await expect
        .element(page.getByRole('alertdialog', { name: 'Geolocation Error' }))
        .toHaveTextContent(
          'Geolocation Error Geolocation API is not supported by this browser. OK',
        );
    } finally {
      // @ts-ignore The instance property was added above
      delete navigator.geolocation;
    }
  });

  test('keeps a single point on the map', async () => {
    const { props, container } = await renderEditor(
      {},
      JSON.stringify({ type: 'Point', coordinates: [139.6917, 35.6895] }),
    );

    await waitForMap(container);
    // The drawing library renders the features in its own pane
    await expect
      .poll(() => container.querySelectorAll('.leaflet-terra-draw-30-pane path').length)
      .toBe(1);

    // Clicking elsewhere on the map places the point there instead
    const map = /** @type {HTMLElement} */ (container.querySelector('.leaflet-container'));
    const { left, top, width, height } = map.getBoundingClientRect();
    const clientX = left + width / 4;
    const clientY = top + height / 4;

    ['pointerdown', 'pointerup'].forEach((type) => {
      map.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerId: 1,
          clientX,
          clientY,
          button: 0,
        }),
      );
    });

    await expect
      .poll(() => props.currentValue)
      .not.toBe(JSON.stringify({ type: 'Point', coordinates: [139.6917, 35.6895] }));
    expect(container.querySelectorAll('.leaflet-terra-draw-30-pane path')).toHaveLength(1);
  });

  test('saves a line drawn on the map once it’s finished', async () => {
    const { props, container } = await renderEditor({ type: 'LineString' }, '');

    const map = page.elementLocator(
      /** @type {HTMLElement} */ (
        await vi.waitUntil(() => container.querySelector('.leaflet-container'))
      ),
    );

    // The drawing tools are ready once the map shows the crosshair cursor
    await expect.element(map).toHaveStyle({ cursor: 'crosshair' });

    // The points placed while drawing don’t make a value yet
    await map.click({ position: { x: 100, y: 100 } });
    await map.click({ position: { x: 200, y: 150 } });
    await sleep(100);
    expect(props.currentValue).toBe('');

    // Clicking the last point again finishes the line
    await map.click({ position: { x: 200, y: 150 } });
    await expect.poll(() => JSON.parse(props.currentValue || '{}').type).toBe('LineString');
    expect(JSON.parse(/** @type {string} */ (props.currentValue)).coordinates).toHaveLength(2);
  });

  test('doesn’t round or reformat a stored point', async () => {
    const value = '{"type": "Point", "coordinates": [139.69171, 35.68951]}';
    const { props, container } = await renderEditor({ decimals: 2 }, value);

    await waitForMap(container);
    await expect
      .poll(() => container.querySelectorAll('.leaflet-terra-draw-30-pane path').length)
      .toBe(1);
    expect(props.currentValue).toBe(value);
  });

  test('fits the map to a line, which a searched location can’t replace', async () => {
    vi.mocked(searchLocations).mockResolvedValue([
      /** @type {any} */ ({ place_id: 1, display_name: 'Tokyo, Japan', lat: '35.7', lon: '139.7' }),
    ]);

    const value = JSON.stringify({
      type: 'LineString',
      coordinates: [
        [139.69, 35.69],
        [139.75, 35.66],
      ],
    });

    const { props, container } = await renderEditor({ type: 'LineString' }, value);

    await waitForMap(container);
    // Lines are drawn in a pane of their own
    await expect
      .poll(() => container.querySelector('.leaflet-terra-draw-10-pane path'))
      .not.toBeNull();

    await page.getByRole('combobox').fill('Tokyo');

    const listbox = page.getByRole('listbox', { name: 'Find a Place' });

    await expect.element(listbox.getByRole('option', { name: 'Tokyo, Japan' })).toBeInTheDocument();
    await listbox.getByRole('option', { name: 'Tokyo, Japan' }).click();
    await sleep(100);
    expect(props.currentValue).toBe(value);

    // A point is not a valid value for the field
    props.currentValue = JSON.stringify({ type: 'Point', coordinates: [139.69, 35.69] });
    await expect.poll(() => container.querySelector('.leaflet-terra-draw-10-pane path')).toBeNull();
  });

  test('ignores an invalid value', async () => {
    const { container } = await renderEditor({}, 'not json');

    await waitForMap(container);
    await expect.element(page.getByRole('button', { name: 'Clear' })).toBeEnabled();
    expect(container.querySelector('.leaflet-marker-icon')).toBeNull();
  });

  test('starts at the configured center and zoom level without a value', async () => {
    const { container } = await renderEditor(
      { center: [139.7, 35.7], zoom: 10 },
      /** @type {any} */ (null),
    );

    await waitForMap(container);
    await expect
      .poll(() => container.querySelector('.leaflet-tile')?.getAttribute('src'))
      .toMatch(/\/10\/\d+\/\d+\.png$/);
  });

  test('doesn’t move the map to a geometry with broken coordinates', async () => {
    const { container, props } = await renderEditor(
      {},
      JSON.stringify({ type: 'Point', coordinates: ['x', 'y'] }),
    );

    await waitForMap(container);
    // The world map at zoom level 2
    await expect
      .poll(() => container.querySelector('.leaflet-tile')?.getAttribute('src'))
      .toMatch(/\/2\/\d+\/\d+\.png$/);

    props.fieldConfig = { name: 'location', widget: 'map', type: 'LineString' };
    props.currentValue = JSON.stringify({ type: 'LineString', coordinates: [['x', 'y']] });
    await sleep(300);
    await expect
      .poll(() => container.querySelector('.leaflet-tile')?.getAttribute('src'))
      .toMatch(/\/2\/\d+\/\d+\.png$/);
  });

  test('stops the drawing tools when destroyed', async () => {
    const stop = vi.spyOn(TerraDraw.prototype, 'stop');
    const { container, unmount } = await renderEditor();

    await waitForMap(container);
    unmount();

    expect(stop).toHaveBeenCalledOnce();
    stop.mockRestore();
  });

  test('doesn’t start the drawing tools once destroyed while they are loading', async () => {
    const { loadModule } = await import('$lib/services/app/dependencies');
    const start = vi.spyOn(TerraDraw.prototype, 'start');
    /**
     * Resolve the pending import of Terra Draw.
     * @type {(value: any) => void}
     */
    let resolve = () => {};

    const loadAll = /** @type {(...args: any[]) => any} */ (
      vi.mocked(loadModule).getMockImplementation()
    );

    vi.mocked(loadModule).mockImplementation((library, ...args) =>
      library === 'terra-draw'
        ? new Promise((r) => {
            resolve = r;
          })
        : loadAll(library, ...args),
    );

    try {
      const { container, unmount } = await renderEditor();

      await expect.poll(() => container.querySelector('.leaflet-container')).not.toBeNull();
      unmount();
      resolve(await import('terra-draw'));
      await sleep(100);

      expect(start).not.toHaveBeenCalled();
    } finally {
      start.mockRestore();
      vi.mocked(loadModule).mockImplementation(loadAll);
    }
  });

  test('is read-only', async () => {
    const { container } = await renderEditor({}, '', { readonly: true, invalid: true });

    await waitForMap(container);
    await expect.element(page.getByRole('button', { name: 'Use Your Location' })).toBeDisabled();
    expect(container.querySelector('.map')).toHaveAttribute('inert');
    expect(container.querySelector('.map')).toHaveClass('invalid');
  });
});
