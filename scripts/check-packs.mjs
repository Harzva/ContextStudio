import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const allowed={
 './packages/cli':/^(?:package\.json|README\.md|LICENSE|bin\/|lib\/|web\/)/,
 './packages/user-input-archive':/^(?:package\.json|README\.md|SKILL\.md|LICENSE|bin\/|src\/|plugin\/|web\/)/,
 './crates/kernel':/^(?:package\.json|README\.md|LICENSE|THIRD_PARTY_NOTICES\.txt|bin\/|lib\/|adapters\/)/
};
for(const [dir,re] of Object.entries(allowed)){
 if(!fs.existsSync(dir)) { console.log('SKIP optional local-only legacy staging '+dir); continue; }
 const args=['pack',dir,'--dry-run','--ignore-scripts','--offline','--json'];
 const command=process.env.npm_execpath?process.execPath:'npm';
 const [p]=JSON.parse(execFileSync(command,process.env.npm_execpath?[process.env.npm_execpath,...args]:args,{encoding:'utf8'}));
 for(const file of p.files){assert.match(file.path,re);assert.doesNotMatch(file.path,/(^|\/)(reports|\.env|node_modules|private|cache|evidence-pack\.json|profile-memory\.json)(\/|$)|\.(?:sqlite|db|jsonl)(?:$|\.)/i);}
 console.log(JSON.stringify({package:p.name,version:p.version,files:p.files.length,privatePaths:0}));
}
