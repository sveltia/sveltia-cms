import { describe, expect, it } from 'vitest';

import { addImportStatement } from './import.js';

const STATEMENT = "import Callout from './callout'";

describe('addImportStatement()', () => {
  it.each([
    ['no statements', [], [STATEMENT]],
    ['other statements', ['import A from "a"'], [`import A from "a"\n${STATEMENT}`]],
    [
      'two blocks of statements',
      ['import A from "a"', 'export const b = 1'],
      [`import A from "a"\n${STATEMENT}`, 'export const b = 1'],
    ],
    ['a similar name', ['import Callouts from "a"'], [`import Callouts from "a"\n${STATEMENT}`]],
    [
      'the name in strings and comments',
      ['import A from "./Callout" // Callout', "export const b = { c: 'Callout' }"],
      [`import A from "./Callout" // Callout\n${STATEMENT}`, "export const b = { c: 'Callout' }"],
    ],
    [
      'the name imported under another one',
      ['import { Callout as Box } from "a"'],
      [`import { Callout as Box } from "a"\n${STATEMENT}`],
    ],
    ['the name used for another one', ['import * as Callout from "a"'], undefined],
    ['the name in another block', ['import A from "a"', 'import { Callout } from "b"'], undefined],
  ])('handles %s', (_label, statements, result) => {
    expect(addImportStatement(statements, { name: 'Callout', import: ` ${STATEMENT}\n` })).toEqual(
      result,
    );
  });

  it('doesn’t add the same statement twice, even if it doesn’t have the name', () => {
    const options = { name: 'my-element', import: "import './my-element.js'" };

    expect(addImportStatement([], options)).toEqual(["import './my-element.js'"]);
    expect(addImportStatement(["import './my-element.js'"], options)).toBeUndefined();
  });

  it('looks for the object of a member, and does nothing without a statement', () => {
    expect(
      addImportStatement(['import { Tabs } from "a"'], {
        name: 'Tabs.Item',
        import: 'import { Tabs } from "b"',
      }),
    ).toBeUndefined();
    expect(addImportStatement(['import { Tabs } from "a"'], { name: 'Other' })).toBeUndefined();
  });
});
