import { describe, expect, test } from 'vitest';

import { replaceFileURLs, restoreFileURLs, showFileNames } from './files';

describe('references of unsaved files', () => {
  const url = 'blob:http://localhost/1-2';
  const draft = /** @type {any} */ ({ files: { [url]: { file: new File([], "Tom's (1).jpg") } } });
  const reference = 'unsaved-file:1-2/Tom%27s%20%281%29.jpg';

  test('stand in for the URLs', () => {
    expect(replaceFileURLs(`![](${url})`, draft)).toBe(`![](${reference})`);
    expect(restoreFileURLs(`![](${reference})`, draft)).toBe(`![](${url})`);
    expect(replaceFileURLs('Text', draft)).toBe('Text');
    expect(restoreFileURLs('Text', draft)).toBe('Text');
  });

  test('have to belong to a file', () => {
    expect(restoreFileURLs('unsaved-file:3/a.jpg', draft)).toBeUndefined();
  });

  test('are shown as the file name', () => {
    expect(showFileNames(`![](${url})`, draft)).toBe("![](Tom's (1).jpg)");
  });

  test('keep special replacement patterns in the file name', () => {
    const special = /** @type {any} */ ({
      files: { [url]: { file: new File([], "a$$b$&c$`d$'e.jpg") } },
    });

    expect(showFileNames(`![](${url})`, special)).toBe("![](a$$b$&c$`d$'e.jpg)");
  });
});
