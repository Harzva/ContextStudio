#!/usr/bin/env node
// Read-only, local export. Only the public projection at the end is persisted.
import {spawnSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';

class Stop extends Error {}
function check(ok, message='公开数据校验失败，未写入年报') {
  if (!ok) throw new Stop(message);
}
const iso = ms => new Date(ms).toISOString().slice(0,19)+'Z';
const stamp = s => {
  check(typeof s==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s));
  const ms=Date.parse(s);
  check(Number.isSafeInteger(ms) && iso(ms)===s);
  return ms;
};
const count = n => Number.isSafeInteger(n) && n>=0;
const handle = s => typeof s==='string' && /^(?=.{1,39}$)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(s);
const publicRepo = repo => {
  check(repo?.visibility==='PUBLIC' && repo.isPrivate===false && typeof repo.nameWithOwner==='string');
  const [owner,name,...rest]=repo.nameWithOwner.split('/');
  check(handle(owner) && name && /^[\w.-]{1,100}$/.test(name) && !['.','..'].includes(name) && !rest.length);
  return repo.nameWithOwner;
};
const identity = name => ({name,url:'https://github.com/'+name});
const fields = () => ({commits:0,pullRequests:0,mergedPullRequests:0,issues:0,newRepositories:0});
const days = 86400000;
const activity = row => row.commits+row.pullRequests+row.issues+row.newRepositories>0;

