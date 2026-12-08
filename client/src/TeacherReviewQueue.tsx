import { useEffect, useMemo, useState, type JSX } from 'react';
import { AI_AUTHORSHIP_DISCLAIMER } from '../../shared/analysis-contracts.ts';
import {
  ReviewChecksResponseSchema,
  ReviewGroupsResponseSchema,
  ReviewStudentsResponseSchema,
  type ReviewCheck,
  type ReviewGroup,
  type ReviewStudent,
} from '../../shared/review-queue-contracts.ts';
import { api } from './api';
import { highlightEvidenceSegments } from './review-ui';

type QueueData = {
  checks: ReviewCheck[];
  groups: ReviewGroup[];
  students: ReviewStudent[];
};

type QueueStatus = 'all' | 'pending' | 'graded' | 'returned';

type ReviewPreview = {
  status: string;
  grade: string;
  feedback: string;
  draftSaved: boolean;
};

type TimelineEntry = {
  label: string;
  occurredAt: string | null;
};

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

function dateLabel(value: string | null): string {
  if (!value) return 'Time not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function imageSource(value: string | undefined): string | undefined {
  if (!value || !/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(value)) return undefined;
  return value;
}

export default function TeacherReviewQueue(): JSX.Element {
  const [data, setData] = useState<QueueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<QueueStatus>('pending');
  const [selectedId, setSelectedId] = useState('');
  const [previews, setPreviews] = useState<Record<string, ReviewPreview>>({});
  const [notice, setNotice] = useState('');

  async function reload(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      const [checksResult, groupsResult, studentsResult] = await Promise.all([
        api('/checks'),
        api('/groups'),
        api('/students'),
      ]);
      setData({
        checks: ReviewChecksResponseSchema.parse(checksResult).checks,
        groups: ReviewGroupsResponseSchema.parse(groupsResult).groups,
        students: ReviewStudentsResponseSchema.parse(studentsResult).students,
      });
    } catch (requestError) {
      setError(messageFromError(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  const studentsById = useMemo(
    () => new Map((data?.students ?? []).map(student => [String(student.id), student])),
    [data],
  );
  const assignmentOptions = useMemo(
    () => [...new Set((data?.checks ?? []).map(check => check.title || check.file_name))].sort(),
    [data],
  );

  function statusFor(check: ReviewCheck): string {
    return previews[String(check.id)]?.status ?? check.status;
  }

  const visibleChecks = useMemo(() => {
    if (!data) return [];
    return data.checks
      .filter(check => {
        const student = studentsById.get(String(check.student_id));
        if (groupFilter === 'ungrouped') {
          if (student?.group_id != null) return false;
        } else if (groupFilter !== 'all' && String(student?.group_id) !== groupFilter) {
          return false;
        }
        if (assignmentFilter !== 'all' && (check.title || check.file_name) !== assignmentFilter) return false;
        const status = statusFor(check);
        if (statusFilter === 'pending') return status === 'Checked';
        if (statusFilter === 'graded') return status === 'Graded';
        if (statusFilter === 'returned') return status === 'Returned';
        return true;
      })
      .sort((left, right) => left.created_at.localeCompare(right.created_at) || String(left.id).localeCompare(String(right.id)));
  }, [data, studentsById, groupFilter, assignmentFilter, statusFilter, previews]);

  const selectedCheck = visibleChecks.find(check => String(check.id) === selectedId) ?? visibleChecks[0];
  const selectedKey = selectedCheck ? String(selectedCheck.id) : '';
  const selectedPreview = selectedCheck ? previews[selectedKey] : undefined;
  const initialGrade = selectedCheck?.teacher_grade == null ? '' : String(selectedCheck.teacher_grade);
  const grade = selectedPreview?.grade ?? initialGrade;
  const teacherFeedback = selectedPreview?.feedback ?? '';
  const selectedStudent = selectedCheck ? studentsById.get(String(selectedCheck.student_id)) : undefined;
  const evidence = selectedCheck
    ? [...(selectedCheck.evidence ?? []), ...(selectedCheck.rubric ?? []).flatMap(criterion => criterion.evidence ?? [])]
    : [];
  const sourceSegments = selectedCheck?.extracted_text
    ? highlightEvidenceSegments(selectedCheck.extracted_text, evidence)
    : [];
  const sortedEvents: TimelineEntry[] = selectedCheck
    ? selectedCheck.events?.length
      ? selectedCheck.events.map(event => ({ label: event.label, occurredAt: event.occurred_at }))
      : [
          { label: 'Submission saved', occurredAt: selectedCheck.created_at },
          {
            label: `Current status: ${statusFor(selectedCheck)}`,
            occurredAt: null,
          },
        ]
    : [];

  function updatePreview(field: 'grade' | 'feedback', value: string): void {
    if (!selectedCheck) return;
    const key = String(selectedCheck.id);
    setPreviews(previous => ({
      ...previous,
      [key]: {
        status: previous[key]?.status ?? selectedCheck.status,
        grade: field === 'grade' ? value : previous[key]?.grade ?? initialGrade,
        feedback: field === 'feedback' ? value : previous[key]?.feedback ?? '',
        draftSaved: false,
      },
    }));
    setNotice('');
  }

  function saveDraft(): void {
    if (!selectedCheck) return;
    setPreviews(previous => ({
      ...previous,
      [selectedKey]: {
        status: previous[selectedKey]?.status ?? selectedCheck.status,
        grade,
        feedback: teacherFeedback,
        draftSaved: true,
      },
    }));
    setNotice('Draft saved in this page preview only. It has not been sent to the server.');
  }

  function returnForRevision(): void {
    if (!selectedCheck) return;
    setPreviews(previous => ({
      ...previous,
      [selectedKey]: {
        status: 'Returned',
        grade,
        feedback: teacherFeedback,
        draftSaved: previous[selectedKey]?.draftSaved ?? false,
      },
    }));
    setNotice('Return shown in this page preview only. The server status is unchanged.');
  }

  function publishGrade(): void {
    if (!selectedCheck || !/^(?:100|[1-9]?\d)$/.test(grade)) return;
    setPreviews(previous => ({
      ...previous,
      [selectedKey]: {
        status: 'Graded',
        grade,
        feedback: teacherFeedback,
        draftSaved: false,
      },
    }));
    setNotice('Published grade shown in this page preview only. No grade was sent to the server.');
  }

  if (loading && !data) return <p role="status">Loading review queue…</p>;

  return (
    <section className="review-queue-view" aria-label="Teacher review queue">
      <div className="review-prototype-notice" role="note">
        Preview mode: Save draft, Return for revision, and Publish grade are page-only actions.
        They are not sent to the server and reset when this page reloads.
      </div>
      {error && (
        <div className="teacher-inline-error" role="alert">
          <span>{error}</span>
          <button type="button" className="text-button" onClick={() => void reload()}>Retry</button>
        </div>
      )}
      {notice && <p className="review-notice" role="status" aria-live="polite">{notice}</p>}
      {data && (
        <>
          <div className="review-queue-toolbar">
            <label>
              <span>Group</span>
              <select aria-label="Filter by group" value={groupFilter} onChange={event => setGroupFilter(event.target.value)}>
                <option value="all">All groups</option>
                <option value="ungrouped">Ungrouped</option>
                {data.groups.map(group => <option key={String(group.id)} value={String(group.id)}>{group.name}</option>)}
              </select>
            </label>
            <label>
              <span>Assignment</span>
              <select aria-label="Filter by assignment" value={assignmentFilter} onChange={event => setAssignmentFilter(event.target.value)}>
                <option value="all">All assignments</option>
                {assignmentOptions.map(title => <option key={title} value={title}>{title}</option>)}
              </select>
            </label>
            <label>
              <span>Status</span>
              <select aria-label="Filter by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value as QueueStatus)}>
                <option value="pending">Awaiting review</option>
                <option value="all">All statuses</option>
                <option value="graded">Graded</option>
                <option value="returned">Returned (preview)</option>
              </select>
            </label>
            <div className="review-queue-count" aria-live="polite">
              <strong>{visibleChecks.length}</strong>
              <span>{visibleChecks.length === 1 ? 'submission' : 'submissions'}</span>
            </div>
          </div>
          {loading && <p role="status">Refreshing review queue…</p>}
          {!visibleChecks.length ? (
            <p className="empty-note dashboard-card">
              {data.checks.length ? 'No submissions match these filters.' : 'No submissions are available for review yet.'}
            </p>
          ) : (
            <div className="review-queue-layout">
              <aside className="review-queue-list" aria-label="Submissions">
                {visibleChecks.map(check => {
                  const key = String(check.id);
                  const status = statusFor(check);
                  return (
                    <button
                      type="button"
                      key={key}
                      className={`review-queue-item ${selectedKey === key ? 'selected' : ''}`}
                      aria-pressed={selectedKey === key}
                      onClick={() => {
                        setSelectedId(key);
                        setNotice('');
                      }}
                    >
                      <span className="review-queue-item-top">
                        <strong>{check.name}</strong>
                        <span className={`status-pill ${status === 'Graded' ? 'status-graded' : 'status-checked'}`}>{status}</span>
                      </span>
                      <span className="review-queue-assignment">{check.title || check.file_name}</span>
                      <span className="review-queue-item-meta">
                        Attempt {check.attempt_number} · {check.score}% · {dateLabel(check.created_at)}
                      </span>
                    </button>
                  );
                })}
              </aside>
              {selectedCheck && (
                <ReviewDetail
                  check={selectedCheck}
                  status={statusFor(selectedCheck)}
                  student={selectedStudent}
                  grade={grade}
                  teacherFeedback={teacherFeedback}
                  draftSaved={selectedPreview?.draftSaved ?? false}
                  evidence={evidence}
                  sourceSegments={sourceSegments}
                  timeline={sortedEvents}
                  comparisons={data.checks.filter(check =>
                    String(check.student_id) === String(selectedCheck.student_id) &&
                    (check.title || check.file_name) === (selectedCheck.title || selectedCheck.file_name),
                  )}
                  previewById={previews}
                  onGradeChange={value => updatePreview('grade', value)}
                  onFeedbackChange={value => updatePreview('feedback', value)}
                  onSaveDraft={saveDraft}
                  onReturn={returnForRevision}
                  onPublish={publishGrade}
                  onSelectAttempt={id => {
                    setStatusFilter('all');
                    setSelectedId(id);
                  }}
                />
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

type ReviewDetailProps = {
  check: ReviewCheck;
  status: string;
  student: ReviewStudent | undefined;
  grade: string;
  teacherFeedback: string;
  draftSaved: boolean;
  evidence: string[];
  sourceSegments: ReturnType<typeof highlightEvidenceSegments>;
  timeline: TimelineEntry[];
  comparisons: ReviewCheck[];
  previewById: Record<string, ReviewPreview>;
  onGradeChange: (value: string) => void;
  onFeedbackChange: (value: string) => void;
  onSaveDraft: () => void;
  onReturn: () => void;
  onPublish: () => void;
  onSelectAttempt: (id: string) => void;
};

function ReviewDetail({
  check,
  status,
  student,
  grade,
  teacherFeedback,
  draftSaved,
  evidence,
  sourceSegments,
  timeline,
  comparisons,
  previewById,
  onGradeChange,
  onFeedbackChange,
  onSaveDraft,
  onReturn,
  onPublish,
  onSelectAttempt,
}: ReviewDetailProps): JSX.Element {
  const image = imageSource(check.image_data);
  const canPublish = /^(?:100|[1-9]?\d)$/.test(grade);
  const isPending = status === 'Checked';

  return (
    <article className="review-detail">
      <header className="review-detail-header">
        <div>
          <p className="eyebrow">{check.title || check.file_name} · Attempt {check.attempt_number}</p>
          <h2>{student?.name ?? check.name}</h2>
          <p className="review-detail-meta">{student?.email ?? check.email} · Submitted {dateLabel(check.created_at)}</p>
        </div>
        {isPending && (
          <span className="ai-draft-badge" aria-live="polite">AI draft — not yet approved</span>
        )}
      </header>
      <div className="review-split-view">
        <section className="review-panel original-work-panel" aria-labelledby="original-work-title">
          <div className="review-panel-heading">
            <h3 id="original-work-title">Original work</h3>
            <span>{check.file_name}</span>
          </div>
          {image ? (
            <img className="review-original-image" src={image} alt={`Original submitted work: ${check.file_name}`} />
          ) : (
            <div className="review-unavailable-state">
              <span className="review-unavailable-icon" aria-hidden="true">▧</span>
              <strong>Original image is not available</strong>
              <p>These saved submissions do not expose the uploaded image to the review screen.</p>
            </div>
          )}
          <section className="review-source-section" aria-labelledby="source-evidence-title">
            <div className="review-panel-heading">
              <h3 id="source-evidence-title">Text evidence</h3>
              <span>{evidence.length ? `${evidence.length} reference${evidence.length === 1 ? '' : 's'}` : 'No references'}</span>
            </div>
            {check.extracted_text && evidence.length ? (
              <p className="review-source-text">
                {sourceSegments.map((segment, index) => segment.highlighted
                  ? <mark key={`${index}-${segment.text}`}>{segment.text}</mark>
                  : <span key={`${index}-${segment.text}`}>{segment.text}</span>)}
              </p>
            ) : (
              <p className="review-unavailable-copy">
                Extracted text and linked evidence are not stored for these submissions, so comments cannot be highlighted yet.
              </p>
            )}
          </section>
        </section>
        <section className="review-panel rubric-feedback-panel" aria-labelledby="rubric-feedback-title">
          <div className="review-panel-heading">
            <h3 id="rubric-feedback-title">Rubric &amp; feedback</h3>
            <span className={`status-pill ${status === 'Graded' ? 'status-graded' : 'status-checked'}`}>{status}</span>
          </div>
          {check.rubric?.length ? (
            <div className="review-rubric-list">
              {check.rubric.map((criterion, index) => (
                <article className="review-rubric-criterion" key={`${criterion.title}-${index}`}>
                  <div className="review-criterion-heading">
                    <strong>{criterion.title}</strong>
                    {criterion.points != null && <span>{criterion.points}{criterion.max_points != null ? ` / ${criterion.max_points}` : ''}</span>}
                  </div>
                  {criterion.description && <p>{criterion.description}</p>}
                  {criterion.feedback && <p>{criterion.feedback}</p>}
                </article>
              ))}
            </div>
          ) : (
            <div className="review-unavailable-state review-rubric-unavailable">
              <strong>Rubric criteria are not available</strong>
              <p>This legacy submission contains an overall check result only, not criterion-level scores.</p>
            </div>
          )}
          <section className="ai-analysis-summary">
            <div className="large-review-score">
              <span>AI-writing signal · experimental</span>
              <strong>{check.score}%</strong>
            </div>
            <p>{check.feedback}</p>
            <small>{AI_AUTHORSHIP_DISCLAIMER}</small>
          </section>
          <div className="review-teacher-editor">
            <label htmlFor={`final-grade-${check.id}`}>Final grade</label>
            <input
              id={`final-grade-${check.id}`}
              aria-label="Final grade"
              type="number"
              min={0}
              max={100}
              step={1}
              value={grade}
              onChange={event => onGradeChange(event.target.value)}
            />
            <label htmlFor={`teacher-feedback-${check.id}`}>Teacher feedback</label>
            <textarea
              id={`teacher-feedback-${check.id}`}
              value={teacherFeedback}
              onChange={event => onFeedbackChange(event.target.value)}
              rows={4}
              placeholder="Write feedback for the student…"
            />
            {draftSaved && <p className="review-draft-saved" role="status">Draft saved in this page preview.</p>}
            <div className="review-actions">
              <button type="button" className="review-action-secondary" onClick={onSaveDraft}>Save draft</button>
              <button type="button" className="review-action-secondary" onClick={onReturn} disabled={!isPending}>
                Return for revision
              </button>
              <button type="button" className="review-action-primary" onClick={onPublish} disabled={!canPublish || !isPending}>
                Publish grade
              </button>
            </div>
          </div>
        </section>
      </div>
      <div className="review-detail-lower">
        <section className="review-panel" aria-labelledby="student-timeline-title">
          <div className="review-panel-heading">
            <h3 id="student-timeline-title">Student progress timeline</h3>
            <span>Available history</span>
          </div>
          <ol className="student-progress-timeline">
            {timeline.map((event, index) => (
              <li key={`${event.label}-${index}`}>
                <span>{event.label}</span>
                <time>{dateLabel(event.occurredAt)}</time>
              </li>
            ))}
          </ol>
          {!check.events?.length && <p className="review-unavailable-copy">Previous status transitions are not recorded; only the submission date and current status are available.</p>}
        </section>
        <section className="review-panel" aria-labelledby="attempt-comparison-title">
          <div className="review-panel-heading">
            <h3 id="attempt-comparison-title">Compare attempts</h3>
            <span>{comparisons.length} for this student</span>
          </div>
          {comparisons.length > 1 ? (
            <div className="review-comparison-table-wrap">
              <table className="review-comparison-table">
                <thead><tr><th>Attempt</th><th>AI check</th><th>Teacher grade</th><th>Status</th></tr></thead>
                <tbody>
                  {[...comparisons].sort((left, right) => left.attempt_number - right.attempt_number).map(attempt => {
                    const preview = previewById[String(attempt.id)];
                    const attemptGrade = preview?.grade || (attempt.teacher_grade == null ? null : String(attempt.teacher_grade));
                    return (
                      <tr key={String(attempt.id)} className={String(attempt.id) === String(check.id) ? 'current' : ''}>
                        <td>
                          <button type="button" className="review-compare-link" onClick={() => onSelectAttempt(String(attempt.id))}>
                            Attempt {attempt.attempt_number}
                          </button>
                        </td>
                        <td>{attempt.score}%</td>
                        <td>{attemptGrade == null ? '—' : `${attemptGrade}/100`}</td>
                        <td>{preview?.status ?? attempt.status}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="review-unavailable-copy">A comparison will appear when this student has more than one attempt for the same work.</p>
          )}
        </section>
      </div>
    </article>
  );
}
