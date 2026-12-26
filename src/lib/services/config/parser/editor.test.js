// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest';

import { parseEditorOptions } from '$lib/services/config/parser/editor';
import { addMessage } from '$lib/services/config/parser/utils/validator';

vi.mock('$lib/services/config/parser/utils/validator');

/** @type {any} */
const collectors = { errors: new Set(), warnings: new Set() };
/** @type {any} */
const context = { cmsConfig: {} };

describe('parseEditorOptions', () => {
  test('says nothing without sizes, or with valid ones', () => {
    parseEditorOptions({ context, collectors });
    parseEditorOptions({ editor: { preview: true }, context, collectors });
    parseEditorOptions({
      editor: { preview_sizes: [{ label: 'A', width: 390 }] },
      context,
      collectors,
    });
    expect(addMessage).not.toHaveBeenCalled();
  });

  test('warns about each invalid size', () => {
    parseEditorOptions({
      editor: /** @type {any} */ ({
        preview_sizes: [
          { label: 'Watch', width: 10 },
          { label: 'A', width: 390 },
          { width: 390.5 },
          null,
        ],
      }),
      context,
      collectors,
    });

    expect(addMessage).toHaveBeenCalledTimes(3);
    expect(addMessage).toHaveBeenNthCalledWith(1, {
      type: 'warning',
      strKey: 'invalid_preview_size',
      values: { name: 'Watch', min: '50', max: '5000' },
      context,
      collectors,
    });
    expect(addMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        values: expect.objectContaining({ name: 'editor.preview_sizes[2]' }),
      }),
    );
  });
});
