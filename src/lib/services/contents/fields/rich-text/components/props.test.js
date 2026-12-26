// @vitest-environment happy-dom
// @ts-nocheck
/* eslint-disable jsdoc/require-jsdoc */

import { Map as ImmutableMap, List } from 'immutable';
import { describe, expect, it } from 'vitest';

import { expandImageField } from '$lib/services/config/image-fields';

import { getPropsFromElement, getPropsFromMatch } from './props.js';

/**
 * Fail to convert, like `decodeURI()` on a malformed URL.
 * @throws {URIError} Always.
 */
const throwError = () => {
  throw new URIError('URI malformed');
};

describe('getPropsFromMatch', () => {
  const match = '[link /a.pdf]'.match(/\[link (?<url>\S+)\]/);

  it('should use fromBlock', () => {
    expect(getPropsFromMatch({ fromBlock: (m) => ({ file: m[1] }) }, match)).toEqual({
      file: '/a.pdf',
    });
  });

  it('should convert Immutable collections given by fromBlock', () => {
    const fromBlock = (m) => ImmutableMap({ files: List([m[1]]) });

    expect(getPropsFromMatch({ fromBlock }, match)).toStrictEqual({ files: ['/a.pdf'] });
  });

  it('should fall back to the named capture groups', () => {
    expect(getPropsFromMatch({}, match)).toEqual({ url: '/a.pdf' });
  });

  it('should fall back to the named capture groups if fromBlock returns nothing', () => {
    expect(getPropsFromMatch({ fromBlock: () => undefined }, match)).toEqual({ url: '/a.pdf' });
  });

  it('should fall back to empty values without capture groups', () => {
    expect(getPropsFromMatch({}, 'x'.match(/x/))).toEqual({});
  });

  it('should return undefined if fromBlock throws', () => {
    expect(getPropsFromMatch({ fromBlock: throwError }, match)).toBeUndefined();
  });
});

describe('getPropsFromElement', () => {
  const element = document.createElement('aside');

  element.className = 'note';
  element.textContent = 'Hi';

  const def = {
    htmlSelector: 'aside.note',
    fromBlockHTML: (el) => ({ content: el.textContent }),
  };

  it('should use fromBlockHTML for a matching element', () => {
    expect(getPropsFromElement(def, element)).toEqual({ content: 'Hi' });
  });

  it('should return undefined for an element the selector doesn’t match', () => {
    expect(getPropsFromElement(def, document.createElement('aside'))).toBeUndefined();
  });

  it('should return undefined if fromBlockHTML rejects the element', () => {
    expect(
      getPropsFromElement({ ...def, fromBlockHTML: () => undefined }, element),
    ).toBeUndefined();
  });

  it('should return undefined if fromBlockHTML throws', () => {
    expect(getPropsFromElement({ ...def, fromBlockHTML: throwError }, element)).toBeUndefined();
  });
});

describe('an image written as a string for a field holding an object', () => {
  const fields = [expandImageField({ name: 'photo', widget: 'image', fields: ['src', 'alt'] })];

  it('should be converted', () => {
    expect(getPropsFromMatch({ fields }, '/a.jpg'.match(/(?<photo>.+)/))).toEqual({
      photo: { src: '/a.jpg' },
    });

    expect(
      getPropsFromElement(
        {
          htmlSelector: 'img',
          fromBlockHTML: (img) => ({ photo: img.getAttribute('src') }),
          fields,
        },
        Object.assign(document.createElement('img'), { src: '/a.jpg' }),
      ),
    ).toEqual({ photo: { src: '/a.jpg' } });
  });

  it('should not turn a rejected element into values', () => {
    expect(
      getPropsFromElement(
        { htmlSelector: 'img', fromBlockHTML: () => undefined, fields },
        document.createElement('img'),
      ),
    ).toBeUndefined();
  });
});
