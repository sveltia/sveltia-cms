import { describe, expect, it } from 'vitest';

import { resetAppChunkModules } from './app-chunks.js';
import {
  assertStringPlan,
  getMessageKeys,
  getReferences,
  getStringPlan,
  isReferenced,
  pickMessages,
  planStrings,
} from './chunk-strings.js';

const PARSER_FILE = '/repo/src/lib/services/config/parser/a.js';

describe('getMessageKeys() and pickMessages()', () => {
  const messages = { a: 'A', b: { c: 'C', d: { e: 'E' } } };

  it('flattens the keys', () => {
    expect(getMessageKeys(messages)).toEqual(['a', 'b.c', 'b.d.e']);
  });

  it('keeps the listed messages only, without empty sections', () => {
    expect(pickMessages(messages, new Set(['b.c']))).toEqual({ b: { c: 'C' } });
  });
});

describe('getReferences() and isReferenced()', () => {
  it('finds literal keys, sections, prefixes and templates', () => {
    const references = getReferences(
      [
        "_(a ? 'x.one' : 'x.two'); const s = 'y.z'; const p = 'w.v_';",
        // eslint-disable-next-line no-template-curly-in-string
        "const q = `t.${k}.title`; _(`u.${k}`); _(labels[k] ?? 'm.n');",
      ].join('\n'),
    );

    expect(references.calls.map(({ key }) => key)).toEqual(['x.one', 'x.two', 'm.n']);
    ['x.one', 'y.z.deep', 'w.v_end', 't.a.title', 'u.a.b'].forEach((key) => {
      expect(isReferenced(key, references)).toBe(true);
    });
    ['x.three', 'y.other', 't.a.hint'].forEach((key) => {
      expect(isReferenced(key, references)).toBe(false);
    });
  });

  it('notes a call made as the module is evaluated, and a key it can’t read', () => {
    // eslint-disable-next-line no-template-curly-in-string
    const references = getReferences("const a = _('x.y'); const f = () => _(`${a}.${b}`);");

    expect(references.calls).toEqual([{ key: 'x.y', topLevel: true }]);
    expect(references.unreadable).toHaveLength(1);
  });
});

describe('planStrings() and assertStringPlan()', () => {
  const keys = ['top', 's.main', 's.chunk', 's.unused', 'config.error.bad', 'config.error.load'];

  const mainModules = /** @type {[string, any][]} */ ([
    ['/repo/main.js', getReferences("() => [_('s.main'), _('config.error.load')]")],
    [PARSER_FILE, getReferences("() => _('config.error.bad')")],
  ]);

  const chunkModules = {
    ai: /** @type {[string, any][]} */ ([['/repo/ai.js', getReferences("() => _('s.chunk')")]]),
  };

  const plan = planStrings({ keys, mainModules, chunkModules });

  const entries = {
    ai: getReferences("import s from '$lib/locales/en-US.yaml?chunk=ai';"),
    'config-messages': getReferences(
      "import s from '$lib/locales/en-US.yaml?chunk=config-messages';",
    ),
  };

  it('splits the keys, leaving unused and top-level ones in the main bundle', () => {
    expect([...plan.main]).toEqual(['top', 's.main', 's.unused', 'config.error.load']);
    expect([...(plan.chunks.get('ai') ?? [])]).toEqual(['s.chunk']);
    expect([...(plan.chunks.get('config-messages') ?? [])]).toEqual(['config.error.bad']);
    expect(() => {
      assertStringPlan({ keys, plan, mainModules, chunkModules, entries });
    }).not.toThrow();
  });

  it('fails on a key the main bundle or a chunk lacks', () => {
    expect(() => {
      assertStringPlan({
        keys,
        plan,
        mainModules: [['/repo/main.js', getReferences("() => _('s.chunk')")]],
        chunkModules: { ai: [['/repo/ai.js', getReferences("() => _('s.nope')")]] },
        entries,
      });
    }).toThrow(/main bundle lacks[\s\S]*not in the English strings/);
  });

  it('fails on a chunk that doesn’t register its strings or translates too early', () => {
    expect(() => {
      assertStringPlan({
        keys,
        plan,
        mainModules,
        chunkModules: { ai: [['/repo/ai.js', getReferences("const a = _('s.chunk');")]] },
        entries: { ...entries, ai: getReferences('') },
      });
    }).toThrow(/before the strings are registered[\s\S]*doesn’t import/);
  });
});

// The check the build runs, on the real source
describe('getStringPlan()', { timeout: 120000 }, () => {
  it('splits the English strings without any module lacking a key', () => {
    const { main, chunks } = getStringPlan();

    expect(main.has('config.error.parse_failed')).toBe(true);
    expect(main.has('config.error.missing_backend')).toBe(false);
    expect(chunks.get('config-messages')?.has('config.error.missing_backend')).toBe(true);
    expect(chunks.get('image-tools')?.size).toBeGreaterThan(0);
  });

  it('keeps the split until the modules are analyzed again', () => {
    const plan = getStringPlan();

    expect(getStringPlan()).toBe(plan);
    resetAppChunkModules();
    expect(getStringPlan()).not.toBe(plan);
  });
});
