import { openDatabase, migrate } from '../src/database.js';
import { seed } from '../src/seed.js';
const db = openDatabase();
try { migrate(db); seed(db); console.log('BookStack demo catalogue is ready.'); } finally { db.close(); }
