// Read-only budget investigation. Candidates are evidence, not authoritative budget seeds.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {readEaFile} from 'eafc-db-kit';
import {readCareerSave} from '../src/career-save.mjs';
import {readTrueDate} from '../src/career-date.mjs';
const tag=n=>Buffer.concat([Buffer.from([4,0,0,0]),Buffer.from(n)]);
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
export function financeCandidates(payload,teamId){
 const start=payload.indexOf(tag('mnft')),end=payload.indexOf(tag('mvmt'),start+8);
 if(start<0||end<=start||!Number.isSafeInteger(teamId)||teamId<=0)return [];
 const block=payload.subarray(start,end),needle=Buffer.alloc(4);needle.writeUInt32LE(teamId);const candidates=[];
 for(let i=28;(i=block.indexOf(needle,i))!==-1;i++){
  const value=block.readBigUInt64LE(i-28);
  if(value<=2000000000n)candidates.push({amount:Number(value),format:'u64le',section:'mnft',relativeOffset:i-28,teamIdRelativeOffset:i,offset:start+i-28,confidence:'candidate'});
 }
 return candidates;
}
export async function inspectBudgetSave(file,{tmpDir=os.tmpdir()}={}){
 const raw=fs.readFileSync(file),before=hash(raw),decoded=readCareerSave(file),tmp=path.join(tmpDir,`career-finance-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
 fs.writeFileSync(tmp,Buffer.concat([decoded.header,decoded.payload]));
 let data;try{data=await readEaFile(tmp,{version:'FC 27',kind:'career',tables:['cm_teamsheets','career_scoutmission']});}finally{fs.unlinkSync(tmp);}
 const tables=Object.fromEntries(data.databases.flatMap(d=>(d.tables||[]).map(t=>[t.name,t.records||[]]))),teamId=tables.cm_teamsheets?.[0]?.teamid;
 if(hash(fs.readFileSync(file))!==before)throw Error('Source save changed during inspection');
 return {file:path.basename(file),name:decoded.name,date:readTrueDate(decoded.payload).date,teamId,sha256:before,candidates:financeCandidates(decoded.payload,teamId),scoutMissions:tables.career_scoutmission||[]};
}
export async function compareBudgetSaves(beforeFile,afterFile,options){
 const before=await inspectBudgetSave(beforeFile,options),after=await inspectBudgetSave(afterFile,options);
 const changes=before.candidates.flatMap(a=>after.candidates.filter(b=>b.relativeOffset===a.relativeOffset&&before.teamId===after.teamId).map(b=>({relativeOffset:a.relativeOffset,before:a.amount,after:b.amount,delta:b.amount-a.amount,confidence:'candidate'})));
 return {before,after,changes,note:'The scout mission cost is stored in thousands in this capture. A budget candidate must be confirmed against the in-game display before use.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 if(!process.argv[2]||!process.argv[3])throw Error('Usage: node tools/inspect-budget.mjs <before-save> <after-save>');
 console.log(JSON.stringify(await compareBudgetSaves(process.argv[2],process.argv[3]),null,2));
}
