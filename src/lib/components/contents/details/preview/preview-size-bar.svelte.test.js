import { describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { BUILT_IN_SIZES } from '$lib/services/contents/editor/preview-size';

import PreviewSizeBar from './preview-size-bar.svelte';

/**
 * Render the bar, applying the changes to its state as the frame does.
 * @param {Record<string, any>} [viewport] State.
 * @returns {Promise<{ props: any, onChange: import('vitest').Mock }>} Props and change handler.
 */
const renderBar = async (viewport = {}) => {
  const props = $state({
    sizes: BUILT_IN_SIZES,
    viewport: /** @type {any} */ ({
      enabled: true,
      width: 390,
      height: 844,
      zoom: 'fit',
      ...viewport,
    }),
    onChange: vi.fn((changes) => {
      props.viewport = { ...props.viewport, ...changes };
    }),
  });

  await render(PreviewSizeBar, props);

  return { props, onChange: props.onChange };
};

const sizeMenu = page.getByRole('combobox', { name: 'Preview Size', exact: true });
const zoomMenu = page.getByRole('combobox', { name: 'Zoom' });
const widthInput = page.getByRole('textbox', { name: 'Viewport Width' });
const heightInput = page.getByRole('textbox', { name: 'Viewport Height' });
const rotate = page.getByRole('button', { name: 'Rotate' });

describe('PreviewSizeBar', () => {
  test('names the current size, in either orientation, or calls it custom', async () => {
    const { props } = await renderBar();

    await expect.element(sizeMenu).toHaveTextContent('Mobile');

    props.viewport = { ...props.viewport, width: 844, height: 390 };
    await expect.element(sizeMenu).toHaveTextContent('Mobile');

    props.viewport = { ...props.viewport, width: 500 };
    await expect.element(sizeMenu).toHaveTextContent('Custom');
    await expect.element(widthInput).toHaveValue('500');
  });

  test('doesn’t change a rotated size when rendered', async () => {
    const { onChange } = await renderBar({ width: 844, height: 390 });

    await expect.element(sizeMenu).toHaveTextContent('Mobile');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('changes the size with the menu', async () => {
    const { onChange } = await renderBar({ width: 500 });

    await sizeMenu.click();
    await page.getByRole('option', { name: 'Tablet' }).click();
    expect(onChange).toHaveBeenLastCalledWith({ width: 820, height: 1180 });
    await expect.element(sizeMenu).toHaveTextContent('Tablet');

    // Picking “Custom” changes nothing
    onChange.mockClear();
    await sizeMenu.click();
    await expect.element(page.getByRole('option', { name: 'Custom' })).not.toBeInTheDocument();
  });

  test('leaves the size alone when “Custom” is picked', async () => {
    const { onChange } = await renderBar({ width: 500 });

    await sizeMenu.click();
    await page.getByRole('option', { name: 'Custom' }).click();
    expect(onChange).not.toHaveBeenCalled();
  });

  test('changes the zoom', async () => {
    const { onChange } = await renderBar();

    await expect.element(zoomMenu).toHaveTextContent('Fit');
    await zoomMenu.click();
    await page.getByRole('option', { name: '75%' }).click();
    expect(onChange).toHaveBeenLastCalledWith({ zoom: 0.75 });
    await expect.element(zoomMenu).toHaveTextContent('75%');
  });

  test('saves a valid width once it has been typed', async () => {
    const { onChange } = await renderBar();

    await widthInput.fill('12');
    // Not while typing, and nothing is clamped
    expect(onChange).not.toHaveBeenCalled();
    await expect.element(widthInput).toHaveValue('12');

    await widthInput.fill('1200');
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith({ width: 1200 });
  });

  test.each(['10', '9999', '300.5', 'abc', ''])(
    'puts back the width when given %o',
    async (text) => {
      const { onChange } = await renderBar();

      await widthInput.fill(text);
      await userEvent.keyboard('{Tab}');
      await expect.element(widthInput).toHaveValue('390');
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  test('saves the height, which can be cleared to fill the pane', async () => {
    const { onChange } = await renderBar();

    await heightInput.fill('７００');
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith({ height: 700 });

    await heightInput.fill('');
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith({ height: undefined });
    await expect.element(heightInput).toHaveAttribute('placeholder', 'Auto');
    await expect.element(rotate).toBeDisabled();

    // An invalid height leaves it empty
    await heightInput.fill('3');
    await userEvent.keyboard('{Enter}');
    await expect.element(heightInput).toHaveValue('');
  });

  test('rotates the size', async () => {
    const { onChange } = await renderBar();

    await rotate.click();
    expect(onChange).toHaveBeenLastCalledWith({ width: 844, height: 390 });
  });

  test('shows the names of configured sizes', async () => {
    await render(PreviewSizeBar, {
      sizes: [{ label: 'Kiosk', width: 400 }],
      viewport: { enabled: true, width: 400, zoom: 'fit' },
      onChange: vi.fn(),
    });

    await expect.element(sizeMenu).toHaveTextContent('Kiosk');
  });
});
