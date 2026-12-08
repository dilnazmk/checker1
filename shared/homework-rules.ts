import type {
  AttemptStatus,
  StudentAssignmentStatus,
} from './homework-contracts.ts';

export type AssignmentSubmissionRules = {
  currentGroupId: string | null;
  assignmentGroupId: string;
  assignmentPublished: boolean;
  deadline: string;
  now: Date;
  attemptsUsed: number;
  maxAttempts: number;
};

export type StudentAssignmentProgress = {
  deadline: string;
  now: Date;
  attemptsUsed: number;
  latestAttemptStatus: AttemptStatus | null;
  gradePublished: boolean;
};

export function teacherOwnsGroup(teacherId: string, groupTeacherId: string): boolean {
  return teacherId === groupTeacherId;
}

export function studentCanSeeAssignment(
  currentGroupId: string | null,
  assignmentGroupId: string,
): boolean {
  return currentGroupId !== null && currentGroupId === assignmentGroupId;
}

export function canSubmitAttempt(rules: AssignmentSubmissionRules): boolean {
  const deadline = Date.parse(rules.deadline);
  return rules.assignmentPublished
    && studentCanSeeAssignment(rules.currentGroupId, rules.assignmentGroupId)
    && Number.isFinite(deadline)
    && rules.now.getTime() <= deadline
    && rules.attemptsUsed < rules.maxAttempts;
}

export function studentAssignmentStatus(
  progress: StudentAssignmentProgress,
): StudentAssignmentStatus {
  if (progress.attemptsUsed === 0) {
    return Date.parse(progress.deadline) < progress.now.getTime()
      ? 'overdue'
      : 'not_submitted';
  }

  if (progress.latestAttemptStatus === 'Returned') return 'returned';
  if (progress.gradePublished && progress.latestAttemptStatus === 'Graded') return 'reviewed';
  if (
    progress.latestAttemptStatus === 'Queued'
    || progress.latestAttemptStatus === 'Processing'
    || progress.latestAttemptStatus === 'AiReviewed'
  ) {
    return 'reviewing';
  }
  return 'submitted';
}
