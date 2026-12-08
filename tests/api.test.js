import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { decodeImage, normalizeAnalysis } from '../server/analysis.js';
import { hashToken } from '../server/auth.js';

let db, app, server, student, teacher, other, studentId, groupId, checkId, attemptAssignmentId;
const password = 'test-password-123';
before(async () => {
  db = await openDatabase({ url: null, filename: ':memory:' });
  app = await createApp({ db, env: { APP_ORIGIN: 'http://localhost:5173', APP_ENV: 'development' }, limit: false,
    analyze: async () => ({ text: 'Example assignment text', score: 62, chunks: [{ text: 'Example', score: 62 }], word_count: 25, languages: ['eng'] }),
    mail: async () => {},
  });
  server = app.listen(0);
  student = request.agent(server); teacher = request.agent(server); other = request.agent(server);
});
after(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await db.close();
});

test('authentication, legacy password compatibility, and session cookies', async () => {
  await request(app).get('/api/health').expect(200, { status: 'ok' });
  await request(app).get('/api/checks').expect(401);
  await request(app).get('/api/assignments').expect(401);
  await student.post('/api/register').send({ name: 'Invalid', email: 'test@example.com', password }).expect(400);
  await student.post('/api/register').send({ name: 'Student', email: '123@sdu.edu.kz', password: 'short' }).expect(400);
  const result = await student.post('/api/register').send({ name: 'Student One', email: '123@sdu.edu.kz', password }).expect(201);
  studentId = result.body.user.id;
  assert.match(result.headers['set-cookie'][0], /HttpOnly/);
  assert.match(result.headers['set-cookie'][0], /SameSite=Lax/);
  assert.doesNotMatch(result.headers['set-cookie'][0], /Secure/);
  assert.equal((await student.get('/api/me')).body.user.role, 'student');
  await request(app).post('/api/register').send({ name: 'Duplicate', email: '123@SDU.EDU.KZ', password }).expect(409);
  await request(app).post('/api/login').send({ email: '123@sdu.edu.kz', password: 'incorrect' }).expect(401);
  await teacher.post('/api/register').send({ name: 'Teacher One', email: 'teacher@sdu.edu.kz', password }).expect(201);
  await other.post('/api/register').send({ name: 'Student Two', email: '456@sdu.edu.kz', password }).expect(201);
  // Fixture uses the exact hash emitted by Python hashlib.pbkdf2_hmac.
  await db.query('INSERT INTO students (name,email,password_hash,password_salt,joined_at,role) VALUES (?,?,?,?,?,?)', [
    'Legacy', '789@sdu.edu.kz', '815d25d0a563094f910fcbb7d1e580673d92f4565584b7c0109c20b5b1515e98', '00112233445566778899aabbccddeeff', '2026-01-01T00:00:00Z', 'student',
  ]);
  await request(app).post('/api/login').send({ email: '789@sdu.edu.kz', password }).expect(200);
});

test('teacher groups, ownership, rename, and student assignment', async () => {
  await student.get('/api/students').expect(403);
  await student.post('/api/groups').send({ name: 'No' }).expect(403);
  const group = await teacher.post('/api/groups').send({ name: 'CS 101' }).expect(201);
  groupId = group.body.id;
  await teacher.post(`/api/groups/${groupId}/students`).send({ student_id: studentId }).expect(200);
  const roster = await teacher.get(`/api/students?group_id=${groupId}`).expect(200);
  assert.equal(roster.body.students.length, 1);
  assert.equal(roster.body.students[0].group_name, 'CS 101');
  await teacher.post(`/api/groups/${groupId}/rename`).send({ name: 'CS 102' }).expect(200);
  assert.equal((await teacher.get(`/api/groups/${groupId}`)).body.group.name, 'CS 102');
  const secondTeacher = request.agent(app);
  await secondTeacher.post('/api/register').send({ name: 'Other Teacher', email: 'other@sdu.edu.kz', password }).expect(201);
  await secondTeacher.post(`/api/groups/${groupId}/rename`).send({ name: 'Stolen' }).expect(404);
  await secondTeacher.post(`/api/students/${studentId}/ungroup`).send({}).expect(403);
  await teacher.post(`/api/groups/${groupId}/students`).send({ student_id: 99999 }).expect(404);
});

