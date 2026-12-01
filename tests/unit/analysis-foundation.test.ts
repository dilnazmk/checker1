import { describe, expect, it } from 'vitest';
import {
  AcademicAssessmentSchema,
  AnalysisConfigurationSchema,
  AuthorshipAnalysisSchema,
  likelihoodForScore,
  ReviewAnalysisSchema,
  StudentFeedbackSchema,
  TeacherVerificationEventSchema,
  AI_AUTHORSHIP_DISCLAIMER,
  unavailableLikelihood,
} from '../../shared/analysis-contracts.ts';
import { confidenceForScore, unavailableConfidence } from '../../shared/confidence.ts';
import { createMockAiProvider } from '../../worker/src/providers/mock-provider.ts';

const timestamp = '2026-12-01T00:00:00.000Z';

describe('confidence result contract', () => {
  it.each([
    [0, 'low'],
    [39, 'low'],
    [40, 'medium'],
    [69, 'medium'],
    [70, 'high'],
    [100, 'high'],
  ] as const)('maps score %i to %s', (score, expectedLevel) => {
    expect(confidenceForScore(score, 'A test explanation.')).toEqual({
      score,
      level: expectedLevel,
      explanation: 'A test explanation.',
    });
  });

  it('represents insufficient evidence without a misleading zero score', () => {
    expect(unavailableConfidence('insufficient_evidence', 'The text is too short.')).toEqual({
      score: null,
      level: 'insufficient_evidence',
      explanation: 'The text is too short.',
    });
    expect(unavailableLikelihood('insufficient_evidence', 'The text is too short.').score).toBeNull();
    expect(likelihoodForScore(70, 'Enough evidence is available.').level).toBe('high');
  });

  it('rejects gaps and overlaps in configured result bands', () => {
    expect(() => confidenceForScore(50, 'Explanation.', {
      low: { min: 0, max: 39 },
      medium: { min: 41, max: 69 },
      high: { min: 70, max: 100 },
    })).toThrow(/cover 0-100/);
  });
});

describe('analysis contracts', () => {
  it('requires confidence, baseline threshold, and OCR threshold configuration', () => {
    expect(AnalysisConfigurationSchema.parse({
      version: 'v1',
      confidenceBands: {
        low: { min: 0, max: 39 },
        medium: { min: 40, max: 69 },
        high: { min: 70, max: 100 },
      },
      minimumBaselineSamples: 3,
      ocrConfidenceThreshold: 60,
    }).minimumBaselineSamples).toBe(3);

    expect(AnalysisConfigurationSchema.safeParse({
      version: 'v1',
      confidenceBands: {
        low: { min: 0, max: 39 },
        medium: { min: 40, max: 69 },
        high: { min: 70, max: 100 },
      },
      minimumBaselineSamples: 0,
      ocrConfidenceThreshold: 60,
    }).success).toBe(false);
  });

  it('rejects a likelihood score when the result says evidence is insufficient', () => {
    const invalid = {
      aiContentLikelihood: { level: 'insufficient_evidence', score: 0, explanation: 'Too little text.' },
      confidence: unavailableConfidence('insufficient_evidence', 'Too little text.'),
      signals: [],
      highlightedFragments: [],
      baseline: {
        baselineAvailable: false,
        baselineSampleCount: 0,
        styleDifferenceScore: unavailableConfidence('insufficient_evidence', 'No baseline.'),
        changedFeatures: [],
        baselineLimitations: [],
      },
      limitations: ['Too little text.'],
      disclaimer: AI_AUTHORSHIP_DISCLAIMER,
      verificationQuestions: [],
      metadata: {
        provider: 'mock',
        model: 'fixture',
        promptVersion: 'mock-v1',
        configVersion: 'v1',
        analysisTimestamp: timestamp,
      },
    };

    expect(AuthorshipAnalysisSchema.safeParse(invalid).success).toBe(false);
  });

  it('requires two or three verification questions for medium/high likelihood', () => {
    const provider = createMockAiProvider({ now: () => new Date(timestamp) });

    expect(AuthorshipAnalysisSchema.safeParse({
      aiContentLikelihood: {
        level: 'medium',
        score: 61,
        explanation: 'Synthetic result.',
      },
      confidence: confidenceForScore(80, 'Synthetic confidence.'),
      signals: [],
      highlightedFragments: [],
      baseline: {
        baselineAvailable: false,
        baselineSampleCount: 0,
        styleDifferenceScore: unavailableConfidence('insufficient_evidence', 'No baseline.'),
        changedFeatures: [],
        baselineLimitations: ['No verified samples.'],
      },
      limitations: ['Synthetic result.'],
      disclaimer: AI_AUTHORSHIP_DISCLAIMER,
      verificationQuestions: [],
      metadata: {
        provider: 'mock',
        model: 'fixture',
        promptVersion: 'mock-v1',
        configVersion: 'v1',
        analysisTimestamp: timestamp,
      },
    }).success).toBe(false);

    return provider.aiLikelihood('A sufficiently long synthetic answer.').then(result => {
      expect(result.verificationQuestions).toHaveLength(2);
    });
  });
});

