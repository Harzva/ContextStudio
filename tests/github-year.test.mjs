import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,project,searchRange} from '../scripts/github-year.mjs';

const login='demo-23',year=2024;
const from='2024-01-01T00:00:00Z',to='2024-03-01T16:00:00Z',now=Date.parse(to);
const a='2024-02-29T18:05:17Z',b='2024-02-29T18:06:17Z';
const item=(id,at=a,parents=1)=>({oid:id.toString(16).padStart(40,'0'),committedDate:at,parents:{totalCount:parents}});
const publicRepo=name=>({visibility:'PUBLIC',isPrivate:false,nameWithOwner:name});
const repo=(name,stars,createdAt=a)=>({...publicRepo(login+'/'+name),isFork:false,createdAt,
  stargazerCount:stars,licenseInfo:{spdxId:'MIT'},primaryLanguage:{name:'Python'},defaultBranchRef:{target:{oid:'head'}}});
const request=(id,name,createdAt=a,mergedAt=b)=>({__typename:'PullRequest',id,repository:publicRepo(name),createdAt,mergedAt});
const issue=(id,name,createdAt=a)=>({__typename:'Issue',id,repository:publicRepo(name),createdAt});
const args=()=>({
  login,year,generatedAt:to,from,to,owned:[
    {repo:repo('b',3),items:[item(1),item(2,a,2),item(3,to,0)]},
    {repo:repo('a',2,'2022-01-01T00:00:00Z'),items:[item(1)]},
  ],requests:[request('unused-pr-identifier',login+'/b'),request('unused-pr-id','org/public',a,'2024-03-11T00:00:00Z')],
  issues:[issue('unused-issue-identifier','org/public',from)],
});

test('one consistent UTC calendar, with a PR cohort, no merge inflation and no shared-history duplication',()=>{
  const input=args();
  const data=project(input);
  assert.equal(data.daily.length,61);
  assert.deepEqual(data.totals,{commits:2,pullRequests:2,mergedPullRequests:1,issues:1,newRepositories:1,
    activeDays:3,repositories:2,starredRepositories:2,stars:5});
  assert.deepEqual(data.coverage,{defaultBranches:2,matchedCommits:4,excludedMergeCommits:1,duplicateCommits:1});
  assert.deepEqual(data.months.map(m=>m.activeDays),[1,1,1]);
  assert.equal(data.daily[59].date,'2024-02-29');
  assert.equal(data.daily[59].commits,1);
  assert.equal(data.daily[59].mergedPullRequests,1);
  assert.equal(data.daily[60].commits,1);
  assert.equal(data.repositories.find(row=>row.name===login+'/a').commits,1);
  assert.deepEqual(data.contributions,[{name:'org/public',url:'https://github.com/org/public',issues:1,pullRequests:1,mergedPullRequests:0}]);
  input.owned.reverse();
  assert.deepEqual(project(input),data);
});

test('reject changed visibility, fork, wrong owner, invalid times, and duplicates within a page or repository',()=>{
  for(const patch of [{isPrivate:true},{visibility:'INTERNAL'},{isFork:true},{nameWithOwner:'elsewhere/repo'},
    {nameWithOwner:login+'/../private'},{stargazerCount:-1}]){
    const input=args();
    Object.assign(input.owned[0].repo,patch);
    assert.throws(()=>project(input));
  }
  const hidden=args();
  hidden.requests[0].repository.isPrivate=true;
  assert.throws(()=>project(hidden));
  const repeated=args();
  repeated.requests.push(repeated.requests[0]);
  assert.throws(()=>project(repeated));
  const inconsistent=args();
  inconsistent.owned[0].items.push(item(1));
  assert.throws(()=>project(inconsistent));
  const old=args();
  old.issues[0].createdAt='2023-12-31T23:59:59Z';
  assert.throws(()=>project(old));
});

