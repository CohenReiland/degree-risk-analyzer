import { describe, expect, it } from 'vitest';

import { MAX_HTML_CHARS, trimHtmlForModel } from './trim-html';
import { COURSELEAF_MAJOR_TABLE_HTML } from './testing/courseleaf-program-sample';

describe('trimHtmlForModel', () => {
  it('strips script and style block contents but keeps surrounding markup', () => {
    const html = '<div>before</div><script>doEvilThing();</script><style>.x{color:red}</style><div>after</div>';
    const result = trimHtmlForModel(html);
    expect(result).not.toContain('doEvilThing');
    expect(result).not.toContain('color:red');
    expect(result).toContain('<div>before</div>');
    expect(result).toContain('<div>after</div>');
  });

  it('strips HTML comments', () => {
    const html = '<div>keep</div><!-- drop this --><div>also keep</div>';
    const result = trimHtmlForModel(html);
    expect(result).not.toContain('drop this');
    expect(result).toContain('keep');
    expect(result).toContain('also keep');
  });

  it('collapses runs of whitespace to a single space', () => {
    const html = '<div>a</div>\n\n   <div>b</div>\t\t<div>c</div>';
    const result = trimHtmlForModel(html);
    expect(result).toBe('<div>a</div> <div>b</div> <div>c</div>');
  });

  it('returns the trimmed/collapsed input unchanged when under the cap', () => {
    const html = '  <div>short page</div>  ';
    expect(trimHtmlForModel(html, 1000)).toBe('<div>short page</div>');
  });

  it('hard-truncates to the given max length when over the cap', () => {
    const html = 'x'.repeat(500);
    const result = trimHtmlForModel(html, 100);
    expect(result.length).toBe(100);
  });

  it('defaults to MAX_HTML_CHARS when no override is given', () => {
    const html = 'x'.repeat(MAX_HTML_CHARS + 500);
    expect(trimHtmlForModel(html).length).toBe(MAX_HTML_CHARS);
  });

  it('keeps a real CourseLeaf requirements table intact, including course codes, when under the cap', () => {
    const result = trimHtmlForModel(COURSELEAF_MAJOR_TABLE_HTML);
    expect(result).toContain('sc_courselist');
    expect(result).toContain('CSCI&nbsp;160');
    expect(result).toContain('STAT&nbsp;368');
  });
});
