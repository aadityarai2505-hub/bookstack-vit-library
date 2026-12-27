import { randomUUID } from 'node:crypto';
import { transaction } from './database.js';
import { fail } from './errors.js';

const POLICIES = { student: { days: 14, limit: 3 }, faculty: { days: 28, limit: 5 } };
const bookFields = ['title', 'author', 'isbn', 'category', 'description', 'archived'];
const copyStates = ['active', 'maintenance', 'retired'];
function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'VALIDATION', 'Expected a JSON object.');
}
function only(value, allowed) {
  object(value);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(400, 'VALIDATION', 'Unknown field: ' + key);
}
function text(value, name, max, optional = false) {
  if (optional && (value === null || value === '')) return null;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    fail(400, 'VALIDATION', name + ' must be a non-empty string of at most ' + max + ' characters.');
  }
  return value.trim();
}
function isbn(value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string') fail(400, 'VALIDATION', 'ISBN must be a string.');
  const clean = value.replace(/[\s-]/g, '').toUpperCase();
  let valid = false;
  if (/^97[89]\d{10}$/.test(clean)) {
    valid = [...clean].reduce((sum, n, i) => sum + Number(n) * (i % 2 ? 3 : 1), 0) % 10 === 0;
  } else if (/^\d{9}[\dX]$/.test(clean)) {
    valid = [...clean].reduce((sum, n, i) => sum + (n === 'X' ? 10 : Number(n)) * (10 - i), 0) % 11 === 0;
  }
  if (!valid) fail(400, 'VALIDATION', 'ISBN must be a valid ISBN-10 or ISBN-13.');
  return clean;
}
function normalizeBook(input, current = {}) {
  only(input, bookFields);
  const result = { ...current };
  for (const [key, max] of [['title',200],['author',200],['category',80],['description',3000]]) {
    if (Object.hasOwn(input, key)) result[key] = text(input[key], key, max, key === 'description');
  }
  if (Object.hasOwn(input, 'isbn')) result.isbn = isbn(input.isbn);
  if (Object.hasOwn(input, 'archived')) {
    if (typeof input.archived !== 'boolean') fail(400, 'VALIDATION', 'archived must be a boolean.');
    result.archived = input.archived;
  }
  for (const key of ['title','author','category']) if (!result[key]) fail(400, 'VALIDATION', key + ' is required.');
  return result;
}
function paging(query) {
  function number(key, fallback, min, max) {
    const value = query.get(key);
    if (value === null) return fallback;
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) fail(400, 'VALIDATION', 'Invalid ' + key + '.');
    return Number(value);
  }
  return { limit: number('limit', 20, 1, 100), offset: number('offset', 0, 0, 1000000) };
}
const bookSelect = `SELECT b.*,
  (SELECT COUNT(*) FROM copies c WHERE c.book_id=b.id AND c.status!='retired') AS copy_count,
  (SELECT COUNT(*) FROM copies c WHERE c.book_id=b.id AND c.status='active'
    AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.copy_id=c.id AND l.returned_at IS NULL)) AS available_count
  FROM books b`;
const bookView = row => row && ({
  id: row.id, title: row.title, author: row.author, isbn: row.isbn, category: row.category,
  description: row.description, archived: !!row.archived, copyCount: row.copy_count,
  availableCopies: row.available_count, canBorrow: !row.archived && row.available_count > 0,
  createdAt: row.created_at, updatedAt: row.updated_at
});
const copyView = row => ({ id: row.id, bookId: row.book_id, barcode: row.barcode, status: row.status, onLoan: !!row.on_loan });
const loanSelect = `SELECT l.*, c.barcode, c.book_id, b.title, m.name AS member_name
  FROM loans l JOIN copies c ON c.id=l.copy_id JOIN books b ON b.id=c.book_id
  JOIN members m ON m.id=l.member_id`;

