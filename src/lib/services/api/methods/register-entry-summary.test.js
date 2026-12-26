import { beforeEach, describe, expect, test, vi } from 'vitest';

import { preloadReactDom } from '$lib/services/api/react-dom';
import { customEntrySummaryRegistry } from '$lib/services/api/registries';

import { registerEntrySummary } from './register-entry-summary';

vi.mock('$lib/services/api/react-dom', () => ({
  preloadReactDom: vi.fn(),
}));

/**
 * A component.
 * @returns {null} Nothing.
 */
const component = () => null;

describe('CMS.registerEntrySummary()', () => {
  beforeEach(() => {
    customEntrySummaryRegistry.clear();
  });

  test('registers a component, and starts loading `react-dom`', () => {
    registerEntrySummary({ collection: 'people', component });

    expect(customEntrySummaryRegistry.get('people')).toBe(component);
    expect(preloadReactDom).toHaveBeenCalled();
  });

  test('replaces the component of a collection', () => {
    const other = { $$typeof: Symbol.for('react.memo'), type: component };

    registerEntrySummary({ collection: 'people', component });
    registerEntrySummary({ collection: 'people', component: /** @type {any} */ (other) });

    expect(customEntrySummaryRegistry.size).toBe(1);
    expect(customEntrySummaryRegistry.get('people')).toBe(other);
  });

  test.each([
    [undefined, 'options'],
    ['people', 'options'],
    [{ component }, 'collection'],
    [{ collection: ' ', component }, 'collection'],
    [{ collection: 1, component }, 'collection'],
    [{ collection: 'people' }, 'component'],
    [{ collection: 'people', component: 'x' }, 'component'],
  ])('throws a TypeError for %j', (options, name) => {
    expect(() => registerEntrySummary(/** @type {any} */ (options))).toThrow(TypeError);
    expect(() => registerEntrySummary(/** @type {any} */ (options))).toThrow(`\`${name}\``);
    expect(customEntrySummaryRegistry.size).toBe(0);
  });
});
