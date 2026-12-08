import { z } from 'zod';

const idSchema = z.union([z.string(), z.number()]);

export const ReviewCheckSchema = z.object({
  id: idSchema,
  student_id: idSchema,
  title: z.string(),
  attempt_number: z.number().int().positive(),
  file_name: z.string(),
  score: z.number().int().min(0).max(100),
  feedback: z.string(),
  teacher_grade: z.number().int().min(0).max(100).nullable(),
  status: z.string(),
  created_at: z.string(),
  name: z.string(),
  email: z.string(),
  image_data: z.string().optional(),
  extracted_text: z.string().optional(),
  evidence: z.array(z.string()).optional(),
  rubric: z.array(z.object({
    title: z.string(),
    description: z.string().nullable().optional(),
    points: z.number().nullable().optional(),
    max_points: z.number().positive().nullable().optional(),
    feedback: z.string().optional(),
    evidence: z.array(z.string()).optional(),
  })).optional(),
  events: z.array(z.object({
    label: z.string(),
    occurred_at: z.string().nullable(),
  })).optional(),
}).passthrough();

export const ReviewChecksResponseSchema = z.object({
  checks: z.array(ReviewCheckSchema),
});

export const ReviewGroupSchema = z.object({
  id: idSchema,
  name: z.string(),
  student_count: z.coerce.number().int().nonnegative(),
});

export const ReviewGroupsResponseSchema = z.object({
  groups: z.array(ReviewGroupSchema),
});

export const ReviewStudentSchema = z.object({
  id: idSchema,
  name: z.string(),
  email: z.string(),
  group_id: idSchema.nullable().optional(),
  group_name: z.string().nullable().optional(),
});

export const ReviewStudentsResponseSchema = z.object({
  students: z.array(ReviewStudentSchema),
});

export const ReviewGroupStudentsResponseSchema = z.object({
  students: z.array(ReviewStudentSchema),
});

export type ReviewCheck = z.infer<typeof ReviewCheckSchema>;
export type ReviewGroup = z.infer<typeof ReviewGroupSchema>;
export type ReviewStudent = z.infer<typeof ReviewStudentSchema>;
