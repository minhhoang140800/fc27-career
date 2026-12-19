const fs=require('fs');const assert=require('node:assert/strict');const {putRepoJson,getRepoJson}=require('../src/github-sync.js');
(async()=>{
 const cfg={githubRepo:'test/career',githubToken:'fake-test-only',githubBranch:'main'};let calls=0;
 const original=global.fetch;
 try{
  global.fetch=async(url,o={})=>{calls++;const method=o.method||'GET';if(method==='GET')return new Response(JSON.stringify({sha:'sha-'+calls}),{status:200});const body=JSON.parse(o.body);assert.equal(body.sha,'sha-'+(calls-1));return new Response(JSON.stringify(calls===2?{message:'sha changed'}:{commit:{sha:'done'}}),{status:calls===2?409:200});};
  assert((await putRepoJson(cfg,'data/request.json',{file:'Base'},'test')).commit.sha==='done');assert.equal(calls,4);
  global.fetch=async(url)=>new Response(JSON.stringify({sha:'meta',download_url:'https://example.invalid/big.json'}),{status:200});let count=0;
  global.fetch=async(url)=>{count++;return count===1?new Response(JSON.stringify({sha:'meta',download_url:'https://example.invalid/big.json'})):new Response(JSON.stringify({size:'over 1MB'}));};
  assert.deepEqual((await getRepoJson(cfg,'data/state.json')).json,{size:'over 1MB'});assert.equal(count,2);
  console.log('GitHub sync: conflicting SHA is refreshed and retried; large JSON follows download_url. No network requests made.');
 }finally{global.fetch=original;}
})().catch(e=>{console.error(e);process.exitCode=1;});
