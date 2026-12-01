import type {
  AcademicAssessment,
  AuthorshipAnalysis,
  OcrResult,
  RubricCriterion,
} from '../../../shared/analysis-contracts.ts';

export interface AiProvider {
  extractText(image: Uint8Array): Promise<OcrResult>;
  evaluate(text: string, rubric: readonly RubricCriterion[]): Promise<AcademicAssessment>;
  aiLikelihood(text: string): Promise<AuthorshipAnalysis>;
}