test('assignments validate ownership, remain drafts, and are visible only to target students after publishing', async () => {
  const outsider = request.agent(server);
  await outsider.post('/api/register').send({ name: 'Assignment Outsider', email: 'assignmentoutsider@sdu.edu.kz', password }).expect(201);
  const outsiderGroup = await outsider.post('/api/groups').send({ name: 'Other course' }).expect(201);
  const futureDeadline = new Date(Date.now() + 86400000).toISOString();
  const draftInput = {
    title: 'Practical assignment',
    description: 'Complete the practical work and submit your results.',
    deadline: futureDeadline,
    groupId,
  };
  const validCriteria = [
    { title: 'Accuracy', description: 'Correctness of the result.', maxPoints: 60, position: 0 },
    { title: 'Evidence', description: null, maxPoints: 40, position: 1 },
  ];
  await student.post('/api/assignments').send(draftInput).expect(403);

  for (const invalid of [
    { ...draftInput, title: ' ' },
    { ...draftInput, description: '' },
    { ...draftInput, deadline: 'not-a-date' },
    { ...draftInput, deadline: '2000-01-01T00:00:00.000Z' },
    { ...draftInput, maxAttempts: 0 },
    { ...draftInput, maxAttempts: 2147483648 },
    { ...draftInput, groupId: 0 },
    { ...draftInput, groupIds: [groupId, groupId] },
    { ...draftInput, publish: true },
  ]) await teacher.post('/api/assignments').send(invalid).expect(400);

  await teacher.post('/api/assignments').send({
    ...draftInput,
    publish: true,
    criteria: [{ ...validCriteria[0], maxPoints: 80 }],
  }).expect(400);
  await teacher.post('/api/assignments').send({
    ...draftInput,
    publish: true,
    criteria: [
      { ...validCriteria[0], maxPoints: 50, position: 0 },
      { ...validCriteria[1], maxPoints: 50, position: 0 },
    ],
  }).expect(400);
  await teacher.post('/api/assignments').send({ ...draftInput, groupId: outsiderGroup.body.id }).expect(403);
  const created = await teacher.post('/api/assignments').send(draftInput).expect(201);
  const assignmentId = created.body.assignment.id;
  assert.equal(created.body.assignment.status, 'Draft');
  assert.equal(created.body.assignment.maxAttempts, 3);
  assert.equal(created.body.assignment.groups.length, 1);
  assert.equal(created.body.assignment.criteria.length, 0);
  await assert.rejects(db.query(
    'INSERT INTO checker_assignment_groups (assignment_id, group_id) VALUES (?, ?)',
    [assignmentId, outsiderGroup.body.id],
  ));
  assert.equal((await teacher.get('/api/assignments')).body.assignments.length, 1);
  await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'publish',
    ...draftInput,
    criteria: [],
  }).expect(400);
  await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'publish',
    ...draftInput,
    criteria: [{ ...validCriteria[0], maxPoints: 80 }],
  }).expect(400);
  await student.get('/api/assignments').expect(200, { assignments: [] });
  await student.get(`/api/assignments/${assignmentId}`).expect(404);
  await outsider.get(`/api/assignments/${assignmentId}`).expect(403);
  await outsider.patch(`/api/assignments/${assignmentId}`).send({ action: 'archive' }).expect(403);
  await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'update',
    ...draftInput,
    groupId: outsiderGroup.body.id,
    criteria: [],
  }).expect(403);

  const updatedDeadline = new Date(Date.now() + 172800000).toISOString();
  const updated = await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'update',
    ...draftInput,
    title: 'Updated practical assignment',
    deadline: updatedDeadline,
    maxAttempts: 2,
    groupId,
    criteria: validCriteria,
  }).expect(200);
  assert.equal(updated.body.assignment.title, 'Updated practical assignment');
  assert.equal(updated.body.assignment.maxAttempts, 2);
  assert.equal(updated.body.assignment.groups.length, 1);
  assert.equal(updated.body.assignment.criteria.length, 2);
  await teacher.patch(`/api/assignments/${assignmentId}`).send({ action: 'archive' }).expect(200)
    .then(result => assert.equal(result.body.assignment.status, 'Archived'));
  await teacher.delete(`/api/groups/${groupId}`).expect(409);
  assert.equal((await teacher.get(`/api/groups/${groupId}`)).body.group.name, 'CS 102');
  await teacher.patch(`/api/assignments/${assignmentId}`).send({ action: 'reopen' }).expect(400);
  await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'reopen',
    deadline: '2000-01-01T00:00:00.000Z',
  }).expect(400);
  const reopened = await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'reopen',
    deadline: updatedDeadline,
  }).expect(200);
  assert.equal(reopened.body.assignment.status, 'Draft');
  assert.equal(reopened.body.assignment.deadline, updatedDeadline);
  assert.equal(reopened.body.assignment.criteria.length, 2);
  await teacher.patch(`/api/assignments/${assignmentId}`).send({ action: 'reopen', deadline: updatedDeadline }).expect(409);

  const published = await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'publish',
    ...draftInput,
    title: 'Updated practical assignment',
    deadline: updatedDeadline,
    maxAttempts: 2,
    criteria: validCriteria,
  }).expect(200);
  assert.equal(published.body.assignment.status, 'Published');
  attemptAssignmentId = assignmentId;
  await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'archive',
  }).expect(409);
  await teacher.patch(`/api/assignments/${assignmentId}`).send({
    action: 'update',
    ...draftInput,
    criteria: validCriteria,
  }).expect(409);
  const visibleAssignments = await student.get('/api/assignments').expect(200);
  assert.equal(visibleAssignments.body.assignments.length, 1);
  assert.equal(visibleAssignments.body.assignments[0].id, assignmentId);
  assert.equal(visibleAssignments.body.assignments[0].groups.length, 1);
  assert.equal(String(visibleAssignments.body.assignments[0].groups[0].id), String(groupId));
  await student.get(`/api/assignments/${assignmentId}`).expect(200);
  await other.get('/api/assignments').expect(200, { assignments: [] });
  await other.get(`/api/assignments/${assignmentId}`).expect(404);
  const otherStudentId = (await other.get('/api/me')).body.user.id;
  await outsider.post(`/api/groups/${outsiderGroup.body.id}/students`).send({ student_id: otherStudentId }).expect(200);
  await other.get('/api/assignments').expect(200, { assignments: [] });
  await outsider.post(`/api/students/${otherStudentId}/ungroup`).send({}).expect(200);

  const createdPublished = await teacher.post('/api/assignments').send({
    ...draftInput,
    title: 'Published at creation',
    publish: true,
    criteria: [{ title: 'Complete', description: null, maxPoints: 100, position: 0 }],
  }).expect(201);
  assert.equal(createdPublished.body.assignment.status, 'Published');
  assert.equal(createdPublished.body.assignment.criteria.length, 1);
  assert.equal((await student.get('/api/assignments')).body.assignments.length, 2);
});

