import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Studio} from '../packages/cli/lib/studio.mjs';
import {fullTextAvailable,transaction} from '../packages/cli/lib/sqlite.mjs';
import {codexRows,jsonl} from './annual-fixture.mjs';

const kernel=createRequire(import.meta.url)('contextstudio-kernel');

// Exercise the no-module branch even on CI hosts with a complete SQLite.
// This test file runs in its own process and restores the method after use.
function noFTS(t) {
  const prepare=DatabaseSync.prototype.prepare;
  return t.mock.method(DatabaseSync.prototype,'prepare',function(sql,...args){
    return prepare.call(this,sql.includes('FROM pragma_module_list')?'SELECT 1 WHERE 0':sql,...args);
  });
}
async function setup(t) {
  const base=await fs.mkdtemp(join(await fs.realpath(tmpdir()),'cs-sql-test-'));
  t.after(()=>fs.rm(base,{recursive:true,force:true,maxRetries:4}));
  const home=join(base,'state'),logs=join(base,'sessions');
  const write=async (name,msg)=>jsonl(join(logs,name+'.jsonl'),
    codexRows(join(base,'example'),name,[['2026-03-16T12:00:00Z',msg]]));
  const studio=new Studio({home,kernel});
  const file=join(home,'view.sqlite');
  await write('first','继续 river_delta tokenless');
  await write('second','remove_offline');
  await studio.add(logs,{content:true});
  return {studio,file,logs};
}

test('unindexed mode keeps grants and deletions, then rebuilds both search indexes from surviving records',async t=>{
  const {studio,file,logs}=await setup(t);
  const probe=new DatabaseSync(':memory:');
  const canIndex=fullTextAvailable(probe);probe.close();
  const mock=noFTS(t);
  await studio.scan();
  const lookup=(q,includeText)=>studio.contextSearch(q,{kinds:['Evidence'],includeText});
  const options={includeText:true};
  assert.equal((await studio.query('river_delta')).inputs.length,0);
  assert.equal((await studio.query('river_delta',options)).inputs.length,1);
  assert.equal((await lookup('river_delta',false)).hits.length,0);
  assert.equal((await lookup('river_delta absent',true)).hits.length,1);
  assert.equal((await lookup('remove_offline',true)).hits.length,1);
  await fs.unlink(join(logs,'second.jsonl'));
  await studio.scan();
  assert.equal((await lookup('remove_offline',true)).hits.length,0);
  const before=await studio.report({annual:true,year:2026,includeCommands:true});
  assert.equal(before.sessions.userInputs,1);
  const db=new DatabaseSync(file);
  try{
    assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name IN ('fts','ctx_fts','ctx_search_row_delete')").get().n,0);
    assert.equal(db.prepare("SELECT value FROM ctx_meta WHERE key='ctx-fts-map-v2'").get(),undefined);
  }finally{db.close();}
  mock.mock.restore();
  // The sources need not be present for the backfill.
  await fs.rename(logs,logs+'-offline');
  assert.deepEqual(await studio.report({annual:true,year:2026,includeCommands:true}),before);
  assert.equal((await lookup('river_delta',true)).hits.length,1);
  assert.equal((await lookup('river_delta',false)).hits.length,0);
  if(canIndex){
    const db=new DatabaseSync(file);
    try{
      assert.equal(db.prepare("SELECT count(*) n FROM fts WHERE fts MATCH 'river'").get().n,1);
      assert.ok(db.prepare("SELECT count(*) n FROM ctx_fts WHERE ctx_fts MATCH 'river'").get().n>0);
      assert.equal(db.prepare("SELECT count(*) n FROM ctx_fts WHERE ctx_fts MATCH 'remove'").get().n,0);
      assert.equal(db.prepare('SELECT count(*) n FROM fts').get().n,1);
    }finally{db.close();}
  }
});

test('an incompatible reader leaves an existing full-text database unchanged',async t=>{
  const {studio,file}=await setup(t);
  await studio.scan();
  const db=new DatabaseSync(file);
  try{
    // An index marker on builds without FTS5 lets this guard run everywhere.
    if(!fullTextAvailable(db))db.exec('CREATE TABLE fts(id TEXT,text TEXT)');
  }finally{db.close();}
  const before=await fs.readFile(file);
  noFTS(t);
  await assert.rejects(studio.scan(),/requires SQLite FTS5/);
  await assert.rejects(studio.query('river'),/requires SQLite FTS5/);
  assert.deepEqual(await fs.readFile(file),before);
});

test('SQLite without isTransaction rolls back only the failed nested operation',()=>{
  const database=new DatabaseSync(':memory:');
  const db={exec:sql=>database.exec(sql)};
  try{
    db.exec('CREATE TABLE x(n INTEGER)');
    const values=()=>database.prepare('SELECT n FROM x ORDER BY n').all().map(r=>r.n);
    transaction(db,()=>{
      db.exec('INSERT INTO x VALUES(1)');
      assert.throws(()=>transaction(db,()=>{
        db.exec('INSERT INTO x VALUES(2)'); throw Error('undo inner');
      }),/undo inner/);
      assert.deepEqual(values(),[1]);
      transaction(db,()=>db.exec('INSERT INTO x VALUES(3)'));
    });
    assert.throws(()=>transaction(db,()=>{
      transaction(db,()=>db.exec('INSERT INTO x VALUES(4)')); throw Error('undo outer');
    }),/undo outer/);
    assert.deepEqual(values(),[1,3]);
  }finally{database.close();}
});
