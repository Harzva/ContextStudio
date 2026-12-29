#!/usr/bin/env node
import {pathToFileURL} from 'node:url';
import {runXiaomoshu} from '../packages/cli/lib/xiaomoshu.mjs';

export {listReports, prepare} from '../packages/cli/lib/xiaomoshu.mjs';

if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runXiaomoshu(process.argv.slice(2), 'node scripts/xiaomoshu.mjs');
}
