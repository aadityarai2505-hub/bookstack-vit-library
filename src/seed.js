import { transaction } from './database.js';

export function seed(db) {
  const now = new Date().toISOString();
  transaction(db, () => {
    const member = db.prepare('INSERT OR IGNORE INTO members (id, name, role) VALUES (?, ?, ?)');
    for (const row of [
      ['student-01', 'Harshil', 'student'], ['student-02', 'Meera', 'student'],
      ['faculty-01', 'Dr. Rao', 'faculty'], ['staff-01', 'Library Desk', 'staff']
    ]) member.run(...row);
    const book = db.prepare(`INSERT OR IGNORE INTO books
      (id, title, author, isbn, category, description, archived, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`);
    for (const row of [
      ['os-concepts', 'Operating System Concepts', 'Silberschatz, Galvin and Gagne', '9781119800361', 'Computer Science', 'An introduction to operating systems.'],
      ['database-systems', 'Database System Concepts', 'Silberschatz, Korth and Sudarshan', null, 'Computer Science', 'Database design and relational systems.'],
      ['engineering-maths', 'Engineering Mathematics', 'Library reference collection', null, 'Mathematics', 'A general engineering mathematics reference.']
    ]) book.run(...row, now, now);
    const copy = db.prepare("INSERT OR IGNORE INTO copies (id, book_id, barcode, status, created_at) VALUES (?, ?, ?, 'active', ?)");
    for (const row of [
      ['os-1', 'os-concepts', 'VIT-OS-001'], ['os-2', 'os-concepts', 'VIT-OS-002'],
      ['db-1', 'database-systems', 'VIT-DB-001'], ['math-1', 'engineering-maths', 'VIT-MA-001']
    ]) copy.run(...row, now);
  });
}
