import { describe, expect, it } from 'vitest';
import {
  AiGradingDraftSchema,
  CreateAssignmentSchema,
  ImageUploadMetadataSchema,
  MAX_IMAGE_SIZE_BYTES,
  SubmitAttemptSchema,
  TeacherReviewActionSchema,
} from '../../shared/homework-contracts.ts';
import {
  canSubmitAttempt,
  studentAssignmentStatus,
  studentCanSeeAssignment,
  teacherOwnsGroup,
} from '../../shared/homework-rules.ts';
import {
  AssignmentActionInputSchema,
  AssignmentCreateInputSchema,
} from '../../shared/assignment-contracts.ts';

const now = new Date('2026-12-08T06:00:00.000Z');
const deadline = '2026-12-08T07:00:00.000Z';

describe('homework access and submission rules', () => {
  it('only treats a group as owned by its teacher and visible to its member', () => {
    expect(teacherOwnsGroup('teacher-a', 'teacher-a')).toBe(true);
    expect(teacherOwnsGroup('teacher-a', 'teacher-b')).toBe(false);
    expect(studentCanSeeAssignment('group-a', 'group-a')).toBe(true);
    expect(studentCanSeeAssignment('group-b', 'group-a')).toBe(false);
    expect(studentCanSeeAssignment(null, 'group-a')).toBe(false);
  });

  it('allows submissions only for a published assignment before deadline and within attempt limit', () => {
    const rules = {
      currentGroupId: 'group-a',
      assignmentGroupId: 'group-a',
      assignmentPublished: true,
      deadline,
      now,
      attemptsUsed: 0,
      maxAttempts: 3,
    };
    expect(canSubmitAttempt(rules)).toBe(true);
    expect(canSubmitAttempt({ ...rules, assignmentPublished: false })).toBe(false);
    expect(canSubmitAttempt({ ...rules, currentGroupId: 'group-b' })).toBe(false);
    expect(canSubmitAttempt({ ...rules, attemptsUsed: 3 })).toBe(false);
    expect(canSubmitAttempt({ ...rules, deadline: 'invalid' })).toBe(false);
    expect(canSubmitAttempt({
      ...rules,
      deadline: '2026-12-08T05:59:59.000Z',
    })).toBe(false);
  });

  it('derives student-facing status without exposing unpublished AI grades', () => {
    expect(studentAssignmentStatus({
      deadline,
      now,
      attemptsUsed: 0,
      latestAttemptStatus: null,
      gradePublished: false,
    })).toBe('not_submitted');
    expect(studentAssignmentStatus({
      deadline: '2026-12-08T05:59:59.000Z',
      now,
      attemptsUsed: 0,
      latestAttemptStatus: null,
      gradePublished: false,
    })).toBe('overdue');
    expect(studentAssignmentStatus({
      deadline,
      now,
      attemptsUsed: 1,
      latestAttemptStatus: 'AiReviewed',
      gradePublished: false,
    })).toBe('reviewing');
    expect(studentAssignmentStatus({
      deadline,
      now,
      attemptsUsed: 1,
      latestAttemptStatus: 'Graded',
      gradePublished: true,
    })).toBe('reviewed');
    expect(studentAssignmentStatus({
      deadline,
      now,
      attemptsUsed: 1,
      latestAttemptStatus: 'Returned',
      gradePublished: false,
    })).toBe('returned');
  });
});

