import { useEffect, useState, type FormEvent, type JSX } from 'react';
import { api } from './api';
import {
  AssignmentActionInputSchema,
  AssignmentCreateInputSchema,
  AssignmentResponseSchema,
  AssignmentsResponseSchema,
  type Assignment,
  type AssignmentActionInput,
} from '../../shared/assignment-contracts';
import { RUBRIC_TOTAL_POINTS } from '../../shared/homework-contracts';
import { ReviewGroupsResponseSchema, type ReviewGroup } from '../../shared/review-queue-contracts';

type CriterionForm = {
  title: string;
  description: string;
  maxPoints: string;
};

type DraftForm = {
  title: string;
  description: string;
  deadline: string;
  maxAttempts: string;
  groupId: string;
  criteria: CriterionForm[];
};

function localDateTimeValue(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function newDraftForm(): DraftForm {
  return {
    title: '',
    description: '',
    deadline: localDateTimeValue(new Date(Date.now() + 86400000).toISOString()),
    maxAttempts: '3',
    groupId: '',
    criteria: [],
  };
}

function responseError(error: unknown): string {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

function assignmentDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function TeacherAssignments(): JSX.Element {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [groups, setGroups] = useState<ReviewGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<Assignment['id'] | null>(null);
  const [form, setForm] = useState<DraftForm>(newDraftForm);
  const [busy, setBusy] = useState(false);
  const [reopeningId, setReopeningId] = useState<Assignment['id'] | null>(null);
  const [reopenDeadline, setReopenDeadline] = useState(newDraftForm().deadline);

  async function loadData(): Promise<void> {
    setLoading(true);
    setLoadError('');
    try {
      const [assignmentsValue, groupsValue] = await Promise.all([
        api('/assignments'),
        api('/groups'),
      ]);
      const assignmentsResult = AssignmentsResponseSchema.safeParse(assignmentsValue);
      if (!assignmentsResult.success) throw new Error('The server returned invalid assignment data.');
      const groupsResult = ReviewGroupsResponseSchema.safeParse(groupsValue);
      if (!groupsResult.success) throw new Error('The server returned invalid group data.');
      setAssignments(assignmentsResult.data.assignments);
      setGroups(groupsResult.data.groups);
    } catch (error: unknown) {
      setLoadError(responseError(error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  function startCreate(): void {
    setEditingId(null);
    setForm(newDraftForm());
    setActionError('');
    setFormOpen(true);
  }

  function startEdit(assignment: Assignment): void {
    setEditingId(assignment.id);
    setForm({
      title: assignment.title,
      description: assignment.description,
      deadline: localDateTimeValue(assignment.deadline),
      maxAttempts: String(assignment.maxAttempts),
      groupId: String(assignment.groups[0]?.id ?? ''),
      criteria: assignment.criteria.map(criterion => ({
        title: criterion.title,
        description: criterion.description ?? '',
        maxPoints: String(criterion.maxPoints),
      })),
    });
    setActionError('');
    setFormOpen(true);
  }

  function closeForm(): void {
    setFormOpen(false);
    setEditingId(null);
    setActionError('');
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setActionError('');
    const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    const publish = submitter instanceof HTMLButtonElement && submitter.value === 'publish';
    const deadline = new Date(form.deadline);
    if (!form.deadline || Number.isNaN(deadline.getTime()) || deadline.getTime() <= Date.now()) {
      setActionError('Choose a deadline in the future.');
      return;
    }
    const fields = {
      title: form.title,
      description: form.description,
      deadline: deadline.toISOString(),
      maxAttempts: Number(form.maxAttempts),
      groupId: Number(form.groupId),
      criteria: form.criteria.map((criterion, position) => ({
        title: criterion.title,
        description: criterion.description.trim() || null,
        maxPoints: Number(criterion.maxPoints),
        position,
      })),
    };
    const parsedInput = editingId === null
      ? AssignmentCreateInputSchema.safeParse({ ...fields, publish })
      : AssignmentActionInputSchema.safeParse({ action: publish ? 'publish' : 'update', ...fields });
    if (!parsedInput.success) {
      setActionError(parsedInput.error.issues[0]?.message ?? 'Check the assignment details.');
      return;
    }

    setBusy(true);
    try {
      const result = await api(
        editingId === null ? '/assignments' : `/assignments/${encodeURIComponent(String(editingId))}`,
        parsedInput.data,
        editingId === null ? 'POST' : 'PATCH',
      );
      const response = AssignmentResponseSchema.safeParse(result);
      if (!response.success) throw new Error('The server returned invalid assignment data.');
      setAssignments(current => {
        const exists = current.some(assignment => String(assignment.id) === String(response.data.assignment.id));
        return exists
          ? current.map(assignment => String(assignment.id) === String(response.data.assignment.id) ? response.data.assignment : assignment)
          : [response.data.assignment, ...current];
      });
      closeForm();
    } catch (error: unknown) {
      setActionError(responseError(error));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(
    assignment: Assignment,
    action: Extract<AssignmentActionInput, { action: 'archive' | 'reopen' }>['action'],
    deadline?: string,
  ): Promise<void> {
    setActionError('');
    let body: AssignmentActionInput;
    if (action === 'reopen') {
      if (!deadline) {
        setActionError('Choose a new deadline before reopening.');
        return;
      }
      body = { action, deadline };
    } else {
      body = { action };
    }
    setBusy(true);
    try {
      const result = await api(`/assignments/${encodeURIComponent(String(assignment.id))}`, body, 'PATCH');
      const response = AssignmentResponseSchema.safeParse(result);
      if (!response.success) throw new Error('The server returned invalid assignment data.');
      setAssignments(current => current.map(item =>
        String(item.id) === String(response.data.assignment.id) ? response.data.assignment : item,
      ));
      setReopeningId(null);
    } catch (error: unknown) {
      setActionError(responseError(error));
    } finally {
      setBusy(false);
    }
  }

  function submitReopen(event: FormEvent<HTMLFormElement>, assignment: Assignment): void {
    event.preventDefault();
    const deadline = new Date(reopenDeadline);
    if (!reopenDeadline || Number.isNaN(deadline.getTime()) || deadline.getTime() <= Date.now()) {
      setActionError('Choose a new deadline in the future.');
      return;
    }
    void changeStatus(assignment, 'reopen', deadline.toISOString());
  }

  function updateForm<K extends keyof DraftForm>(key: K, value: DraftForm[K]): void {
    setForm(current => ({ ...current, [key]: value }));
    setActionError('');
  }

  function updateCriterion(index: number, key: keyof CriterionForm, value: string): void {
    setForm(current => ({
      ...current,
      criteria: current.criteria.map((criterion, criterionIndex) =>
        criterionIndex === index ? { ...criterion, [key]: value } : criterion,
      ),
    }));
    setActionError('');
  }

  function addCriterion(): void {
    setForm(current => ({
      ...current,
      criteria: [...current.criteria, { title: '', description: '', maxPoints: '' }],
    }));
    setActionError('');
  }

  function removeCriterion(index: number): void {
    setForm(current => ({
      ...current,
      criteria: current.criteria.filter((_, criterionIndex) => criterionIndex !== index),
    }));
    setActionError('');
  }

  const rubricTotal = form.criteria.reduce((total, criterion) => total + (Number(criterion.maxPoints) || 0), 0);

  return (
    <section className="teacher-assignments" aria-labelledby="teacher-assignments-title">
      <header className="assignment-management-heading">
        <div>
          <p className="section-label">Assignment management</p>
          <h2 id="teacher-assignments-title">Your assignments</h2>
        </div>
        <button className="outline-button" type="button" onClick={startCreate}>New assignment</button>
      </header>

      <p className="review-prototype-notice">
        A rubric must include at least one criterion and total exactly {RUBRIC_TOTAL_POINTS} points before publication.
      </p>

      {loadError && (
        <div className="teacher-inline-error" role="alert">
          <span>{loadError}</span>
          <button className="text-button" type="button" onClick={() => void loadData()}>Retry</button>
        </div>
      )}
      {actionError && <p className="form-error" role="alert">{actionError}</p>}

      {formOpen && (
        <form className="assignment-editor" onSubmit={saveDraft}>
          <div className="panel-heading">
            <div>
              <p className="section-label">{editingId === null ? 'New assignment' : 'Edit draft'}</p>
              <h3>{editingId === null ? 'Assignment details' : 'Update assignment details'}</h3>
            </div>
            <button className="text-button" type="button" onClick={closeForm} disabled={busy}>Cancel</button>
          </div>
          <label>
            Assignment title
            <input
              required
              maxLength={200}
              value={form.title}
              onChange={event => updateForm('title', event.currentTarget.value)}
            />
          </label>
          <label>
            Instructions
            <textarea
              required
              maxLength={10000}
              rows={4}
              value={form.description}
              onChange={event => updateForm('description', event.currentTarget.value)}
            />
          </label>
          <div className="assignment-editor-row">
            <label>
              Deadline
              <input
                type="datetime-local"
                required
                value={form.deadline}
                onChange={event => updateForm('deadline', event.currentTarget.value)}
              />
            </label>
            <label>
              Maximum attempts
              <input
                type="number"
                min={1}
                max={2147483647}
                step={1}
                required
                value={form.maxAttempts}
                onChange={event => updateForm('maxAttempts', event.currentTarget.value)}
              />
            </label>
          </div>
          <label>
            Target group
            <select
              required
              value={form.groupId}
              onChange={event => updateForm('groupId', event.currentTarget.value)}
            >
              <option value="" disabled>Select one group</option>
              {groups.map(group => <option key={String(group.id)} value={String(group.id)}>{group.name}</option>)}
            </select>
          </label>
          {!groups.length && <p className="assignment-form-hint">Create a group in Students before setting an assignment target.</p>}
          <section className="rubric-editor" aria-labelledby="rubric-editor-title">
            <div className="rubric-editor-heading">
              <div>
                <p className="section-label">Rubric</p>
                <h4 id="rubric-editor-title">Criteria</h4>
              </div>
              <strong aria-live="polite">{rubricTotal} / {RUBRIC_TOTAL_POINTS} points</strong>
            </div>
            {!form.criteria.length && (
              <p className="assignment-form-hint">Drafts can be saved without criteria. Add at least one criterion to publish.</p>
            )}
            {form.criteria.map((criterion, index) => (
              <fieldset className="rubric-criterion-editor" key={index}>
                <legend>Criterion {index + 1}</legend>
                <label>
                  Criterion title {index + 1}
                  <input
                    required
                    maxLength={200}
                    value={criterion.title}
                    onChange={event => updateCriterion(index, 'title', event.currentTarget.value)}
                  />
                </label>
                <label>
                  Criterion description {index + 1}
                  <textarea
                    maxLength={4000}
                    rows={2}
                    value={criterion.description}
                    onChange={event => updateCriterion(index, 'description', event.currentTarget.value)}
                  />
                </label>
                <div className="rubric-criterion-actions">
                  <label>
                    Points for criterion {index + 1}
                    <input
                      type="number"
                      min={1}
                      max={RUBRIC_TOTAL_POINTS}
                      step={1}
                      required
                      value={criterion.maxPoints}
                      onChange={event => updateCriterion(index, 'maxPoints', event.currentTarget.value)}
                    />
                  </label>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => removeCriterion(index)}
                    disabled={busy}
                    aria-label={`Remove criterion ${index + 1}`}
                  >
                    Remove
                  </button>
                </div>
              </fieldset>
            ))}
            <button
              className="secondary-button"
              type="button"
              onClick={addCriterion}
              disabled={busy || form.criteria.length >= 50}
            >
              Add criterion
            </button>
            {form.criteria.length > 0 && rubricTotal !== RUBRIC_TOTAL_POINTS && (
              <p className="rubric-total-warning" role="status">
                Publishing requires the criteria to total exactly {RUBRIC_TOTAL_POINTS} points.
              </p>
            )}
          </section>
          <div className="assignment-form-actions">
            <button
              className="secondary-button"
              type="submit"
              name="publish"
              value="false"
              disabled={busy || loading || !groups.length}
            >
              {busy ? 'Saving…' : editingId === null ? 'Save draft' : 'Save changes'}
            </button>
            <button
              className="analyze-button"
              type="submit"
              name="publish"
              value="publish"
              disabled={busy || loading || !groups.length}
            >
              {busy ? 'Publishing…' : 'Publish'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="empty-note" role="status">Loading assignments…</p>
      ) : loadError ? null : assignments.length === 0 ? (
        <p className="assignment-empty-state">No assignments yet. Create a draft to get started.</p>
      ) : (
        <div className="assignment-management-list">
          {assignments.map(assignment => (
            <article className="assignment-management-card" key={String(assignment.id)}>
              <div className="assignment-card-heading">
                <div>
                  <p className="section-label">Assignment</p>
                  <h3>{assignment.title}</h3>
                </div>
                <span className={`assignment-status status-${assignment.status.toLowerCase()}`}>{assignment.status}</span>
              </div>
              <p className="assignment-description">{assignment.description}</p>
              <dl className="assignment-metadata">
                <div><dt>Deadline</dt><dd>{assignmentDate(assignment.deadline)}</dd></div>
                <div><dt>Maximum attempts</dt><dd>{assignment.maxAttempts}</dd></div>
                <div><dt>Groups</dt><dd>{assignment.groups.map(group => group.name).join(', ')}</dd></div>
              </dl>
              {assignment.criteria.length > 0 && (
                <ol className="assignment-rubric-summary">
                  {assignment.criteria.map(criterion => (
                    <li key={String(criterion.id)}>
                      <span>{criterion.title}</span>
                      <strong>{criterion.maxPoints} points</strong>
                    </li>
                  ))}
                </ol>
              )}
              <div className="assignment-card-actions" aria-label={`Actions for ${assignment.title}`}>
                {assignment.status === 'Draft' && (
                  <>
                    <button className="secondary-button" type="button" onClick={() => startEdit(assignment)} disabled={busy}>Edit</button>
                    <button className="secondary-button" type="button" onClick={() => void changeStatus(assignment, 'archive')} disabled={busy}>Archive</button>
                  </>
                )}
                {assignment.status === 'Closed' && (
                  <button className="secondary-button" type="button" onClick={() => void changeStatus(assignment, 'archive')} disabled={busy}>Archive</button>
                )}
                {assignment.status === 'Archived' && (
                  reopeningId !== null && String(reopeningId) === String(assignment.id) ? (
                    <form className="assignment-reopen-form" onSubmit={event => submitReopen(event, assignment)}>
                      <label>
                        New deadline
                        <input
                          type="datetime-local"
                          required
                          value={reopenDeadline}
                          onChange={event => setReopenDeadline(event.currentTarget.value)}
                        />
                      </label>
                      <button className="secondary-button" type="submit" disabled={busy}>Reopen as draft</button>
                      <button className="secondary-button" type="button" onClick={() => setReopeningId(null)} disabled={busy}>Cancel</button>
                    </form>
                  ) : (
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => {
                        setReopenDeadline(localDateTimeValue(new Date(Date.now() + 86400000).toISOString()));
                        setReopeningId(assignment.id);
                      }}
                      disabled={busy}
                    >
                      Reopen as draft
                    </button>
                  )
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