test('assignment submissions enforce membership, deadline, and attempt limits', async () => {
  const firstAnalysis = await student.post('/api/ocr').send({ image_data: 'mock' }).expect(200);
  const first = await student.post('/api/checks').send({
    assignment_id: attemptAssignmentId,
    file_name: 'attempt-one.png',
    analysis_id: firstAnalysis.body.analysis_id,
  }).expect(201);
  assert.equal(first.body.title, 'Updated practical assignment');
  assert.equal(first.body.attempt_number, 1);

  const visible = await student.get('/api/assignments').expect(200);
  const assignment = visible.body.assignments.find(item => item.id === attemptAssignmentId);
  assert.equal(assignment.attemptsUsed, 1);
  assert.equal(assignment.attemptsRemaining, 1);

  const concurrentAnalyses = await Promise.all([
    student.post('/api/ocr').send({ image_data: 'mock' }),
    student.post('/api/ocr').send({ image_data: 'mock' }),
  ]);
  const concurrentResults = await Promise.all(concurrentAnalyses.map(analysis =>
    student.post('/api/checks').send({
      assignment_id: attemptAssignmentId,
      file_name: 'attempt-two.png',
      analysis_id: analysis.body.analysis_id,
    }),
  ));
  assert.deepEqual(concurrentResults.map(result => result.status).sort(), [201, 409]);
  const rejectedIndex = concurrentResults.findIndex(result => result.status === 409);
  assert.notEqual(rejectedIndex, -1);
  const rejectedAnalysisId = concurrentAnalyses[rejectedIndex].body.analysis_id;
  assert.ok(await db.one('SELECT id FROM analysis_results WHERE id = ?', [rejectedAnalysisId]));
  const afterConcurrent = (await student.get('/api/assignments')).body.assignments
    .find(item => item.id === attemptAssignmentId);
  assert.equal(afterConcurrent.attemptsUsed, 2);
  assert.equal(afterConcurrent.attemptsRemaining, 0);

  const outsiderAnalysis = await other.post('/api/ocr').send({ image_data: 'mock' }).expect(200);
  await other.post('/api/checks').send({
    assignment_id: attemptAssignmentId,
    file_name: 'foreign.png',
    analysis_id: outsiderAnalysis.body.analysis_id,
  }).expect(404);

  const overdue = await teacher.post('/api/assignments').send({
    title: 'Overdue lab',
    description: 'Submit before the deadline.',
    deadline: new Date(Date.now() + 86400000).toISOString(),
    maxAttempts: 1,
    groupId,
    publish: true,
    criteria: [{ title: 'Complete', description: null, maxPoints: 100, position: 0 }],
  }).expect(201);
  await db.query('UPDATE checker_assignments SET deadline = ? WHERE id = ?', ['2000-01-01T00:00:00.000Z', overdue.body.assignment.id]);
  const overdueAnalysis = await student.post('/api/ocr').send({ image_data: 'mock' }).expect(200);
  await student.post('/api/checks').send({
    assignment_id: overdue.body.assignment.id,
    file_name: 'late.png',
    analysis_id: overdueAnalysis.body.analysis_id,
  }).expect(409);
});