describe('homework contracts', () => {
  it('allows rubric-free drafts and only accepts a 100-point publication rubric', () => {
    const assignment = {
      title: 'Lab work',
      description: 'Complete the practical task.',
      deadline,
      maxAttempts: 3,
      groupId: 7,
    };
    expect(AssignmentCreateInputSchema.parse(assignment).criteria).toEqual([]);
    expect(() => AssignmentCreateInputSchema.parse({ ...assignment, publish: true })).toThrow();
    expect(() => AssignmentActionInputSchema.parse({
      action: 'publish',
      ...assignment,
      criteria: [{ title: 'Correctness', description: null, maxPoints: 99, position: 0 }],
    })).toThrow(/100 points/);
    expect(AssignmentActionInputSchema.parse({
      action: 'publish',
      ...assignment,
      criteria: [{ title: 'Correctness', description: null, maxPoints: 100, position: 0 }],
    }).action).toBe('publish');
  });

  it('requires an owned-group reference, a future-ready deadline, and rubric criteria', () => {
    const valid = {
      title: 'Lab work',
      description: 'Complete the practical task.',
      deadline,
      groupId: '123e4567-e89b-42d3-a456-426614174000',
      criteria: [{
        title: 'Correctness',
        description: 'Results match the requirements.',
        maxPoints: 100,
        position: 0,
      }],
    };
    expect(CreateAssignmentSchema.parse(valid).maxAttempts).toBe(3);
    expect(() => CreateAssignmentSchema.parse({ ...valid, criteria: [] })).toThrow();
    expect(() => CreateAssignmentSchema.parse({
      ...valid,
      criteria: [{ ...valid.criteria[0], maxPoints: 99 }],
    })).toThrow(/100 points/);
    expect(() => CreateAssignmentSchema.parse({
      ...valid,
      criteria: [
        { ...valid.criteria[0], maxPoints: 50 },
        { ...valid.criteria[0], maxPoints: 50, position: 0 },
      ],
    })).toThrow();
  });

  it('accepts text, images, or both, and rejects an empty submission', () => {
    const fileId = '123e4567-e89b-42d3-a456-426614174000';
    expect(SubmitAttemptSchema.parse({ text: 'Answer' }).imageFileIds).toEqual([]);
    expect(SubmitAttemptSchema.parse({ imageFileIds: [fileId] }).imageFileIds).toEqual([fileId]);
    expect(SubmitAttemptSchema.parse({ text: 'Answer', imageFileIds: [fileId] }).text).toBe('Answer');
    expect(() => SubmitAttemptSchema.parse({ text: '   ' })).toThrow();
  });

  it('enforces image type and the current 10 MB per-image limit', () => {
    expect(ImageUploadMetadataSchema.parse({
      originalName: 'work.png',
      mimeType: 'image/png',
      sizeBytes: MAX_IMAGE_SIZE_BYTES,
    }).sizeBytes).toBe(MAX_IMAGE_SIZE_BYTES);
    expect(() => ImageUploadMetadataSchema.parse({
      originalName: 'work.png',
      mimeType: 'image/png',
      sizeBytes: MAX_IMAGE_SIZE_BYTES + 1,
    })).toThrow();
    expect(() => ImageUploadMetadataSchema.parse({
      originalName: 'renamed.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
    })).toThrow();
  });

  it('requires a valid AI draft to remain unapproved until a teacher publishes it', () => {
    const draft = {
      status: 'draft',
      criteria: [{
        criterionId: '123e4567-e89b-42d3-a456-426614174000',
        suggestedPoints: 8,
        maxPoints: 10,
        feedbackDraft: 'The result is mostly correct.',
        evidence: ['Observed result from the uploaded work.'],
      }],
      suggestedTotal: 8,
      overallFeedbackDraft: 'Review the second step.',
      confidence: { level: 'high', score: 90, explanation: 'Clear evidence.' },
      teacherApproved: false,
    };
    expect(AiGradingDraftSchema.parse(draft).teacherApproved).toBe(false);
    expect(() => AiGradingDraftSchema.parse({ ...draft, teacherApproved: true })).toThrow();
    expect(() => AiGradingDraftSchema.parse({ ...draft, suggestedTotal: 9 })).toThrow();
  });

  it('requires optimistic versioning and explicit teacher actions', () => {
    const review = {
      expectedVersion: 1,
      criteria: [{
        criterionId: '123e4567-e89b-42d3-a456-426614174000',
        points: 9,
        comment: 'Correct method.',
      }],
      feedback: 'Good work.',
    };
    expect(TeacherReviewActionSchema.parse({
      action: 'publish_grade',
      ...review,
      finalGrade: 9,
    }).action).toBe('publish_grade');
    expect(() => TeacherReviewActionSchema.parse({
      action: 'publish_grade',
      ...review,
      finalGrade: -1,
    })).toThrow();
    expect(() => TeacherReviewActionSchema.parse({
      action: 'save_draft',
      ...review,
      expectedVersion: 0,
    })).toThrow();
  });
});
