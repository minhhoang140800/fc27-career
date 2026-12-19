export const POSITION_CODES=['GK','SW','RWB','RB','RCB','CB','LCB','LB','LWB','RDM','CDM','LDM','RM','RCM','CM','LCM','LM','RAM','CAM','LAM','RF','CF','LF','RW','RS','ST','LS','LW'];
export const ROLE_NAMES={keeper:'Thủ môn',sweeperKeeper:'Thủ môn quét',defender:'Hậu vệ giữ vị trí',ballPlayingDefender:'Trung vệ triển khai bóng',fullback:'Hậu vệ biên giữ vị trí',wingback:'Hậu vệ chồng biên',invertedFullback:'Hậu vệ bó vào giữa',holding:'Tiền vệ mỏ neo',deepPlaymaker:'Kiến thiết lùi sâu',boxToBox:'Tiền vệ con thoi',playmaker:'Tiền vệ sáng tạo',shadowStriker:'Tiền vệ xâm nhập',winger:'Bám biên',insideForward:'Tiền đạo cắt vào trong',advancedForward:'Tiền đạo chạy sau lưng',targetForward:'Tiền đạo làm tường',falseNine:'Số 9 lùi sâu'};
export function rolesFor(position){
 if(position==='GK')return ['keeper','sweeperKeeper'];
 if(['SW','CB','RCB','LCB'].includes(position))return ['defender','ballPlayingDefender'];
 if(['RB','LB','RWB','LWB'].includes(position))return ['fullback','wingback','invertedFullback'];
 if(['CDM','RDM','LDM'].includes(position))return ['holding','deepPlaymaker','boxToBox'];
 if(['CM','RCM','LCM'].includes(position))return ['boxToBox','playmaker','holding','deepPlaymaker'];
 if(['CAM','RAM','LAM'].includes(position))return ['playmaker','shadowStriker','falseNine'];
 if(['LW','RW','LM','RM'].includes(position))return ['winger','insideForward','playmaker'];
 return ['advancedForward','targetForward','falseNine'];
}
export function playerDuty(position,requested){const options=rolesFor(position);return options.includes(requested)?requested:options[0];}
export function normalizeTactics(input=0){
 const data=typeof input==='number'?{mentality:input}:input||{};
 const number=(key,fallback,min=0,max=100)=>Number.isFinite(data[key])?Math.max(min,Math.min(max,Math.round(data[key]))):fallback;
 const mentality=number('mentality',0,-2,2);
 const choose=(key,options,fallback)=>options.includes(data[key])?data[key]:fallback;
 return {mentality,buildUp:choose('buildUp',['balanced','short','counter'],'balanced'),pressing:choose('pressing',['low','balanced','high'],mentality>0?'high':mentality<0?'low':'balanced'),width:number('width',50+mentality*7),lineHeight:number('lineHeight',50+mentality*10),tempo:number('tempo',50+mentality*7)};
}
export function dutyTarget(duty,{depth,left,ballDepth,ballLeft,own}){
 if(!own)return {depth,left};
 const side=left<50?-1:1;
 if(['defender','fullback','holding'].includes(duty))depth-=7;
 if(duty==='wingback'){depth+=12;left=50+side*Math.max(34,Math.abs(left-50));}
 if(duty==='invertedFullback'){depth+=6;left=50+side*12;}
 if(duty==='deepPlaymaker'){depth-=8;left=left*.75+ballLeft*.25;}
 if(duty==='boxToBox')depth+=ballDepth>58?6:-3;
 if(duty==='playmaker'){depth=Math.min(depth,ballDepth+5);left=left*.8+ballLeft*.2;}
 if(duty==='shadowStriker')depth+=10;
 if(duty==='winger')left=50+side*Math.max(32,Math.abs(left-50));
 if(duty==='insideForward'){left=50+(left-50)*.5;depth+=7;}
 if(duty==='advancedForward')depth+=5;
 if(duty==='targetForward'){depth-=5;left=50+(left-50)*.45;}
 if(duty==='falseNine'){depth-=15;left=50+(left-50)*.4;}
 return {depth,left};
}