test('analysis is bound to its student, stored server-side, and consumed once', async () => {
  await teacher.post('/api/ocr').send({ image_data: 'x' }).expect(403);
  const analysis = await student.post('/api/ocr').send({ image_data: 'mock image' }).expect(200);
  const payload = { title: 'Practical One', file_name: 'work.png', analysis_id: analysis.body.analysis_id, score: 0, feedback: 'forged' };
  await other.post('/api/checks').send(payload).expect(400);
  const saved = await student.post('/api/checks').send(payload).expect(201);
  checkId = saved.body.check_id;
  assert.equal(saved.body.score, 62);
  assert.notEqual(saved.body.feedback, 'forged');
  assert.equal(saved.body.attempt_number, 1);
  await student.post('/api/checks').send(payload).expect(400);
  const next = await student.post('/api/ocr').send({ image_data: 'mock' });
  const second = await student.post('/api/checks').send({ ...payload, title: 'practical one', analysis_id: next.body.analysis_id }).expect(201);
  assert.equal(second.body.attempt_number, 2);
  const expired = await student.post('/api/ocr').send({ image_data: 'mock' });
  await db.query("UPDATE analysis_results SET expires_at = '2000-01-01T00:00:00Z' WHERE id = ?", [expired.body.analysis_id]);
  await student.post('/api/checks').send({ ...payload, analysis_id: expired.body.analysis_id }).expect(400);
  assert.equal((await other.get(`/api/checks?student_id=${studentId}`)).body.checks.length, 0);
  const studentChecks = (await teacher.get(`/api/checks?student_id=${studentId}`)).body.checks;
  assert.equal(studentChecks.filter(check => check.assignment_id == null).length, 2);
});