describe('mock AI provider separation', () => {
  it('returns synthetic OCR, authorship, and rubric results without coupling scores', async () => {
    const provider = createMockAiProvider({ now: () => new Date(timestamp) });
    const ocr = await provider.extractText(new Uint8Array([1]));
    const authorship = await provider.aiLikelihood(ocr.text);
    const assessment = await provider.evaluate(ocr.text, [{
      id: 'criterion-1',
      title: 'Reasoning',
      description: 'Explain the steps.',
      maxPoints: 10,
    }]);

    expect(ocr.ocrConfidence.score).toBe(88);
    expect(authorship.aiContentLikelihood.score).toBe(61);
    expect(assessment.criteria[0]?.suggestedPoints).toBe(8);
    expect(assessment.gradingConfidence.score).toBe(82);
    expect(assessment.metadata.provider).toBe('mock');
  });

  it('rejects assessment totals beyond the rubric maximum', () => {
    expect(AcademicAssessmentSchema.safeParse({
      criteria: [{
        criterionId: 'criterion-1',
        title: 'Reasoning',
        suggestedPoints: 10,
        maxPoints: 10,
        evidence: ['Synthetic evidence.'],
        strengths: [],
        improvements: [],
      }],
      suggestedTotal: 11,
      gradingConfidence: confidenceForScore(80, 'Synthetic confidence.'),
      studentFeedbackDraft: 'Synthetic feedback.',
      metadata: {
        provider: 'mock',
        model: 'fixture',
        promptVersion: 'mock-v1',
        configVersion: 'v1',
        analysisTimestamp: timestamp,
      },
    }).success).toBe(false);
  });

  it('rejects authorship data from academic scores and student feedback contracts', () => {
    const metadata = {
      provider: 'mock',
      model: 'fixture',
      promptVersion: 'mock-v1',
      configVersion: 'v1',
      analysisTimestamp: timestamp,
    };
    const assessment = {
      criteria: [],
      suggestedTotal: 0,
      gradingConfidence: confidenceForScore(80, 'Synthetic confidence.'),
      studentFeedbackDraft: 'Synthetic feedback.',
      metadata,
    };

    expect(AcademicAssessmentSchema.safeParse({
      ...assessment,
      aiContentLikelihood: 99,
    }).success).toBe(false);
    expect(StudentFeedbackSchema.safeParse({
      feedback: 'Teacher-approved feedback.',
      finalGrade: 80,
      privateTeacherNote: 'Private detector result.',
    }).success).toBe(false);
  });

  it('validates teacher verification events with versioned detector evidence', async () => {
    const provider = createMockAiProvider({ now: () => new Date(timestamp) });
    const authorship = await provider.aiLikelihood('A synthetic answer for verification.');

    expect(TeacherVerificationEventSchema.parse({
      teacherId: '4fd6a190-68c4-4bdb-b437-cf6a339b0ed1',
      decision: 'ai_use_not_confirmed',
      occurredAt: timestamp,
      note: null,
      studentExplanation: null,
      attemptVersion: 2,
      analysisVersion: 1,
      originalDetectorResult: authorship,
    }).analysisVersion).toBe(1);
  });

  it('rejects empty mock inputs instead of returning success-shaped fallbacks', async () => {
    const provider = createMockAiProvider({ now: () => new Date(timestamp) });

    await expect(provider.extractText(new Uint8Array())).rejects.toThrow('non-empty image bytes');
    await expect(provider.evaluate('  ', [])).rejects.toThrow('requires extracted text');
    await expect(provider.aiLikelihood('  ')).rejects.toThrow('requires extracted text');
  });

  it('keeps private teacher notes separate from student feedback in review output', async () => {
    const provider = createMockAiProvider({ now: () => new Date(timestamp) });
    const ocr = await provider.extractText(new Uint8Array([1]));
    const authorship = await provider.aiLikelihood(ocr.text);
    const academicAssessment = await provider.evaluate(ocr.text, [{
      id: 'criterion-1',
      title: 'Reasoning',
      description: null,
      maxPoints: 10,
    }]);
    const review = ReviewAnalysisSchema.parse({
      ocr,
      authorship,
      academicAssessment,
      privateTeacherNote: {
        summary: 'Synthetic private note.',
        limitations: ['Fixture only.'],
        verificationQuestions: authorship.verificationQuestions,
      },
    });

    expect(review.privateTeacherNote.summary).toContain('private');
    expect(review.academicAssessment.studentFeedbackDraft).not.toContain('likelihood');
    expect(JSON.stringify(review.academicAssessment)).not.toContain('highlightedFragments');
  });
});