export function createLibrary(db, clock = () => new Date()) {
  const now = () => clock().toISOString();
  const member = id => id ? db.prepare('SELECT id, name, role FROM members WHERE id=?').get(id) : null;
  function staff(actor) {
    if (actor.role !== 'staff') fail(403, 'STAFF_REQUIRED', 'Library staff access is required.');
  }
  function borrower(actor) {
    if (!POLICIES[actor.role]) fail(403, 'BORROWER_REQUIRED', 'Only students and faculty can borrow books.');
    return POLICIES[actor.role];
  }
  function book(id) {
    const result = bookView(db.prepare(bookSelect + ' WHERE b.id=?').get(id));
    if (!result) fail(404, 'NOT_FOUND', 'Book not found.');
    return result;
  }
  function visibleBook(id, actor) {
    const result = book(id);
    if (result.archived && actor?.role !== 'staff') fail(404, 'NOT_FOUND', 'Book not found.');
    return result;
  }
  function books(query, actor) {
    const page = paging(query), clauses = [], args = [];
    const archived = query.get('includeArchived');
    if (archived !== null && !['true','false'].includes(archived)) fail(400, 'VALIDATION', 'includeArchived must be true or false.');
    if (archived === 'true') {
      if (!actor) fail(401, 'IDENTITY_REQUIRED', 'Provide a known X-User-Id.');
      staff(actor);
    } else clauses.push('b.archived=0');
    if (query.get('q')) { clauses.push("instr(lower(b.title || ' ' || b.author || ' ' || coalesce(b.isbn,'')), lower(?)) > 0"); args.push(query.get('q').slice(0, 200)); }
    if (query.get('category')) { clauses.push('lower(b.category)=lower(?)'); args.push(query.get('category').slice(0, 80)); }
    const available = query.get('available');
    if (available !== null && !['true','false'].includes(available)) fail(400, 'VALIDATION', 'available must be true or false.');
    const hasCopy = `EXISTS (SELECT 1 FROM copies c WHERE c.book_id=b.id AND c.status='active'
      AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.copy_id=c.id AND l.returned_at IS NULL))`;
    if (available === 'true') clauses.push('b.archived=0 AND ' + hasCopy);
    if (available === 'false') clauses.push('(b.archived=1 OR NOT ' + hasCopy + ')');
    const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
    const total = db.prepare('SELECT COUNT(*) AS n FROM books b' + where).get(...args).n;
    const items = db.prepare(bookSelect + where + ' ORDER BY b.title, b.id LIMIT ? OFFSET ?').all(...args, page.limit, page.offset).map(bookView);
    return { items, page: { ...page, total } };
  }
  function uniqueIsbn(value, id = '') {
    if (value && db.prepare('SELECT 1 FROM books WHERE isbn=? AND id!=?').get(value, id)) {
      fail(409, 'DUPLICATE_ISBN', 'A book with this ISBN already exists.');
    }
  }
  function addBook(actor, input) {
    staff(actor);
    return transaction(db, () => {
      const data = normalizeBook(input);
      if (data.archived) fail(400, 'VALIDATION', 'New books cannot be archived.');
      uniqueIsbn(data.isbn);
      const id = randomUUID(), stamp = now();
      db.prepare('INSERT INTO books (id,title,author,isbn,category,description,archived,created_at,updated_at) VALUES (?,?,?,?,?,?,0,?,?)')
        .run(id, data.title, data.author, data.isbn ?? null, data.category, data.description ?? null, stamp, stamp);
      return book(id);
    });
  }
  function editBook(actor, id, input) {
    staff(actor);
    return transaction(db, () => {
      const data = normalizeBook(input, book(id));
      uniqueIsbn(data.isbn, id);
      db.prepare('UPDATE books SET title=?,author=?,isbn=?,category=?,description=?,archived=?,updated_at=? WHERE id=?')
        .run(data.title, data.author, data.isbn ?? null, data.category, data.description ?? null, Number(data.archived), now(), id);
      return book(id);
    });
  }
  function copy(id) {
    const row = db.prepare(`SELECT c.*, EXISTS(SELECT 1 FROM loans l WHERE l.copy_id=c.id AND l.returned_at IS NULL) AS on_loan
      FROM copies c WHERE c.id=?`).get(id);
    if (!row) fail(404, 'NOT_FOUND', 'Copy not found.');
    return copyView(row);
  }
  function addCopy(actor, bookId, input) {
    staff(actor); only(input, ['barcode']);
    const barcode = text(input.barcode, 'barcode', 40).toUpperCase();
    return transaction(db, () => {
      if (book(bookId).archived) fail(409, 'BOOK_ARCHIVED', 'Restore the book before adding copies.');
      if (db.prepare('SELECT 1 FROM copies WHERE barcode=?').get(barcode)) fail(409, 'DUPLICATE_BARCODE', 'This barcode is already in use.');
      const id = randomUUID();
      db.prepare("INSERT INTO copies (id,book_id,barcode,status,created_at) VALUES (?,?,?,'active',?)").run(id, bookId, barcode, now());
      return copy(id);
    });
  }
  function copies(actor, bookId) {
    staff(actor); book(bookId);
    return db.prepare(`SELECT c.*, EXISTS(SELECT 1 FROM loans l WHERE l.copy_id=c.id AND l.returned_at IS NULL) AS on_loan
      FROM copies c WHERE c.book_id=? ORDER BY c.barcode`).all(bookId).map(copyView);
  }
  function editCopy(actor, id, input) {
    staff(actor); only(input, ['status']);
    if (!copyStates.includes(input.status)) fail(400, 'VALIDATION', 'Choose active, maintenance or retired.');
    return transaction(db, () => {
      const found = copy(id);
      if (found.onLoan) fail(409, 'COPY_ON_LOAN', 'Return the copy before changing its status.');
      if (found.status === 'retired' && input.status !== 'retired') fail(409, 'COPY_RETIRED', 'A retired copy cannot be restored.');
      db.prepare('UPDATE copies SET status=? WHERE id=?').run(input.status, id);
      return copy(id);
    });
  }
  function loanView(row) {
    if (!row) return null;
    return {
      id: row.id, bookId: row.book_id, title: row.title, copyId: row.copy_id, barcode: row.barcode,
      memberId: row.member_id, memberName: row.member_name, borrowedAt: row.borrowed_at,
      dueAt: row.due_at, returnedAt: row.returned_at, returnedBy: row.returned_by, renewals: row.renewals,
      status: row.returned_at ? 'returned' : row.due_at <= now() ? 'overdue' : 'borrowed'
    };
  }
  function loan(id) {
    const result = loanView(db.prepare(loanSelect + ' WHERE l.id=?').get(id));
    if (!result) fail(404, 'NOT_FOUND', 'Loan not found.');
    return result;
  }
  function getLoan(actor, id) {
    const found = loan(id);
    if (actor.role !== 'staff' && found.memberId !== actor.id) fail(403, 'NOT_OWNER', 'You cannot view this loan.');
    return found;
  }
  function borrow(actor, input) {
    const policy = borrower(actor); only(input, ['bookId']);
    const bookId = text(input.bookId, 'bookId', 100);
    return transaction(db, () => {
      const found = visibleBook(bookId, actor);
      if (found.archived) fail(409, 'BOOK_ARCHIVED', 'This book is archived.');
      const existing = db.prepare(`SELECT 1 FROM loans l JOIN copies c ON c.id=l.copy_id
        WHERE l.member_id=? AND c.book_id=? AND l.returned_at IS NULL`).get(actor.id, bookId);
      if (existing) fail(409, 'ALREADY_BORROWED', 'You already have a copy of this book.');
      const count = db.prepare('SELECT COUNT(*) AS n FROM loans WHERE member_id=? AND returned_at IS NULL').get(actor.id).n;
      if (count >= policy.limit) fail(409, 'LOAN_LIMIT', 'You have reached your borrowing limit.');
      const available = db.prepare(`SELECT c.id FROM copies c WHERE c.book_id=? AND c.status='active'
        AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.copy_id=c.id AND l.returned_at IS NULL) ORDER BY c.barcode LIMIT 1`).get(bookId);
      if (!available) fail(409, 'NO_COPY', 'No copies are currently available.');
      const id = randomUUID(), stamp = now();
      const due = new Date(Date.parse(stamp) + policy.days * 86400000).toISOString();
      db.prepare('INSERT INTO loans (id,copy_id,member_id,borrowed_at,due_at) VALUES (?,?,?,?,?)').run(id, available.id, actor.id, stamp, due);
      return loan(id);
    });
  }
  function returnLoan(actor, id) {
    return transaction(db, () => {
      const found = loan(id);
      if (actor.role !== 'staff' && found.memberId !== actor.id) fail(403, 'NOT_OWNER', 'You cannot return this loan.');
      if (found.returnedAt) fail(409, 'ALREADY_RETURNED', 'This copy has already been returned.');
      db.prepare('UPDATE loans SET returned_at=?, returned_by=? WHERE id=?').run(now(), actor.id, id);
      return loan(id);
    });
  }
  function renew(actor, id) {
    const policy = borrower(actor);
    return transaction(db, () => {
      const found = loan(id);
      if (found.memberId !== actor.id) fail(403, 'NOT_OWNER', 'You can only renew your own loan.');
      if (found.returnedAt) fail(409, 'ALREADY_RETURNED', 'This copy has already been returned.');
      if (found.status === 'overdue') fail(409, 'OVERDUE', 'Overdue loans cannot be renewed.');
      if (found.renewals >= 1) fail(409, 'RENEWAL_LIMIT', 'This loan has already been renewed.');
      const due = new Date(Date.parse(found.dueAt) + policy.days * 86400000).toISOString();
      db.prepare('UPDATE loans SET due_at=?, renewals=renewals+1 WHERE id=?').run(due, id);
      return loan(id);
    });
  }
  function loans(actor, query, staffView = false) {
    if (staffView) staff(actor);
    const page = paging(query), clauses = [], args = [];
    if (!staffView) { clauses.push('l.member_id=?'); args.push(actor.id); }
    const state = query.get('state') || (staffView ? 'active' : 'current');
    const allowed = staffView ? ['active','overdue','returned','all'] : ['current','history','all'];
    if (!allowed.includes(state)) fail(400, 'VALIDATION', 'Invalid loan state.');
    if (['active','current','overdue'].includes(state)) clauses.push('l.returned_at IS NULL');
    if (['returned','history'].includes(state)) clauses.push('l.returned_at IS NOT NULL');
    if (state === 'overdue') { clauses.push('l.due_at<=?'); args.push(now()); }
    if (staffView && query.get('memberId')) { clauses.push('l.member_id=?'); args.push(query.get('memberId')); }
    if (staffView && query.get('bookId')) { clauses.push('c.book_id=?'); args.push(query.get('bookId')); }
    const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
    const total = db.prepare('SELECT COUNT(*) AS n FROM loans l JOIN copies c ON c.id=l.copy_id' + where).get(...args).n;
    const items = db.prepare(loanSelect + where + ' ORDER BY l.borrowed_at DESC, l.id LIMIT ? OFFSET ?')
      .all(...args, page.limit, page.offset).map(loanView);
    return { items, page: { ...page, total } };
  }
  function summary(actor) {
    staff(actor);
    const count = sql => db.prepare(sql).get().n;
    return {
      books: count('SELECT COUNT(*) AS n FROM books WHERE archived=0'),
      copies: count("SELECT COUNT(*) AS n FROM copies WHERE status!='retired'"),
      available: count(`SELECT COUNT(*) AS n FROM copies c JOIN books b ON b.id=c.book_id WHERE c.status='active' AND b.archived=0
        AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.copy_id=c.id AND l.returned_at IS NULL)`),
      onLoan: count('SELECT COUNT(*) AS n FROM loans WHERE returned_at IS NULL'),
      overdue: db.prepare('SELECT COUNT(*) AS n FROM loans WHERE returned_at IS NULL AND due_at<=?').get(now()).n
    };
  }
  return { member, book: visibleBook, books, addBook, editBook, addCopy, copies, editCopy, getLoan, borrow, returnLoan, renew, loans, summary };
}
