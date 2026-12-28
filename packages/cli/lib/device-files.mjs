// A private, per-year exchange directory. It is never a publication source.
// Anyone holding both the key and the files can read their activity patterns.
import {createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, mkdir, open, readdir, rename, unlink, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {basename, join, resolve} from 'node:path';

export class DeviceError extends Error {}
const invalid = () => { throw new DeviceError('多机文件缺失、损坏或不属于同一组。请从同一份私人目录重新同步，保留原来的 group.key。'); };
const maxFile=64*1024*1024;
const fresh=()=>randomBytes(32).toString('hex');
const isKey=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const idName=/^device-[0-9a-f]{16}\.csdevice$/;
const writeOptions={mode:0o600,flag:'wx'};
const privateDir=async dir=>{
  await mkdir(dir,{mode:0o700,recursive:true});
  if(!(await lstat(dir)).isDirectory())invalid();
};
async function readRegular(file,limit) {
  const before=await lstat(file);
  if(!before.isFile() || before.size>limit || before.size===0 || before.nlink>1)invalid();
  const fd=await open(file,constants.O_RDONLY | (constants.O_NOFOLLOW??0) | (constants.O_NONBLOCK??0));
  try{
    const stat=await fd.stat();
    if(!stat.isFile() || stat.ino!==before.ino || stat.dev!==before.dev || stat.size!==before.size)invalid();
    const buf=Buffer.alloc(stat.size);
    let off=0;
    while(off<buf.length){
      const {bytesRead}=await fd.read(buf,off,buf.length-off,off);
      if(!bytesRead)invalid();
      off+=bytesRead;
    }
    if((await fd.stat()).size!==off)invalid();
    return buf;
  }finally{await fd.close();}
}
function aad(group,id) {
  return Buffer.from(JSON.stringify(['ContextStudio/1',group.year,group.timeZone,id]));
}
function encode(group,packet) {
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',group.fileKey,nonce);
  cipher.setAAD(aad(group,packet.id));
  const data=Buffer.concat([cipher.update(JSON.stringify(packet),'utf8'),cipher.final()]);
  if(data.length+28>maxFile)throw new DeviceError('单台设备的统计包超过 64 MiB。请缩小采集来源范围。');
  return Buffer.concat([nonce,cipher.getAuthTag(),data]);
}
function decode(group,id,content) {
  if(content.length<=28)invalid();
  try{
    const decipher=createDecipheriv('aes-256-gcm',group.fileKey,content.subarray(0,12));
    decipher.setAAD(aad(group,id));
    decipher.setAuthTag(content.subarray(12,28));
    const packet=JSON.parse(Buffer.concat([decipher.update(content.subarray(28)),decipher.final()]).toString('utf8'));
    if(packet.id!==id)invalid();
    return packet;
  }catch{invalid();}
}

// A random private per-profile value makes repeated scans replace this device.
// No OS account, hostname, MAC address or hardware identifier is read.
async function localId(group,profile) {
  const dir=join(profile,'.contextstudio-devices');
  await privateDir(dir);
  const file=join(dir,'local.key');
  try{await writeFile(file,fresh(),writeOptions);}
  catch(e){if(e.code!=='EEXIST')throw e;}
  const value=(await readRegular(file,128)).toString('utf8');
  if(!isKey(value))invalid();
  return 'device-'+group.sign('device',value).slice(0,16);
}
function entries(files){
  const packs=files.filter(f=>/\.csdevice$/i.test(f));
  if(packs.length>32 || packs.some(f=>!idName.test(f)))invalid();
  return packs.sort();
}
export async function openDeviceFolder({directory,year,local=false,profile=homedir()}) {
  if(typeof directory!=='string'||!directory.trim()||!Number.isInteger(year)||year<2000||year>2099)
    throw new DeviceError('请指定私人目录和 2000 至 2099 之间的年份。');
  const name='ContextStudio-private-'+year;
  const root=resolve(directory);
  const nested=/^ContextStudio-private-(\d{4})$/i.exec(basename(root));
  if(nested && (Number(nested[1])!==year||basename(root)!==name))
    throw new DeviceError('私人文件夹名称和年份不匹配。请检查 --year 或改为指定它的父目录。');
  const dir=nested?root:join(root,name);
  const absent=()=>{throw new DeviceError('这个年份还没有设备包。先在一台电脑上用 --local --devices 采集，再把同一个私人文件夹带到下一台。');};
  if(local)await privateDir(dir);
  let files;
  try{
    if(!(await lstat(dir)).isDirectory())invalid();
    files=await readdir(dir);
  }catch(e){if(e.code==='ENOENT')absent();throw e;}
  const paths=entries(files);
  const file=join(dir,'group.key');
  if(!files.includes('group.key')){
    if(paths.length||files.some(f=>!['.gitignore','.DS_Store','desktop.ini'].includes(f)))invalid();
    if(!local)absent();
    const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    if(!timeZone)throw new DeviceError('请先在系统中选择有效的时区。');
    try{
      if(!files.includes('.gitignore'))await writeFile(join(dir,'.gitignore'), '**\n',writeOptions);
      await writeFile(file,JSON.stringify({version:1,year,timeZone,key:fresh()})+'\n',writeOptions);
    }catch(e){if(e.code==='EEXIST')throw new DeviceError('另一台设备正在创建多机目录。请等待同步完成再重试。');throw e;}
  }
  let info;
  try{
    info=JSON.parse((await readRegular(file,2048)).toString('utf8'));
    if(info?.version!==1||info.year!==year||!isKey(info.key)||typeof info.timeZone!=='string'||
       !/^[A-Za-z][A-Za-z0-9_+/-]{0,63}$/.test(info.timeZone)||
       new Intl.DateTimeFormat('en',{timeZone:info.timeZone}).resolvedOptions().timeZone!==info.timeZone)invalid();
  }catch{invalid();}
  const derive=usage=>Buffer.from(hkdfSync('sha256',Buffer.from(info.key,'hex'),String(year),'ContextStudio/device/v1/'+usage,32));
  const tagKey=derive('comparison');
  const group={
    year,timeZone:info.timeZone,fileKey:derive('file'),
    sign:(kind,str)=>createHmac('sha256',tagKey).update(kind+'\0'+str).digest('hex')
  };
  let size=0;
  const packets=[];
  for(const filename of paths){
    const blob=await readRegular(join(dir,filename),maxFile);
    size+=blob.length;
    if(size>256*1024*1024)throw new DeviceError('设备包总大小超过 256 MiB。请分组核对。');
    packets.push(decode(group,filename.slice(0,-9),blob));
  }
  if(!local && !packets.length)absent();
  const id=local?await localId(group,profile):undefined;

  async function save(packet) {
    if(!id||packet.id!==id)invalid();
    const filename=id+'.csdevice';
    const blob=encode(group,packet);
    const lock=join(dir,'.writing');
    const scratch=join(dir,'.'+randomBytes(16).toString('hex')+'.tmp');
    try{await writeFile(lock,'1',writeOptions);}
    catch(e){if(e.code==='EEXIST')throw new DeviceError('多机目录有写入锁。请先检查其他采集是否完成。');throw e;}
    try{
      const current=entries(await readdir(dir));
      if(JSON.stringify(current)!==JSON.stringify(paths) ||
         JSON.stringify(JSON.parse((await readRegular(file,2048)).toString('utf8')))!==JSON.stringify(info))invalid();
      let total=blob.length;
      for(const [i,f] of paths.entries()){
        const bytes=await readRegular(join(dir,f),maxFile);
        if(f!==filename)total+=bytes.length;
        if(JSON.stringify(decode(group,packets[i].id,bytes))!==JSON.stringify(packets[i]))
          throw new DeviceError('采集时设备包有变动。请在同步完成后重试。');
      }
      if(total>256*1024*1024)throw new DeviceError('设备包总大小超过 256 MiB。请分组核对。');
      await writeFile(scratch,blob,writeOptions);
      try{await rename(scratch,join(dir,filename));}
      catch(e){await unlink(scratch).catch(()=>{});throw e;}
    }finally{await unlink(lock);}
  }
  return {id,packets,save,group};
}
