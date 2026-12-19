// Canonical FC database fields. Values come from the selected Career save, not a web roster.
export const SKILL_KEYS=Object.freeze(['acceleration','sprintspeed','agility','balance','reactions','ballcontrol','dribbling','shortpassing','longpassing','vision','crossing','curve','finishing','shotpower','longshots','volleys','headingaccuracy','positioning','composure','interceptions','defensiveawareness','standingtackle','slidingtackle','strength','stamina','jumping','aggression','penalties','freekickaccuracy','gkdiving','gkhandling','gkkicking','gkreflexes','gkpositioning']);
export const SKILL_LABELS=['Tăng tốc','Tốc độ','Linh hoạt','Thăng bằng','Phản ứng','Khống chế bóng','Rê bóng','Chuyền ngắn','Chuyền dài','Tầm nhìn','Tạt bóng','Độ xoáy','Dứt điểm','Lực sút','Sút xa','Vô lê','Đánh đầu','Chọn vị trí','Bình tĩnh','Cắt bóng','Nhận thức phòng ngự','Tắc bóng','Xoạc bóng','Sức mạnh','Sức bền','Bật nhảy','Quyết liệt','Phạt đền','Đá phạt','GK bay người','GK bắt bóng','GK phát bóng','GK phản xạ','GK vị trí'];
export const validSkill=v=>typeof v==='number'&&Number.isFinite(v)&&v>=1&&v<=99;
export function packSkills(raw){return SKILL_KEYS.map(k=>validSkill(raw[k])?raw[k]:null);}
export function unpackSkills(values,schema=SKILL_KEYS){
 schema=Array.isArray(schema)?schema:SKILL_KEYS;
 const result={};
 if(Array.isArray(values))schema.forEach((k,i)=>{if(SKILL_KEYS.includes(k)&&validSkill(values[i]))result[k]=values[i];});
 else if(values&&typeof values==='object')for(const k of SKILL_KEYS)if(validSkill(values[k]))result[k]=values[k];
 return result;
}
export function skill(p,key){
 const value=p?.skills?.[key];
 if(validSkill(value))return value;
 // Compatibility only. The UI never labels this estimate as a save attribute.
 const fallback=p?.ovr??70;return Math.max(1,Math.min(99,Number.isFinite(fallback)?fallback:70));
}
export const meanSkill=(p,...keys)=>keys.reduce((n,k)=>n+skill(p,k),0)/keys.length;
export function maxPlayerSpeed(p){return (4.8+skill(p,'sprintspeed')*.034)*(.75+(p.fitness??100)*.0025);}
export function mergeSkillData(career,state,{allowDifferentSave=false}={}){
 if(!Array.isArray(state?.skillSchema)||!Array.isArray(state.players)||!state.save?.sha1||!career?.base?.sha1||(!allowDifferentSave&&career.base.sha1!==state.save.sha1)||career.userTeamId!==state.userTeamId)return 0;
 if(career.skillSource?.saveSha1===state.save.sha1&&career.skillSource?.exportedAt===state.exportedAt)return 0;
 const incoming=new Map(state.players.map(p=>[p[0],p[17]]));let count=0;
 for(const p of career.players){
  const values=incoming.get(p[0]);if(!values)continue;
  const skills=unpackSkills(values,state.skillSchema);
  if(Object.keys(skills).length){p[17]=SKILL_KEYS.map(k=>skills[k]??null);count++;}
 }
 if(count){career.skillSchema=[...SKILL_KEYS];career.skillSource={saveSha1:state.save.sha1,exportedAt:state.exportedAt};}
 return count;
}
