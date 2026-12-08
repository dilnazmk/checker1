import { useEffect, useState, type JSX } from 'react';
import { api } from './api';
import { AssignmentsResponseSchema, type Assignment } from '../../shared/assignment-contracts';

function responseError(error: unknown): string {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

function assignmentDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

type PublishedAssignmentsProps = {
  onStartAttempt: (assignment: Assignment) => void;
  refreshKey: number;
  busy: boolean;
};

export default function PublishedAssignments({
  onStartAttempt,
  refreshKey,
  busy,
}: PublishedAssignmentsProps): JSX.Element {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadAssignments(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      const result = await api('/assignments');
      const parsed = AssignmentsResponseSchema.safeParse(result);
      if (!parsed.success) throw new Error('The server returned invalid assignment data.');
      setAssignments(parsed.data.assignments);
    } catch (loadError: unknown) {
      setError(responseError(loadError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAssignments();
  }, [refreshKey]);

  return (
    <section className="published-assignments" aria-labelledby="published-assignments-title">
      <div className="card-topline">
        <div>
          <span className="section-label">From your teacher</span>
          <h2 id="published-assignments-title">Published assignments</h2>
        </div>
        {!loading && !error && <span className="count-label">{assignments.length} available</span>}
      </div>
      {loading ? (
        <p className="empty-note" role="status">Loading published assignments…</p>
      ) : error ? (
        <div className="teacher-inline-error" role="alert">
          <span>{error}</span>
          <button className="text-button" type="button" onClick={() => void loadAssignments()}>Retry</button>
        </div>
      ) : assignments.length === 0 ? (
        <p className="assignment-empty-state">There are no published assignments for your group yet.</p>
      ) : (
        <div className="published-assignment-list">
          {assignments.map(assignment => (
            <article className="published-assignment-card" key={String(assignment.id)}>
              <div className="assignment-card-heading">
                <h3>{assignment.title}</h3>
                <span className="assignment-status status-published">Published</span>
              </div>
              <p className="assignment-description">{assignment.description}</p>
              <dl className="assignment-metadata">
                <div><dt>Deadline</dt><dd>{assignmentDate(assignment.deadline)}</dd></div>
                <div><dt>Maximum attempts</dt><dd>{assignment.maxAttempts}</dd></div>
                <div>
                  <dt>Attempts used</dt>
                  <dd>{assignment.attemptsUsed ?? 0} of {assignment.maxAttempts}</dd>
                </div>
              </dl>
              <section className="published-rubric" aria-label={`Rubric for ${assignment.title}`}>
                <h4>Grading criteria · 100 points</h4>
                <ol className="assignment-rubric-summary">
                  {assignment.criteria.map(criterion => (
                    <li key={String(criterion.id)}>
                      <div>
                        <strong>{criterion.title}</strong>
                        {criterion.description && <p>{criterion.description}</p>}
                      </div>
                      <strong>{criterion.maxPoints} points</strong>
                    </li>
                  ))}
                </ol>
              </section>
              <button
                className="outline-button"
                type="button"
                disabled={busy || (assignment.attemptsRemaining ?? assignment.maxAttempts) === 0 || Date.parse(assignment.deadline) <= Date.now()}
                onClick={() => onStartAttempt(assignment)}
              >
                {Date.parse(assignment.deadline) <= Date.now()
                  ? 'Deadline passed'
                  : (assignment.attemptsRemaining ?? assignment.maxAttempts) === 0
                    ? 'Attempt limit reached'
                    : 'Start attempt'}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
