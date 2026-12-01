import { z } from 'zod';
import {
  ConfidenceBandsSchema,
  ConfidenceResultSchema,
  confidenceForScore,
  unavailableConfidence,
  type ConfidenceBands,
} from './confidence.ts';

const scoreSchema = z.number().int().min(0).max(100);
const nonEmptyTextSchema = z.string().trim().min(1);

export const AI_AUTHORSHIP_DISCLAIMER =
  'This analysis identifies linguistic signals associated with AI-assisted writing. It is not proof of misconduct and must be reviewed by the teacher.';

export const AnalysisConfigurationSchema = z.object({
  version: nonEmptyTextSchema,
  confidenceBands: ConfidenceBandsSchema,
  minimumBaselineSamples: z.number().int().positive(),
  ocrConfidenceThreshold: scoreSchema,
}).strict();

export type AnalysisConfiguration = z.infer<typeof AnalysisConfigurationSchema>;

export const AnalysisMetadataSchema = z.object({
  provider: nonEmptyTextSchema,
  model: nonEmptyTextSchema,
  promptVersion: nonEmptyTextSchema,
  configVersion: nonEmptyTextSchema,
  analysisTimestamp: z.string().datetime(),
}).strict();

export type AnalysisMetadata = z.infer<typeof AnalysisMetadataSchema>;

export const LikelihoodResultSchema = z.discriminatedUnion('level', [
  z.object({
    level: z.enum(['low', 'medium', 'high']),
    score: scoreSchema,
    explanation: nonEmptyTextSchema,
  }).strict(),
  z.object({
    level: z.enum(['insufficient_evidence', 'analysis_failed']),
    score: z.null(),
    explanation: nonEmptyTextSchema,
  }).strict(),
]);

export type LikelihoodResult = z.infer<typeof LikelihoodResultSchema>;

export function likelihoodForScore(
  score: number,
  explanation: string,
  bands?: ConfidenceBands,
): LikelihoodResult {
  return LikelihoodResultSchema.parse(
    bands === undefined
      ? confidenceForScore(score, explanation)
      : confidenceForScore(score, explanation, bands),
  );
}

export function unavailableLikelihood(
  level: 'insufficient_evidence' | 'analysis_failed',
  explanation: string,
): LikelihoodResult {
  return LikelihoodResultSchema.parse(unavailableConfidence(level, explanation));
}

export const OcrResultSchema = z.object({
  text: z.string(),
  ocrConfidence: ConfidenceResultSchema,
  qualityWarnings: z.array(nonEmptyTextSchema),
  metadata: AnalysisMetadataSchema,
}).strict();

export type OcrResult = z.infer<typeof OcrResultSchema>;

export const AuthorshipSignalCategorySchema = z.enum([
  'uniform_sentence_structure',
  'formulaic_transitions',
  'generic_explanation',
  'polished_language',
  'style_shift',
  'vocabulary_change',
  'comprehensive_coverage',
  'common_ai_phrase',
  'abrupt_style_change',
]);

export type AuthorshipSignalCategory = z.infer<typeof AuthorshipSignalCategorySchema>;

export const AuthorshipSignalSchema = z.object({
  category: AuthorshipSignalCategorySchema,
  strength: scoreSchema,
  explanation: nonEmptyTextSchema,
}).strict();

export const HighlightedFragmentSchema = z.object({
  text: nonEmptyTextSchema,
  start: z.number().int().nonnegative().optional(),
  end: z.number().int().nonnegative().optional(),
  category: AuthorshipSignalCategorySchema,
  explanation: nonEmptyTextSchema,
  strength: scoreSchema,
}).strict().refine(
  ({ start, end }) =>
    (start === undefined && end === undefined) ||
    (start !== undefined && end !== undefined && start <= end),
  'Fragment positions must be supplied together and start must not exceed end.',
);

export type HighlightedFragment = z.infer<typeof HighlightedFragmentSchema>;

export const BaselineComparisonSchema = z.object({
  baselineAvailable: z.boolean(),
  baselineSampleCount: z.number().int().nonnegative(),
  styleDifferenceScore: LikelihoodResultSchema,
  changedFeatures: z.array(nonEmptyTextSchema),
  baselineLimitations: z.array(nonEmptyTextSchema),
}).strict();

export type BaselineComparison = z.infer<typeof BaselineComparisonSchema>;

