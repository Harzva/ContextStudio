// Some Node.js builds include node:sqlite without the FTS5 module. Probe
// each connection once. Never change an existing index whose virtual tables
// this SQLite cannot maintain, including deletions when a grant is revoked.
const searchModules = new WeakMap();
export function fullTextAvailable(db) {
  if (!searchModules.has(db)) {
    const indexed = !!db.prepare("SELECT 1 FROM pragma_module_list WHERE name='fts5'").get();
    if (!indexed && db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name IN ('fts','ctx_fts')").get()) {
      throw Error('This index requires SQLite FTS5. Reopen it with a compatible Node.js build, e.g. Node.js 24.16.0.');
    }
    searchModules.set(db, indexed);
  }
  return searchModules.get(db);
}

let savepointSeq = 0;
export function transaction(db, fn) {
  // Older node:sqlite builds do not expose isTransaction. A SAVEPOINT
  // works both inside another writer and as the outermost transaction.
  const sp = db.isTransaction === false ? null : 'ctx_sp_' + (++savepointSeq);
  db.exec(sp ? 'SAVEPOINT ' + sp : 'BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec(sp ? 'RELEASE ' + sp : 'COMMIT');
    return value;
  } catch (err) {
    try {
      if (sp) {
        db.exec('ROLLBACK TO ' + sp);
        db.exec('RELEASE ' + sp);
      } else {
        db.exec('ROLLBACK');
      }
    } catch { /* Preserve the error that caused the rollback. */ }
    throw err;
  }
}
