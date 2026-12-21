import { globSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const NAME_REGEX = /--sui-[a-z0-9]+(?:-[a-z0-9]+)*/g;

/**
 * Read the files matching the pattern as a string.
 * @param {string} pattern Glob pattern.
 * @returns {string} Content of the files.
 */
const readFiles = (pattern) =>
  globSync(pattern)
    .map((path) => readFileSync(path, 'utf8'))
    .join('\n');

const app = readFiles('src/lib/components/**/*.svelte');
// The styles in the published components are compiled, so every name is there in full, while the
// Sass files have some built with an expression
const library = new Set(readFiles('node_modules/@sveltia/ui/dist/**/*.svelte').match(NAME_REGEX));

describe('Sveltia UI design tokens', () => {
  const names = [...new Set(app.match(NAME_REGEX))];

  // An undefined variable is ignored by the browser, so a name that’s wrong or has been changed in
  // Sveltia UI would go unnoticed
  it('should only use variables Sveltia UI has', () => {
    expect(names.length).toBeGreaterThan(50);
    expect(names.filter((name) => !library.has(name))).toEqual([]);
  });

  it('should detect a variable Sveltia UI doesn’t have', () => {
    expect(library.has('--sui-color-error-border')).toBe(true);
    expect(library.has('--sui-dialog-sm-content-max-height')).toBe(true);
    expect(library.has('--sui-secondary-border-color')).toBe(false);
    expect(library.has('--sui-spacing-2x')).toBe(false);
  });
});
