import { useEffect, useState, type FormEvent, type JSX } from 'react';
import { Link } from 'react-router-dom';
import {
  ReviewGroupsResponseSchema,
  ReviewStudentsResponseSchema,
  type ReviewGroup,
  type ReviewStudent,
} from '../../shared/review-queue-contracts.ts';
import { api } from './api';

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

function initials(name: string): string {
  return name.split(/\s+/).map(part => part[0] ?? '').join('').slice(0, 2).toUpperCase();
}

export default function TeacherStudents(): JSX.Element {
  const [students, setStudents] = useState<ReviewStudent[]>([]);
  const [groups, setGroups] = useState<ReviewGroup[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState('all');
  const [name, setName] = useState('');
  const [rename, setRename] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function reload(): Promise<void> {
    setError('');
    try {
      const [studentResult, groupResult] = await Promise.all([
        api('/students'),
        api('/groups'),
      ]);
      setStudents(ReviewStudentsResponseSchema.parse(studentResult).students);
      setGroups(ReviewGroupsResponseSchema.parse(groupResult).groups);
      setLoaded(true);
    } catch (requestError) {
      setError(messageFromError(requestError));
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  const group = groups.find(item => String(item.id) === selected);
  const visible = students.filter(student => {
    if (selected === 'all') return true;
    if (selected === 'none') return student.group_id == null;
    return String(student.group_id) === selected;
  });

  function choose(value: string): void {
    setSelected(value);
    setRename(groups.find(item => String(item.id) === value)?.name ?? '');
  }

  async function save(event: FormEvent<HTMLFormElement>, renaming = false): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(
        renaming ? `/groups/${encodeURIComponent(selected)}/rename` : '/groups',
        { name: renaming ? rename : name },
      );
      setName('');
      await reload();
    } catch (requestError) {
      setError(messageFromError(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function removeGroup(): Promise<void> {
    if (!group || !window.confirm(`Delete the group "${group.name}"? Its students become ungrouped.`)) return;
    setBusy(true);
    setError('');
    try {
      await api(`/groups/${encodeURIComponent(String(group.id))}`, undefined, 'DELETE');
      choose('all');
      await reload();
    } catch (requestError) {
      setError(messageFromError(requestError));
    } finally {
      setBusy(false);
    }
  }

  if (!loaded && !error) return <p role="status">Loading students…</p>;

  return (
    <section className="teacher-students-view" aria-label="Students and groups">
      {error && (
        <div className="teacher-inline-error" role="alert">
          <span>{error}</span>
          <button type="button" className="text-button" onClick={() => void reload()}>Retry</button>
        </div>
      )}
      {!loaded ? null : (
        <div className="students-layout">
          <aside className="sidebar-panel group-panel">
            <div className="card-topline">
              <span className="section-label">Groups</span>
              <span>{groups.length} groups</span>
            </div>
            <div className="group-list">
              {[
                { id: 'all', name: 'All students', student_count: students.length },
                { id: 'none', name: 'Ungrouped', student_count: students.filter(student => student.group_id == null).length },
                ...groups,
              ].map(item => (
                <button
                  type="button"
                  key={String(item.id)}
                  aria-pressed={selected === String(item.id)}
                  className={`group-item ${selected === String(item.id) ? 'active' : ''}`}
                  onClick={() => choose(String(item.id))}
                >
                  <span>{item.name}</span>
                  <span className="group-count">{item.student_count}</span>
                </button>
              ))}
            </div>
            <form className="add-group-form" onSubmit={event => void save(event)}>
              <input
                aria-label="New group name"
                placeholder="New group name"
                required
                maxLength={250}
                value={name}
                onChange={event => setName(event.target.value)}
              />
              <button type="submit" disabled={busy} aria-label="Create group">+</button>
            </form>
          </aside>
          <section className="dashboard-card roster-card">
            <div className="card-topline">
              <span className="section-label">
                {group?.name ?? (selected === 'none' ? 'Ungrouped' : 'All students')}
              </span>
              <span>{visible.length} enrolled</span>
            </div>
            {group && (
              <>
                <form className="add-group-form" onSubmit={event => void save(event, true)}>
                  <input
                    aria-label="Rename group"
                    value={rename}
                    onChange={event => setRename(event.target.value)}
                    maxLength={250}
                    required
                  />
                  <button type="submit" disabled={busy}>Rename</button>
                </form>
                <button className="text-button" type="button" disabled={busy} onClick={() => void removeGroup()}>
                  Delete group
                </button>
              </>
            )}
            <div className="profile-list">
              {visible.map(student => (
                <Link className="profile-row" key={String(student.id)} to={`/teacher/students/${encodeURIComponent(String(student.id))}`}>
                  <div className="profile-avatar">{initials(student.name)}</div>
                  <div className="profile-info">
                    <strong>{student.name}</strong>
                    <span>{student.email}</span>
                  </div>
                  <div className="profile-meta">{student.group_name || 'Ungrouped'}</div>
                </Link>
              ))}
              {!visible.length && <p className="empty-note">No students in this group yet.</p>}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
