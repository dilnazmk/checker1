export type EvidenceSegment = {
  text: string;
  highlighted: boolean;
};

type EvidenceRange = {
  start: number;
  end: number;
};

export function highlightEvidenceSegments(
  text: string,
  evidence: readonly string[],
): EvidenceSegment[] {
  const ranges: EvidenceRange[] = [];

  for (const fragment of evidence) {
    if (!fragment) continue;
    let start = text.indexOf(fragment);
    while (start !== -1) {
      ranges.push({ start, end: start + fragment.length });
      start = text.indexOf(fragment, start + fragment.length);
    }
  }

  ranges.sort((left, right) => left.start - right.start || left.end - right.end);
  const mergedRanges: EvidenceRange[] = [];
  for (const range of ranges) {
    const previous = mergedRanges.at(-1);
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      mergedRanges.push({ ...range });
    }
  }

  const segments: EvidenceSegment[] = [];
  let cursor = 0;
  for (const range of mergedRanges) {
    if (range.start > cursor) {
      segments.push({ text: text.slice(cursor, range.start), highlighted: false });
    }
    segments.push({ text: text.slice(range.start, range.end), highlighted: true });
    cursor = range.end;
  }
  if (cursor < text.length || segments.length === 0) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }
  return segments;
}