export const AuthorshipAnalysisSchema = z.object({
  aiContentLikelihood: LikelihoodResultSchema,
  confidence: ConfidenceResultSchema,
  signals: z.array(AuthorshipSignalSchema),
  highlightedFragments: z.array(HighlightedFragmentSchema),
  baseline: BaselineComparisonSchema,
  limitations: z.array(nonEmptyTextSchema),
  disclaimer: z.literal(AI_AUTHORSHIP_DISCLAIMER),
  verificationQuestions: z.array(nonEmptyTextSchema).max(3),
  metadata: AnalysisMetadataSchema,
}).strict().superRefine(({ aiContentLikelihood, verificationQuestions }, context) => {
  if (
    (aiContentLikelihood.level === 'medium' || aiContentLikelihood.level === 'high') &&
    (verificationQuestions.length < 2 || verificationQuestions.length > 3)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['verificationQuestions'],
      message: 'Medium or high likelihood results require two or three verification questions.',
    });
  }
});

export type AuthorshipAnalysis = z.infer<typeof AuthorshipAnalysisSchema>;

export const RubricCriterionSchema = z.object({
  id: nonEmptyTextSchema,
  title: nonEmptyTextSchema,
  description: z.string().nullable(),
  maxPoints: z.number().int().positive(),
}).strict();

export type RubricCriterion = z.infer<typeof RubricCriterionSchema>;

export const CriterionAssessmentSchema = z.object({
  criterionId: nonEmptyTextSchema,
  title: nonEmptyTextSchema,
  suggestedPoints: z.number().nonnegative(),
  maxPoints: z.number().positive(),
  evidence: z.array(nonEmptyTextSchema),
  strengths: z.array(nonEmptyTextSchema),
  improvements: z.array(nonEmptyTextSchema),
}).strict().refine(
  ({ suggestedPoints, maxPoints }) => suggestedPoints <= maxPoints,
  'Suggested points must not exceed the criterion maximum.',
);

export type CriterionAssessment = z.infer<typeof CriterionAssessmentSchema>;

export const AcademicAssessmentSchema = z.object({
  criteria: z.array(CriterionAssessmentSchema),
  suggestedTotal: z.number().nonnegative(),
  gradingConfidence: ConfidenceResultSchema,
  studentFeedbackDraft: nonEmptyTextSchema,
  metadata: AnalysisMetadataSchema,
}).strict().refine(
  ({ criteria, suggestedTotal }) =>
    suggestedTotal <= criteria.reduce((total, criterion) => total + criterion.maxPoints, 0),
  'Suggested total must not exceed the sum of criterion maxima.',
);

export type AcademicAssessment = z.infer<typeof AcademicAssessmentSchema>;

export const PrivateTeacherNoteSchema = z.object({
  summary: nonEmptyTextSchema,
  limitations: z.array(nonEmptyTextSchema),
  verificationQuestions: z.array(nonEmptyTextSchema).max(3),
}).strict();

export const ReviewAnalysisSchema = z.object({
  ocr: OcrResultSchema,
  authorship: AuthorshipAnalysisSchema,
  academicAssessment: AcademicAssessmentSchema,
  privateTeacherNote: PrivateTeacherNoteSchema,
}).strict();

export type ReviewAnalysis = z.infer<typeof ReviewAnalysisSchema>;

export const TeacherVerificationDecisionSchema = z.enum([
  'not_reviewed',
  'ai_use_confirmed',
  'ai_use_not_confirmed',
  'ai_use_permitted',
  'insufficient_evidence',
  'oral_verification_required',
]);

export type TeacherVerificationDecision = z.infer<typeof TeacherVerificationDecisionSchema>;

export const TeacherVerificationEventSchema = z.object({
  teacherId: z.string().uuid(),
  decision: TeacherVerificationDecisionSchema,
  occurredAt: z.string().datetime(),
  note: z.string().nullable(),
  studentExplanation: z.string().nullable(),
  attemptVersion: z.number().int().positive(),
  analysisVersion: z.number().int().positive(),
  originalDetectorResult: AuthorshipAnalysisSchema,
}).strict();

export const StudentFeedbackSchema = z.object({
  feedback: nonEmptyTextSchema,
  finalGrade: z.number().min(0).max(100).nullable(),
}).strict();

export type StudentFeedback = z.infer<typeof StudentFeedbackSchema>;