const pageInfo=(cursor=null)=>({hasNextPage:!!cursor,endCursor:cursor});
const collection=(nodes,totalCount=nodes.length,cursor=null)=>({nodes,totalCount,pageInfo:pageInfo(cursor)});
const search=(nodes,issueCount=nodes.length,cursor=null)=>({search:{nodes,issueCount,pageInfo:pageInfo(cursor)}});
const fakeApi=options=>async(query,v)=>{
  assert.match(query,/^query /);
  assert.doesNotMatch(query,/\b(?:email|message|title|description|body|file|path|text|token|contributionsCollection)\b/i);
  if(query.includes('query Identity')) return {viewer:{login,id:'unused-id'}};
  if(query.includes('query Repositories')) {
    assert.match(query,/privacy:PUBLIC,ownerAffiliations:\[OWNER\],isFork:false/);
    assert.equal(v.id,'unused-id');
    const first=repo('b',3);
    first.defaultBranchRef.target.history=collection([item(1)],2,'next');
    const second=repo('a',0,'2022-01-01T00:00:00Z');
    second.defaultBranchRef=null;
    const data=v.cursor===null?collection([first],2,'more'):collection([second],2);
    return {viewer:{login,repositories:data}};
  }
  if(query.includes('query MoreHistory')) {
    assert.equal(v.cursor,'next');
    const more=repo('b',3);
    if(options?.changed)more.defaultBranchRef.target.oid='changed';
    more.defaultBranchRef.target.history=collection([item(2,to)],2);
    return {repository:more};
  }
  if(query.includes('query Activity')) {
    assert.match(v.q,/^is:public is:(?:pr|issue) author:demo-23 created:/);
    return v.q.includes('is:issue')?search([issue('i','org/public',from)]):search([request('r',login+'/b')]);
  }
  assert.match(query,/query Totals/);
  assert.equal(query.match(/is:public/g)?.length,6);
  return {pullRequests:{n:1},mergedPullRequests:{n:1},issues:{n:1},newRepositories:{n:1},
    starredRepositories:{n:1},repositories:{n:options?.mismatch?3:2}};
};

test('export verifies identity and page totals, keeps only public summary fields, and refuses stale data',async()=>{
  const data=await collect({login,year,now},fakeApi());
  assert.equal(data.totals.commits,2);
  assert.equal(data.coverage.defaultBranches,1);
  assert.equal(data.totals.repositories,2);
  assert.equal(data.totals.stars,3);
  assert.equal(data.asOf,to);
  assert.doesNotMatch(JSON.stringify(data),/unused-|[a-f0-9]{40}|"(?:oid|id|timestamp|created|mergedAt|committedDate|owner|visibility|cursor|head)":/i);
  await assert.rejects(collect({login:'someone',year,now},fakeApi()),/账号/);
  await assert.rejects(collect({login,year,now},fakeApi({changed:true})),/默认分支/);
  await assert.rejects(collect({login,year,now},fakeApi({mismatch:true})),/公开搜索复核/);
  await assert.rejects(collect({login,year,now,asOf:'2024-04-01T00:00:00Z'},fakeApi()),/日期范围/);
});

test('split searches at 1,000 without overlaps and reject missing pages or repeated cursors',async()=>{
  const dates=[];
  const api=async(_,v)=>{
    const [start,end]=v.q.split('created:')[1].split(' ')[0].split('..');
    if(start===from && end===to)return search([],1001);
    const n=start===from?650:351,offset=Number(v.cursor)||0;
    if(!v.cursor) dates.push([start,end]);
    const items=Array.from({length:Math.min(n-offset,100)},(_,i)=>issue(start+'-'+(offset+i),'org/open',start));
    return search(items,n,offset+100<n?String(offset+100):null);
  };
  const rows=await searchRange(api,login,'issue',from,to);
  assert.equal(rows.length,1001);
  assert.deepEqual(dates,[[from,'2024-01-31T23:59:59Z'],['2024-02-01T00:00:00Z',to]]);
  await assert.rejects(searchRange(async()=>search([],1),login,'pr',from,to),/分页/);
  await assert.rejects(searchRange(async()=>search([request('r','org/open')],5,'next'),login,'pr',from,to));
  await assert.rejects(searchRange(async()=>search([],1001),login,'pr',from,from),/上限/);
});
