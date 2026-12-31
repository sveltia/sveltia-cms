/* eslint-disable no-script-url */

import { describe, expect, test } from 'vitest';

import { hasUnsafeScheme } from './link-safety';

describe('hasUnsafeScheme()', () => {
  test.each([
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'java\tscript:alert(1)',
    '\u0001javascript:alert(1)',
    'vbscript:x',
    'data:text/html,x',
    '&#106;avascript:x',
    '&#x6A;avascript:x',
    '&amp;#106;avascript:x',
    'javascript&colon;x',
    'javascript\\:x',
    '{% if x %}{% endif %}javascript:x',
    '{{ x }}&#106;avascript:x',
    'java{{ x }}script:x',
    '{# x #}data:text/html,x',
    '{{ "}" }}javascript:x',
    '{{ "javascript:x" }}',
    '{{"javascript"}}:x',
    '{{ "https" | replace: "https", "javascript" }}:x',
    '{{ "https:" | slice: 0, 0 }}{{ "java" }}script:x',
    '{{ "JAVASCRIPT" | downcase }}:x',
    '{{ "java" }}{{ "script" }}:x',
    '{{ "java" | append: "script:x" }}',
    "{{ 'java' | append: 'script:x' }}",
    '{% assign x = "java" %}{{ x }}script:x',
    'javascript{{ ":" }}x',
    '{% assign b = "t:x" %}{% assign a = "javascrip" %}{{ a }}{{ b }}',
    '{%- set b = "t:x" -%}{% set a = "javascrip" %}{{ a }}{{ b }}',
    '&#106;avascript{{ "" }}:x',
  ])('should reject %j', (url) => {
    expect(hasUnsafeScheme(url)).toBe(true);
  });

  test.each([
    '',
    '/about',
    'image (1).jpg',
    'https://example.com/?a=1&b=2',
    'https://example.com/?u=javascript:x',
    'mailto:a@example.com',
    'ftp://example.com/',
    'obsidian://open',
    '{{< ref "a&b.md" >}}',
    '#javascript:x',
    '{{ site.data.url }}/about',
    '{{ site.url }}:8080/a',
    '{% link _posts/a.md %}',
    '{{ site.metadata }}:x',
    '{{ site.scheme }}://example.com/',
    '{{ site.scheme | default: "https" }}://example.com/',
    '{{ "https" }}://example.com/',
    '{{ "/a.png" | relative_url }}',
    'https://example.com/{{ "a" | slugify }}:b',
    'whatsapp://send?text={{ "x: y" | url_encode }}',
    'webcal://{{ "x.y" }}/c.ics?a:b',
    'x-web-search://?{{ "q" }}:b',
    '/a?t={{ "10" }}:30',
    '/{% assign a = "b" %}{{ a }}:c',
    '{{ "/a" | relative_url }}?time=10:30',
    '&#99999999;',
  ])('should accept %j', (url) => {
    expect(hasUnsafeScheme(url)).toBe(false);
  });

  test('should take linear time', () => {
    const start = performance.now();

    ['{{', '{%', '{{ a }}', '&a', '&#1;', '\\\\'].forEach((str) => {
      hasUnsafeScheme(str.repeat(50000));
    });

    expect(performance.now() - start).toBeLessThan(1000);
  });
});
