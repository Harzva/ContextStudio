import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const [major,minor]=process.versions.node.split('.').map(Number);
if(major<22 || (major===22 && minor<13) || process.platform!=='darwin' || process.arch!=='arm64'){
  console.error('此包适用于 Apple 芯片 Mac 和 ARM64 版 Node.js 22.13 或更新版本。');
  process.exit(1);
}
const {Studio}=await import('contextstudio');
const {serve}=await import('./node_modules/contextstudio/lib/server.mjs');
const {url,server}=await serve(new Studio());
const link=new URL(url);
link.searchParams.set('page','report');
try{
  await promisify(execFile)('/usr/bin/open',[link.href]);
  console.log('ContextStudio 已在本机启动。浏览器打开期间请保留此窗口，按 Control+C 退出。');
}catch{
  console.error('未能打开默认浏览器。请检查本机默认浏览器设置。');
  server.close();
  process.exitCode=1;
}
