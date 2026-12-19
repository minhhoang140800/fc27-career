import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {exportCareerState} from '../src/career-export.mjs';
import {readCareerSave} from '../src/career-save.mjs';
import {readSaveBudget} from '../src/career-budget.mjs';
import {readLoans,readSquadRoles,decodeSlotRole} from '../src/career-profiles.mjs';
import {localizeMail} from '../mobile/career-mail.js';
import {financeSummary} from '../mobile/career-finance.js';
import {competitionKind,knockoutBracket} from '../mobile/career-competitions.js';
import {branchKey,hydrateLoanFlags,importReadHistory,messageKey,canPlayPosition,isAcademy,compareHub,mergeReferenceData} from '../mobile/career-data.js';
import {createCareer,loadCareer,bid,swapDeal,nextUserFixture} from '../mobile/career-engine.js';

const root=fileURLToPath(new URL('../test-data/',import.meta.url));
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const capture=new URL('../test-data/budget-capture/',import.meta.url);
const files=['before.CmMgrC','after.CmMgrC','diao.CmMgrC'].map(f=>fileURLToPath(new URL(f,capture)));
const expected=[315349746,314989746,408021746];
const states=[];
for(let n=0;n<files.length;n++){
 if(!fs.existsSync(files[n])){console.log('SKIP local v4 save capture: '+files[n]);continue;}
 const before=hash(files[n]),s=await exportCareerState(files[n],{liveFile:root+'/absent.tsv'});
 assert.equal(s.budget,expected[n]);assert.equal(s.budgetSource.currency,'EUR');assert.equal(s.budgetSource.source,'career-save');
 assert.equal(createCareer(s).progress.budget,expected[n]);
 assert.equal(s.teamSheets.length,2);assert(s.teamSheets.every(s=>s.plans.length===4));
 assert.equal(s.teamSheets[0].name,'REAL MADRID Default');assert(s.teamSheets[0].favorite);
 assert.equal(s.teamSheets[0].plans[0].lineup.formation,'4-2-1-3');
 assert.equal(s.teamSheets[0].plans[1].lineup.formation,'4-1-2-1-2');
 assert.equal(s.teamSheets[0].plans[1].tactics.lineHeight,60);
 assert.equal(s.teamSheets[0].plans[0].lineup.slots[9].fcRole.name,'Advanced Forward');
 const academy=s.players.filter(p=>isAcademy(p,s.teams));assert(academy.length>=13);
 const career=createCareer(s),young=academy[0];
 assert.equal(s.finance.seasonCosts.travel,n===0?401500:478500);
 assert.equal(s.finance.seasonCosts.youthScouting,n===1?360000:0);
 assert.equal(competitionKind(s.compNames[1350]),'knockout');
 const bracket=knockoutBracket(career,1350,s.compNames[1350]);assert.equal(bracket.phases.length,5);assert.equal(bracket.phases.at(-1).name,'Chung kết');assert.equal(bracket.drawn,false);assert.equal(bracket.phases[0].games.length,0);
 assert(s.messages.emails.every(x=>career.readMessages.includes(messageKey('e',x))));
 assert(!bid(career,young[0],1000000000).accepted);
 assert(!swapDeal(career,career.lineup.slots[0].playerid,young[0],0).accepted);
 const loans=readLoans(readCareerSave(files[n]).payload,s.date);
 assert(loans.size>400);assert.equal(loans.get(279202).from,243);
 const camarda=s.players.find(p=>p[0]===279202);assert.equal(camarda[10],1);assert.equal(camarda[11],243);assert.notEqual(camarda[2],243);
 assert.equal(s.players.find(p=>p[0]===270673)[18].squadRole.name,'Rotation');
 assert.equal(s.players.find(p=>p[0]===270673)[5],22,'Age uses the save calendar, not the computer clock');
 assert.equal(hash(files[n]),before,'The original source must remain byte-identical');
 const damaged=Buffer.from(readCareerSave(files[n]).payload),tag=Buffer.concat([Buffer.from([4,0,0,0]),Buffer.from('mnft')]),start=damaged.indexOf(tag);
 damaged.writeUInt32LE(11,start+2043);assert.equal(readSaveBudget(damaged,s),null,'Reject another club');
 states.push(s);
}
if(states.length===3){
 assert.equal(states[2].budget-states[0].budget,92672000);
 const mail=states[2].messages.emails.find(m=>m.subject.includes('Diao Sold'));
 assert(mail.body.includes('€100,000,000'));assert(mail.body.includes('€92,000,000'));assert(!mail.body.includes('…'));
 const translated=localizeMail(mail,{playerName:()=>"Assane Diao",teamName:()=>"Manchester United"});assert.equal(translated.subject,'Đã bán Assane Diao');assert(translated.body.includes('92.000.000'));assert.equal(localizeMail(mail,{locale:'en'}),mail);
 assert.equal(states[2].players.find(p=>p[0]===275324)[2],11);
 assert.equal(states[0].players.find(p=>p[0]===275324)[2],243);
 const summary=financeSummary(createCareer(states[2]));assert.equal(summary.balance,408021746);assert.equal(summary.notices.find(n=>n.playerId===275324).allocation,92000000);assert.equal(summary.income,0,'The PC allocation is already in the baseline, never count it twice');
 const migrated=createCareer(states[0]);const loanRow=migrated.players.find(p=>p[0]===279202);loanRow[10]=0;loanRow[11]=0;const savedBudget=migrated.progress.budget;hydrateLoanFlags(migrated);assert.equal(loanRow[10],1);assert.equal(loanRow[11],243);assert.equal(migrated.progress.budget,savedBudget);loanRow[2]=243;loanRow[10]=0;migrated.progress.transfers.push({playerId:279202,fromTeamId:23,toTeamId:243});hydrateLoanFlags(migrated);assert.equal(loanRow[10],0,'A phone transfer must not be undone by loan metadata');
 const old=createCareer(states[0]);old.progress.results[123]={homeGoals:1,awayGoals:0};old.progress.budget-=1234;old.progress.date++;
 const before=structuredClone(old.progress),roster=structuredClone(old.players),lineup=structuredClone(old.lineup);
 mergeReferenceData(old,states[2]);assert.deepEqual(old.progress,before);assert.deepEqual(old.players,roster);assert.deepEqual(old.lineup,lineup);
 assert.notEqual(branchKey(old),branchKey(states[2]));
 assert.notEqual(branchKey({...states[0],save:{...states[0].save,sha1:'different'}}),branchKey(states[0]));
 assert.deepEqual(loadCareer(JSON.stringify(old)).progress,before);
}
assert(canPlayPosition({pos:'CDM',meta:{positions:['CDM','CB']}},'LCB'));
assert(!canPlayPosition({pos:'CM',meta:{positions:['CM','CDM']}},'ST'));
assert.equal(competitionKind('LALIGA EA SPORTS'),'league');
assert.equal(competitionKind('Asian Elite Cup'),'league');
const inbox={messages:{emails:[{id:1,date:20281121},{id:2,date:20281121,read:false}],chats:[]}};importReadHistory(inbox);assert.equal(inbox.readMessages.length,1);
assert.equal(readLoans(Buffer.alloc(100),20281121).size,0);assert.equal(readSquadRoles(Buffer.alloc(100),243).size,0);
assert.deepEqual(decodeSlotRole(21319),{raw:21319,id:13,name:'Box-to-Box',focusId:7,focus:'Ball-Winning',duty:'boxToBox'});
const a={id:1,name:'Aaron',ovr:90},z={id:2,name:'Zidane',ovr:80};
assert(compareHub(a,z,'name',1)<0);assert(compareHub(a,z,'name',-1)>0);assert(compareHub(a,z,'ovr',-1)<0);
const original=root+'/CmMgrC20261214005700013';
if(fs.existsSync(original)){
 const s=await exportCareerState(original,{liveFile:root+'/absent.tsv'}),c=createCareer(s),f=nextUserFixture(c);
 assert(f&&[f[7],f[8]].includes(131681),'Original Daniel save still has the unplayed Milan fixture');
 assert.equal(Object.keys(c.progress.results).length,0);
 assert.equal(s.compNames[135],'UEFA Champions League');assert.equal(s.compNames[1422],'LALIGA EA SPORTS');
}
console.log('v4 regression: EUR budget captures, unchanged sources, Diao mail/transfer, eight tactical plans, roles, loans, academy bid guards, branch isolation, sorting and unplayed Daniel fixture passed.');
