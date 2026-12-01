import {
  AcademicAssessmentSchema,
  AnalysisMetadataSchema,
  AI_AUTHORSHIP_DISCLAIMER,
  AuthorshipAnalysisSchema,
  OcrResultSchema,
  RubricCriterionSchema,
} from '../../../shared/analysis-contracts.ts';
import { confidenceForScore } from '../../../shared/confidence.ts';
import type { AiProvider } from './ai-provider.ts';

export type MockProviderOptions = {
  now?: () => Date;
};

export function createMockAiProvider(options: MockProviderOptions = {}): AiProvider {
  const now = options.now ?? (() => new Date());
  const metadata = () => AnalysisMetadataSchema.parse({
    provider: 'mock',
    model: 'synthetic-fixture',
    promptVersion: 'mock-v1',
    configVersion: 'mock-v1',
    analysisTimestamp: now().toISOString(),
  });

  return {
    async extractText(image) {
      if (image.byteLength === 0) throw new RangeError('Mock OCR requires non-empty image bytes.');
      return OcrResultSchema.parse({
        text: 'Synthetic extracted assignment text for isolated provider tests.',
        ocrConfidence: confidenceForScore(88, 'Synthetic mock OCR confidence.'),
        qualityWarnings: [],
        metadata: metadata(),
      });
    },
    async evaluate(text, rubric) {
      const validText = text.trim();
      if (!validText) throw new TypeError('Mock rubric assessment requires extracted text.');
      const criteria = rubric.map(criterion => RubricCriterionSchema.parse(criterion));
      const assessments = criteria.map(criterion => ({
        criterionId: criterion.id,
        title: criterion.title,
        suggestedPoints: Math.round(criterion.maxPoints * 0.8),
        maxPoints: criterion.maxPoints,
        evidence: [validText.slice(0, 120)],
        strengths: ['Synthetic provider fixture only.'],
        improvements: ['Replace this mock assessment with provider output.'],
      }));
      return AcademicAssessmentSchema.parse({
        criteria: assessments,
        suggestedTotal: assessments.reduce((total, criterion) => total + criterion.suggestedPoints, 0),
        gradingConfidence: confidenceForScore(82, 'Synthetic mock grading confidence.'),
        studentFeedbackDraft: 'Synthetic feedback fixture; not a real assessment.',
        metadata: metadata(),
      });
    },
    async aiLikelihood(text) {
      if (!text.trim()) throw new TypeError('Mock authorship analysis requires extracted text.');
      const category = 'generic_explanation';
      return AuthorshipAnalysisSchema.parse({
        aiContentLikelihood: {
          level: 'medium',
          score: 61,
          explanation: 'Synthetic mock result for contract and UI testing only.',
        },
        confidence: confidenceForScore(80, 'Synthetic mock confidence.'),
        signals: [{
          category,
          strength: 61,
          explanation: 'Synthetic signal fixture; it is not evidence about a student.',
        }],
        highlightedFragments: [{
          text: text.trim().slice(0, 80),
          start: 0,
          end: Math.min(text.trim().length, 80),
          category,
          strength: 61,
          explanation: 'Synthetic highlighted fragment for tests only.',
        }],
        baseline: {
          baselineAvailable: false,
          baselineSampleCount: 0,
          styleDifferenceScore: {
            level: 'insufficient_evidence',
            score: null,
            explanation: 'No verified baseline samples are provided to the mock provider.',
          },
          changedFeatures: [],
          baselineLimitations: ['Mock provider does not perform style comparison.'],
        },
        limitations: ['This is a synthetic fixture and not evidence about a student.'],
        disclaimer: AI_AUTHORSHIP_DISCLAIMER,
        verificationQuestions: [
          'Explain one idea from your response in your own words.',
          'What example supports your conclusion?',
        ],
        metadata: metadata(),
      });
    },
  };
}
