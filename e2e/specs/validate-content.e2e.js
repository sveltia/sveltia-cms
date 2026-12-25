import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { expect, test } from '../fixtures/test.js';

const SCRIPT_PATH = fileURLToPath(new URL('../scripts/validate-content.js', import.meta.url));

test.describe('Validating content in Node.js', () => {
  // The npm build is what a script imports, and the dev server doesn’t make one
  test.skip(process.env.E2E_TARGET === 'dev', 'Needs the npm build');

  test('checks content against a configuration with `CMS.validateContent()`', async () => {
    // The script has to exit on its own, so nothing the CMS starts may keep it running
    const { stdout } = await promisify(execFile)(process.execPath, [SCRIPT_PATH], {
      timeout: 20000,
    });

    const { valid, date, outdated, incomplete } = JSON.parse(stdout);

    expect(valid).toEqual({ valid: true, errors: [] });
    expect(date).toEqual({ valid: true, errors: [] });
    expect(outdated).toEqual({
      valid: false,
      errors: [
        {
          keyPath: 'date',
          type: 'rangeUnderflow',
          message: expect.stringContaining('2026-01-01'),
        },
        {
          keyPath: 'status',
          type: 'optionMismatch',
          message: 'The value is not one of the options.',
        },
        {
          keyPath: 'tags.0',
          type: 'typeMismatch',
          message: 'The value has the wrong type for this field.',
        },
      ],
    });
    expect(incomplete).toEqual({
      valid: false,
      errors: [
        { keyPath: 'title', type: 'customError', message: 'Give it a real title' },
        { keyPath: 'featured', type: 'valueMissing', message: 'This field is required.' },
        { keyPath: 'body', type: 'valueMissing', message: 'This field is required.' },
      ],
    });
  });
});
