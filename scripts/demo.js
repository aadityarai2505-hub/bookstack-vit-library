import { pathToFileURL } from 'node:url';
import { openDatabase, migrate } from '../src/database.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';

// Run against a temporary library so the demo won't change saved loans.
export async function runDemo(log = console.log) {
  const db = openDatabase(':memory:');
  let server;
  try {
    migrate(db); seed(db);
    server = createApp(db);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    async function request(method, path, user, body) {
      const headers = {};
      if (user) headers['X-User-Id'] = user;
      if (body) headers['Content-Type'] = 'application/json';
      const response = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || 'Request failed.');
      return result;
    }
    const catalogue = await request('GET', '/books?q=Operating%20System');
    const book = catalogue.items[0];
    log('1. Harshil finds ' + book.title + '. Copies available: ' + book.availableCopies + '.');
    const loan = await request('POST', '/loans', 'student-01', { bookId: book.id });
    log('2. Harshil borrows a copy. Due: ' + loan.dueAt.slice(0, 10) + '.');
    const current = await request('GET', '/me/loans', 'student-01');
    log('3. Current loans: ' + current.page.total + '.');
    await request('POST', '/loans/' + loan.id + '/return', 'student-01');
    const history = await request('GET', '/me/loans?state=history', 'student-01');
    log('4. Harshil returns the book. History entries: ' + history.page.total + '.');
    const summary = await request('GET', '/staff/summary', 'staff-01');
    log('5. Library staff see ' + summary.available + ' available copies.');
    log('\nDemo finished. The temporary database is closed.');
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    db.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runDemo().catch(error => { console.error('Demo failed: ' + error.message); process.exitCode = 1; });
}
