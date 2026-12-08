import { z } from 'zod';
import {
  RUBRIC_TOTAL_POINTS,
  RubricCriterionInputSchema,
  rubricPointsTotal,
} from './homework-contracts.ts';

const idSchema = z.union([z.string(), z.number()]);
const assignmentCriteriaInputSchema = z.array(RubricCriterionInputSchema).max(50).superRefine((criteria, context) => {
  const positions = criteria.map(criterion => criterion.position);
  if (new Set(positions).size !== positions.length) {
    context.addIssue({
      code: 'custom',
      path: ['criteria'],
      message: 'Rubric criterion positions must be unique.',
    });
  }
});

function requireCompleteRubric(
  criteria: readonly z.infer<typeof RubricCriterionInputSchema>[],
  context: z.RefinementCtx,
): void {
  if (criteria.length === 0) {
    context.addIssue({
      code: 'custom',
      path: ['criteria'],
      message: 'Add at least one rubric criterion before publishing.',
    });
    return;
  }
  if (rubricPointsTotal(criteria) !== RUBRIC_TOTAL_POINTS) {
    context.addIssue({
      code: 'custom',
      path: ['criteria'],
      message: `Rubric criteria must total exactly ${RUBRIC_TOTAL_POINTS} points.`,
    });
  }
}

export const AssignmentGroupSchema = z.object({
  id: idSchema,
  name: z.string(),
});

export const AssignmentCriterionSchema = RubricCriterionInputSchema.extend({
  id: idSchema,
});

export const AssignmentSchema = z.object({
  id: idSchema,
  title: z.string(),
  description: z.string(),
  deadline: z.iso.datetime(),
  maxAttempts: z.number().int().positive(),
  attemptsUsed: z.number().int().nonnegative().optional(),
  attemptsRemaining: z.number().int().nonnegative().optional(),
  status: z.enum(['Draft', 'Published', 'Closed', 'Archived']),
  groups: z.array(AssignmentGroupSchema).length(1),
  criteria: z.array(AssignmentCriterionSchema).max(50),
});

export const AssignmentsResponseSchema = z.object({
  assignments: z.array(AssignmentSchema),
});

export const AssignmentResponseSchema = z.object({
  assignment: AssignmentSchema,
});

const assignmentFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(10000),
  deadline: z.iso.datetime(),
  maxAttempts: z.number().int().positive().max(2147483647).default(3),
  groupId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
};

export const AssignmentCreateInputSchema = z.object({
  ...assignmentFields,
  criteria: assignmentCriteriaInputSchema.default([]),
  publish: z.boolean().default(false),
}).strict().superRefine(({ criteria, publish }, context) => {
  if (publish) requireCompleteRubric(criteria, context);
});

export const AssignmentActionInputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('update'), ...assignmentFields, criteria: assignmentCriteriaInputSchema }).strict(),
  z.object({ action: z.literal('publish'), ...assignmentFields, criteria: assignmentCriteriaInputSchema }).strict()
    .superRefine(({ criteria }, context) => requireCompleteRubric(criteria, context)),
  z.object({ action: z.literal('archive') }).strict(),
  z.object({ action: z.literal('reopen'), deadline: z.iso.datetime() }).strict(),
]);

export type Assignment = z.infer<typeof AssignmentSchema>;
export type AssignmentCriterion = z.infer<typeof AssignmentCriterionSchema>;
export type AssignmentActionInput = z.infer<typeof AssignmentActionInputSchema>;
export type AssignmentCreateInput = z.infer<typeof AssignmentCreateInputSchema>;
