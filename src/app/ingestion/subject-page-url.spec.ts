import { describe, expect, it } from 'vitest';

import { subjectPageUrls } from './subject-page-url';

describe('subjectPageUrls', () => {
  it('returns every real CourseLeaf subject-page URL shape, most-common-first', () => {
    expect(subjectPageUrls('example.edu', 'csci')).toEqual([
      'https://catalog.example.edu/course-descriptions/csci/',
      'https://catalog.example.edu/courses/csci/',
      'https://catalog.example.edu/course-catalog/descriptions/csci/',
      'https://catalog.example.edu/courses-a-z/csci/',
    ]);
  });
});
