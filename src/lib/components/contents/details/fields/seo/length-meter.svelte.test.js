import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';

import LengthMeter from './length-meter.svelte';

/**
 * Render the meter.
 * @param {string | undefined} currentValue Field value.
 * @param {Record<string, any>} [options] Options.
 * @param {any} [options.length] `length` option.
 * @param {string} [options.placeholder] Placeholder.
 * @returns {Promise<HTMLElement>} Container.
 */
const renderMeter = async (currentValue, { length = [50, 60], placeholder } = {}) => {
  const { container } = await render(LengthMeter, {
    fieldConfig: /** @type {any} */ ({ name: 'title', length, _seoProperty: 'title' }),
    currentValue,
    placeholder,
  });

  return container;
};

/**
 * Get the text without the bidi isolates around the interpolated values.
 * @param {HTMLElement} container Container.
 * @returns {string | undefined} Text.
 */
const getText = (container) =>
  container
    .querySelector('.text')
    ?.textContent?.replace(/[\u2066-\u2069]/g, '')
    .trim();

/**
 * Get the width of the bar.
 * @param {HTMLElement} container Container.
 * @returns {string} Width.
 */
const getWidth = (container) =>
  /** @type {HTMLElement} */ (container.querySelector('.bar')).style.width;

describe('LengthMeter', () => {
  test('shows the length against the recommended range', async () => {
    const container = await renderMeter('This is a short meta title');

    expect(getText(container)).toBe('A bit too short – 26 of 50–60 characters');
    expect(container.querySelector('.length-meter')).toHaveClass('slightly_short');
    expect(Number.parseFloat(getWidth(container))).toBeCloseTo(43.33, 1);
  });

  test('keeps the bar within the track', async () => {
    const container = await renderMeter('a'.repeat(100));

    expect(getText(container)).toBe('Too long – 100 of 50–60 characters');
    expect(getWidth(container)).toBe('100%');
  });

  test('measures the fallback while the property is empty', async () => {
    expect(getText(await renderMeter('', { placeholder: 'a'.repeat(55) }))).toBe(
      'Good length – 55 of 50–60 characters',
    );
    expect(getText(await renderMeter(undefined))).toBe('Not entered – 0 of 50–60 characters');
  });

  test('shows nothing without a valid range', async () => {
    expect(getText(await renderMeter('Hello', { length: false }))).toBeUndefined();
    expect(getText(await renderMeter('Hello', { length: [60, 50] }))).toBeUndefined();
  });
});