test('grading validates whole numbers and updates student history', async () => {
  await student.post(`/api/checks/${checkId}/grade`).send({ grade: 99 }).expect(403);
  for (const grade of [-1, 101, 1.5, null, '80']) await teacher.post(`/api/checks/${checkId}/grade`).send({ grade }).expect(400);
  await teacher.post('/api/checks/99999/grade').send({ grade: 90 }).expect(404);
  await teacher.post(`/api/checks/${checkId}/grade`).send({ grade: 0 }).expect(200);
  const check = (await student.get('/api/checks')).body.checks.find(check => check.id === checkId);
  assert.equal(check.teacher_grade, 0); assert.equal(check.status, 'Graded');
  await teacher.post(`/api/students/${studentId}/ungroup`).send({}).expect(200);
  assert.equal((await teacher.get(`/api/groups/${groupId}`)).body.students.length, 0);
});

test('teachers only see, grade, and group students from their own groups', async () => {
  const stranger = request.agent(server);
  await stranger.post('/api/register').send({ name: 'Stranger Teacher', email: 'stranger@sdu.edu.kz', password }).expect(201);
  // The previous test removed the student from the group: nobody sees or grades the work.
  assert.equal((await teacher.get(`/api/checks?student_id=${studentId}`)).body.checks.length, 0);
  await teacher.post(`/api/checks/${checkId}/grade`).send({ grade: 50 }).expect(404);
  // The teacher adds the student back and regains access.
  await teacher.post(`/api/groups/${groupId}/students`).send({ student_id: studentId }).expect(200);
  assert.ok((await teacher.get(`/api/checks?student_id=${studentId}`)).body.checks.length > 0);
  await teacher.post(`/api/checks/${checkId}/grade`).send({ grade: 75 }).expect(200);
  // Another teacher can neither see, grade, nor take the student.
  const strangerGroup = await stranger.post('/api/groups').send({ name: 'Other group' }).expect(201);
  const strangerRoster = await stranger.get('/api/students').expect(200);
  assert.equal(strangerRoster.body.students.some(student => String(student.id) === String(studentId)), false);
  const ungroupedStudentId = (await other.get('/api/me')).body.user.id;
  assert.equal(strangerRoster.body.students.some(student => String(student.id) === String(ungroupedStudentId)), true);
  const ungroupedRoster = await stranger.get('/api/students?group_id=none').expect(200);
  assert.equal(ungroupedRoster.body.students.some(student => String(student.id) === String(studentId)), false);
  assert.equal(ungroupedRoster.body.students.some(student => String(student.id) === String(ungroupedStudentId)), true);
  await stranger.get(`/api/students?group_id=${groupId}`).expect(403);
  await teacher.get(`/api/students?group_id=${strangerGroup.body.id}`).expect(403);
  await teacher.get('/api/students?group_id=999999').expect(404);
  await stranger.post(`/api/groups/${strangerGroup.body.id}/students`).send({ student_id: ungroupedStudentId }).expect(200);
  assert.equal((await teacher.get('/api/students')).body.students.some(student => String(student.id) === String(ungroupedStudentId)), false);
  await stranger.post(`/api/students/${ungroupedStudentId}/ungroup`).send({}).expect(200);
  assert.equal((await stranger.get(`/api/checks?student_id=${studentId}`)).body.checks.length, 0);
  assert.equal((await stranger.get('/api/checks')).body.checks.length, 0);
  await stranger.post(`/api/checks/${checkId}/grade`).send({ grade: 10 }).expect(404);
  await stranger.post(`/api/groups/${strangerGroup.body.id}/students`).send({ student_id: studentId }).expect(403);
});

