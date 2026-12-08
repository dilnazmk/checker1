import { useEffect, useState, type FormEvent, type JSX } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ReviewChecksResponseSchema,
  ReviewGroupsResponseSchema,
  ReviewStudentsResponseSchema,
  type ReviewCheck,
  type ReviewGroup,
  type ReviewStudent,
} from '../../shared/review-queue-contracts.ts';
import { api } from './api';

type StudentPageData = {
  student: ReviewStudent | undefined;
  groups: ReviewGroup[];
  checks: ReviewCheck[];
};

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export default function TeacherStudent(): JSX.Element {
  const { id } = useParams();
  const [data, setData] = useState<StudentPageData | null>(null);
  const [group, setGroup] = useState('');
  const [grades, setGrades] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function reload(): Promise<void> {
    if (!id) {
      setError('Student was not found.');
      return;
    }
    setError('');
    try {
      const [rosterResult, groupsResult, checksResult] = await Promise.all([
        api('/students'),
        api('/groups'),
        api(`/checks?student_id=${encodeURIComponent(id)}`),
      ]);
      const roster = ReviewStudentsResponseSchema.parse(rosterResult).students;
      const nextData = {
        student: roster.find(student => String(student.id) === id),
        groups: ReviewGroupsResponseSchema.parse(groupsResult).groups,
        checks: ReviewChecksResponseSchema.parse(checksResult).checks,
      };
      setData(nextData);
      setGroup(nextData.student?.group_id == null ? '' : String(nextData.student.group_id));
    } catch (requestError) {
      setError(messageFromError(requestError));
    }
  }

  useEffect(() => {
    void reload();
  }, [id]);

  async function assign(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!id || !data?.student) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api(
        group ? `/groups/${encodeURIComponent(group)}/students` : `/students/${encodeURIComponent(id)}/ungroup`,
        group ? { student_id: data.student.id } : {},
      );
      await reload();
      setNotice('Student group updated.');
    } catch (requestError) {
      setError(messageFromError(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function saveGrade(event: FormEvent<HTMLFormElement>, check: ReviewCheck): Promise<void> {
    event.preventDefault();
    const grade = Number(grades[String(check.id)] ?? check.teacher_grade ?? 0);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api(`/checks/${encodeURIComponent(String(check.id))}/grade`, { grade });
      await reload();
      setNotice('Grade saved and visible in the student history.');
    } catch (requestError) {
      setError(messageFromError(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-main">
      <Link className="text-button" to="/teacher">← All students</Link>
      {error && (
        <div className="teacher-inline-error" role="alert">
          <span>{error}</span>
          <button type="button" className="text-button" onClick={() => void reload()}>Retry</button>
        </div>
      )}
      {!data && !error && <p role="status">Loading student…</p>}
      {data && !data.student && <h1>Student not found</h1>}
      {data?.student && (
        <>
          <header className="teacher-workspace-heading">
            <div>
              <p className="eyebrow">Student profile</p>
              <h1>{data.student.name}</h1>
              <p className="page-lede">{data.student.email}</p>
            </div>
          </header>
          {notice && <p className="review-notice" role="status">{notice}</p>}
          <section className="dashboard-card student-group-card">
            <span className="section-label">{data.student.group_name || 'Ungrouped'}</span>
            <form className="grade-form" onSubmit={event => void assign(event)}>
              <label className="sr-only" htmlFor="student-group">Student group</label>
              <select id="student-group" aria-label="Student group" value={group} onChange={event => setGroup(event.target.value)}>
                <option value="">Ungrouped</option>
                {data.student.group_id != null && !data.groups.some(item => String(item.id) === String(data.student?.group_id)) && (
                  <option value={String(data.student.group_id)} disabled>
                    {data.student.group_name || 'Other teacher group'}
                  </option>
                )}
                {data.groups.map(item => <option key={String(item.id)} value={String(item.id)}>{item.name}</option>)}
              </select>
              <button type="submit" disabled={busy}>Save group</button>
            </form>
          </section>
          <div className="card-topline section-spacing">
            <span className="section-label">Submitted attempts</span>
            <span>{data.checks.length} attempts</span>
          </div>
          <div className="attempt-list">
            {data.checks.map(check => {
              const status = check.status;
              return (
                <article className="dashboard-card attempt-card" key={String(check.id)}>
                  <div className="attempt-card-top">
                    <h2 className="attempt-title">{check.title || check.file_name}</h2>
                    <span className="attempt-tag">Attempt {check.attempt_number}</span>
                  </div>
                  <p className="attempt-meta">Submitted {dateLabel(check.created_at)} · {check.file_name}</p>
                  <div className="attempt-scores">
                    <div className="attempt-score-block"><span>AI check result</span><strong>{check.score}%</strong></div>
                    <div className="attempt-score-block"><span>Teacher grade</span><strong>{check.teacher_grade == null ? '—' : `${check.teacher_grade}/100`}</strong></div>
                  </div>
                  <span className={`status-pill ${status === 'Graded' ? 'status-graded' : 'status-checked'}`}>{status}</span>
                  <ol className="student-progress-timeline" aria-label={`Progress for attempt ${check.attempt_number}`}>
                    <li><span>Submitted</span><time dateTime={check.created_at}>{dateLabel(check.created_at)}</time></li>
                    <li><span>Current status: {status}</span><small>{check.teacher_grade == null ? 'Status transition time not recorded' : 'Grade event time not recorded'}</small></li>
                  </ol>
                  <p className="review-unavailable-copy">Status history is not stored for these submissions.</p>
                  <p className="result-summary">{check.feedback}</p>
                  <form className="grade-form" onSubmit={event => void saveGrade(event, check)}>
                    <label className="sr-only" htmlFor={`grade-${check.id}`}>Grade for {check.title}, attempt {check.attempt_number}</label>
                    <input
                      id={`grade-${check.id}`}
                      aria-label={`Grade for ${check.title}, attempt ${check.attempt_number}`}
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      required
                      value={grades[String(check.id)] ?? (check.teacher_grade == null ? '' : String(check.teacher_grade))}
                      onChange={event => setGrades(previous => ({ ...previous, [String(check.id)]: event.target.value }))}
                    />
                    <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save grade'}</button>
                  </form>
                </article>
              );
            })}
            {!data.checks.length && <p className="empty-note">This student has not submitted any attempts yet.</p>}
          </div>
        </>
      )}
    </main>
  );
}
