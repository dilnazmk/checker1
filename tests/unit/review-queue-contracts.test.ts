import { describe, expect, it } from 'vitest';
import {
  ReviewCheckSchema,
  ReviewGroupsResponseSchema,
  ReviewStudentsResponseSchema,
} from '../../shared/review-queue-contracts.ts';

const legacyCheck = {
  id: 8,
  student_id: 3,
  title: 'Practical one',
  attempt_number: 1,
  file_name: 'work.png',
  score: 62,
  feedback: 'Some writing signals were detected.',
  teacher_grade: null,
  status: 'Checked',
  created_at: '2026-01-15T10:00:00Z',
  name: 'Student Name',
  email: '123@sdu.edu.kz',
};

describe('review queue response contracts', () => {
  it('accepts existing saved checks without future review fields', () => {
    expect(ReviewCheckSchema.parse(legacyCheck)).toMatchObject({
      id: 8,
      status: 'Checked',
      teacher_grade: null,
    });
  });

  it('accepts optional source evidence, rubric details, and timeline events', () => {
    const parsed = ReviewCheckSchema.parse({
      ...legacyCheck,
      image_data: 'data:image/png;base64,AA==',
      extracted_text: 'A piece of extracted text.',
      evidence: ['extracted text'],
      rubric: [{ title: 'Method', points: 2, max_points: 3, evidence: ['extracted text'] }],
      events: [{ label: 'Submitted', occurred_at: '2026-01-15T10:00:00Z' }],
    });
    expect(parsed.rubric?.[0]?.title).toBe('Method');
    expect(parsed.events?.[0]?.occurred_at).toBe('2026-01-15T10:00:00Z');
  });

  it('rejects invalid check scores and malformed group or student responses', () => {
    expect(() => ReviewCheckSchema.parse({ ...legacyCheck, score: 101 })).toThrow();
    expect(() => ReviewGroupsResponseSchema.parse({ groups: [{ id: 1, name: 'A', student_count: -1 }] })).toThrow();
    expect(() => ReviewStudentsResponseSchema.parse({ students: [{ id: 2, name: 'No email' }] })).toThrow();
  });
});
