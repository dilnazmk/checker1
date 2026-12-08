import { z } from 'zod';
import { ConfidenceResultSchema } from './confidence.ts';

const uuidSchema = z.uuid();
const nonEmptyTextSchema = z.string().trim().min(1);

export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
export const SUPPORTED_HOMEWORK_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
] as const;
export const RUBRIC_TOTAL_POINTS = 100;

export const GroupIdSchema = uuidSchema;

export const RubricCriterionInputSchema = z.object({
  title: nonEmptyTextSchema.max(200),
  description: z.string().trim().max(4000).nullable(),
  maxPoints: z.number().int().positive().max(RUBRIC_TOTAL_POINTS),
  position: z.number().int().nonnegative(),
}).strict();

export type RubricCriterionInput = z.infer<typeof RubricCriterionInputSchema>;

export function rubricPointsTotal(criteria: readonly RubricCriterionInput[]): number {
  return criteria.reduce((total, criterion) => total + criterion.maxPoints, 0);
}

export const CreateAssignmentSchema = z.object({
  title: nonEmptyTextSchema.max(200),
  description: z.string().trim().max(10000).nullable(),
  deadline: z.iso.datetime(),
  groupId: GroupIdSchema,
  maxAttempts: z.number().int().positive().max(20).default(3),
  criteria: z.array(RubricCriterionInputSchema).min(1).max(50),
  imageFileIds: z.array(uuidSchema).max(10).default([]),
}).strict().superRefine(({ criteria }, context) => {
  const positions = criteria.map(criterion => criterion.position);
  if (new Set(positions).size !== positions.length) {
    context.addIssue({
      code: 'custom',
      path: ['criteria'],
      message: 'Rubric criterion positions must be unique.',
    });
  }
  if (rubricPointsTotal(criteria) !== RUBRIC_TOTAL_POINTS) {
    context.addIssue({
      code: 'custom',
      path: ['criteria'],
      message: `Rubric criteria must total exactly ${RUBRIC_TOTAL_POINTS} points.`,
    });
  }
});

export type CreateAssignment = z.infer<typeof CreateAssignmentSchema>;

export const ImageUploadMetadataSchema = z.object({
  originalName: nonEmptyTextSchema.max(255),
  mimeType: z.enum(SUPPORTED_HOMEWORK_IMAGE_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_IMAGE_SIZE_BYTES),
}).strict();

export type ImageUploadMetadata = z.infer<typeof ImageUploadMetadataSchema>;

export const SubmitAttemptSchema = z.object({
  text: z.string().trim().max(50000).optional(),
  imageFileIds: z.array(uuidSchema).max(10).default([]),
}).strict().refine(
  ({ text, imageFileIds }) => Boolean(text?.trim()) || imageFileIds.length > 0,
  'Provide written work, at least one image, or both.',
);

export type SubmitAttempt = z.infer<typeof SubmitAttemptSchema>;

export const AttemptStatusSchema = z.enum([
  'Uploaded',
  'Queued',
  'Processing',
  'AiReviewed',
  'Failed',
  'Returned',
  'Graded',
]);

export type AttemptStatus = z.infer<typeof AttemptStatusSchema>;

export const StudentAssignmentStatusSchema = z.enum([
  'not_submitted',
  'overdue',
  'submitted',
  'reviewing',
  'reviewed',
  'returned',
]);

export type StudentAssignmentStatus = z.infer<typeof StudentAssignmentStatusSchema>;

export const AiCriterionDraftSchema = z.object({
  criterionId: uuidSchema,
  suggestedPoints: z.number().nonnegative(),
  maxPoints: z.number().positive(),
  feedbackDraft: nonEmptyTextSchema.max(4000),
  evidence: z.array(nonEmptyTextSchema.max(1200)).max(20),
}).strict().refine(
  ({ suggestedPoints, maxPoints }) => suggestedPoints <= maxPoints,
  'Suggested points must not exceed the criterion maximum.',
);

export const AiGradingDraftSchema = z.object({
  status: z.literal('draft'),
  criteria: z.array(AiCriterionDraftSchema).min(1),
  suggestedTotal: z.number().nonnegative(),
  overallFeedbackDraft: nonEmptyTextSchema.max(10000),
  confidence: ConfidenceResultSchema,
  teacherApproved: z.literal(false),
}).strict().refine(
  ({ criteria, suggestedTotal }) =>
    suggestedTotal <= criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0),
  'Suggested total must not exceed the sum of criterion maxima.',
).refine(
  ({ criteria, suggestedTotal }) =>
    Math.abs(suggestedTotal - criteria.reduce((sum, criterion) => sum + criterion.suggestedPoints, 0)) < 0.000001,
  'Suggested total must equal the sum of criterion scores.',
);

export type AiGradingDraft = z.infer<typeof AiGradingDraftSchema>;

export const TeacherCriterionReviewSchema = z.object({
  criterionId: uuidSchema,
  points: z.number().nonnegative(),
  comment: z.string().trim().max(4000),
}).strict();

const teacherReviewBase = {
  expectedVersion: z.number().int().positive(),
  criteria: z.array(TeacherCriterionReviewSchema).min(1),
  feedback: nonEmptyTextSchema.max(10000),
};

export const TeacherReviewActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save_draft'),
    ...teacherReviewBase,
  }).strict(),
  z.object({
    action: z.literal('return_for_revision'),
    ...teacherReviewBase,
  }).strict(),
  z.object({
    action: z.literal('publish_grade'),
    ...teacherReviewBase,
    finalGrade: z.number().nonnegative(),
  }).strict(),
]);

export type TeacherReviewAction = z.infer<typeof TeacherReviewActionSchema>;

export const AssignmentListQuerySchema = z.object({
  groupId: uuidSchema.optional(),
  status: StudentAssignmentStatusSchema.optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
}).strict();

export type AssignmentListQuery = z.infer<typeof AssignmentListQuerySchema>;

export const AssignmentListItemSchema = z.object({
  id: uuidSchema,
  title: nonEmptyTextSchema,
  description: z.string().nullable(),
  deadline: z.iso.datetime(),
  groupId: uuidSchema,
  status: StudentAssignmentStatusSchema,
  attemptsUsed: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
}).strict();

export type AssignmentListItem = z.infer<typeof AssignmentListItemSchema>;
