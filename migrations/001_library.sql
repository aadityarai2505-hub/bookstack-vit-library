CREATE TABLE members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student', 'faculty', 'staff'))
) STRICT;
CREATE TABLE books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  isbn TEXT UNIQUE,
  category TEXT NOT NULL,
  description TEXT,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE copies (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id),
  barcode TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'maintenance', 'retired')),
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE loans (
  id TEXT PRIMARY KEY,
  copy_id TEXT NOT NULL REFERENCES copies(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  borrowed_at TEXT NOT NULL,
  due_at TEXT NOT NULL,
  returned_at TEXT,
  renewals INTEGER NOT NULL DEFAULT 0 CHECK (renewals >= 0)
) STRICT;
CREATE UNIQUE INDEX one_open_loan_per_copy ON loans(copy_id) WHERE returned_at IS NULL;
CREATE INDEX copies_book ON copies(book_id, status);
CREATE INDEX loans_member ON loans(member_id, returned_at);
CREATE INDEX loans_due ON loans(due_at) WHERE returned_at IS NULL;
