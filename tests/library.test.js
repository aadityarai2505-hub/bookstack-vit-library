import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, migrate } from '../src/database.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';

async function fixture(t) {
  const db = openDatabase(':memory:');
  migrate(db); migrate(db); seed(db); seed(db);
  let time = new Date('2030-01-01T09:00:00.000Z');
  const server = createApp(db, { clock: () => new Date(time) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function call(method, path, user, body) {
    const headers = {};
    if (user) headers['X-User-Id'] = user;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  return { call, advance: days => { time = new Date(time.getTime() + days * 86400000); } };
}

test('catalogue search, availability and pagination', async t => {
  const { call } = await fixture(t);
  const result = await call('GET', '/books?q=operating&available=true&limit=1');
  assert.equal(result.status, 200);
  assert.equal(result.body.items[0].availableCopies, 2);
  assert.equal(result.body.page.total, 1);
  assert.equal((await call('GET', '/books?category=Mathematics')).body.items.length, 1);
  assert.equal((await call('GET', '/books?limit=0')).status, 400);
  assert.equal((await call('GET', '/books?available=maybe')).status, 400);
  assert.equal((await call('GET', '/books/missing')).status, 404);
  assert.equal((await call('GET', '/openapi.json')).body.openapi, '3.0.3');
});

test('borrowing, duplicate protection, renewal, return and history', async t => {
  const { call } = await fixture(t);
  const loan = await call('POST', '/loans', 'student-01', { bookId: 'os-concepts' });
  assert.equal(loan.status, 201);
  assert.equal(loan.body.status, 'borrowed');
  assert.equal((await call('GET', '/books/os-concepts')).body.availableCopies, 1);
  assert.equal((await call('POST', '/loans', 'student-01', { bookId: 'os-concepts' })).body.error.code, 'ALREADY_BORROWED');
  const path = '/loans/' + loan.body.id;
  const renewed = await call('POST', path + '/renew', 'student-01');
  assert.equal(renewed.body.renewals, 1);
  assert.equal(Date.parse(renewed.body.dueAt) - Date.parse(loan.body.dueAt), 14 * 86400000);
  assert.equal((await call('POST', path + '/renew', 'student-01')).body.error.code, 'RENEWAL_LIMIT');
  assert.equal((await call('POST', path + '/return', 'student-01')).body.status, 'returned');
  assert.equal((await call('POST', path + '/return', 'student-01')).status, 409);
  assert.equal((await call('GET', '/me/loans', 'student-01')).body.page.total, 0);
  assert.equal((await call('GET', '/me/loans?state=history', 'student-01')).body.page.total, 1);
  assert.equal((await call('GET', '/books/os-concepts')).body.availableCopies, 2);
});

test('only one borrower gets the last copy', async t => {
  const { call } = await fixture(t);
  const results = await Promise.all(['student-01','student-02'].map(user =>
    call('POST', '/loans', user, { bookId: 'database-systems' })));
  assert.deepEqual(results.map(r => r.status).sort(), [201,409]);
  assert.equal((await call('GET', '/books/database-systems')).body.availableCopies, 0);
  const unavailable = await call('GET', '/books?available=false');
  assert.ok(unavailable.body.items.some(b => b.id === 'database-systems'));
});

test('overdue loans appear in staff reports and cannot be renewed', async t => {
  const { call, advance } = await fixture(t);
  const loan = await call('POST', '/loans', 'student-01', { bookId: 'os-concepts' });
  advance(15);
  assert.equal((await call('GET', '/me/loans', 'student-01')).body.items[0].status, 'overdue');
  assert.equal((await call('POST', '/loans/' + loan.body.id + '/renew', 'student-01')).body.error.code, 'OVERDUE');
  assert.equal((await call('GET', '/staff/loans?state=overdue', 'staff-01')).body.page.total, 1);
  assert.equal((await call('GET', '/staff/summary', 'staff-01')).body.overdue, 1);
  const returned = await call('POST', '/loans/' + loan.body.id + '/return', 'staff-01');
  assert.equal(returned.status, 200);
  assert.equal(returned.body.returnedBy, 'staff-01');
  assert.equal((await call('GET', '/staff/summary', 'staff-01')).body.overdue, 0);
});

test('staff manage books and copies with validation and archive rules', async t => {
  const { call } = await fixture(t);
  const fields = { title: 'Algorithms Lab', author: 'Library team', category: 'Computer Science', isbn: '9780306406157' };
  assert.equal((await call('POST', '/books', 'student-01', fields)).status, 403);
  assert.equal((await call('POST', '/books', 'staff-01', { ...fields, isbn: '123' })).status, 400);
  const book = await call('POST', '/books', 'staff-01', fields);
  assert.equal(book.status, 201);
  assert.equal((await call('POST', '/books', 'staff-01', fields)).body.error.code, 'DUPLICATE_ISBN');
  const path = '/books/' + book.body.id;
  const copy = await call('POST', path + '/copies', 'staff-01', { barcode: 'vit-test-1' });
  assert.equal(copy.body.barcode, 'VIT-TEST-1');
  assert.equal((await call('POST', path + '/copies', 'staff-01', { barcode: 'VIT-TEST-1' })).status, 409);
  await call('PATCH', '/copies/' + copy.body.id, 'staff-01', { status: 'maintenance' });
  assert.equal((await call('POST', '/loans', 'student-01', { bookId: book.body.id })).body.error.code, 'NO_COPY');
  await call('PATCH', '/copies/' + copy.body.id, 'staff-01', { status: 'active' });
  await call('PATCH', path, 'staff-01', { archived: true });
  assert.equal((await call('GET', path)).status, 404);
  assert.equal((await call('GET', path, 'staff-01')).body.archived, true);
  assert.equal((await call('GET', '/books?includeArchived=true', 'student-01')).status, 403);
  assert.equal((await call('GET', '/books?includeArchived=true', 'staff-01')).body.page.total, 4);
});

test('members can only access their own loans and staff cannot change an on-loan copy', async t => {
  const { call } = await fixture(t);
  assert.equal((await call('GET', '/me')).status, 401);
  assert.equal((await call('POST', '/loans', 'staff-01', { bookId: 'os-concepts' })).status, 403);
  const loan = await call('POST', '/loans', 'student-01', { bookId: 'os-concepts' });
  const path = '/loans/' + loan.body.id;
  assert.equal((await call('GET', path, 'student-02')).status, 403);
  assert.equal((await call('POST', path + '/return', 'student-02')).status, 403);
  assert.equal((await call('GET', '/staff/loans', 'student-01')).status, 403);
  assert.equal((await call('PATCH', '/copies/' + loan.body.copyId, 'staff-01', { status: 'retired' })).body.error.code, 'COPY_ON_LOAN');
  assert.equal((await call('GET', path, 'staff-01')).status, 200);
});

test('faculty policy and student borrowing limit', async t => {
  const { call } = await fixture(t);
  const faculty = await call('POST', '/loans', 'faculty-01', { bookId: 'os-concepts' });
  assert.equal(Date.parse(faculty.body.dueAt) - Date.parse(faculty.body.borrowedAt), 28 * 86400000);
  for (const bookId of ['os-concepts','database-systems','engineering-maths']) {
    assert.equal((await call('POST', '/loans', 'student-01', { bookId })).status, 201);
  }
  const book = await call('POST', '/books', 'staff-01', { title:'Extra', author:'Team', category:'General' });
  await call('POST', '/books/' + book.body.id + '/copies', 'staff-01', { barcode:'EXTRA-1' });
  assert.equal((await call('POST', '/loans', 'student-01', { bookId:book.body.id })).body.error.code, 'LOAN_LIMIT');
});
