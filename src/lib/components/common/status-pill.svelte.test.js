import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';

import StatusPill from './status-pill.svelte';

describe('StatusPill', () => {
  test('shows the label in the given tone', async () => {
    const { container } = await render(StatusPill, { tone: 'warning', label: 'In Review' });
    const pill = container.querySelector('.status-pill');

    expect(pill).toHaveTextContent('In Review');
    expect(pill).toHaveClass('warning');
    expect(pill).toHaveAttribute('role', 'none');
    expect(pill).not.toHaveAttribute('title');
  });

  test('shows the given title as a tooltip', async () => {
    const { container } = await render(StatusPill, {
      tone: 'error',
      label: 'Build Failed',
      title: 'Ask your site administrator.',
    });

    expect(container.querySelector('.status-pill')).toHaveAttribute(
      'title',
      'Ask your site administrator.',
    );
  });

  test('adds the given class names', async () => {
    const { container } = await render(StatusPill, {
      tone: 'error',
      label: 'Build Failed',
      class: 'deploy-status-badge error',
    });

    expect(container.querySelector('.status-pill')).toHaveClass(
      'status-pill',
      'error',
      'deploy-status-badge',
    );
  });

  test('shows the given icon before the label', async () => {
    const { container } = await render(StatusPill, {
      tone: 'success',
      label: 'Approved',
      icon: 'check_circle',
    });

    expect(container.querySelector('.status-pill .icon')).toHaveTextContent('check_circle');
  });
});
