import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readEaFile} from 'eafc-db-kit';
import {readCareerSave} from '../src/career-save.mjs';
import {exportCareerState} from '../src/career-export.mjs';
import {SKILL_KEYS,mergeSkillData,unpackSkills,packSkills,skill} from '../mobile/career-skills.js';
import {decodePlaystyles} from '../mobile/career-playstyles.js';
import {createCareer} from '../mobile/career-engine.js';
const file=new URL('../test-data/CmMgrC20261214005700013',import.meta.url),original=fs.readFileSync(file),hash=()=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),before=hash();
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'career-skills-')),rawPath=path.join(temp,'raw');
try{
 const save=readCareerSave(file);fs.writeFileSync(rawPath,Buffer.concat([save.header,save.payload]));
 const db=await readEaFile(rawPath,{version:'FC 27',kind:'career',tables:['players']});
 const records=new Map(db.databases.flatMap(d=>d.tables||[]).filter(t=>t.name==='players').flatMap(t=>t.records||[]).map(p=>[p.playerid,p]));
 const state=await exportCareerState(fileURLToPath(file),{tmpDir:temp,liveFile:new URL('../test-data/overlay_live.tsv',import.meta.url)});
 assert.equal(state.exportSchema,5);assert.equal(state.skillSchema.length,34);
 for(const p of state.players){const raw=records.get(p[0]);assert(raw);assert.deepEqual(p[18].playstyles,decodePlaystyles(raw),`PlayStyles ${p[0]}`);SKILL_KEYS.forEach((key,i)=>assert.equal(p[17][i],raw[key],`${p[0]} ${key}`));}
 const mbappe=state.players.find(p=>p[0]===231747),keeper=state.players.find(p=>p[0]===192119);
 assert.equal(unpackSkills(mbappe[17]).sprintspeed,96);assert.equal(unpackSkills(mbappe[17]).finishing,95);assert.equal(unpackSkills(keeper[17]).gkreflexes,90);
 const legacy=structuredClone(state);delete legacy.skillSchema;for(const p of legacy.players)p.length=17;
 const career=createCareer(legacy);career.progress.budget=1234567;career.progress.date++;career.progress.transfers.push({playerId:123,fee:450});career.progress.results.fixture={homeGoals:1,awayGoals:0};
 career.players.find(p=>p[0]===mbappe[0])[2]=999;
 const progress=structuredClone(career.progress),team=career.players.find(p=>p[0]===mbappe[0])[2];
 assert.equal(mergeSkillData(career,{...state,save:{...state.save,sha1:'another'}}),0);
 assert.equal(mergeSkillData(career,state),state.players.length);assert.deepEqual(career.progress,progress);assert.equal(career.players.find(p=>p[0]===mbappe[0])[2],team);
 assert.equal(mergeSkillData(career,state),0,'Do not rehydrate the same skill capture on every reload');
 const newer={...state,save:{...state.save,sha1:'new-capture'}};
 assert.equal(mergeSkillData(career,newer),0,'A new PC save must not silently change the parallel branch');
 assert.equal(mergeSkillData(career,newer,{allowDifferentSave:true}),state.players.length,'Explicit skill-only import can use a new capture');
 assert.deepEqual(career.progress,progress);assert.equal(career.base.sha1,state.save.sha1);assert.equal(career.players.find(p=>p[0]===mbappe[0])[2],team);
 assert.equal(mergeSkillData(career,{...newer,userTeamId:999},{allowDifferentSave:true}),0);
 assert.equal(packSkills({sprintspeed:NaN,finishing:120,acceleration:0})[0],null);
 assert.equal(skill({ovr:80,skills:{finishing:0}},'finishing'),80);
 assert.equal(hash(),before);assert.deepEqual(fs.readFileSync(file),original);
 console.log(`Skills export: ${state.players.length} players × 34 fields match raw FC27 save; source save unchanged; migration preserves progress, budget and transfers.`);
}finally{fs.unlinkSync(rawPath);fs.rmdirSync(temp);}

