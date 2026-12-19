// FC26/27 catalog order; FC27 players table stores 30 bits in trait1 and 17 in trait2.
// Names are identifiers, not executable code from third party projects. See docs/playstyles.md.
export const PLAYSTYLES=Object.freeze(['finesseShot','chipShot','powerShot','deadBall','precisionHeader','acrobatic','lowDrivenShot','gamechanger','incisivePass','pingedPass','longBallPass','tikiTaka','whippedPass','inventive','jockey','block','intercept','anticipate','slideTackle','aerialFortress','technical','rapid','firstTouch','trickster','pressProven','quickStep','relentless','longThrow','bruiser','enforcer','farThrow','footwork','crossClaimer','rushOut','farReach','deflector']);
export const STYLE_NAMES=['Finesse Shot','Chip Shot','Power Shot','Dead Ball','Precision Header','Acrobatic','Low Driven Shot','Gamechanger','Incisive Pass','Pinged Pass','Long Ball Pass','Tiki Taka','Whipped Pass','Inventive','Jockey','Block','Intercept','Anticipate','Slide Tackle','Aerial Fortress','Technical','Rapid','First Touch','Trickster','Press Proven','Quick Step','Relentless','Long Throw','Bruiser','Enforcer','Far Throw','Footwork','Cross Claimer','Rush Out','Far Reach','Deflector'];
export function decodePlaystyles(raw){
 const fields=['trait1','trait2','icontrait1','icontrait2'];
 if(!fields.every(k=>Number.isInteger(raw?.[k])&&raw[k]>=0&&raw[k]<(k.endsWith('1')?2**30:2**17)))return null;
 const masks=Object.fromEntries(fields.map(k=>[k,raw[k]])),styles={};
 for(let i=0;i<PLAYSTYLES.length;i++){
  const group=i<30?1:2,bit=2**(i<30?i:i-30);
  if(masks['icontrait'+group]&bit)styles[PLAYSTYLES[i]]=2;
  else if(masks['trait'+group]&bit)styles[PLAYSTYLES[i]]=1;
 }
 // Hidden personality/injury traits and unrecognized bits never become gameplay styles.
 return {schema:1,source:'fc27-players-30+17',masks,styles};
}
export const styleLevel=(p,key)=>[1,2].includes(p?.playstyles?.[key])?p.playstyles[key]:0;
export const styleBoost=(p,key,normal,enhanced=normal*1.75)=>[0,normal,enhanced][styleLevel(p,key)];
const best=(p,keys,normal)=>Math.max(0,...keys.map(k=>styleBoost(p,k,normal)));
// Context-specific modifiers, calibrated for this simulator; these are not EA's private formulas.
export function passingStyle(p,{distance=15,lofted=false,through=false,throwIn=false,keeperThrow=false}={}){
 const keys=throwIn?['longThrow']:keeperThrow?['farThrow']:lofted?['longBallPass','whippedPass']:distance<20?['tikiTaka']:['longBallPass'];
 if(through)keys.push('incisivePass');
 return {accuracy:best(p,keys,.12)+styleBoost(p,'inventive',.025),speed:best(p,lofted?['longBallPass','whippedPass']:['pingedPass'],.07),lead:through?styleBoost(p,'incisivePass',.15):0};
}
export function shootingStyle(p,{method='foot',distance=18,angle=0,keeperDistance=99}={}){
 const candidates=method==='header'?['precisionHeader']:method==='volley'?['acrobatic']:method==='freeKick'?['deadBall']:method==='penalty'?[]:[...(distance>19?['powerShot']:['lowDrivenShot']),...(angle>6?['finesseShot','gamechanger']:[]),...(distance<22&&keeperDistance<12?['chipShot']:[])];
 return {quality:best(p,candidates,.035),power:method==='foot'?styleBoost(p,'powerShot',.06):0};
}
export function controlStyle(p,underPressure=false){return best(p,['technical','trickster'],3)+(underPressure?best(p,['pressProven','enforcer'],4):0);}
export const aerialStyle=(p,defending=false)=>best(p,p.gk?['crossClaimer']:defending?['aerialFortress']:['precisionHeader'],5);
export const tackleStyle=(p,sliding=false)=>best(p,sliding?['slideTackle']:['anticipate','bruiser'],4);