// gh handles authentication. Never read or echo its credentials or raw diagnostics.
// All queries select fields explicitly. Never request a message, email, title, or file.
export function transport() {
  let nextSearch=0;
  return async (query, variables={})=>{
    check(/^query\b/.test(query));
    const isSearch=query.includes('search(');
    if (isSearch && nextSearch>Date.now()) await delay(nextSearch-Date.now());
    if (isSearch) nextSearch=Date.now()+2200;
    for (let attempt=0;attempt<3;attempt++) {
      const result=spawnSync('gh',['api','graphql','--hostname','github.com','--input','-'],{
        input:JSON.stringify({query,variables}),encoding:'utf8',timeout:45000,maxBuffer:8388608,
        env:{...process.env,GH_DEBUG:'',GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1'},
      });
      if(result.error?.code==='ENOENT') throw new Stop('请先安装 GitHub CLI 并登录本人账号');
      let reply;
      try { reply=JSON.parse(result.stdout); } catch {}
      if (result.status===0 && reply?.data && !reply.errors?.length) return reply.data;
      const limited=reply?.errors?.some(e=>e?.type==='RATE_LIMITED') ||
        /rate limit|HTTP 429/i.test(result.stderr||'');
      if(limited) throw new Stop('GitHub 限流，请待额度恢复后重试。没有写入部分数据');
      const temporary=result.error?.code==='ETIMEDOUT' || /HTTP 50[0234]|timed? out|timeout/i.test(result.stderr||'');
      if(!temporary || attempt===2) throw new Stop('GitHub 查询未完成，请检查 gh 登录、权限和网络');
      await delay(2000*(attempt+1));
    }
  };
}

const page='pageInfo{hasNextPage endCursor}';
const history=cursor=>`history(first:100,author:{id:$id},since:$from,until:$to${cursor?',after:$cursor':''}){
  totalCount ${page} nodes{oid committedDate parents(first:1){totalCount}}
}`;
const head=next=>`defaultBranchRef{target{...on Commit{oid ${history(next)}}}}`;
const repoQuery=`query Repositories($id:ID!,$from:GitTimestamp!,$to:GitTimestamp!,$cursor:String){
 viewer{login repositories(privacy:PUBLIC,ownerAffiliations:[OWNER],isFork:false,first:15,
  after:$cursor,orderBy:{field:NAME,direction:ASC}){
   totalCount ${page} nodes{visibility isPrivate isFork nameWithOwner createdAt stargazerCount
     licenseInfo{spdxId} primaryLanguage{name} ${head(false)}}
 }}
}`;
// Only follow already-public names returned by the guarded connection. Do not
// select a name on lookups by repository, even if visibility changes mid-run.
const moreQuery=`query MoreHistory($id:ID!,$from:GitTimestamp!,$to:GitTimestamp!,$cursor:String!,$owner:String!,$name:String!){
 repository(owner:$owner,name:$name){visibility isPrivate isFork ${head(true)}}
}`;
function cursorFor(connection,previous) {
  const {hasNextPage,endCursor}=connection.pageInfo;
  check(typeof hasNextPage==='boolean');
  if(!hasNextPage) return null;
  check(connection.nodes.length>0 && typeof endCursor==='string' && endCursor && !previous.has(endCursor));
  previous.add(endCursor);
  return endCursor;
}
async function readRepositories(api, login, args) {
  const results=[], cursors=new Set(), names=new Set();
  let cursor=null, total;
  do {
    const {viewer}=await api(repoQuery,{...args,cursor});
    check(viewer.login===login);
    const connection=viewer.repositories;
    total??=connection.totalCount;
    check(count(total) && total===connection.totalCount);
    for(const repo of connection.nodes) {
      const key=publicRepo(repo);
      const [owner,name]=key.split('/');
      check(owner===login && repo.isFork===false && !names.has(key));
      names.add(key);
      if(stamp(repo.createdAt)>stamp(args.to)) continue;
      const items=[];
      const target=repo.defaultBranchRef?.target;
      if(repo.defaultBranchRef!==null) {
        const seen=new Set();
        let current=target.history;
        const n=current.totalCount;
        check(count(n));
        for (;;) {
          check(current.totalCount===n);
          items.push(...current.nodes);
          const after=cursorFor(current,seen);
          if(!after) break;
          const {repository:more}=await api(moreQuery,{...args,cursor:after,owner,name});
          check(more?.visibility==='PUBLIC' && more.isPrivate===false && more.isFork===false);
          const updated=more.defaultBranchRef?.target;
          check(updated?.oid===target.oid,'采集期间默认分支发生了变化，请重试');
          current=updated.history;
        }
        check(n===items.length,'GitHub 默认分支提交分页不完整，请重试');
      }
      results.push({repo,items});
    }
    cursor=cursorFor(connection,cursors);
  } while(cursor);
  check(names.size===total,'GitHub 仓库列表有变化，请重试');
  return results;
}

const searchQuery=`query Activity($q:String!,$cursor:String){
  search(type:ISSUE,query:$q,first:100,after:$cursor){
    issueCount ${page} nodes{__typename
      ...on PullRequest{id createdAt mergedAt repository{visibility isPrivate nameWithOwner}}
      ...on Issue{id createdAt repository{visibility isPrivate nameWithOwner}}
    }
  }
}`;
const qualifier=(login,kind,from,to)=>'is:public is:'+kind+' author:'+login+' created:'+from+'..'+to;

// A search connection exposes at most 1,000 items. Split at month boundaries
// first, then halve busy windows down to individual seconds, with no overlap.
export async function searchRange(api,login,kind,from,to) {
  const q=qualifier(login,kind,from,to)+' sort:created-asc';
  let {search}=await api(searchQuery,{q,cursor:null});
  const n=search.issueCount, cursors=new Set(),items=[];
  check(count(n));
  if(n>1000) {
    const a=stamp(from),b=stamp(to);
    check(a<b,'同一秒内的公开记录超过 GitHub 搜索上限');
    const endOfMonth=Date.UTC(+from.slice(0,4),+from.slice(5,7),1)-1000;
    const cut=endOfMonth<b ? endOfMonth : 1000*Math.floor((a+b)/2000);
    items.push(...await searchRange(api,login,kind,from,iso(cut)));
    items.push(...await searchRange(api,login,kind,iso(cut+1000),to));
  } else {
    for (;;) {
      check(n===search.issueCount);
      for(const row of search.nodes) {
        check(row?.__typename===(kind==='pr'?'PullRequest':'Issue'));
        publicRepo(row.repository);
        check(stamp(row.createdAt)>=stamp(from) && stamp(row.createdAt)<=stamp(to));
        items.push(row);
      }
      const cursor=cursorFor(search,cursors);
      if(!cursor) break;
      search=(await api(searchQuery,{q,cursor})).search;
    }
  }
  check(items.length===n,'GitHub 搜索分页不完整，请稍后重试');
  return items;
}

const order=(a,b)=>a.name<b.name?-1:a.name>b.name?1:0;
const sum=(list,key)=>list.reduce((n,r)=>n+r[key],0);
export function project({login,year,generatedAt,from,to,owned,requests,issues}) {
  const calendar=new Map(), monthly=new Map();
  for(let at=stamp(from);at<=stamp(to);at+=days){
    const date=iso(at).slice(0,10), month=date.slice(0,7);
    calendar.set(date,{date,...fields()});
    if(!monthly.has(month))monthly.set(month,{month,...fields(),activeDays:0});
  }
  const day=s=>{
    check(stamp(s)>=stamp(from)&&stamp(s)<=stamp(to));
    return calendar.get(s.slice(0,10));
  };
  const byName=new Map(), other=new Map(), seen=new Set(), ids=new Set();
  const coverage={defaultBranches:0,matchedCommits:0,excludedMergeCommits:0,duplicateCommits:0};
  // A copy can share a history with another non-fork repository. Give the
  // first full name in stable ASCII order credit once, irrespective of paging.
  const sources=owned.map(({repo,items})=>({name:publicRepo(repo),repo,items})).sort(order);
  for(const {name,repo,items} of sources) {
    check(name.startsWith(login+'/') && repo.isFork===false && !byName.has(name));
    const language=repo.primaryLanguage?.name??null;
    const spdx=repo.licenseInfo?.spdxId??null;
    check([language,spdx].every(v=>v===null||typeof v==='string' && v.length<=80 && !/[<>\u0000-\u001f]/.test(v)));
    check(count(repo.stargazerCount));
    const result={...identity(name),createdAt:repo.createdAt.slice(0,10),language,
      license:spdx==='NOASSERTION'?null:spdx,stars:repo.stargazerCount,
      commits:0,pullRequests:0,mergedPullRequests:0,issues:0};
    byName.set(name,result);
    if(stamp(repo.createdAt)>=stamp(from))day(repo.createdAt).newRepositories++;
    if(repo.defaultBranchRef)coverage.defaultBranches++;
    const inRepo=new Set();
    for(const row of items){
      check(/^[0-9a-f]{40,64}$/.test(row.oid) && count(row.parents?.totalCount) && !inRepo.has(row.oid));
      inRepo.add(row.oid);
      coverage.matchedCommits++;
      if(row.parents.totalCount>1){coverage.excludedMergeCommits++;continue;}
      if(seen.has(row.oid)){coverage.duplicateCommits++;continue;}
      seen.add(row.oid);
      result.commits++;day(row.committedDate).commits++;
    }
  }
  for(const [key,list] of [['pullRequests',requests],['issues',issues]]) {
    for(const row of list) {
      check(typeof row.id==='string' && row.id && !ids.has(row.id));
      ids.add(row.id);
      const name=publicRepo(row.repository);
      if(!byName.has(name)&&!other.has(name))other.set(name,{...identity(name),pullRequests:0,mergedPullRequests:0,issues:0});
      const repo=byName.get(name)??other.get(name);
      const date=day(row.createdAt);
      repo[key]++;date[key]++;
      if(key==='pullRequests' && row.mergedAt && stamp(row.mergedAt)<=stamp(to)) {
        check(stamp(row.mergedAt)>=stamp(row.createdAt));
        repo.mergedPullRequests++;date.mergedPullRequests++;
      }
    }
  }
  const daily=[...calendar.values()],months=[...monthly.values()];
  const repositories=[...byName.values()].sort((a,b)=>b.stars-a.stars || b.commits-a.commits || order(a,b));
  const contributions=[...other.values()].sort((a,b)=>b.pullRequests-a.pullRequests || b.issues-a.issues || order(a,b));
  const totals={...fields(),activeDays:0,repositories:repositories.length,
    starredRepositories:repositories.filter(r=>r.stars>0).length,stars:sum(repositories,'stars')};
  for(const row of daily) {
    const m=monthly.get(row.date.slice(0,7));
    for(const k of Object.keys(fields())){m[k]+=row[k];totals[k]+=row[k];}
    if(activity(row)){m.activeDays++;totals.activeDays++;}
  }
  check(totals.commits===sum(repositories,'commits') &&
    totals.commits+coverage.excludedMergeCommits+coverage.duplicateCommits===coverage.matchedCommits);
  for(const key of ['pullRequests','mergedPullRequests','issues'])
    check(totals[key]===sum([...repositories,...contributions],key));
  return {version:1,login,year,generatedAt,through:to.slice(0,10),asOf:to,timezone:'UTC',
    totals,daily,months,repositories,contributions,coverage};
}

// Independent public search counts check the ownership connection and the
// PR/issue date projections. Do not silently publish an inconsistent snapshot.
async function verify(api,data,from,to) {
  const {login,totals}=data;
  const repo='is:public user:'+login+' fork:false created:';
  const prs=qualifier(login,'pr',from,to);
  const queries={
    pullRequests:prs,mergedPullRequests:prs+' is:merged merged:<='+to,issues:qualifier(login,'issue',from,to),
    repositories:repo+'<='+to, newRepositories:repo+from+'..'+to, starredRepositories:repo+'<='+to+' stars:>0',
  };
  const query='query Totals{'+Object.entries(queries).map(([key,q])=>{
    const isRepo=key.endsWith('epositories');
    return key+':search(type:'+(isRepo?'REPOSITORY':'ISSUE')+',first:1,query:'+JSON.stringify(q)+
      '){n:'+(isRepo?'repositoryCount':'issueCount')+'}';
  }).join('\n')+'}';
  const result=await api(query);
  for(const k of Object.keys(queries))check(totals[k]===result[k]?.n,'公开搜索复核不一致（'+k+'），请待 GitHub 更新索引后重试');
}

export async function collect({login,year,asOf,now=Date.now()},api=transport()) {
  check(handle(login) && Number.isInteger(year) && year>=2008 && year<=2099,'请提供 GitHub 用户名和有效年份');
  const generatedAt=iso(now),from=year+'-01-01T00:00:00Z',end=year+'-12-31T23:59:59Z';
  const to=asOf??(generatedAt<end?generatedAt:end);
  check(stamp(to)>=stamp(from)&&stamp(to)<=stamp(generatedAt)&&stamp(to)<=stamp(end),'请检查 UTC 日期范围');
  const {viewer}=await api('query Identity{viewer{login id}}');
  check(viewer?.login?.toLowerCase()===login.toLowerCase()&&viewer.id,'请使用与 --login 一致的本人 GitHub 账号');
  login=viewer.login;
  const owned=await readRepositories(api,login,{from,to,id:viewer.id});
  const requests=await searchRange(api,login,'pr',from,to);
  const issues=await searchRange(api,login,'issue',from,to);
  const data=project({login,year,generatedAt,from,to,owned,requests,issues});
  await verify(api,data,from,to);
  return data;
}

async function run(){
  const {values:v}=parseArgs({options:{
    login:{type:'string'},year:{type:'string'},out:{type:'string'},'as-of':{type:'string'},help:{type:'boolean',short:'h'},
  }});
  if(v.help||!Object.keys(v).length)return console.log([
    '读取本人公开 GitHub 活动，仅导出本机汇总 JSON。需已登录 GitHub CLI。',
    'node scripts/github-year.mjs --login USER --year 2026 [--out sample.json] [--as-of YYYY-MM-DDTHH:MM:SSZ]',
    '按 UTC 统计。只写入新文件，数据核对失败时停止。',
  ].join('\n'));
  check(/^\d{4}$/.test(v.year??''),'请用 --year 指定四位年份');
  const data=await collect({login:v.login,year:Number(v.year),asOf:v['as-of']});
  await writeFile(v.out??'github-'+data.year+'.json',JSON.stringify(data,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log('已在本机写入公开汇总。未上传任何文件。');
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)run().catch(e=>{
  console.error(e instanceof Stop ? e.message : e.code==='EEXIST' ? '目标已存在，请指定新文件' : '生成失败，请检查参数、网络和输出位置');
  process.exitCode=1;
});