test('teachers delete only their own groups and the students become ungrouped', async () => {
  const outsider = request.agent(server);
  await outsider.post('/api/register').send({ name: 'Outsider Teacher', email: 'outsider@sdu.edu.kz', password }).expect(201);
  const temporary = await teacher.post('/api/groups').send({ name: 'Temporary' }).expect(201);
  await teacher.post(`/api/groups/${temporary.body.id}/students`).send({ student_id: studentId }).expect(200);
  await student.delete(`/api/groups/${temporary.body.id}`).expect(403);
  await outsider.delete(`/api/groups/${temporary.body.id}`).expect(404);
  await teacher.delete(`/api/groups/${temporary.body.id}`).expect(204);
  await teacher.delete(`/api/groups/${temporary.body.id}`).expect(404);
  assert.equal((await teacher.get('/api/groups')).body.groups.some(group => group.id === temporary.body.id), false);
  assert.equal((await student.get('/api/me')).body.user.group_id, null);
});
test('students see a new grade until they open their assignments', async () => {
  const findCheck = async () => (await student.get('/api/checks')).body.checks.find(check => check.id === checkId);
  await teacher.post(`/api/groups/${groupId}/students`).send({ student_id: studentId }).expect(200);
  await teacher.post(`/api/checks/${checkId}/grade`).send({ grade: 70 }).expect(200);
  assert.equal((await findCheck()).grade_seen_at, null);
  await teacher.post('/api/checks/seen').send({}).expect(403);
  await student.post('/api/checks/seen').send({}).expect(204);
  assert.ok((await findCheck()).grade_seen_at);
  await teacher.post(`/api/checks/${checkId}/grade`).send({ grade: 75 }).expect(200);
  assert.equal((await findCheck()).grade_seen_at, null);
});
test('concurrent submissions get sequential attempt numbers without losing writes', async () => {
  const analyses = await Promise.all([student.post('/api/ocr').send({ image_data: 'mock' }), student.post('/api/ocr').send({ image_data: 'mock' })]);
  const results = await Promise.all(analyses.map(result => student.post('/api/checks').send({ title: 'Concurrent', file_name: 'work.png', analysis_id: result.body.analysis_id }).expect(201)));
  assert.deepEqual(results.map(result => result.body.attempt_number).sort(), [1, 2]);
});

test('password reset expiry, single use, old session revocation, and logout', async () => {
  const forgotten = await request(app).post('/api/forgot-password').send({ email: '123@sdu.edu.kz' }).expect(200);
  const token = new URL(forgotten.body.development_reset_url).searchParams.get('token');
  await db.query("INSERT INTO password_resets (token_hash, student_id, expires_at) VALUES (?, ?, '2000-01-01T00:00:00Z')", [hashToken('expired'), studentId]);
  await request(app).post('/api/reset-password').send({ token: 'expired', password }).expect(400);
  await request(app).post('/api/reset-password').send({ token, password: 'new-password-123' }).expect(200);
  assert.equal((await student.get('/api/me')).body.user, null);
  await request(app).post('/api/reset-password').send({ token, password }).expect(400);
  await student.post('/api/login').send({ email: '123@sdu.edu.kz', password }).expect(401);
  await student.post('/api/login').send({ email: '123@sdu.edu.kz', password: 'new-password-123' }).expect(200);
  await student.post('/api/logout').send({}).expect(204);
  await student.get('/api/checks').expect(401);
  await request(app).post('/api/logout').send({}).expect(204);
});

test('request validation, source protection, and OCR validation', async () => {
  await request(app).post('/api/login').set('Origin', 'http://127.0.0.1:5173')
    .send({ email: '123@sdu.edu.kz', password: 'incorrect' }).expect(401);
  await request(app).post('/api/login').set('Origin', 'https://evil.example').send({ email: '123@sdu.edu.kz', password }).expect(403);
  await request(app).post('/api/login').set('Content-Type', 'application/json').send('{').expect(400);
  await request(app).get('/api/unknown').expect(404);
  await request(app).get('/checker.db').expect(404);
  await request(app).get('/server/app.js').expect(404);
  assert.throws(() => decodeImage('garbage'), /invalid/);
  assert.throws(() => decodeImage('data:image/png;base64,!!!!'), /invalid/);
  assert.equal(decodeImage('data:image/png;base64,YWJj').toString(), 'abc');
  assert.throws(() => normalizeAnalysis({ score: 'bad' }, 'text'), /invalid analysis/);
  assert.equal(normalizeAnalysis({ score: 20 }, 'text').chunks[0].text, 'text');
});
