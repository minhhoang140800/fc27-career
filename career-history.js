// Local reversible patches, isolated by the exact source save. Never uploaded.
import {branchKey} from './career-data.js';
const REFERENCES=new Set(['players','teams','save','base','compNames','teamSheets','skillSchema','referenceSchema','messages','finance','version','exportedAt','userTeamId','userTeamName','localSavedAt','journal','state','activeMatch']);
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const safe=k=>!['__proto__','constructor','prototype'].includes(k);
export const historyKey=c=>'history:'+branchKey(c);
export function captureChanges(c){
 const fields={};for(const k of Object.keys(c))if(!REFERENCES.has(k)&&safe(k))fields[k]=c[k];
 return clone({fields,players:Object.fromEntries(c.players.map(p=>[p[0],p.slice(1,18)]))});
}
function diff(a,b,path=[],out=[]){
 if(a===b)return out;
 const object=x=>x!==null&&typeof x==='object';
 if(object(a)&&object(b)&&Array.isArray(a)===Array.isArray(b)&&(!Array.isArray(a)||a.length===b.length)){
  for(const k of new Set([...Object.keys(a),...Object.keys(b)]))if(safe(k))diff(a[k],b[k],[...path,k],out);
 }else out.push({path,before:clone(a),after:clone(b),hadBefore:a!==undefined,hadAfter:b!==undefined});
 return out;
}
function label(a,b){
 const x=a.fields,y=b.fields;
 if(JSON.stringify(x.progress?.results)!==JSON.stringify(y.progress?.results))return 'Kết quả trận đấu';
 if(JSON.stringify(x.progress?.transfers)!==JSON.stringify(y.progress?.transfers))return 'Chuyển nhượng';
 if(x.progress?.date!==y.progress?.date)return 'Tiến thời gian';
 if(JSON.stringify(x.lineup)!==JSON.stringify(y.lineup))return 'Đội hình';
 if(JSON.stringify(x.tactics)!==JSON.stringify(y.tactics))return 'Chiến thuật';
 if(x.progress?.budget!==y.progress?.budget)return 'Ngân sách';
 return 'Cập nhật Career';
}
const MAX_BYTES=6*1024*1024;
export function recordChanges(history,career,before,after,name){
 const key=branchKey(career),h=history?.version===1&&history?.branch===key&&Array.isArray(history.undo)&&Array.isArray(history.redo)?clone(history):{version:1,branch:key,undo:[],redo:[]};
 const changes=diff(before,after);if(!changes.length)return h;
 h.undo.push({at:Date.now(),name:name||label(before,after),changes});h.redo=[];
 while(h.undo.length>25||JSON.stringify(h).length>MAX_BYTES){h.undo.shift();if(!h.undo.length)break;}
 return h;
}
export function restoreChanges(career,history,direction='undo'){
 if(career.activeMatch)throw Error('Hãy hoàn tất trận đang chơi trước khi hoàn tác');
 if(history?.branch!==branchKey(career)||!['undo','redo'].includes(direction))throw Error('Lịch sử không thuộc Career này');
 const h=clone(history),from=h[direction],entry=from.at(-1);if(!entry)throw Error('Chưa có thay đổi để hoàn tác');
 const snapshot=captureChanges(career),current=snapshot;
 for(const item of entry.changes){
  if(!Array.isArray(item.path)||!item.path.length||!['fields','players'].includes(item.path[0])||item.path.some(k=>!safe(String(k))))throw Error('Lịch sử không hợp lệ');
  let target=current;
  for(const key of item.path.slice(0,-1)){if(target[key]==null)throw Error('Dữ liệu đã thay đổi, không thể hoàn tác an toàn');target=target[key];}
  const key=item.path.at(-1),expected=direction==='undo'?item.after:item.before,exists=direction==='undo'?item.hadAfter:item.hadBefore;
  if(Object.hasOwn(target,key)!==exists||JSON.stringify(target[key])!==JSON.stringify(expected))throw Error('Dữ liệu đã thay đổi, không thể hoàn tác an toàn');
  const present=direction==='undo'?item.hadBefore:item.hadAfter;
  if(present)target[key]=clone(direction==='undo'?item.before:item.after);else delete target[key];
 }
 const next=clone(career);
 for(const key of new Set([...Object.keys(captureChanges(career).fields),...Object.keys(current.fields)])){
  if(Object.hasOwn(current.fields,key))next[key]=current.fields[key];else delete next[key];
 }
 for(const p of next.players){const values=current.players[p[0]];if(!Array.isArray(values))throw Error('Không tìm thấy cầu thủ trong bản khôi phục');p.splice(1,17,...values);}
 from.pop();h[direction==='undo'?'redo':'undo'].push(entry);
 return {career:next,history:h,name:entry.name};
}
