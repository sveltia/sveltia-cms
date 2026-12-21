import * as immutable from 'immutable';
import { vi } from 'vitest';

/**
 * Mock of the `$lib/services/api/immutable` module that’s already loaded. The library is loaded
 * from the CDN at runtime, so this hands the installed package to the code under test instead:
 * `vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'))`.
 */

/**
 * Whether the library has been loaded.
 */
export const immutableLoaded = { current: true };

/**
 * Load the library.
 */
export const loadImmutable = vi.fn(async () => immutable);

/**
 * Start loading the library in the background.
 */
export const preloadImmutable = vi.fn();

/**
 * Get the loaded library.
 * @returns {typeof immutable} Module.
 */
export const getImmutable = () => immutable;
