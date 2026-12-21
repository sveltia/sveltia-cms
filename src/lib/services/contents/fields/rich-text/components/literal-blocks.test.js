import { describe, expect, test } from 'vitest';

import { isWithinLiteralBlock } from '$lib/services/contents/fields/rich-text/components/literal-blocks';

/**
 * Check the line with the More Tag in the given Markdown.
 * @param {string} markdown Markdown.
 * @returns {boolean} Result.
 */
const check = (markdown) => {
  const lines = markdown.split('\n');

  return isWithinLiteralBlock(lines, lines.lastIndexOf('<!--more-->'));
};

describe('isWithinLiteralBlock()', () => {
  test.each([
    ['a code block', '```\n<!--more-->\n```'],
    ['a tilde code block', '~~~\nx\n<!--more-->\n~~~'],
    ['an HTML block', '<div>\n<!--more-->\n</div>'],
    ['a `pre` element with blank lines', '<pre>\na\n\n<!--more-->\n\n</pre>'],
    ['a `script` element', '<script type="module">\n\n<!--more-->\n</script>'],
    ['an open comment', '<!--\na\n\n<!--more-->'],
  ])('finds a line within %s', (_name, markdown) => {
    expect(check(markdown)).toBe(true);
  });

  test.each([
    ['on its own', 'a\n\n<!--more-->'],
    ['after a closed `pre` element', '<pre>\na\n</pre>\n\n<!--more-->'],
    ['after a code block with a `pre` tag in it', '```\n<pre>\n```\n\n<!--more-->'],
    ['after a code block with an HTML tag in it', '```\n<div>\n```\n<!--more-->'],
    ['after a comment with a `pre` tag in it', '<!--\n<pre>\n-->\n\n<!--more-->'],
  ])('leaves out a line %s', (_name, markdown) => {
    expect(check(markdown)).toBe(false);
  });
});
