import { openDatabase, migrate } from '../src/database.js';
const db = openDatabase();
try { migrate(db); console.log('Library migrations applied.'); } finally { db.close(); }
