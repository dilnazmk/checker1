import { z } from 'zod';
import { fail } from './errors.js';

const assignmentFields = {
  title: z.string().trim().min(1, 'Assignment title is required.').max(200),
  description: z.string().trim().min(1, 'Assignment description is required.').max(10000),
  deadline: z.iso.datetime(),
  maxAttempts: z.number().int().positive().max(2147483647).default(3),
  groupId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
};

const criterionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).nullable(),
  maxPoints: z.number().int().positive().max(100),
  position: z.number().int().nonnegative(),
}).strict();

const criteriaSchema = z.array(criterionSchema).max(50).superRefine((criteria, context) => {
  const positions = criteria.map(criterion => criterion.position);
  if (new Set(positions).size !== positions.length) {
    context.addIssue({ code: 'custom', path: ['criteria'], message: 'Rubric criterion positions must be unique.' });
  }
});

function requireCompleteRubric(criteria, context) {
  if (!criteria.length) {
    context.addIssue({ code: 'custom', path: ['criteria'], message: 'Add at least one rubric criterion before publishing.' });
    return;
  }
  if (criteria.reduce((total, criterion) => total + criterion.maxPoints, 0) !== 100) {
    context.addIssue({ code: 'custom', path: ['criteria'], message: 'Rubric criteria must total exactly 100 points.' });
  }
}

const assignmentCreateSchema = z.object({
  ...assignmentFields,
  criteria: criteriaSchema.default([]),
  publish: z.boolean().default(false),
}).strict().superRefine(({ criteria, publish }, context) => {
  if (publish) requireCompleteRubric(criteria, context);
});

const assignmentActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('update'), ...assignmentFields, criteria: criteriaSchema }).strict(),
  z.object({ action: z.literal('publish'), ...assignmentFields, criteria: criteriaSchema }).strict()
    .superRefine(({ criteria }, context) => requireCompleteRubric(criteria, context)),
  z.object({ action: z.literal('archive') }).strict(),
  z.object({ action: z.literal('reopen'), deadline: z.iso.datetime() }).strict(),
]);

function parseOrFail(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) fail(400, result.error.issues.map(issue => issue.message).join(' '));
  return result.data;
}

export function parseAssignmentCreate(value) {
  return parseOrFail(assignmentCreateSchema, value);
}

export function parseAssignmentAction(value) {
  return parseOrFail(assignmentActionSchema, value);
}
