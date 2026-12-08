import { useState, type JSX } from 'react';
import TeacherReviewQueue from './TeacherReviewQueue';
import TeacherStudents from './TeacherStudents';

export { default as TeacherStudent } from './TeacherStudent';

type TeacherTab = 'students' | 'review';

export function Teacher(): JSX.Element {
  const [tab, setTab] = useState<TeacherTab>('students');

  return (
    <main className="page-main">
      <header className="teacher-workspace-heading">
        <div>
          <p className="eyebrow">Teacher workspace</p>
          <h1>Review work. <em>Support progress.</em></h1>
          <p className="page-lede">Organize students and review submitted work.</p>
        </div>
      </header>
      <nav className="teacher-workspace-tabs" aria-label="Teacher workspace sections">
        <button
          type="button"
          aria-pressed={tab === 'students'}
          className={tab === 'students' ? 'active' : ''}
          onClick={() => setTab('students')}
        >
          Students
        </button>
        <button
          type="button"
          aria-pressed={tab === 'review'}
          className={tab === 'review' ? 'active' : ''}
          onClick={() => setTab('review')}
        >
          Review queue
        </button>
      </nav>
      {tab === 'students' ? <TeacherStudents /> : <TeacherReviewQueue />}
    </main>
  );
}
