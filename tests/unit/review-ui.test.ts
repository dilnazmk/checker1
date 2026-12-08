import { describe, expect, it } from 'vitest';
import { highlightEvidenceSegments } from '../../client/src/review-ui.ts';

describe('highlightEvidenceSegments', () => {
  it('marks matching evidence while keeping the surrounding text intact', () => {
    expect(highlightEvidenceSegments('Start cited phrase end', ['cited phrase'])).toEqual([
      { text: 'Start ', highlighted: false },
      { text: 'cited phrase', highlighted: true },
      { text: ' end', highlighted: false },
    ]);
  });

  it('highlights every matching occurrence and merges overlapping evidence', () => {
    expect(highlightEvidenceSegments('abc abc', ['abc', 'bc'])).toEqual([
      { text: 'abc', highlighted: true },
      { text: ' ', highlighted: false },
      { text: 'abc', highlighted: true },
    ]);
  });

  it('leaves text unmarked when evidence is empty or absent', () => {
    expect(highlightEvidenceSegments('No matching source', ['missing'])).toEqual([
      { text: 'No matching source', highlighted: false },
    ]);
    expect(highlightEvidenceSegments('', [])).toEqual([
      { text: '', highlighted: false },
    ]);
  });
});
