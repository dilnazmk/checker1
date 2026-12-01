import { z } from 'zod';

const confidenceBandSchema = z.object({
  min: z.number().int().min(0).max(100),
  max: z.number().int().min(0).max(100),
}).strict().refine(({ min, max }) => min <= max, 'A confidence band minimum must not exceed its maximum.');

export const ConfidenceBandsSchema = z.object({
  low: confidenceBandSchema,
  medium: confidenceBandSchema,
  high: confidenceBandSchema,
}).strict().refine(
  ({ low, medium, high }) =>
    low.min === 0 &&
    low.max + 1 === medium.min &&
    medium.max + 1 === high.min &&
    high.max === 100,
  'Confidence bands must cover 0-100 without gaps or overlaps.',
);

export type ConfidenceBands = z.infer<typeof ConfidenceBandsSchema>;

export const DEFAULT_CONFIDENCE_BANDS: ConfidenceBands = ConfidenceBandsSchema.parse({
  low: { min: 0, max: 39 },
  medium: { min: 40, max: 69 },
  high: { min: 70, max: 100 },
});

export const ConfidenceResultSchema = z.discriminatedUnion('level', [
  z.object({
    level: z.enum(['low', 'medium', 'high']),
    score: z.number().int().min(0).max(100),
    explanation: z.string().trim().min(1),
  }).strict(),
  z.object({
    level: z.enum(['insufficient_evidence', 'analysis_failed']),
    score: z.null(),
    explanation: z.string().trim().min(1),
  }).strict(),
]);

export type ConfidenceResult = z.infer<typeof ConfidenceResultSchema>;

export function confidenceForScore(
  score: number,
  explanation: string,
  bands: ConfidenceBands = DEFAULT_CONFIDENCE_BANDS,
): ConfidenceResult {
  const validScore = z.number().int().min(0).max(100).parse(score);
  const validExplanation = z.string().trim().min(1).parse(explanation);
  const validBands = ConfidenceBandsSchema.parse(bands);

  for (const level of ['low', 'medium', 'high'] as const) {
    const band = validBands[level];
    if (validScore >= band.min && validScore <= band.max) {
      return ConfidenceResultSchema.parse({ level, score: validScore, explanation: validExplanation });
    }
  }

  throw new Error('Validated confidence bands did not include the score.');
}

export function unavailableConfidence(
  level: 'insufficient_evidence' | 'analysis_failed',
  explanation: string,
): ConfidenceResult {
  return ConfidenceResultSchema.parse({ level, score: null, explanation });
}
