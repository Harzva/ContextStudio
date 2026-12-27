// Offline, reproducible update from a trusted Context Wrapped checkout.
// Do not copy example.js, personal reports, event logs or the generator.
// The six adapted files in local/collectors are maintained separately. Review
// them against this revision when updating. Never overwrite them in this sync.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_WRAPPED_DIR,REQUIRED_ASSETS,OPTIONAL_DOCS_PRE_CHAPTERS} from '../packages/cli/lib/wrapped-bridge.mjs';

const version = 'v2.4.0', revision = '9ed44f5073af8590d1208999ba0fce3861a0e1fd';
const checkout = process.argv[2];
if (!checkout) throw Error('Usage: node scripts/sync-wrapped.mjs PATH_TO_CONTEXT_WRAPPED');
const files = ['LICENSE',...REQUIRED_ASSETS,...OPTIONAL_DOCS_PRE_CHAPTERS.map(name=>'docs/'+name)];
const source = files.map(file=>[file,execFileSync('git',['-C',checkout,'show',revision+':'+file])]);
for (const [file,bytes] of source) {
  const dest = path.join(DEFAULT_WRAPPED_DIR,file);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.writeFileSync(dest,bytes);
}
fs.writeFileSync(path.join(DEFAULT_WRAPPED_DIR,'SOURCE.txt'),[
  'Context Wrapped '+version+' (MIT)',
  'https://github.com/Harzva/context-wrapped/tree/'+revision,
  '',
  'Verbatim synced files (via scripts/sync-wrapped.mjs): LICENSE, docs/*, local/index.html, local/share.js',
  'Generated derived file (via scripts/sync-wrapped.mjs): local/movie-vocabulary.mjs (from local/insights.js)',
  'Locally adapted files (maintained separately under MIT, see LICENSE): local/collectors/classifier.js,',
  'local/collectors/redactor.js, local/collectors/sources/filter.js, local/collectors/sources/jsonl-agents.js,',
  'local/collectors/sources/sqlite-agents.js, local/collectors/sources/bot-studio.js','',
].join('\n'));
console.log('Synced',files.length,'reader files from',version);

// Only the pinned classifier, known labels and project sanitization are needed
// in the movie. No collectors, examples, source discovery or external renderer.
const insights = execFileSync('git',['-C',checkout,'show',revision+':local/insights.js'],{encoding:'utf8'});
function extract(start,stop) {
  const i=insights.indexOf('  '+start), j=insights.indexOf('  '+stop,i);
  if(i<0||j<i)throw Error('Unexpected Context Wrapped vocabulary');
  return insights.slice(i,j).replace(/^  /gm,'');
}
// The movie's two-line layout can fit longer basenames. Adapt only the
// length bound in this derived file, retaining all other upstream filters.
const projectRules = extract('const PROJECT_ALLOW_RE =','const PROJECT_DIR_PATTERNS =');
if (!projectRules.split('\n')[0].includes('{0,31}')) throw Error('Unexpected project name limit');
const vocabulary = [
  '// Generated from Context Wrapped '+version+' local/insights.js (MIT, see ../LICENSE).',
  '// Run scripts/sync-wrapped.mjs to regenerate.',
  extract('const intents =','const phrases ='),
  extract('const tools =','const familyIndex ='),
  extract('const domains =','const wordGroups ='),
  extract('const lexicon =','const kwSet ='),
  '// Movie captions allow 48 characters. The original report still uses 32.',
  projectRules.replace('{0,31}', '{0,47}'),
  extract('const keys =','function cloud('),
  extract('const mask =','function classify('),
  'export { domains, intents, keywords, lexicon, mask, models, sanitizeProject, tools, topics };','',
].join('\n');
fs.writeFileSync(path.join(DEFAULT_WRAPPED_DIR,'local/movie-vocabulary.mjs'),vocabulary);
