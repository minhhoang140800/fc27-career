import {captureChanges,recordChanges,restoreChanges,historyKey} from './career-history.js';
import {PLAYSTYLES,STYLE_NAMES} from './career-playstyles.js';
// Career Deck – play the FC 27 career on the phone (UI). Logic lives in career-engine.js.
import {branchKey,messageKey,canPlayPosition,isAcademy,compareHub,COMPETITIONS,mergeReferenceData} from './career-data.js';
import {localizeMail} from './career-mail.js';
import {financeSummary} from './career-finance.js';
import {competitionKind,knockoutBracket} from './career-competitions.js';
import * as E from './career-engine.js';
import { initLang, setLang, lang } from './i18n.js';
import {SKILL_KEYS,SKILL_LABELS,unpackSkills,mergeSkillData} from './career-skills.js';
import {normalizeTactics,ROLE_NAMES,rolesFor,playerDuty,POSITION_CODES} from './career-tactics.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEFAULT_REPO = 'minhhoang140800/fc27-career';
const repo = () => localStorage.getItem('cd_gh_repo') || DEFAULT_REPO;
const token = () => localStorage.getItem('cd_gh_token') || '';
const fmtDate = (d,year=false) => { const s = String(d || ''); return s.length === 8 ? `${s.slice(6)}/${s.slice(4,6)}${year?'/'+s.slice(0,4):''}` : '--'; };
// fixture times are UTC; show Spain time like the game (UTC+1 winter, +2 summer)
const fmtTime = (t, d) => {
  if (t == null || t < 0) return '';
  const y = Math.floor(d / 10000), md = d % 10000;
  const last = (m) => { const x = new Date(Date.UTC(y, m + 1, 0)); return x.getUTCDate() - x.getUTCDay(); };
  const off = md >= 300 + last(2) && md < 1000 + last(9) ? 2 : 1;
  const h = (Math.floor(t / 100) + off) % 24;
  return `${String(h).padStart(2, '0')}:${String(t % 100).padStart(2, '0')}`;
};
const money = (v) => (v == null ? '--' : v >= 1e6 ? `€${(v / 1e6).toFixed(1)}M` : `€${Math.round(v / 1e3)}K`);
const toast = (m) => { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2800); };
const crest = (name, id, small) => {
  const h = (Number(id) * 47) % 360;
  const ini = String(name || '?').split(/\s+/).filter((w) => w && !/^(fc|cf|de|real|club)$/i.test(w)).map((w) => w[0]).join('').slice(0, 3).toUpperCase();
  return `<div role="img" aria-label="${esc(name)}" title="${esc(name)}" class="crest${small ? ' s' : ''}" style="background:hsl(${h} 50% 35%)"><img alt="" loading="lazy" src="https://cdn.futbin.com/content/fifa25/img/clubs/${Number(id)}.png" onload="this.parentNode.classList.add('img')" onerror="this.remove()"><span>${esc(ini)}</span></div>`;
};

/* ---------- storage (IndexedDB) ---------- */
const DB = 'career_deck_mobile';
const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function kvGet(k) { const db = await idb(); return new Promise((res) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => {db.close();res(r.result);}; r.onerror = () => {db.close();res(undefined);}; }); }
async function kvSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => {db.close();res(true);}; t.onerror = () => {db.close();rej(t.error);}; }); }
let saveTimer = null;
let writeQueue = Promise.resolve();
let historyWriting=false;
let trackedBranch=null,trackedChanges=null;
async function writeCareerAndHistory(data,key,history){
 const db=await idb();return new Promise((resolve,reject)=>{const tx=db.transaction('kv','readwrite'),store=tx.objectStore('kv');store.put(data,'career');store.put(data,key);store.put(history,'history:'+key);tx.oncomplete=()=>{db.close();resolve();};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Không lưu được Career'));};});
}
function flushCareer(name){
 if(!C)return Promise.resolve();
 if(historyWriting)return writeQueue;
 C.localSavedAt=Date.now();const data=JSON.stringify(C),key=branchKey(C),next=captureChanges(C),identity={base:C.base,save:C.save};
 writeQueue=writeQueue.catch(()=>{}).then(async()=>{
  let history=await kvGet('history:'+key);
  if(trackedBranch!==key){
   const stored=await kvGet(key);let previous=null;try{previous=stored?JSON.parse(stored):null;}catch{}
   trackedBranch=key;trackedChanges=previous&&branchKey(previous)===key?captureChanges(previous):next;
  }
  history=recordChanges(history,identity,trackedChanges,next,name);
  await writeCareerAndHistory(data,key,history);trackedChanges=next;
 });
 return writeQueue.then(()=>{if($('top-sync'))$('top-sync').textContent='Đã lưu máy';}).catch(e=>{toast('Lưu thất bại: '+e.message);throw e;});
}
const persist = () => { clearTimeout(saveTimer); if ($('top-sync')) $('top-sync').textContent = 'Đang lưu'; saveTimer = setTimeout(() => flushCareer().catch(() => {}), 300); };


/* ---------- state ---------- */
let S = null; // career state from the PC
let LIVE = null; // live game data (career-data.json): real date in the running game, transfer budget
const WRITEBACK_ON = false; // PC side keeps writing phone progress into saves OFF until date + stats are verified
const dmyToYmd = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || ''); return m ? Number(m[3] + m[2] + m[1]) : null; };
let latestRemote = null;
let C = null; // engine career (phone progress)
let returnHome = false; // opened from the main page's next-match card
let page = 'home';
const P = () => C.players || S.players; // engine keeps its own copy (team changes)
const playerRow = (id) => { const list = P(); return list.find ? list.find((p) => (Array.isArray(p) ? p[0] : p.id) === id) : null; };
const pv = (p) => Array.isArray(p) ? { id: p[0], name: p[1], teamId: p[2], pos: p[3], pg: p[4], age: p[5], ovr: p[6], pot: p[7], jersey: p[8], con: p[9], loan: p[10] === 1, loanFrom:p[11],meta:p[18], female: p[12] === 1, fit: p[13] ?? null, mor: p[14] ?? null, form: p[15] ?? null, inj: p[16] === 1 } : p;
const face = (p) => { const ini = esc(String(p.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()); return `<div class="face"><img alt="" loading="lazy" src="https://cdn.futwiz.com/assets/img/fc26/faces/${Number(p.id)}.png" onload="this.parentNode.classList.add('has-img')" onerror="this.remove()"><span>${ini}</span></div>`; };
const fitBar = (p) => p.fit == null ? '' : `<div class="fit"><i style="width:${p.fit}%;background:${p.fit >= 75 ? 'var(--ok)' : p.fit >= 50 ? 'var(--warn)' : 'var(--bad)'}"></i></div>`;
const mood = p => p.mor == null ? '' : `<svg class="morale" viewBox="0 0 24 24" aria-label="Tinh thần ${p.mor}" style="color:${fitColor(p.mor)}"><circle cx="12" cy="12" r="9"/><path d="M8 9h.1M16 9h.1M7 15 Q12 ${p.mor>=70?20:p.mor>=45?15:10} 17 15"/></svg>`;
const formIcon = p => p.form == null ? '' : `<span class="form-icon" title="Phong độ ${p.form}" style="color:${fitColor(p.form)}">${p.form>=70?'↗':p.form>=45?'→':'↘'}</span>`;
const teamName = (id) => (S.teams.find((t) => t[0] === id) || [])[1] || `CLB ${id}`;
const nameOf = (id) => { const p = playerRow(id); return p ? pv(p).name : `#${id}`; };
const squad = (tid) => P().map(pv).filter((p) => p.teamId === tid).sort((a, b) => b.ovr - a.ovr);
const compName = (id) => S.compNames?.[id] || COMPETITIONS[id] || 'Cúp / Giải đấu';

/* ---------- github ---------- */
async function gh(path, opts = {}) {
  const r = await fetch(`https://api.github.com/repos/${repo()}/contents/${path}`, { ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token()}`, ...(opts.headers || {}) }, cache: 'no-store' });
  return r;
}
const b64 = (txt) => { const bytes = new TextEncoder().encode(txt); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
async function sendJournal() {
  if (!WRITEBACK_ON) { toast('Ghi về FC 27 đang tắt'); return; }
  if (!token()) { toast('Nhập GitHub Token ở tab Đồng bộ trước.'); return; }
  const j = E.buildJournal(C);
  if (!j.results.length && !j.transfers.length) { toast('Chưa có gì mới để gửi.'); return; }
  const cur = await gh('data/mobile-journal.json?ref=main');
  const sha = cur.ok ? (await cur.json()).sha : undefined;
  const put = await gh('data/mobile-journal.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: `Career journal ${j.date}`, content: b64(JSON.stringify(j)), branch: 'main', ...(sha ? { sha } : {}) }) });
  if (!put.ok) { toast('Gửi lỗi: HTTP ' + put.status); return; }
  C.lastJournalId = j.id; persist();
  toast('Đã gửi. Khi FC 27 tắt, app PC sẽ ghi thành save mới.');
  renderSync();
}
async function readStatus() {
  if (!token()) return null;
  try { const r = await gh('data/career-status.json?ref=main'); if (!r.ok) return null; const j = await r.json(); return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), (c) => c.charCodeAt(0)))); } catch { return null; }
}

/* ---------- load ---------- */
async function load(forceRemote = false) {
  $('loading').style.display = 'flex';
  let remote = null;
  try {
    if(window.overlayApi?.getCareerState)remote=await window.overlayApi.getCareerState();
    else {const r = await fetch('./data/career-state.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) remote = await r.json();}
  } catch {}
  try { const r = await fetch('./data/career-data.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) { const j = await r.json(); LIVE = { date: dmyToYmd(j.inGameDate), budget: j.transferBudget ?? null, at: j.liveUpdatedAt || j.updatedAt }; } } catch {}
  // Budget must be bound to the source save by the PC exporter; never borrow a live balance here.
  const saved = await kvGet('career').catch(() => null);
  let local = null; try { local = saved ? E.loadCareer(JSON.parse(saved)) : null; } catch {}
  let reference=remote;
  if(local&&!forceRemote&&local.referenceSchema!==5&&remote?.save?.sha1!==local.base?.sha1){
    const list=await readRepoJson('data/career-saves.json');
    const own=list?.saves?.find(s=>s.file===local.base?.file&&s.sha1===local.base?.sha1);
    if(own?.snapshot){const found=await readRepoJson(own.snapshot);if(found?.save?.sha1===local.base.sha1)reference=found;}
  }
  latestRemote = remote;
  if (local && !forceRemote) { C = local; S = C; mergeReferenceData(C,reference);if(mergeSkillData(C,reference))persist(); }
  else if (remote) {
    if (local) await kvSet('archive-' + Date.now(), JSON.stringify(local));
    S = remote; C = E.createCareer(remote); C.mode = 'parallel'; S = C; persist();
  }
  if(C){mergeReferenceData(C,reference);E.hydrateMatchPlaystyles(C);}
  if (!S) { $('loading').textContent = 'Chưa có dữ liệu Career. Mở app Career Deck trên PC (có save Career FC 27) để gửi lên.'; return; }
  $('loading').style.display = 'none';
  // buttons on the main page's next-match card: career.html?act=match | day
  const act = C.activeMatch ? null : new URLSearchParams(location.search).get('act');
  history.replaceState(null, '', location.pathname);
  go('home');
  // opened from the main page: go back there afterwards (it shows the phone progress too)
  if (act) returnHome = true;
  if (act === 'match') { const fx = await advanceToFixture(); persist(); if (fx) openPreMatch(fx[0]); }
  if (act === 'day') { document.getElementById('go-day')?.click(); setTimeout(() => { location.href = './'; }, 1500); }
}

/* ---------- header ---------- */
function renderTop() {
  $('top-crest').innerHTML = crest(S.userTeamName, S.userTeamId, true);
  $('top-club').textContent = S.userTeamName || 'CLB của bạn';
  $('top-date').textContent = fmtDate(C.progress?.date || C.date || S.date);
  $('top-budget').textContent = money(C.progress?.budget);
  $('top-sync').textContent = 'Đã lưu';
  $('top-sync').className = 'chip ok';
  $('top-sync').onclick = () => go('sync');

}

/* ---------- home ---------- */
function rankLine(f, tid) {
  const st = S.standings.find((s) => s[0] === (tid === f[7] ? f[5] : f[6]));
  if (!st) return '';
  const rows = E.table(C, st[1]);
  const i = rows.findIndex((r) => (r.teamId ?? r[2]) === tid);
  return i >= 0 ? `Hạng ${i + 1}/${rows.length}` : '';
}
const ymdUTC = (d) => Date.UTC(Math.floor(d / 1e4), Math.floor(d / 100) % 100 - 1, d % 100);
const teamOvr = (id) => Math.round((S.teams.find((t) => t[0] === id) || [])[3] || 0);
function mainGroup() { const groups = userGroups(); return groups.find((x) => /LALIGA|Liga/i.test(compName(x))) || groups[0]; }
function formOf(n = 5) {
  const res = (f) => C.progress?.results?.[f[0]] || (f[11] > 0 ? { homeGoals: f[9], awayGoals: f[10] } : null);
  return S.fixtures.filter((f) => (f[7] === S.userTeamId || f[8] === S.userTeamId) && res(f)).sort((a, b) => a[3] - b[3] || a[4] - b[4]).slice(-n).map((f) => {
    const r = res(f); const home = f[7] === S.userTeamId; const d = home ? r.homeGoals - r.awayGoals : r.awayGoals - r.homeGoals;
    return { k: d > 0 ? 'W' : d < 0 ? 'L' : 'D', t: d > 0 ? 'T' : d < 0 ? 'B' : 'H', score: `${r.homeGoals}-${r.awayGoals}`, opp: home ? f[8] : f[7] };
  });
}
function renderHome() {
  const f = E.nextUserFixture(C);
  const today = C.progress?.date || S.date;
  let html = '';
  if (false && LIVE?.date && S.date && LIVE.date !== S.date) {
    html += `<div class="card" style="border-color:#854d0e;background:rgba(245,158,11,.1)"><b>Game trên PC đang ở ngày ${fmtDate(LIVE.date)}</b><div class="sm" style="margin-top:4px">Save đang chơi trên điện thoại ở ngày ${fmtDate(S.date)}. Lưu game trên PC rồi chọn đúng save ở tab Đồng bộ để chơi tiếp đúng chỗ.</div></div>`;
  }
  html += '<div class="card match">';
  if (f) {
    const left = Math.round((ymdUTC(f[3]) - ymdUTC(today)) / 864e5);
    const side = (tid) => `<div class="t">${crest(teamName(tid), tid)}<span>${esc(teamName(tid))}</span><small>${tid === f[7] ? 'Sân nhà' : 'Sân khách'} • OVR ${teamOvr(tid)}</small><small>${rankLine(f, tid)}</small></div>`;
    html += `<div class="row sb"><span class="h2">Trận kế tiếp</span><span class="chip ok">${left <= 0 ? 'Hôm nay' : left === 1 ? 'Ngày mai' : 'Còn ' + left + ' ngày'}</span></div>
      <div class="muted sm" style="margin-top:4px">${esc(compName(f[1]))} • Vòng ${f[2]} • ${fmtDate(f[3])} ${fmtTime(f[4], f[3])}</div>
      <div class="vs">${side(f[7])}<b class="muted">VS</b>${side(f[8])}</div>
      <div class="grid2"><button class="btn" id="go-match">${left <= 0 ? 'Chuẩn bị trận' : 'Tiếp tục tới trận'}</button><button class="btn ghost" id="go-day">Qua 1 ngày</button></div>
      <details class="advance"><summary>Tua thời gian</summary><button class="btn ghost" id="go-quick">Sim nhanh trận kế tiếp</button></details>`;
  } else { const season=E.seasonStatus(C); html += `<b>Mùa giải ${season.year}/${season.year+1}</b><button class="btn" id="season-next" ${season.ready?'':'disabled'}>Chuyển sang mùa mới</button>`; }
  html += '</div>';
  const problems = squad(S.userTeamId).filter(p => p.inj || (p.fit != null && p.fit < 65));
  const expiring = squad(S.userTeamId).filter(p => p.con && p.con <= Math.floor(today / 10000) + 1);
  html += `<div class="card"><div class="row sb"><b>Việc cần xử lý</b></div><div class="list">${problems.slice(0,3).map(p => `<button class="li task" data-task="${p.id}"><span class="grow">${esc(p.name)}</span><span>${p.inj ? '✚ Chấn thương' : 'Thể lực ' + Math.round(p.fit) + '%'}</span></button>`).join('')}${expiring.length ? `<button class="li task" data-team-task>Hợp đồng sắp hết <b>${expiring.length}</b></button>` : ''}${!problems.length && !expiring.length ? '<div class="muted sm">Đội bóng sẵn sàng</div>' : ''}</div></div>`;
  // Club dashboard: next fixtures keep the old inbox tile position.
  const L = lineupOk();
  const g = mainGroup();
  let rank = null;
  if (g != null) { const rows = E.table(C, g); const i = rows.findIndex((r) => r[2] === S.userTeamId); if (i >= 0) rank = { pos: i + 1, n: rows.length, pts: rows[i][8] }; }
  const form = formOf(5);
  const m = S.messages || {};
  const upcoming=S.fixtures.filter(x=>(x[7]===S.userTeamId||x[8]===S.userTeamId)&&x[3]>=today&&!C.progress.results[x[0]]&&x[11]===0).sort((a,b)=>a[3]-b[3]||a[4]-b[4]).slice(0,3);
  const avg = L ? Math.round(L.slots.reduce((a, x) => a + (pInfo(x.playerid)?.ovr || 0), 0) / 11) : 0;
  html += `<div class="tiles">
    <button class="tile" id="t-xi"><b>Đội hình</b><div class="tpitch">${L ? L.slots.map((x) => { const q = slotXY(x); return `<i class="${x.posId === 0 ? 'gk' : ''}" style="left:${q.left}%;top:${q.top}%"></i>`; }).join('') : ''}</div><div class="row sb sm"><span>${esc(L?.formation || '')}</span><span class="muted">OVR ${avg}</span></div></button>
    <button class="tile" id="t-rank"><b>Xếp hạng</b>${rank ? `<div class="big">${rank.pos}<small>/${rank.n}</small></div><div class="muted sm meta1">${esc(compName(g))}</div>` : '<div class="muted sm">—</div>'}<div class="fchips">${form.map((x) => `<span class="${x.k}">${x.t}</span>`).join('')}</div>${rank ? `<div class="row sb sm"><span class="muted">${form.length ? form.length + ' trận gần nhất' : ''}</span><b>${rank.pts} điểm</b></div>` : ''}</button>
    <button class="tile" id="t-tr"><b>Tài chính</b><div class="big2">${money(C.progress?.budget)}</div><div class="row sb sm"><span class="muted">Ngân sách</span><b style="color:var(--ac)">Chi tiết ›</b></div></button>
    <button class="tile fixtures-tile" id="t-fixtures"><b>Lịch sắp tới</b><div class="compact-fixtures">${upcoming.map(x=>{const id=x[7]===S.userTeamId?x[8]:x[7];return `<div class="fixture-mini">${crest(teamName(id),id,true)}<span class="venue" title="${x[7]===S.userTeamId?'Sân nhà':'Sân khách'}">${x[7]===S.userTeamId?'H':'A'}</span><time>${fmtDate(x[3])}</time></div>`;}).join('')||'<span class="muted sm">Chưa có lịch</span>'}</div></button>
  </div>`;
  const recent = (C.progress?.recent || []).slice(-6).reverse();
  if (recent.length) html += `<div class="card"><div class="h2">Kết quả gần đây trên điện thoại</div><div class="list">${recent.map((r) => `<div class="li"><div class="grow"><b>${esc(teamName(r.home))} ${r.homeGoals} - ${r.awayGoals} ${esc(teamName(r.away))}</b><span class="muted sm">${fmtDate(r.date)} • ${esc(compName(r.comp))}</span></div></div>`).join('')}</div></div>`;
  const news = (C.progress?.news || []).slice(-8).reverse();
  if (news.length) html += `<div class="card"><div class="h2">Tin mới</div><div class="list">${news.map((n) => `<div class="li"><div class="grow"><b>${esc(n.title || n.text || '')}</b><span class="muted sm">${fmtDate(n.date)}</span></div></div>`).join('')}</div></div>`;
  const emails=[...(m.emails||[])].sort(newestFirst).slice(0,3),social=[...(m.social||[])].sort(newestFirst).slice(0,3);
  html+=`<div class="card home-inbox"><div class="row sb"><b>Hộp thư <span class="muted sm">${(m.emails||[]).length} thư</span></b><div class="row"><button class="chip" id="home-chats">Tin nhắn ${(m.chats||[]).length}</button><button class="chip" id="home-mail">Tất cả ›</button></div></div>${emails.map((x,i)=>`<button class="home-mail-row" data-home-email="${i}"><span class="grow"><small class="muted">${esc(mailFrom(x))}</small><b>${esc(fillNames(displayMail(x).subject))}</b></span><time>${fmtDate(x.date)}</time></button>`).join('')||'<span class="muted sm">Trống.</span>'}</div>`;
  html+=`<div class="card home-social"><div class="row sb"><b>Báo chí & MXH</b><button class="chip" id="home-social">Tất cả ›</button></div>${social.map(x=>{const a=socialAuthor(x);return `<div class="social-mini"><div class="row sb"><b>${esc(a.name)}</b><time>${fmtDate(x.date)}</time></div><p>${esc(fillNames(x.text))}</p></div>`;}).join('')||'<span class="muted sm">Trống.</span>'}</div>`;
  if(C.activeMatch) html = `<button class="btn" id="resume-match">Tiếp tục trận · ${C.activeMatch.minute}′</button>` + html;
  $('p-home').innerHTML = html;
  $('resume-match')?.addEventListener('click',()=>openMatch(C.activeMatch.fixtureIndex,0,E.restoreMatch(C.activeMatch)));
  $('season-next')?.addEventListener('click',finishSeason);
  $('home-mail').onclick = () => {inboxTab='email';go('inbox');};
  $('home-chats').onclick = () => {inboxTab='chat';go('inbox');};
  $('home-social').onclick = () => {inboxTab='social';go('inbox');};
  document.querySelectorAll('[data-home-email]').forEach(b=>b.onclick=()=>{const x=emails[Number(b.dataset.homeEmail)];go('inbox');const index=(S.messages.emails||[]).findIndex(m=>m.id===x.id);$('ib-list').querySelector('[data-k="e'+index+'"]')?.click();});
  document.querySelectorAll('[data-task]').forEach(b => b.onclick = () => playerSheet(Number(b.dataset.task)));
  document.querySelector('[data-team-task]')?.addEventListener('click', () => { squadView = 'hub'; go('squad'); });
  $('t-xi').onclick = () => { squadView = 'sheet'; go('squad'); };
  $('t-rank').onclick = () => { compTab = 'table'; go('comp'); };
  $('t-tr').onclick = () => go('finance');
  $('t-fixtures').onclick = () => {compTab='next';go('comp');};
  $('go-match')?.addEventListener('click', async () => { if(C.activeMatch){openMatch(C.activeMatch.fixtureIndex,0,E.restoreMatch(C.activeMatch));return;} const fx = await advanceToFixture(); persist(); if (fx) openPreMatch(fx[0] ?? fx.index ?? fx); });
  $('go-day')?.addEventListener('click', async () => { if(C.activeMatch){toast('Hãy hoàn tất trận đang chơi');return;} await new Promise(r=>setTimeout(r,0)); const r = E.advanceDay(C); persist(); renderAll(); });
  $('go-quick')?.addEventListener('click', async () => { if(C.activeMatch){openMatch(C.activeMatch.fixtureIndex,0,E.restoreMatch(C.activeMatch));return;} const fx = await advanceToFixture(); if (fx) { E.quickSim(C, fx[0] ?? fx.index ?? fx, {userTactic:Number(localStorage.getItem('cd_tac')||0)}); persist(); toast('Đã sim xong trận.'); renderAll(); } });
}

/* ---------- players: fitness ring, stats ---------- */
const POS_CODE = ['GK', 'SW', 'RWB', 'RB', 'RCB', 'CB', 'LCB', 'LB', 'LWB', 'RDM', 'CDM', 'LDM', 'RM', 'RCM', 'CM', 'LCM', 'LM', 'RAM', 'CAM', 'LAM', 'RF', 'CF', 'LF', 'RW', 'RS', 'ST', 'LS', 'LW'];
const posGroup = (code) => { const i = POS_CODE.indexOf(code); return i === 0 ? 'GK' : i <= 8 ? 'DEF' : i <= 19 ? 'MID' : i > 0 ? 'FWD' : null; };
const pInfo = (id) => { const r = id != null ? playerRow(id) : null; return r ? pv(r) : null; };
const fitColor = (f) => f == null || f >= 75 ? 'var(--ok)' : f >= 50 ? 'var(--warn)' : 'var(--bad)';
// face inside a ring: the green arc = fitness (no number)
const ringFace = (p) => `<div class="pf" style="--f:${p?.fit ?? 100};--fc:${fitColor(p?.fit)}">${p ? face(p) : '<div class="face"></div>'}</div>`;
const shortName = (n) => { const w = String(n || '').split(' '); const last = w[w.length - 1]; return String(n).length <= 12 || last.length <= 3 ? String(n) : last; };
function statsOf(id) {
  const s = (S.stats?.[id] || C.stats?.[id] || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).slice();
  for (const r of Object.values(C.progress?.results || {})) for (const l of r.players || []) if (l[0] === id) { s[0]++; s[1] += l[2]; s[2] += l[3]; s[3] += l[4]; s[4] += l[7]; s[5] += l[5]; s[6] += l[6]; s[7] += l[8]; }
  return { apps: s[0], min: s[1], g: s[2], a: s[3], avg: s[0] ? s[4] / s[0] / 10 : null, y: s[5], r: s[6], cs: s[7], motm: s[8], saves: s[9] };
}

/* ---------- line-up board (team sheet) ---------- */
// Tap two players to swap them. Only the two touched tokens are redrawn (no page reload).
function lineupOk() {
  const L = C.lineup; if (!L?.slots?.length) return null;
  const mine = new Set(squad(S.userTeamId).map((p) => p.id));
  L.subs = (L.subs || []).filter((id) => mine.has(id));
  for (const x of L.slots) if (x.playerid != null && !mine.has(x.playerid)) x.playerid = null;
  const used = new Set([...L.slots.map((x) => x.playerid), ...L.subs]);
  const rest = squad(S.userTeamId).filter((p) => !used.has(p.id));
  for (const x of L.slots) if (x.playerid == null && rest.length) { const i = Math.max(0, rest.findIndex((p) => p.pg === posGroup(POS_CODE[x.posId]))); x.playerid = rest.splice(i, 1)[0].id; }
  L.reserves = rest.map((p) => p.id).filter((id) => !L.slots.some((x) => x.playerid === id));
  return L;
}
// vertical pitch, attacking up: GK at the bottom
const slotXY = (x) => ({ left: +(8 + (x.x ?? 0.5) * 84).toFixed(1), top: +(x.posId === 0 ? 90.5 : 79 - Math.max(0, ((x.y ?? 0.5) - 0.12) / 0.76) * 68).toFixed(1) });
function tokHTML(id, code) {
  const p = pInfo(id); const off = p && code && !canPlayPosition(p,code);
  return `${ringFace(p)}<em class="ov">${p?.ovr ?? ''}</em><span class="snm">${esc(p ? shortName(p.name) : '—')}</span><span class="sps${off ? ' off' : ''}">${esc(code || '')}</span><span class="token-status">${p?mood(p)+formIcon(p):''}</span>`;
}
const benchHTML = (id) => { const p = pInfo(id); return `${ringFace(p)}<em class="ov">${p?.ovr ?? ''}</em><span class="snm">${esc(p ? shortName(p.name) : '')}</span><span class="sps">${esc(p?.pos || '')}</span><span class="token-status">${p?mood(p)+formIcon(p):''}</span>`; };
const PITCH_LINES = '<i class="ln" style="inset:3% 5%"></i><i class="ln" style="left:5%;right:5%;top:50%;height:0;border-width:1px 0 0"></i><i class="ln" style="left:50%;top:50%;width:24%;aspect-ratio:1;border-radius:50%;transform:translate(-50%,-50%)"></i><i class="ln" style="left:28%;right:28%;top:3%;height:13%;border-top:0"></i><i class="ln" style="left:28%;right:28%;bottom:3%;height:13%;border-bottom:0"></i>';
const idAt = (L, k) => (k.kind === 'slot' ? L.slots[k.i].playerid : k.kind === 'sub' ? L.subs[k.i] : L.reserves[k.i]);
const setAt = (L, k, id) => { if (k.kind === 'slot') L.slots[k.i].playerid = id; else if (k.kind === 'sub') L.subs[k.i] = id; else L.reserves[k.i] = id; };
function board(host,L,opts={}){
 let pick=null,holdTimer=null,holdOrigin=null,suppressClickUntil=0;
 const cancelHold=()=>{clearTimeout(holdTimer);holdTimer=null;};
 host.onpointerdown=e=>{
  cancelHold();if(!e.isPrimary||e.button!==0)return;const t=e.target.closest('[data-k]');if(!t)return;
  holdOrigin={x:e.clientX,y:e.clientY};
  const id=idAt(L,{kind:t.dataset.k,i:Number(t.dataset.i)});
  holdTimer=setTimeout(()=>{holdTimer=null;suppressClickUntil=Date.now()+1000;pick=null;host.querySelectorAll('.sel').forEach(x=>x.classList.remove('sel'));playerSheet(id);},550);
 };
 host.onpointermove=e=>{if(holdOrigin&&Math.hypot(e.clientX-holdOrigin.x,e.clientY-holdOrigin.y)>10)cancelHold();};
 host.onpointerup=host.onpointercancel=host.onpointerleave=cancelHold;
 const tokens=(kind,list)=>`<div class="bgrid">${(list||[]).map((id,i)=>`<button class="btok" data-k="${kind}" data-i="${i}">${benchHTML(id)}</button>`).join('')}</div>`;
 const draw=()=>{host.innerHTML=`<div class="pitch-zoom"><div class="spitch">${PITCH_LINES}${L.slots.map((x,i)=>{const q=slotXY(x);return `<button class="stok" data-k="slot" data-i="${i}" style="left:${q.left}%;top:${q.top}%">${tokHTML(x.playerid,POS_CODE[x.posId])}</button>`}).join('')}</div></div><h3 class="bench-title">Dự bị</h3>${tokens('sub',L.subs)}${opts.reserves===false?'':`<h3 class="bench-title">Dự phòng</h3>${tokens('res',L.reserves)}`}`;};
 host.onclick=e=>{
  if(Date.now()<suppressClickUntil){e.preventDefault();return;}
  const t=e.target.closest('[data-k]');if(!t)return;
  const k={kind:t.dataset.k,i:Number(t.dataset.i)};
  if(!pick){pick=k;t.classList.add('sel');return;}
  if(pick.kind===k.kind&&pick.i===k.i){pick=null;t.classList.remove('sel');return;}
  const a=idAt(L,pick),b=idAt(L,k);
  if(opts.onPair){const r=opts.onPair(pick,k,a,b);if(r!==true){pick=null;draw();return;}}
  setAt(L,pick,b);setAt(L,k,a);pick=null;draw();opts.onChange?.();
 };
 host.oncontextmenu=e=>{const t=e.target.closest('[data-k]');if(t){e.preventDefault();cancelHold();if(Date.now()<suppressClickUntil)return;playerSheet(idAt(L,{kind:t.dataset.k,i:Number(t.dataset.i)}));}};
 draw();
}
// the phone line-up is also the main page's Team sheet (index.html reads it from IndexedDB)
function lineupChanged() { C.lineupEdited = Date.now(); persist(); }
// strongest available XI for the current formation (keeps the formation's positions)
function autoPick(L) {
  const grp = (posId) => posGroup(POS_CODE[posId]);
  const pool = squad(S.userTeamId).filter((p) => !p.inj).sort((a, b) => (b.ovr * (b.fit ?? 100)) - (a.ovr * (a.fit ?? 100)));
  const used = new Set();
  const exact = (code) => pool.find((p) => !used.has(p.id) && p.pos === code);
  for (const x of L.slots) { const p = exact(POS_CODE[x.posId]) || pool.find((p) => !used.has(p.id) && p.pg === grp(x.posId)) || pool.find((p) => !used.has(p.id)); x.playerid = p ? p.id : null; if (p) used.add(p.id); }
  const n = Math.max(7, L.subs?.length || 7);
  L.subs = pool.filter((p) => !used.has(p.id)).slice(0, n).map((p) => p.id); L.subs.forEach((id) => used.add(id));
  L.reserves = squad(S.userTeamId).map((p) => p.id).filter((id) => !used.has(id));
}

/* ---------- tactic slider ---------- */
const TAC = ['Phòng ngự chặt', 'Phòng ngự', 'Cân bằng', 'Tấn công', 'Tổng lực'];
const tacHTML = (lv) => `<div class="tac"><div class="tlbl">${TAC[lv + 2]}</div><div class="tdots">${[-2, -1, 0, 1, 2].map((v) => `<button data-tac="${v}" class="${v === lv ? 'on' : ''}" aria-label="${TAC[v + 2]}"></button>`).join('')}</div></div><button class="btn ghost tac-detail" data-detail-tactics>Chiến thuật & vai trò</button>`;
function bindTac(host, onSet, onDetails) {
  host.onclick = (e) => { if(e.target.closest('[data-detail-tactics]')){onDetails?.();return;} const b = e.target.closest('[data-tac]'); if (!b) return; const v = Number(b.dataset.tac); host.querySelectorAll('[data-tac]').forEach((x) => x.classList.toggle('on', x === b)); host.querySelector('.tlbl').textContent = TAC[v + 2]; C.tactics=normalizeTactics({...C.tactics,mentality:v});persist();onSet(v); };
}

function fcRoleLabel(role){
 if(lang()==='en')return role.name+' · '+role.focus;
 const roles={1:'Thủ môn',2:'Thủ môn quét',3:'Hậu vệ biên',4:'Hậu vệ chồng biên',5:'Hậu vệ bó giữa',6:'Hậu vệ biên tấn công',7:'Trung vệ',8:'Trung vệ áp sát',9:'Trung vệ triển khai bóng',10:'Tiền vệ lùi giữa hai trung vệ',11:'Mỏ neo',12:'Kiến thiết lùi sâu',13:'Con thoi',14:'Kiến thiết',15:'Tiền vệ lệch biên',16:'Tiền đạo cánh',17:'Kiến thiết từ biên',18:'Tiền vệ cánh',19:'Tiền đạo cắt vào trong',20:'Tiền vệ xâm nhập',21:'Tiền đạo làm tường',22:'Số 9 ảo',23:'Săn bàn',24:'Tiền đạo toàn diện',25:'Tiền vệ trụ lệch biên',26:'Số 10 cổ điển',27:'Thủ môn triển khai bóng',28:'Hậu vệ biên đảo',29:'Trung vệ dạt biên',30:'Tiền vệ phá vòng cấm',31:'Tiền đạo cánh ảo',32:'Tiền đạo tự do'};
 const focus={1:'Phòng ngự',2:'Cân bằng',3:'Triển khai bóng',4:'Hỗ trợ',5:'Tấn công',6:'Quyết liệt',7:'Đoạt bóng',8:'Tự do',9:'Bám biên',10:'Đa năng'};
 return (roles[role.id]||'Vai trò')+' · '+(focus[role.focusId]||'');
}
function openTacticsEditor(match=null) {
  const side=match?mySide():null,L=match?match._board:lineupOk(),plan=normalizeTactics(side?.tactics||C.tactics||0);
  const wasRunning=!!timer;if(match)pause();
  const select=(key,label,options,value)=>`<label class="sm">${label}<select id="plan-${key}">${options.map(([v,t])=>`<option value="${v}"${v===value?' selected':''}>${t}</option>`).join('')}</select></label>`;
  const range=(key,label)=>`<label class="sm">${label}<input id="plan-${key}" type="number" min="0" max="100" step="1" value="${plan[key]}" required></label>`;
  openSheet(`<b>Chiến thuật & vai trò</b><form id="plan-form" class="plan-form"><div class="grid2">
    ${select('buildUp','Triển khai bóng',[['balanced','Cân bằng'],['short','Chuyền ngắn'],['counter','Phản công']],plan.buildUp)}
    ${select('pressing','Áp sát',[['low','Khối thấp'],['balanced','Cân bằng'],['high','Pressing cao']],plan.pressing)}
    ${range('width','Độ rộng (0–100)')}${range('lineHeight','Độ cao hàng thủ (0–100)')}${range('tempo','Nhịp độ (0–100)')}
    </div><div class="h2">Vai trò theo vị trí</div>${(L?.slots||[]).map((slot,i)=>{const code=POSITION_CODES[slot.posId];return (slot.fcRole?`<span class="muted sm">FC: ${esc(fcRoleLabel(slot.fcRole))}</span>`:'')+select('role-'+i,esc(`${code} · ${slot.playerid?nameOf(slot.playerid):'Trống'}`),rolesFor(code).map(k=>[k,ROLE_NAMES[k]]),playerDuty(code,slot.instruction));}).join('')}
    
    <button class="btn" type="submit">Áp dụng chiến thuật</button><button class="btn ghost" type="button" data-close>Đóng</button></form>`,()=>{if(match&&wasRunning&&!match.finished)run();});
  $('plan-form').onsubmit=async e=>{
    e.preventDefault();const updated=normalizeTactics({...plan,buildUp:$('plan-buildUp').value,pressing:$('plan-pressing').value,width:Number($('plan-width').value),lineHeight:Number($('plan-lineHeight').value),tempo:Number($('plan-tempo').value)});
    for(const [i,slot] of (L?.slots||[]).entries())slot.instruction=$('plan-role-'+i).value;
    C.tactics=updated;
    if(match){E.setTactics(match,updated);E.setMatchPositions(match,L.slots);for(const [i,slot] of L.slots.entries())if(C.lineup?.slots?.[i])C.lineup.slots[i].instruction=slot.instruction;checkpoint();}
    clearTimeout(saveTimer);try{await flushCareer();}catch{return;}closeSheet();toast('Đã áp dụng chiến thuật');
  };
}

function playerSkillsHTML(id) {
  const values=unpackSkills(playerRow(id)?.[17],C.skillSchema),count=Object.keys(values).length;
  const styles=playerRow(id)?.[18]?.playstyles;
  const badges=styles?Object.entries(styles.styles).map(([key,level])=>`<span class="chip"${level===2?' style="color:#f0cc68"':''}>${esc(STYLE_NAMES[PLAYSTYLES.indexOf(key)]||key)}${level===2?'+':''}</span>`).join(''):'<span class="muted sm">Chưa có dữ liệu PlayStyle từ save</span>';
  return `<div class="card"><b>PlayStyles</b><div class="chips">${badges||'—'}</div></div><details class="skill-details"><summary>Kỹ năng từ save FC27 · ${count}/${SKILL_KEYS.length}</summary>${count?`<div class="skill-grid">${SKILL_KEYS.map((k,i)=>`<div><span>${SKILL_LABELS[i]}</span><b>${values[k]??'—'}</b></div>`).join('')}</div>`:'<div class="muted sm">Chưa có chỉ số kỹ năng trong dữ liệu này. Engine đang dùng giá trị dự phòng từ OVR; hãy đồng bộ save PC đã cập nhật.</div>'}</details>`;
}

/* ---------- pre-match: set the line-up once ---------- */
function closeMx() { $('mx').classList.remove('on'); $('mx').innerHTML = ''; }
function openPreMatch(fi) {
  const f = S.fixtures.find((x) => x[0] === fi); if (!f) return;
  const L = lineupOk(); let tac = Number(localStorage.getItem('cd_tac') || 0); if (!(tac >= -2 && tac <= 2)) tac = 0;
  $('mx').innerHTML = `<div class="mxhead"><button class="iconb" id="pm-back" aria-label="Quay lại">‹</button><div class="grow"><b>Chuẩn bị trận đấu</b><small>${esc(compName(f[1]))} • ${fmtDate(f[3])} ${fmtTime(f[4], f[3])}</small></div></div>
    <div class="pmvs">${crest(teamName(f[7]), f[7], true)}<b>${esc(teamName(f[7]))}</b><span class="muted">vs</span><b>${esc(teamName(f[8]))}</b>${crest(teamName(f[8]), f[8], true)}</div>
    <div class="mxbody" id="pm-body"><div id="pm-board"></div></div>
    <div class="tacbox" id="pm-tac">${tacHTML(tac)}</div>
    <div class="ctrl"><button class="btn ghost" id="pm-quick">⚡ Sim nhanh</button><button class="btn" id="pm-go" style="flex:2">▶ Bắt đầu trận</button></div>`;
  $('mx').classList.add('on');
  if (L) board($('pm-board'), L, { onChange: lineupChanged, hint: 'Chọn hai cầu thủ để đổi chỗ.' });
  else $('pm-board').innerHTML = '<div class="muted">Không có đội hình từ game, máy sẽ tự xếp.</div>';
  bindTac($('pm-tac'), (v) => { tac = v; localStorage.setItem('cd_tac', v); },()=>openTacticsEditor());
  $('pm-back').onclick = () => { closeMx(); renderAll(); };
  $('pm-go').onclick = () => { persist(); openMatch(fi, tac); };
  $('pm-quick').onclick = () => { E.quickSim(C, fi, {userTactic:tac}); persist(); const r = C.progress.results[fi]; closeMx(); toast(r ? `Kết quả: ${teamName(f[7])} ${r.homeGoals} - ${r.awayGoals} ${teamName(f[8])}` : 'Đã sim xong trận.'); if (returnHome) { clearTimeout(saveTimer); kvSet('career', JSON.stringify(C)).finally(() => { location.href = './'; }); } else renderAll(); };
}

/* ---------- live match ---------- */
// 1x = 1 match minute per second (90 s per match)
let M = null; let timer = null; let speed = Number(localStorage.getItem('cd_speed2') || 1);
const SPEEDS = [1, 2, 4];
if (!SPEEDS.includes(speed)) speed = 1;
// CPU side: spot from the player's main position [x towards the opponent goal 0-50, y across]
const SPOT = { GK: [5, 50], SW: [14, 50], RWB: [27, 88], RB: [20, 84], RCB: [17, 63], CB: [17, 50], LCB: [17, 37], LB: [20, 16], LWB: [27, 12],
  RDM: [29, 64], CDM: [29, 50], LDM: [29, 36], RM: [37, 86], RCM: [35, 68], CM: [35, 50], LCM: [35, 32], LM: [37, 14],
  RAM: [38, 70], CAM: [38, 50], LAM: [38, 30], RF: [43, 66], CF: [43, 50], LF: [43, 34], RW: [44, 86], RS: [47, 62], ST: [47, 42], LS: [47, 36], LW: [44, 14] };
let PXY = new Map();
const mySide = () => (M.userSide === 'away' ? M.away : M.home);
const oppSide = () => (M.userSide === 'away' ? M.home : M.away);
// ---- formation anchors on the vertical match pitch (user attacks up, opponent attacks down) ----
function matchRoles() {
  M._role = new Map();
  const used = new Map();
  for (const p of oppSide().lineup) {
    let code = pInfo(p.id)?.pos; if (!SPOT[code]) code = { GK: 'GK', DEF: 'CB', MID: 'CM', FWD: 'ST' }[p.group] || 'CM';
    let [x, y] = SPOT[code]; const n = used.get(code) || 0; used.set(code, n + 1);
    if (n) y = Math.min(92, Math.max(8, y + (n % 2 ? 14 : -14) * Math.ceil(n / 2)));
    M._role.set(p.id, { left: 100 - y, top: 6 + (x - 5) / 42 * 42, gk: code === 'GK', line: x });
  }
}
function userXY(id) {
  const x = M._board.slots.find((s) => s.playerid === id); if (!x) return null;
  const q = slotXY(x); return { left: q.left, top: 50 + (q.top - 10) / 81 * 44, gk: x.posId === 0 };
}
const anchorOf = (id, u) => (u ? userXY(id) : M._role.get(id)) || { left: 50, top: u ? 75 : 25 };
// ---- what a dot shows: face, shirt number or OVR (button on the pitch cycles) ----
let dotView = localStorage.getItem('cd_dotview') || 'face';
function dotInner(p) {
  const info = pInfo(p.id);
  if (dotView === 'num') return `<b>${info?.jersey > 0 ? info.jersey : (p.ovr ?? '')}</b>`;
  if (dotView === 'ovr') return `<b>${p.ovr ?? ''}</b>`;
  const num = info?.jersey > 0 ? info.jersey : '';
  return `<b class="fc">${info ? face(info) : ''}</b>${num !== '' ? `<em>${num}</em>` : ''}`;
}
function drawPlayers() {
  const pitch = $('vp'); if (!pitch || !M) return;
  if (!M._role) matchRoles();
  pitch.querySelectorAll('.md').forEach((n) => n.remove());
  PXY = new Map();
  let html = '';
  for (const [side, cls] of [[mySide(), 'u'], [oppSide(), 'o']]) {
    for (const p of side.lineup) {
      const r = PXY.get(p.id) || M._pos?.get(p.id) || anchorOf(p.id, cls === 'u');
      PXY.set(p.id, r);
      html += `<div class="md ${cls}${anchorOf(p.id, cls === 'u').gk ? ' gk' : ''} v-${dotView}" data-pid="${p.id}" style="left:${r.left}%;top:${r.top}%">${dotInner(p)}<span>${esc(shortName(p.name))}</span></div>`;
    }
  }
  pitch.insertAdjacentHTML('beforeend', html);
  M._els = new Map([...pitch.querySelectorAll('.md')].map((n) => [Number(n.dataset.pid), n]));
}
// ---- movement: every tick the ball moves (pass / dribble / turnover) and both teams shift as a block ----
// own possession: the block pushes up and spreads; defending: it drops, narrows and slides towards the ball.
// The tactic slider changes how high and wide the user's team plays. The ball carrier runs with the ball,
// the nearest defender presses him. Engine events (shots, saves, goals, corners) send the ball to the box.
const clampP = (v) => Math.max(3, Math.min(97, v));
function initMotion() { placeAll(); }
function sideList(u) { return (u ? mySide() : oppSide()).lineup; }
function syncMotionRoster() { E.syncSpatialRoster(M); }
function motionTick() {
  if(!M || M.finished || M._panel==='subs') return;
  showMatchEvents(E.advanceMatchTick(M)); placeAll();
  $('mx-s').textContent=`${M.homeGoals} - ${M.awayGoals}`;
  if(M.motionTicks>=24) { step(); if(M.finished) {pause();endMatch();} }
}
function placeAll() {
  if(!M?.motion) return;
  M._pos = new Map(M.motion.players.map(p=>[p.id,{left:p.left,top:p.top}])); PXY=M._pos;
  for(const [id,q] of M._pos) { const el=M._els?.get(id); if(el) { el.style.transitionDuration=(.1/speed)+'s'; el.style.left=q.left+'%'; el.style.top=q.top+'%'; el.classList.toggle('act',id===M.motion.owner); } }
  const ball=$('mx-ball'); if(ball) { ball.style.transitionDuration=(.1/speed)+'s'; ball.style.left=M.motion.ball.left+'%'; ball.style.top=M.motion.ball.top+'%'; ball.style.transform=`translate(-50%,-50%) scale(${1+(M.motion.ball.height||0)*.08})`; }
}
function motionEvent(e,myId) { /* Spatial events already changed the ball in career-motion. */ }
function motionKickoff() {}
let anim = null;
const DOTV = ['face', 'num', 'ovr']; const DOTV_LABEL = { face: '🙂 Mặt', num: '# Số áo', ovr: 'OVR' };
function openMatch(fixtureIndex, tac = 0, resumed = null) {
  // Shared seed and tactics make Quick Sim and watched matches reproducible.
  M = resumed || E.startMatch(C, fixtureIndex, { userTactic: tac });
  if(resumed) tac = (resumed.home.user ? resumed.home : resumed.away).tactic;
  const f = S.fixtures.find((x) => x[0] === fixtureIndex);
  M._f = f; M._feed = M._feed || []; M._panel = 'pitch';
  const mine = mySide();
  // the user's starters keep the slots of the line-up set before kick-off (same order as the slots)
  const L0 = resumed?._board || lineupOk();
  const slots = L0 ? L0.slots.map((x, i) => ({ ...x, playerid: (resumed ? x.playerid : mine.lineup[i]?.id) ?? null })) :
    mine.lineup.map((p) => { const s = SPOT[pInfo(p.id)?.pos] || SPOT.CM; return { playerid: p.id, posId: Math.max(0, POS_CODE.indexOf(pInfo(p.id)?.pos)), x: s[1] / 100, y: (s[0] - 5) / 45 }; });
  M._board = { formation: L0?.formation || '', slots, subs: mine.bench.map((p) => p.id), reserves: [] };
  $('mx').innerHTML = `
    <div class="msc"><div class="tn">${crest(teamName(f[7]), f[7], true)}<span>${esc(teamName(f[7]))}</span></div>
      <div class="mid"><div class="s" id="mx-s">0 - 0</div><div class="min" id="mx-m">0'</div></div>
      <div class="tn r"><span>${esc(teamName(f[8]))}</span>${crest(teamName(f[8]), f[8], true)}</div></div>
    <div class="pbar"><i id="mx-ph" class="${M.userSide === 'home' ? 'u' : 'o'}" style="width:50%">50%</i><i id="mx-pa" class="${M.userSide === 'away' ? 'u' : 'o'}" style="width:50%">50%</i></div>
    <div class="lastev"><span id="mx-last">Trận đấu bắt đầu</span><button class="iconb" id="mx-play">⏸</button><button class="iconb" id="mx-speed">${speed}x</button><button class="iconb" id="mx-end" aria-label="Tới cuối trận">⏭</button></div>
    <div class="mxbody">
      <div class="mpanel on" id="mp-pitch"><div class="vpitch" id="vp">${PITCH_LINES}<div class="ball" id="mx-ball"></div><button class="dotv" id="mx-dv" aria-label="Kiểu hiển thị">${DOTV_LABEL[dotView]}</button></div></div>
      <div class="mpanel" id="mp-subs"></div>
      <div class="mpanel" id="mp-feed"><div class="feed" id="mx-feed"></div></div>
      <div class="mpanel" id="mp-stats"></div>
    </div>
    <div class="tacbox" id="mx-tacbox">${tacHTML(tac)}</div>
    <div class="mtabs"><button data-p="subs"><i>⇄</i>Thay người <small id="mx-subn">${mine.substitutions}/5</small></button><button data-p="feed"><i>☰</i>Diễn biến</button><button data-p="stats"><i>▮▮</i>Thông số</button></div>`;
  $('mx').classList.add('on');
  matchRoles();
  initMotion();
  drawPlayers();
  placeAll();
  $('mx-dv').onclick = () => { dotView = DOTV[(DOTV.indexOf(dotView) + 1) % DOTV.length]; localStorage.setItem('cd_dotview', dotView); $('mx-dv').textContent = DOTV_LABEL[dotView]; drawPlayers(); placeAll(); };
  $('mx-play').onclick = () => { if (timer) pause(); else run(); };
  $('mx-speed').onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; localStorage.setItem('cd_speed2', speed); $('mx-speed').textContent = speed + 'x'; if (timer) { pause(); run(); } };
  bindTac($("mx-tacbox"), (v) => { E.setTactic(M, v); localStorage.setItem('cd_tac', v);checkpoint(); },()=>openTacticsEditor(M));
  $('mx-end').onclick = () => { pause(); while (!M.finished && !M.done) step(); endMatch(); };
  document.querySelector('#mx .mtabs').onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) showPanel(M._panel === b.dataset.p ? 'pitch' : b.dataset.p); };
  if (resumed) {
    stepDisplay(); pause();
    const last=M._feed[0];if(last)$('mx-last').textContent=`${last.min}' • ${last.text}`;
  } else { checkpoint(); run(); }
}
function showPanel(p) {
  const wasSubs = M._panel === 'subs';
  M._panel = p;
  document.querySelectorAll('#mx .mpanel').forEach((n) => n.classList.toggle('on', n.id === 'mp-' + p));
  document.querySelectorAll('#mx .mtabs button').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
  if (p === 'subs') { pause(); renderSubs(); }
  else if (wasSubs && !M.finished) { drawPlayers(); placeAll(); run(); }
  if (p === 'stats') $('mp-stats').innerHTML = statsHTML();
}
// substitutions on the tactics board: tap a player on the pitch, then a substitute (or two players on the pitch to swap positions)
function renderSubs() {
  const B = M._board; const mine = mySide();
  B.subs = mine.bench.map((p) => p.id);
  const onPitch = new Set(mine.lineup.map((p) => p.id));
  for (const s of B.slots) if (s.playerid != null && !onPitch.has(s.playerid)) s.playerid = null; // sent off
  $('mp-subs').innerHTML = `<div class="subhead"><b>Thay người ${mine.substitutions}/5</b><button class="btn" id="sb-done">Tiếp tục trận ▶</button></div><div id="sb-board"></div>`;
  board($('sb-board'), B, { auto: false, reserves: false,
    hint: 'Chọn cầu thủ rồi chọn người thay.',
    onPair: (a, b, idA, idB) => {
      if (a.kind === 'slot' && b.kind === 'slot') return idA != null && idB != null; // swap positions
      const slot = a.kind === 'slot' ? a : b.kind === 'slot' ? b : null; const sub = a.kind === 'sub' ? a : b.kind === 'sub' ? b : null;
      if (!slot || !sub) return false;
      const outId = B.slots[slot.i].playerid, inId = B.subs[sub.i];
      if (outId == null) { toast('Vị trí này trống (thẻ đỏ).'); return false; }
      if (mine.substitutions >= 5) { toast('Đã dùng hết 5 lượt thay người.'); return false; }
      if (!E.substitute(M, outId, inId)) { toast('Không thay được.'); return false; }
      B.slots[slot.i].playerid = inId; B.subs = mine.bench.map((p) => p.id);
      syncMotionRoster(); E.setMatchPositions(M, B.slots);
      $('mx-subn').textContent = `${mine.substitutions}/5`;
      document.querySelector('#mp-subs .subhead b').textContent = `Thay người ${mine.substitutions}/5`;
      const ev = M.events[M.events.length - 1]; if (ev?.type === 'sub') showMatchEvents([ev]);
      checkpoint();
      return 'redraw';
    }, onChange: () => { E.setMatchPositions(M, B.slots); checkpoint(); } });
  $('sb-done').onclick = () => showPanel('pitch');
}
function statsHTML() {
  const ev = M.events; const h = M.home, a = M.away;
  const cnt = (type, side) => ev.filter((e) => e.type === type && e.teamId === side.teamId).length;
  const onT = (side) => cnt('goal', side) + ev.filter((e) => e.type === 'save' && e.teamId !== side.teamId && e.teamId != null).length;
  const ph = Math.round(M.possession?.home ?? 50);
  const rows = [['Sút', h.shots, a.shots], ['Sút trúng đích', onT(h), onT(a)], ['Bàn thắng kỳ vọng (xG)', (+h.xG).toFixed(2), (+a.xG).toFixed(2)],
    ['Kiểm soát bóng', ph + '%', (100 - ph) + '%', true], ['Phạt góc', cnt('corner', h), cnt('corner', a)], ['Thẻ vàng', cnt('yellow', h), cnt('yellow', a)],
    ['Đá phạt', cnt('freeKick', h), cnt('freeKick', a)], ['Phạt đền', cnt('penalty', h), cnt('penalty', a)], ['Phạm lỗi', cnt('foul', h), cnt('foul', a)], ['Việt vị', cnt('offside', h), cnt('offside', a)],
    ['Thẻ đỏ', cnt('red', h), cnt('red', a)], ['Thay người', h.substitutions, a.substitutions]];
  return `<div class="strow head"><span>${esc(teamName(M._f[7]))}</span><span></span><span>${esc(teamName(M._f[8]))}</span></div>` +
    rows.map(([l, x, y, bar]) => `<div class="strow">${bar ? `<i style="width:${ph}%"></i>` : ''}<span>${x}</span><span>${l}</span><span>${y}</span></div>`).join('');
}
function evText(e) {
  const who = e.playerId ? nameOf(e.playerId) : '';
  const team = e.teamId ? teamName(e.teamId) : '';
  switch (e.type) {
    case 'goal': return `⚽ VÀO! ${who} (${team})${e.assistId ? ' • kiến tạo ' + nameOf(e.assistId) : ''}`;
    case 'shot': return null; // the follow-up goal / save / corner event tells the story
    case 'save': return `🧤 ${who} cản phá`;
    case 'extraTime': return 'Bước vào hiệp phụ';
    case 'miss': return `${who} dứt điểm chệch khung`;
    case 'corner': return `Phạt góc cho ${team}`;
    case 'freeKick': return `Đá phạt cho ${team}`;
    case 'goalKick': return `Phát bóng lên: ${team}`;
    case 'throwIn': return `Ném biên: ${team}`;
    case 'penalty': return `Phạt đền cho ${team}`;
    case 'offside': return `Việt vị: ${who}`;
    case 'foul': return `Phạm lỗi: ${who}`;
    case 'block': return `${who} chắn cú sút`;
    case 'yellow': return `🟨 Thẻ vàng: ${who}`;
    case 'red': return `🟥 Thẻ đỏ: ${who}`;
    case 'sub': return `🔁 ${team}: ${nameOf(e.inId)} vào thay ${nameOf(e.outId)}`;
    case 'halftime': return 'Hết hiệp 1';
    case 'fulltime': return 'Hết giờ';
    case 'penalties': return `Luân lưu: ${e.home}-${e.away}`;
    default: return e.text || e.type;
  }
}
function showMatchEvents(evs) {
  const myId = mySide().teamId;
  for (const e of evs) {
    // A spatial event is shown at its tick, then returned again at minute end.
    if(e.sequence!=null&&e.sequence<=(M._shownEventSequence||0))continue;
    if(e.sequence!=null)M._shownEventSequence=e.sequence;
    const txt = evText(e);
    if (txt) { M._feed.unshift({ min: e.minute ?? M.minute, cls: e.type === 'goal' ? 'goal' : '', text: txt }); if ($('mx-last') && e.type !== 'corner') $('mx-last').textContent = `${e.minute ?? M.minute}' • ${txt}`; }
    motionEvent(e, myId);
    if (e.type === 'sub' && e.teamId === myId) { const s = M._board.slots.find((x) => x.playerid === e.outId); if (s) s.playerid = e.inId; }
    if (e.type === 'sub' && M._role?.has(e.outId)) M._role.set(e.inId, M._role.get(e.outId));
    if (e.type === 'sub' || e.type === 'red') syncMotionRoster();
    if ((e.type === 'sub' || e.type === 'red') && M._panel !== 'subs') { drawPlayers(); placeAll(); }
  }
  if(M._panel==='feed')$('mx-feed').innerHTML=feedHTML();
  if(M._panel==='stats')$('mp-stats').innerHTML=statsHTML();
}
function step() {
  showMatchEvents(E.stepMinute(M) || []);
  placeAll();
  motionKickoff();
  checkpoint();
  $('mx-s').textContent = `${M.homeGoals ?? 0} - ${M.awayGoals ?? 0}`;
  $('mx-m').textContent = `${M.minute ?? 0}'`;
  const ph = Math.round(M.possession?.home ?? 50);
  $('mx-ph').style.width = ph + '%'; $('mx-ph').textContent = ph + '%'; $('mx-pa').style.width = (100 - ph) + '%'; $('mx-pa').textContent = (100 - ph) + '%';
  if (M._panel === 'feed') $('mx-feed').innerHTML = feedHTML();
  if (M._panel === 'stats') $('mp-stats').innerHTML = statsHTML();
}
const feedHTML = () => M._feed.slice(0, 80).map((x) => `<div class="ev ${x.cls}"><b>${x.min}'</b><span>${esc(x.text)}</span></div>`).join('') || '<div class="muted sm">Chưa có diễn biến.</div>';
function run() { if (M._panel === 'subs') return; $('mx-play').textContent = '⏸'; clearInterval(timer); clearInterval(anim); anim = setInterval(motionTick, 100 / speed); timer = anim; }
function pause() { clearInterval(timer); clearInterval(anim); timer = null; anim = null; if ($('mx-play')) $('mx-play').textContent = '▶'; }
function endMatch() {
  if (M._closed) return; M._closed = true;
  E.finishMatch(C, M); delete C.activeMatch; persist();
  const hg = M.homeGoals ?? 0, ag = M.awayGoals ?? 0;
  const motm = M.motm ? nameOf(M.motm.playerId ?? M.motm) : '';
  const mine = (M.ratings || []).filter((r) => r.teamId === mySide().teamId).sort((a, b) => b.rating - a.rating);
  openSheet(`<b style="font-size:18px">Hết trận: ${esc(teamName(M._f[7]))} ${hg} - ${ag} ${esc(teamName(M._f[8]))}</b>
    ${motm ? `<div>Cầu thủ hay nhất: <b>${esc(motm)}</b></div>` : ''}
    <div class="card" style="padding:6px 10px">${statsHTML()}</div>
    ${mine.length ? `<div class="h2">Điểm cầu thủ</div><div class="rgrid">${mine.map((r) => `<div><span>${esc(shortName(nameOf(r.playerId)))}</span><b class="${r.rating >= 7.5 ? 'hi' : r.rating < 6.5 ? 'lo' : ''}">${r.rating.toFixed(1)}</b></div>`).join('')}</div>` : ''}
    <div class="muted sm">Kết quả đã lưu trên điện thoại.</div>
    <button class="btn" data-close>Xong</button>`, () => { closeMx(); if (returnHome) { clearTimeout(saveTimer); kvSet('career', JSON.stringify(C)).finally(() => { location.href = './'; }); } else renderAll(); });
}

/* ---------- squad ---------- */
let squadView = localStorage.getItem('cd_sqview') || 'sheet';
let hubSort = 'ovr',hubDirection=-1;
function renderSquad(){
 const L=lineupOk();
 const seg=`<div class="seg" id="sq-seg"><button data-v="sheet" class="${squadView==='sheet'?'on':''}">Đội hình</button><button data-v="hub" class="${squadView==='hub'?'on':''}">Quản lý đội bóng</button></div>`;
 if(squadView==='sheet'&&L){
  const options=(C.teamSheets||[]).flatMap((sheet,si)=>sheet.plans.map((p,pi)=>`<option value="${si}:${pi}"${C.teamSheetKey===`${si}:${pi}`?' selected':''}>${esc(sheet.favorite?'Chính':sheet.name)} · ${esc(p.name)}${p.active?' •':''}</option>`)).join('');
  $('p-squad').innerHTML=seg+`<div class="squad-toolbar">${options?`<select id="sq-sheet" aria-label="Team sheet và sơ đồ"><option value="">${esc(L.formation||'')} · Tùy chỉnh</option>${options}</select>`:`<b>${esc(L.formation||'')}</b>`}<button class="btn ghost" id="sq-tactics">Chiến thuật</button></div><div id="sq-board"></div>`;
  board($('sq-board'),L,{onChange:lineupChanged});
  $('sq-tactics').onclick=()=>openTacticsEditor();
  $('sq-sheet')?.addEventListener('change',()=>{const [si,pi]=$('sq-sheet').value.split(':').map(Number);const p=C.teamSheets[si]?.plans[pi];if(!p)return;C.teamSheetKey=`${si}:${pi}`;C.lineup=structuredClone(p.lineup);C.tactics=normalizeTactics(p.tactics);lineupChanged();renderSquad();});
 }else{
  const list=squad(S.userTeamId).map(p=>({...p,st:statsOf(p.id)}));
  const loans=P().map(pv).filter(p=>p.loan&&p.loanFrom===S.userTeamId&&p.teamId!==S.userTeamId).map(p=>({...p,st:statsOf(p.id)}));
  const th=(k,t)=>`<th data-s="${k}" aria-sort="${hubSort===k?(hubDirection===1?'ascending':'descending'):'none'}">${t}${hubSort===k?(hubDirection===1?' ↑':' ↓'):''}</th>`;
  const table=(rows)=>`<div class="hub-scroll"><table class="hub"><thead><tr>${[['name','Cầu thủ'],['pos','VT'],['age','Tuổi'],['con','HĐ'],['ovr','OVR'],['apps','Tr'],['g','BT'],['a','KT'],['avg','ĐTB'],['mor','Tinh thần'],['form','Phong độ']].map(([k,t])=>th(k,t)).join('')}</tr></thead><tbody>${rows.sort((a,b)=>compareHub(a,b,hubSort,hubDirection)).map(p=>`<tr data-pid="${p.id}"><td><div class="hp">${ringFace(p)}<div><b>${esc(p.name)}</b>${p.loan?`<small>${esc(teamName(p.teamId))}</small>`:''}</div></div></td><td>${esc(p.pos)}</td><td>${p.age}</td><td>${p.con||'–'}</td><td>${p.ovr}</td><td>${p.st.apps}</td><td>${p.st.g}</td><td>${p.st.a}</td><td>${p.st.avg?.toFixed(1)||'–'}</td><td>${mood(p)}</td><td>${formIcon(p)}</td></tr>`).join('')}</tbody></table></div>`;
  $('p-squad').innerHTML=seg+`<div class="card">${table(list)}</div>${loans.length?`<div class="card"><h3>Đang cho mượn</h3>${table(loans)}</div>`:''}`;
 }
 $('sq-seg').onclick=e=>{const b=e.target.closest('[data-v]');if(b){squadView=b.dataset.v;localStorage.setItem('cd_sqview',squadView);renderSquad();}};
 $('p-squad').onclick=e=>{const h=e.target.closest('[data-s]');if(h){if(hubSort===h.dataset.s)hubDirection*=-1;else{hubSort=h.dataset.s;hubDirection=['name','pos'].includes(hubSort)?1:-1;}renderSquad();return;}const row=e.target.closest('[data-pid]');if(row)playerSheet(Number(row.dataset.pid));};
}

/* ---------- finances ---------- */
let financeTab='overview';
function renderFinance(){
 const fm=n=>n==null?'—':n===0?'€0':n>=1e9?'€'+(n/1e9).toFixed(2)+'B':n>=1e6?'€'+(n/1e6).toFixed(2)+'M':n>=1e3?'€'+(n/1e3).toFixed(2)+'K':'€'+Math.round(n);
 const f=financeSummary(C),signed=n=>(n>0?'+':n<0?'−':'')+fm(Math.abs(n)),metric=(label,value)=>`<div class="finance-metric"><small>${label}</small><b>${value}</b></div>`;
 let body='';
 if(financeTab==='overview'){
  const percent=f.balance==null?0:Math.max(0,Math.min(100,100*f.balance/Math.max(1,f.balance+f.expenses)));
  body=`<div class="card finance-overview"><div class="budget-ring" style="--budget-pct:${percent}%"><span>Ngân sách<b>${fm(f.balance)}</b></span></div><div class="finance-metrics">${metric('Thu sau mốc gốc',fm(f.income))}${metric('Chi sau mốc gốc',fm(f.expenses))}${metric('Chênh lệch',signed(f.net))}${metric('Ngân sách gốc',fm(f.opening))}</div></div>`;
  if(f.notices.length)body+=`<div class="card"><div class="h2">Bán cầu thủ từ PC</div><div class="finance-metrics">${metric('Giá thỏa thuận',fm(f.notices.reduce((sum,n)=>sum+n.gross,0)))}${metric('Phần được cấp',fm(f.notices.reduce((sum,n)=>sum+(n.allocation??0),0)))}</div></div>`;
  if(f.seasonCosts)body+=`<div class="card"><div class="h2">Chi phí mùa giải từ PC</div><div class="finance-metrics">${metric('Di chuyển',fm(f.seasonCosts.travel))}${metric('Tuyển trạch trẻ',fm(f.seasonCosts.youthScouting))}</div></div>`;
 }else if(financeTab==='history'){
  const row=(title,subtitle,amount,date)=>`<div class="li"><div class="grow"><b>${title}</b><small class="muted">${subtitle}</small></div><div class="ledger-amount"><b style="color:${amount>=0?'var(--ok)':'var(--bad)'}">${signed(amount)}</b><time>${fmtDate(date)}</time></div></div>`;
  body=`<div class="card"><div class="h2">Giao dịch Career</div>${f.rows.map(t=>row(esc(nameOf(t.playerId)),`${t.kind==='sale'?'Bán cho':'Mua từ'} ${esc(teamName(t.otherTeamId))}`,t.amount,t.date)).join('')||'<span class="muted sm">Chưa có giao dịch</span>'}</div>`;
  if(f.notices.length)body+=`<div class="card"><div class="h2">Thông báo trong save PC</div>${f.notices.map(t=>row(esc(nameOf(t.playerId)),`${esc(teamName(t.otherTeamId))} · Giá bán ${fm(t.gross)}`,t.allocation??t.gross,t.date)).join('')}</div>`;
 }else{
  body=`<div class="card stack"><div class="finance-metrics">${metric('Khả dụng',fm(f.balance))}${metric('Ngân sách gốc',fm(f.opening))}${metric('Thu sau mốc gốc',fm(f.income))}${metric('Chi sau mốc gốc',fm(f.expenses))}${metric('Điều chỉnh khác',f.adjustments==null?'—':signed(f.adjustments))}</div><button class="btn" id="finance-market">Mở thị trường</button></div>`;
 }
 $('p-finance').innerHTML=`<div class="row sb"><button class="btn ghost" id="finance-back">‹ CLB</button><b>Tài chính</b></div><div class="seg" id="finance-tabs">${[['overview','Tổng quan'],['history','Giao dịch'],['budget','Ngân sách']].map(([key,label])=>`<button data-finance="${key}" class="${financeTab===key?'on':''}">${label}</button>`).join('')}</div>${body}`;
 $('finance-tabs').onclick=e=>{const b=e.target.closest('[data-finance]');if(b){financeTab=b.dataset.finance;renderFinance();}};
 $('finance-back').onclick=()=>go('home');$('finance-market')?.addEventListener('click',()=>go('transfer'));
}

/* ---------- competitions ---------- */
function bracketHTML(group){
 const model=knockoutBracket(C,group,compName(group));
 const team=id=>id>0?`<span class="bracket-team">${crest(teamName(id),id,true)}<b>${esc(teamName(id))}</b></span>`:'<span class="muted sm">Chưa xác định</span>';
 return `<div class="card bracket-card"><div class="row sb"><b>${esc(compName(group))}</b><span class="chip">Loại trực tiếp</span></div>${!model.drawn?'<div class="muted sm bracket-pending">Chưa bốc thăm</div>':''}<div class="bracket-scroll">${model.phases.map(phase=>`<section class="bracket-phase"><h3>${phase.name}</h3>${phase.games.map(t=>`<div class="bracket-tie">${team(t.home)}${team(t.away)}${t.legs.map(l=>`<div class="bracket-leg"><time>${fmtDate(l.date)}</time><b>${l.played?`${l.homeGoals} – ${l.awayGoals}`:'vs'}</b></div>`).join('')}</div>`).join('')}${Array.from({length:phase.pending},()=>'<div class="bracket-tie pending"><span>Chưa xác định</span><span>Chưa xác định</span></div>').join('')}</section>`).join('')}</div></div>`;
}
let compTab = 'next'; let groupSel = null;
function userGroups() {
  const mine = S.standings.filter((s) => s[2] === S.userTeamId).map((s) => s[1]);
  const groups=[...new Set(mine)].filter(g=>S.standings.filter(s=>s[1]===g).length>2||competitionKind(compName(g))==='knockout');
  return groups.filter(g=>!groups.some(other=>other!==g&&compName(g)!=='Cúp / Giải đấu'&&compName(other)===compName(g)&&S.standings.filter(s=>s[1]===other).length>S.standings.filter(s=>s[1]===g).length));
}
function renderComp() {
  const groups = userGroups(); if (!groupSel) groupSel = groups.find((g) => /LALIGA|Liga/i.test(compName(g))) || groups[0];
  let body = '';
  if (compTab === 'table') {
    const rows = E.table(C, groupSel);
    const picker=`<select id="cmp-g" aria-label="Giải đấu">${groups.map(g=>`<option value="${g}"${g===groupSel?' selected':''}>${esc(compName(g))}</option>`).join('')}</select>`;
    body=picker+(competitionKind(compName(groupSel))==='knockout'?bracketHTML(groupSel):`<div class="card" style="padding:4px 6px"><table><thead><tr><th>#</th><th>CLB</th><th class="num">Tr</th><th class="num">HS</th><th class="num">Đ</th></tr></thead><tbody>${rows.map((r, i) => { const tid = r[2]; const gd = r[6] - r[7]; return `<tr class="${tid === S.userTeamId ? 'me' : ''}"><td>${i + 1}</td><td>${esc(teamName(tid))}</td><td class="num">${r[3] + r[4] + r[5]}</td><td class="num">${gd > 0 ? '+' : ''}${gd}</td><td class="num"><b>${r[8]}</b></td></tr>`; }).join('')}</tbody></table></div>`);
  } else {
    const mineAll = S.fixtures.filter((f) => f[7] === S.userTeamId || f[8] === S.userTeamId).sort((a, b) => a[3] - b[3] || a[4] - b[4]);
    const res = (f) => C.progress?.results?.[f[0]] || null;
    const played = (f) => f[11] > 0 || res(f);
    const list = compTab === 'next' ? mineAll.filter((f) => !played(f)) : mineAll.filter(played).reverse();
    body = `<div class="card list">${list.map((f) => { const r = res(f); const sc = r ? `${r.homeGoals} - ${r.awayGoals}` : f[11] ? `${f[9]} - ${f[10]}` : 'vs'; return `<div class="li"><div class="grow"><span class="muted sm">${esc(compName(f[1]))} • ${fmtDate(f[3])} ${fmtTime(f[4], f[3])}</span><b>${esc(teamName(f[7]))} <span style="color:var(--ac)">${sc}</span> ${esc(teamName(f[8]))}</b></div></div>`; }).join('') || '<div class="muted sm">Không có trận.</div>'}</div>`;
  }
  $('p-comp').innerHTML = `<div class="seg" id="cmp-seg"><button data-t="next" class="${compTab === 'next' ? 'on' : ''}">Sắp tới</button><button data-t="done" class="${compTab === 'done' ? 'on' : ''}">Kết quả</button><button data-t="table" class="${compTab === 'table' ? 'on' : ''}">BXH / Nhánh đấu</button></div>${body}`;
  $('cmp-seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { compTab = b.dataset.t; renderComp(); } };
  $('cmp-g')?.addEventListener('change', () => { groupSel = Number($('cmp-g').value); renderComp(); });
}

/* ---------- transfers ---------- */
// Market like the earlier Career Deck: Wonderkids / POT 88+ / free agents / contracts ending, position, gender, sort, search
const MK = { f: localStorage.getItem('cd_mkf') || 'wk', q: '', pos: 'ALL', gender: localStorage.getItem('cd_gender') || 'M', sort: 'pot', min: 0, limit: 50 };
const isFreeAgentTeam = (tid) => { const t = S.teams.find((x) => x[0] === tid); return !tid || (t && (t[2] === 382 || /free agent/i.test(t[1] || ''))); };
function marketList() {
  const d = C.progress?.date || S.date; const year = Math.floor(d / 1e4); const endYear = year + ((Math.floor(d / 100) % 100) >= 7 ? 1 : 0);
  const q = MK.q.trim().toLowerCase(); const out = [];
  for (const row of P()) {
    const p = pv(row);
    if (p.teamId === S.userTeamId || isAcademy(row,S.teams)) continue;
    if (MK.f === 'short' && !(C.shortlist || []).includes(p.id)) continue;
    if (MK.gender !== 'ALL' && (MK.gender === 'F') !== !!p.female) continue;
    if (MK.pos !== 'ALL' && p.pg !== MK.pos) continue;
    if (MK.min && p.ovr < MK.min) continue;
    const fa = isFreeAgentTeam(p.teamId);
    if (MK.f === 'wk' && !(p.age > 0 && p.age <= 21 && p.pot >= 85)) continue;
    if (MK.f === 'pot' && p.pot < 88) continue;
    if (MK.f === 'fa' && !fa) continue;
    if (MK.f === 'exp' && !(p.con && p.con <= endYear && !fa)) continue;
    if (q && !p.name.toLowerCase().includes(q) && !teamName(p.teamId).toLowerCase().includes(q)) continue;
    out.push(p);
  }
  const by = { pot: (a, b) => b.pot - a.pot || b.ovr - a.ovr, ovr: (a, b) => b.ovr - a.ovr || b.pot - a.pot, age: (a, b) => (a.age < 0) - (b.age < 0) || a.age - b.age || b.pot - a.pot, val: (a, b) => E.playerValue(b) - E.playerValue(a) }[MK.sort];
  return out.sort(by);
}
function renderMarketList() {
  const list = marketList(); const shown = list.slice(0, MK.limit);
  const d = C.progress?.date || S.date; const year = Math.floor(d / 1e4);
  $('mk-list').innerHTML = shown.map((p) => `<div class="li" data-pid="${p.id}">${ringFace(p)}<div class="grow"><b>${esc(p.name)}</b><span class="muted sm meta1">${esc(p.pos)} • ${p.age > 0 ? p.age + ' tuổi • ' : ''}${esc(isFreeAgentTeam(p.teamId) ? 'Tự do' : teamName(p.teamId))}${p.con ? ` • HĐ ${p.con}${p.con <= year ? ' ⚠' : ''}` : ''}</span><span class="muted sm">${money(E.playerValue(p))}</span></div><div class="op"><span class="ovr">${p.ovr}</span><small>POT <b class="${p.pot >= 88 ? 'hi' : ''}">${p.pot}</b></small></div></div>`).join('')
    + (list.length > shown.length ? `<button class="btn ghost" id="mk-more" style="width:100%;margin-top:8px">Xem thêm (${shown.length}/${list.length})</button>` : '')
    || '<div class="muted sm" style="padding:10px">Không tìm thấy cầu thủ.</div>';
  $('mk-count').textContent = `${list.length} cầu thủ`;
}
function renderTransfer() {
  const hist = (C.progress?.transfers || []).slice().reverse();
  const chip = (f, t) => `<button class="chip${MK.f === f ? ' on' : ''}" data-f="${f}">${t}</button>`;
  const opt = (v, t, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`;
  $('p-transfer').innerHTML = `<div class="card"><div class="row sb"><b>Ngân sách</b><b style="color:var(--ac)">${money(C.progress?.budget)}</b></div></div>
    <input id="mk-q" type="search" placeholder="Tìm cầu thủ hoặc CLB…" value="${esc(MK.q)}">
    <div class="chips" id="mk-chips">${chip('short', 'Theo dõi')}${chip('wk', 'Tài năng trẻ')}${chip('pot', 'POT 88+')}${chip('fa', 'Tự do')}${chip('exp', 'Hết HĐ mùa này')}${chip('all', 'Tất cả')}</div>
    <div class="mkbar">
      <select id="mk-pos">${opt('ALL', 'Mọi vị trí', MK.pos)}${opt('GK', 'Thủ môn', MK.pos)}${opt('DEF', 'Hậu vệ', MK.pos)}${opt('MID', 'Tiền vệ', MK.pos)}${opt('FWD', 'Tiền đạo', MK.pos)}</select>
      <select id="mk-min">${opt('0', 'OVR bất kỳ', String(MK.min))}${[70, 75, 80, 85].map((v) => opt(String(v), 'OVR ' + v + '+', String(MK.min))).join('')}</select>
      <select id="mk-sort">${opt('pot', 'Xếp theo POT', MK.sort)}${opt('ovr', 'Xếp theo OVR', MK.sort)}${opt('age', 'Trẻ nhất', MK.sort)}${opt('val', 'Giá trị cao', MK.sort)}</select>
      <select id="mk-gender">${opt('M', 'Nam', MK.gender)}${opt('F', 'Nữ', MK.gender)}${opt('ALL', 'Nam + Nữ', MK.gender)}</select>
    </div>
    <div class="muted sm" id="mk-count"></div>
    <div class="card list" id="mk-list"></div>
    <div class="card"><div class="h2">Giao dịch trên điện thoại</div><div class="list">${hist.map((t) => `<div class="li"><div class="grow"><b>${esc(nameOf(t.playerId))}</b><span class="muted sm">${esc(teamName(t.fromTeamId))} → ${esc(teamName(t.toTeamId))}${t.fee ? ' • ' + money(t.fee) : ''}</span></div></div>`).join('') || '<div class="muted sm">Chưa có.</div>'}</div></div>`;
  renderMarketList();
  // only the list is redrawn while typing / filtering (the search box keeps focus)
  const inp = $('mk-q'); inp.oninput = () => { MK.q = inp.value; MK.limit = 50; clearTimeout(inp.t); inp.t = setTimeout(renderMarketList, 250); };
  $('mk-chips').onclick = (e) => { const c = e.target.closest('[data-f]'); if (!c) return; MK.f = c.dataset.f; MK.limit = 50; localStorage.setItem('cd_mkf', MK.f); $('mk-chips').querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === c)); renderMarketList(); };
  for (const [id, key, num] of [['mk-pos', 'pos'], ['mk-min', 'min', true], ['mk-sort', 'sort'], ['mk-gender', 'gender']]) $(id).onchange = () => { MK[key] = num ? Number($(id).value) : $(id).value; MK.limit = 50; if (key === 'gender') localStorage.setItem('cd_gender', MK.gender); renderMarketList(); };
  $('mk-list').onclick = (e) => { if (e.target.closest('#mk-more')) { MK.limit += 50; renderMarketList(); return; } const li = e.target.closest('[data-pid]'); if (li) playerSheet(Number(li.dataset.pid)); };
}
function playerSheet(id) {
  const p = pv(playerRow(id)); const mine = p.teamId === S.userTeamId || p.loan&&p.loanFrom===S.userTeamId; const value = E.playerValue(p);
  const st = statsOf(id); const gk = p.pg === 'GK';
  const cell = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  const bar = (v, l) => v == null ? '' : `<div class="cbar"><span>${l}</span><div><i style="width:${v}%;background:${fitColor(v)}"></i></div><b>${v}</b></div>`;
  openSheet(`<div class="phead">${ringFace(p)}<div class="grow"><b>${esc(p.name)}</b><small>${esc(teamName(p.teamId))}</small><small>${esc(p.pos)} • ${p.age > 0 ? p.age + ' tuổi • ' : ''}Giá trị ${money(value)}</small></div><div class="povr"><b>${p.ovr}</b><span>POT ${p.pot}</span></div></div>
    ${p.con?`<div class="muted sm">Hợp đồng ${p.con}</div>`:''}${p.loan?`<div class="chip">${p.loanFrom===S.userTeamId?'Đang cho mượn':'Đang mượn'} · ${esc(teamName(p.loanFrom))}</div>`:''}${p.meta?.squadRole?`<div class="chip">${esc(lang()==='en'?p.meta.squadRole.name:({1:'Trụ cột',2:'Quan trọng',3:'Luân phiên',4:'Dự bị',5:'Triển vọng'}[p.meta.squadRole.id]||p.meta.squadRole.name))}</div>`:''}${p.meta?.positions?.length?`<div class="muted sm">${p.meta.positions.map(esc).join(' · ')}</div>`:''}${playerSkillsHTML(id)}
    ${mine ? `<div class="h2">Mùa giải này</div><div class="stats">${cell(st.apps, 'Trận')}${cell(st.min, 'Phút')}${cell(st.avg != null ? st.avg.toFixed(1) : '–', 'Điểm TB')}${cell(st.motm, 'Hay nhất')}
      ${gk ? cell(st.cs, 'Sạch lưới') + cell(st.saves, 'Cứu thua') : cell(st.g, 'Bàn thắng') + cell(st.a, 'Kiến tạo')}${cell(st.y, 'Thẻ vàng')}${cell(st.r, 'Thẻ đỏ')}</div>
      <div class="h2">Tình trạng</div><span class="muted sm">Thể lực ${p.fit==null?'–':Math.round(p.fit)}%</span>${bar(p.mor, 'Tinh thần')}${bar(p.form, 'Phong độ')}${p.inj ? '<div style="color:var(--bad)">✚ Đang chấn thương</div>' : ''}
      ${p.loan?'':'<button class="btn ghost" id="ps-sell">Nhận đề nghị mua</button>'}` : `
      <label class="muted sm">Giá hỏi mua (triệu €)</label><input id="ps-fee" type="number" inputmode="decimal" value="${(value / 1e6).toFixed(1)}">
      <button class="btn" id="ps-bid">Gửi đề nghị mua</button>
      <label class="muted sm">Hoặc đổi người (+ bù tiền, triệu €, âm = họ bù)</label>
      <select id="ps-mine">${squad(S.userTeamId).map((m) => `<option value="${m.id}">${esc(m.name)} (${m.ovr}, ${money(E.playerValue(m))})</option>`).join('')}</select>
      <input id="ps-cash" type="number" inputmode="decimal" value="0"><button class="btn ghost" id="ps-swap">Đề nghị trao đổi</button>`}
    <div class="grid2"><button class="btn ghost" id="ps-watch">${(C.shortlist || []).includes(id) ? 'Bỏ theo dõi' : 'Theo dõi'}</button><button class="btn ghost" id="ps-compare">So sánh</button></div>
    <button class="btn ghost" data-close>Đóng</button>`);
  $('ps-watch').onclick = () => { C.shortlist ||= []; C.shortlist = C.shortlist.includes(id) ? C.shortlist.filter(x=>x!==id) : [...C.shortlist,id]; persist(); playerSheet(id); };
  $('ps-compare').onclick = () => comparePlayer(id);
  $('ps-bid')?.addEventListener('click', () => {
    const fee = Math.round(Number($('ps-fee').value) * 1e6);
    const r = E.bid(C, id, fee); persist();
    if (r.accepted) { toast(`${p.name} đã gia nhập ${S.userTeamName}!`); closeSheet(); renderAll(); }
    else if (r.counter) { $('ps-fee').value = (r.counter / 1e6).toFixed(1); toast(`${teamName(p.teamId)} đòi ${money(r.counter)}`); }
    else toast(r.reason || 'Bị từ chối (giá quá thấp, vượt ngân sách hoặc khác giới tính đội)');
  });
  $('ps-swap')?.addEventListener('click', () => {
    const r = E.swapDeal(C, Number($('ps-mine').value), id, Math.round(Number($('ps-cash').value) * 1e6)); persist();
    if (r.accepted) { toast('Trao đổi thành công'); closeSheet(); renderAll(); } else toast(r.reason || 'Bị từ chối');
  });
  $('ps-sell')?.addEventListener('click', () => {
    const o = E.sellOffer(C, id);
    if (!o || o.rejected) { toast('Chưa có CLB nào hỏi mua (đội cần ít nhất 16 người).'); return; }
    openSheet(`<b>${esc(teamName(o.teamId))} hỏi mua ${esc(p.name)}</b><div>Giá đề nghị: <b>${money(o.fee)}</b></div>
      <button class="btn" id="so-ok">Đồng ý bán</button><button class="btn ghost" data-close>Từ chối</button>`);
    $('so-ok').onclick = () => { const r = (E.acceptOffer || E.acceptSellOffer)?.(C, o); persist(); if (r?.accepted !== false) { toast('Đã bán'); closeSheet(); renderAll(); } else toast(r.reason || 'Không bán được'); };
  });
}

/* ---------- inbox ---------- */
let inboxTab = 'email'; let inboxUnread = false;
const displayMail=x=>localizeMail(x,{locale:lang(),playerName:id=>id?nameOf(id):'Cầu thủ',teamName:id=>id?teamName(id):'CLB mới'});
const mailKey=messageKey;
const isRead=(type,x)=>x.read===true||(C.readMessages||[]).includes(mailKey(type,x));
const fillNames = (txt) => String(txt || '').replace(/%\d+s/g, '…').replace(/\b(\d{5,6})\b/g, (m) => { const p = playerRow(Number(m)); return p ? pv(p).name : m; });
// Newest first (the save keeps chats oldest-first and the social feed mixed)
const newestFirst = (a, b) => ((b.date || 0) - (a.date || 0)) || ((b.id ?? 0) - (a.id ?? 0));
const paras = (t) => esc(fillNames(t)).split(/\n{2,}/).map((x) => `<p>${x.replace(/\n/g, '<br>')}</p>`).join('');
// sender = the sign-off line of the e-mail ("Senior Physiotherapist"), else the club board
function mailFrom(x) {
  const lines = String(x.body || '').trim().split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines[lines.length - 1] || '';
  const sender=last.length<=40&&!/[.!?:]$/.test(last)&&lines.length>1?last:'Ban lãnh đạo CLB';
  return lang()==='en'?sender:({'Senior Physiotherapist':'Trưởng bộ phận y tế','Chief Executive':'Giám đốc điều hành','Assistant Manager':'Trợ lý huấn luyện viên'}[sender]||sender.replace('Football Association of','Liên đoàn bóng đá'));
}
function mailPreview(x) {
  x=displayMail(x);
  const lines = String(fillNames(x.body || '')).split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1 && lines[0].length < 40) lines.shift(); // greeting
  return lines.join(' ');
}
const initials = (s) => String(s || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
// full-screen reader (comfortable text instead of a small sheet)
function openReader(title, html) {
  let r = document.getElementById('reader');
  if (!r) { r = document.createElement('div'); r.id = 'reader'; r.className = 'reader'; document.body.appendChild(r); }
  r.innerHTML = `<div class="mxhead"><button class="iconb" id="rd-back" aria-label="Quay lại">‹</button><div class="grow"><b>${esc(title)}</b></div></div><div class="rbody">${html}</div>`;
  r.classList.add('on');
  $('rd-back').onclick = () => {r.classList.remove('on');if(page==='inbox')renderInbox();else if(page==='home')renderHome();};
}
function socialAuthor(x) {
  const t = x.teamIds?.[0];
  if (/Marquee|Preview|InterestingResult|RESULTS|FirstTo|Stat/i.test(x.key || '') || !t) return { name: 'FC Sports News', handle: '@FCSportsNews', av: '<div class="av">FS</div>' };
  return { name: `${teamName(t)} Fans`, handle: '@' + teamName(t).replace(/[^A-Za-z0-9]/g, '') + 'Fans', av: crest(teamName(t), t, true) };
}
function renderInbox() {
  const m = S.messages || {};
  for (const k of ['emails', 'chats', 'social']) if (Array.isArray(m[k])) m[k].sort(newestFirst);
  const unreadEmail=(m.emails||[]).filter(x=>!isRead('e',x)).length,unreadChat=(m.chats||[]).filter(x=>!isRead('c',x)).length;
  const unread=inboxTab==='chat'?unreadChat:unreadEmail;
  let list = '';
  if (inboxTab === 'email') list = `<div class="card list mlist">${(m.emails || []).map((x, i) => `<div class="li" data-k="e${i}" style="${isRead('e',x) ? 'opacity:.65' : ''}"><div class="av">${initials(mailFrom(x))}</div><div class="grow"><div class="row sb"><span class="from">${esc(mailFrom(x))}</span><span class="muted sm">${fmtDate(x.date)}</span></div><b>${esc(fillNames(displayMail(x).subject))}</b><span class="pv">${esc(mailPreview(x))}</span></div></div>`).join('') || '<div class="muted sm">Trống.</div>'}</div>`;
  if (inboxTab === 'chat') list = `<div class="card list mlist">${(m.chats || []).map((x, i) => { const p = pInfo(x.playerId); return `<div class="li" data-k="c${i}" style="${isRead('c',x) ? 'opacity:.65' : ''}">${p ? face(p) : '<div class="av">?</div>'}<div class="grow"><div class="row sb"><span class="from">${esc(nameOf(x.playerId))}</span><span class="muted sm">${fmtDate(x.date)}</span></div><span class="pv">${esc(fillNames(x.message))}</span></div></div>`; }).join('') || '<div class="muted sm">Trống.</div>'}</div>`;
  if (inboxTab === 'social') list = (m.social || []).map((x) => { const a = socialAuthor(x); const cm = (x.comments || []).filter((c) => c.text && /CUSTOMCOMMENT/i.test(c.key || '')); return `<div class="card post"><div class="row">${a.av}<div class="grow"><b>${esc(a.name)} <span class="vf">✔</span></b><span class="muted sm">${esc(a.handle)} • ${x.date ? fmtDate(x.date) : 'Sắp diễn ra'}</span></div></div><div class="ptxt">${esc(fillNames(x.text))}</div>${cm.length ? `<div class="pcm">${cm.map((c, k) => `<div><b>@Fan${(x.id * 7 + k * 13) % 900 + 100}</b> ${esc(fillNames(c.text))}</div>`).join('')}</div>` : ''}</div>`; }).join('') || '<div class="card muted sm">Trống.</div>';
  $('p-inbox').innerHTML = `<div class="seg" id="ib-seg"><button data-t="email" class="${inboxTab === 'email' ? 'on' : ''}">Email CLB${unreadEmail?` <small>${unreadEmail}</small>`:''}</button><button data-t="chat" class="${inboxTab === 'chat' ? 'on' : ''}">Tin nhắn${unreadChat?` <small>${unreadChat}</small>`:''}</button><button data-t="social" class="${inboxTab === 'social' ? 'on' : ''}">Báo chí & MXH</button></div>
    <div class="row sb"><button class="chip" id="ib-unread">${inboxUnread ? 'Tất cả' : `Chưa đọc (${unread})`}</button>${unread?'<button class="chip" id="ib-read-all">Đọc tất cả</button>':'<span class="muted sm">Đã đọc hết</span>'}</div><div id="ib-list">${list}</div>`;
  $('ib-seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { inboxTab = b.dataset.t; renderInbox(); } };
  $('ib-read-all')?.addEventListener('click',()=>{const read=new Set(C.readMessages||[]);for(const [type,list] of [['e',m.emails],['c',m.chats]])for(const x of list||[])read.add(mailKey(type,x));C.readMessages=[...read];persist();renderInbox();});
  $('ib-unread').onclick=()=>{inboxUnread=!inboxUnread;renderInbox();};
  if(inboxUnread) $('ib-list').querySelectorAll('[data-k]').forEach(el=>{if(el.style.opacity)el.style.display='none';});
  $('ib-list').onclick = (e) => {
    const li = e.target.closest('[data-k]'); if (!li) return; const k = li.dataset.k; const i = Number(k.slice(1));
    const message=(k[0]==='e'?m.emails:m.chats)?.[i];if(message){C.readMessages ||= [];const key=mailKey(k[0],message);if(!C.readMessages.includes(key))C.readMessages.push(key);persist();li.style.opacity='.65';}
    if (k[0] === 'e') { const x = m.emails[i]; openReader('Email CLB', `<div class="mhead"><div class="av">${initials(mailFrom(x))}</div><div class="grow"><b>${esc(mailFrom(x))}</b><span class="muted sm">${fmtDate(x.date)}</span></div></div><h3>${esc(fillNames(displayMail(x).subject))}</h3><div class="mtext">${paras(displayMail(x).body)+(displayMail(x).translated?`<details><summary>Nguyên văn</summary>${paras(x.body)}</details>`:'')}</div>`); }
    if (k[0] === 'c') {
      const x = m.chats[i]; const p = pInfo(x.playerId);
      const others = (x.answers || []).filter((a) => a.key !== x.chosen); const chosen = (x.answers || []).find((a) => a.key === x.chosen);
      openReader(nameOf(x.playerId), `<div class="mhead">${p ? face(p) : ''}<div class="grow"><b>${esc(nameOf(x.playerId))}</b><span class="muted sm">${esc(p?.pos || '')} • ${fmtDate(x.date)}</span></div></div>
        <div class="bub them">${esc(fillNames(x.message))}</div>
        ${chosen ? `<div class="bub me">${esc(fillNames(chosen.text))}</div>` : ''}
        ${others.length ? `<div class="h2" style="margin-top:14px">${chosen ? 'Các câu trả lời khác' : 'Chọn câu trả lời (trong game)'}</div>${others.map((a) => `<div class="bub opt">${esc(fillNames(a.text))}</div>`).join('')}` : ''}`);
    }
  };
}

/* ---------- sync ---------- */
async function renderSync() {
  const careerAtRender=C;
  await flushCareer();
  const archives = await archiveList(),history=await kvGet(historyKey(C));
  if(C!==careerAtRender||page!=='sync')return;
  const undo=history?.undo?.at(-1),redo=history?.redo?.at(-1);
  $('p-sync').innerHTML = `<div class="card stack"><div class="row sb"><b>Career song song</b><span class="chip">v4.0.3</span></div><span>${esc(C.save?.name || C.userTeamName)} · ${fmtDate(C.progress.date)}</span><span class="muted sm">Lưu trên thiết bị · Ghi về FC 27 đang tắt</span><div class="grid2"><button class="btn" id="backup-out">Xuất bản sao</button><button class="btn ghost" id="backup-in">Nhập bản sao</button></div><input type="file" id="backup-file" accept=".json,application/json" hidden><details><summary>Các nhánh đã lưu (${archives.length})</summary>${archives.map(a=>`<button class="li task" data-archive="${esc(a.key)}">${esc(a.name)} · ${fmtDate(a.date)}</button>`).join('')}</details></div>
  <div class="card stack"><b>Hoàn tác thay đổi</b><span class="muted sm">${undo?'Gần nhất: '+esc(undo.name):'Chưa có thay đổi để hoàn tác'}</span><div class="grid2"><button class="btn ghost" id="changes-undo" ${!undo||C.activeMatch?'disabled':''}>Hoàn tác</button><button class="btn ghost" id="changes-redo" ${!redo||C.activeMatch?'disabled':''}>Làm lại</button></div><button class="btn ghost" id="changes-reset" ${C.activeMatch?'disabled':''}>Hủy mọi thay đổi của Career này</button></div>
  <div class="card stack"><b>Kỹ năng từ save FC27</b><span>${C.players.filter(p=>Array.isArray(p[17])&&p[17].some(v=>typeof v==='number')).length}/${C.players.length} cầu thủ có kỹ năng</span><button class="btn ghost" id="skills-import" ${latestRemote?.skillSchema&&latestRemote.userTeamId===C.userTeamId?'':'disabled'}>Nạp kỹ năng từ save PC mới nhất</button></div>
  <div class="card stack"><b>Lịch sử mùa giải</b>${(C.seasonHistory||[]).map((h,i)=>`<button class="li task" data-history="${i}">${h.year}/${h.year+1} ›</button>`).join('') || '<span class="muted">Chưa có mùa đã kết thúc</span>'}</div>
  <div class="card stack"><b>Tùy chỉnh</b><label>Màu nhấn<select id="pref-accent"><option value="teal">Xanh ngọc</option><option value="blue">Xanh dương</option><option value="violet">Tím</option></select></label><button class="btn ghost" id="prefs-save">Lưu tùy chỉnh</button></div>
  <div class="card stack"><b>Đội hình đã lưu</b><button class="btn ghost" id="preset-save">Lưu đội hình hiện tại</button>${Object.keys(C.presets || {}).map((k,i)=>`<button class="li task" data-preset="${i}">${esc(k)} ›</button>`).join('')}</div>
  <div class="card stack"><b>Ngôn ngữ / Language</b><div class="seg" id="sy-lang"><button data-l="vi">Tiếng Việt</button><button data-l="en">English</button></div></div>
  <div class="card stack"><b>Bản lưu PC</b><div id="sy-saves"></div></div><div class="card stack"><b>Đồng bộ</b><input id="sy-repo" placeholder="owner/repo"><input id="sy-token" type="password" placeholder="GitHub token"><button class="btn ghost" id="sy-credentials">Lưu kết nối</button><button class="btn ghost" id="sy-reload">↻ Tải lại & đồng bộ</button><span id="sy-feedback" class="muted sm"></span></div><div id="pc-controls"></div>`;
  $('changes-undo').onclick=()=>applyCareerHistory('undo');
  $('changes-redo').onclick=()=>applyCareerHistory('redo');
  $('changes-reset').onclick=showResetChanges;
  document.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>showSeasonHistory(Number(b.dataset.history)));
  renderSaves();renderPCControls();
  $('sy-repo').value=repo();$('sy-token').value=token();
  $('sy-credentials').onclick=()=>{localStorage.setItem('cd_gh_repo',$('sy-repo').value.trim());localStorage.setItem('cd_gh_token',$('sy-token').value.trim());toast('Đã lưu kết nối');};
  $('sy-reload').onclick=forceReload;
  $('skills-import').onclick=()=>{
    const source=latestRemote;if(!source?.skillSchema||source.userTeamId!==C.userTeamId)return;
    openSheet(`<b>Nạp kỹ năng từ save PC mới nhất</b><span>${esc(source.save?.name||source.userTeamName)} · ${fmtDate(source.date)}</span><span class="muted sm">Chỉ cập nhật chỉ số của những cầu thủ có trong Career hiện tại. Một bản sao Career hiện tại sẽ được lưu trước khi cập nhật. Trận đang dở giữ dữ liệu lúc bắt đầu.</span><button class="btn" id="skills-import-apply">Nạp kỹ năng</button><button class="btn ghost" data-close>Đóng</button>`);
    $('skills-import-apply').onclick=async()=>{
      $('skills-import-apply').disabled=true;
      try{clearTimeout(saveTimer);await flushCareer();await kvSet('archive-'+Date.now(),JSON.stringify(C));const count=mergeSkillData(C,source,{allowDifferentSave:true});await flushCareer();closeSheet();renderSync();toast(count?'Đã cập nhật kỹ năng':'Kỹ năng đã được cập nhật trước đó');}
      catch(e){toast(e.message);if($('skills-import-apply'))$('skills-import-apply').disabled=false;}
    };
  };
  $('sy-lang').onclick=async e=>{const b=e.target.closest('[data-l]');if(b){clearTimeout(saveTimer);await flushCareer();setLang(b.dataset.l);}};
  $('pref-accent').value=localStorage.getItem('cd_accent')||'teal';
  $('prefs-save').onclick=()=>{localStorage.setItem('cd_accent',$('pref-accent').value);applyTheme();toast('Đã lưu');};
  $('backup-out').onclick=async()=>{ await flushCareer(); downloadJSON({format:'career-deck',version:1,career:C},'Career-Deck-'+C.progress.date+'.json'); };
  $('backup-in').onclick=()=>$('backup-file').click();
  $('backup-file').onchange=async e=>{try {const f=e.target.files[0];if(!f)return;if(f.size>30e6)throw Error('File quá lớn');const data=JSON.parse(await f.text());const next=validateCareer(data.career);await flushCareer();await kvSet('archive-'+Date.now(),JSON.stringify(C));C=next;S=C;persist();go('home');}catch(err){toast('Không nhập được: '+err.message);}};
  document.querySelectorAll('[data-archive]').forEach(b=>b.onclick=async()=>{try{const next=validateCareer(JSON.parse(await kvGet(b.dataset.archive)));await flushCareer();await kvSet('archive-'+Date.now(),JSON.stringify(C));C=next;S=C;persist();go('home');}catch(e){toast(e.message);}});
  $('preset-save').onclick=()=>{const name=prompt('Tên đội hình');if(!name?.trim() || ['__proto__','constructor','prototype'].includes(name.trim()))return;C.presets ||= {};C.presets[name.trim().slice(0,60)]=structuredClone(C.lineup);persist();renderSync();};
  document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{C.lineup=structuredClone(Object.values(C.presets)[Number(b.dataset.preset)]);lineupChanged();go('squad');});
}

let changingHistory=false;
async function applyCareerHistory(direction){
 if(changingHistory)return;changingHistory=true;
 try{
  clearTimeout(saveTimer);await flushCareer();
  historyWriting=true;document.body.inert=true;
  const result=restoreChanges(C,await kvGet(historyKey(C)),direction),next=E.loadCareer(result.career);
  const data=JSON.stringify(next),key=branchKey(next);
  await writeCareerAndHistory(data,key,result.history);
  trackedBranch=key;trackedChanges=captureChanges(next);C=next;S=C;M=null;
  renderAll();toast((direction==='undo'?'Đã hoàn tác: ':'Đã làm lại: ')+result.name);
 }catch(e){toast(e.message);}finally{historyWriting=false;document.body.inert=false;changingHistory=false;}
}
async function showResetChanges(){
 if(C.activeMatch){toast('Hãy hoàn tất trận đang chơi trước khi hoàn tác');return;}
 const originalKey=branchKey(C);
 try{
  let source=latestRemote?.save?.sha1===C.base.sha1&&latestRemote.save.file===C.base.file?latestRemote:null;
  if(!source){const list=await readRepoJson('data/career-saves.json');const item=list?.saves?.find(s=>s.file===C.base.file&&s.sha1===C.base.sha1);if(item?.snapshot)source=await readRepoJson(item.snapshot);}
  if(!source||branchKey(source)!==originalKey)throw Error('Chưa có đúng save gốc của Career này. Không thể khôi phục bằng một save khác.');
  const reset=E.createCareer(source);
  openSheet(`<b>Hủy mọi thay đổi của Career này</b><span>${esc(C.save?.name)} · ${fmtDate(reset.progress.date,true)}</span><span>Ngân sách sau khôi phục: ${money(reset.progress.budget)}</span><span class="muted sm">Các trận đấu, chuyển nhượng và đội hình trên thiết bị sẽ trở về save gốc. Bản sao hiện tại sẽ được giữ lại; có thể bấm Hoàn tác để quay lại.</span><button class="btn" id="changes-reset-confirm">Khôi phục save gốc</button><button class="btn ghost" data-close>Hủy</button>`);
  $('changes-reset-confirm').onclick=async()=>{
   if(changingHistory||branchKey(C)!==originalKey)return;changingHistory=true;
   try{
    $('changes-reset-confirm').disabled=true;clearTimeout(saveTimer);await flushCareer();
    historyWriting=true;document.body.inert=true;
    const current=C;await kvSet('archive-'+Date.now(),JSON.stringify(current));
    const history=recordChanges(await kvGet(historyKey(current)),current,captureChanges(current),captureChanges(reset),'Hủy mọi thay đổi');
    if(!history.undo.length)throw Error('Không đủ dung lượng lịch sử để khôi phục an toàn');
    await writeCareerAndHistory(JSON.stringify(reset),originalKey,history);
    C=reset;S=C;M=null;trackedBranch=originalKey;trackedChanges=captureChanges(C);
    closeSheet();renderAll();toast('Đã khôi phục; có thể hoàn tác để quay lại');
   }catch(e){toast(e.message);if($('changes-reset-confirm'))$('changes-reset-confirm').disabled=false;}finally{historyWriting=false;document.body.inert=false;changingHistory=false;}
  };
 }catch(e){toast(e.message);}
}

async function readRepoJson(path) {
  // fresh copy through the API when a token is set, otherwise the (slower to update) Pages copy
  if (token()) {
    try { const r = await gh(path + '?ref=main'); if (r.ok) { const j = await r.json(); if(j.content)return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), (c) => c.charCodeAt(0))));if(j.download_url){const raw=await fetch(j.download_url+'?t='+Date.now(),{cache:'no-store'});if(raw.ok)return await raw.json();} } } catch {}
  }
  try { const r = await fetch('./' + path + '?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) return await r.json(); } catch {}
  return null;
}
async function renderSaves() {
  const box = $('sy-saves'); if (!box) return;
  const data = window.overlayApi?.listCareerSaves?await window.overlayApi.listCareerSaves():await readRepoJson('data/career-saves.json');
  if (!$('sy-saves')) return;
  if (!data?.saves?.length) { box.innerHTML = '<div class="muted sm">Chưa có danh sách save. Mở app Career Deck trên PC (bản 3.2.1 trở lên).</div>'; return; }
  box.innerHTML = data.saves.map((s) => {
    const cur = s.file === S.save?.file;
    return `<div class="li" data-file="${esc(s.file)}" data-name="${esc(s.name)}" style="${cur ? 'background:rgba(45,212,191,.12);border-radius:10px' : ''}"><div class="grow"><b>${esc(s.name || s.file)}${cur ? ' • đang chơi' : ''}</b><span class="muted sm">${s.date ? 'Ngày trong game ' + fmtDate(s.date) + ' • ' : ''}lưu lúc ${new Date(s.savedAt).toLocaleString('vi-VN')}</span></div></div>`;
  }).join('');
  box.onclick = async (e) => {
    const li = e.target.closest('[data-file]'); if (!li) return;
    if (li.dataset.file === S.save?.file) { toast('Đang chơi save này rồi.'); return; }
    try{
      if(window.overlayApi?.selectCareerSave){await activateSave(await window.overlayApi.selectCareerSave(li.dataset.file));return;}
      const item=data.saves.find(s=>s.file===li.dataset.file);
      if(item?.snapshot){const state=await readRepoJson(item.snapshot);if(state?.save?.file===li.dataset.file){await activateSave(state);return;}}
      if(!token())throw Error('Save chưa có bản đồng bộ. Mở app PC hoặc thêm GitHub token.');
      const req={id:crypto.randomUUID(),file:li.dataset.file,name:li.dataset.name,at:new Date().toISOString()};
      await putRepoJson('data/career-request.json',req);
      toast('Đang chờ đúng save từ PC…');waitForSave(req.file,0);
    }catch(err){toast(err.message);}

  };
}
// poll the career state until the PC has sent the picked save, then switch to it
async function waitForSave(file, tries) {
  if (tries > 16) { toast('PC chưa gửi save. Kiểm tra app Career Deck trên PC đang mở.'); return; }
  const st = await readRepoJson('data/career-state.json');
  if (st?.save?.file === file) {await activateSave(st);return;}
  setTimeout(() => waitForSave(file, tries + 1), 15000);
}

async function activateSave(state,{fresh=false}={}){
 clearTimeout(saveTimer);
 if(!state?.save?.file||!state.save.sha1)throw Error('Save không hợp lệ');
 await flushCareer();
 await kvSet('archive-'+Date.now(),JSON.stringify(C));
 const stored=fresh?null:await kvGet(branchKey(state));
 C=stored?E.loadCareer(JSON.parse(stored)):E.createCareer(state);
 latestRemote=state;mergeReferenceData(C,state);S=C;
 await flushCareer();go('home');toast('Đã mở '+state.save.name);
}
async function putRepoJson(path,value){
 for(let attempt=0;attempt<3;attempt++){
  const cur=await gh(path+'?ref=main'),meta=cur.ok?await cur.json():null;
  if(!cur.ok&&cur.status!==404)throw Error('HTTP '+cur.status);
  const res=await gh(path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Career Deck sync',branch:'main',content:b64(JSON.stringify(value)),...(meta?.sha?{sha:meta.sha}:{})})});
  if(res.ok)return;
  if(![409,422].includes(res.status))throw Error('HTTP '+res.status);
 }
 throw Error('Dữ liệu đang thay đổi trên PC. Vui lòng thử lại.');
}
const RELOAD_READY=true;
async function forceReload(){
 if(!RELOAD_READY){toast('Đang nâng cấp đồng bộ');return;}
 const b=$('sy-reload');if(b)b.disabled=true;
 try{
  await flushCareer();
  if(window.overlayApi?.forceCareerSync){const result=await window.overlayApi.forceCareerSync();if(!result.ok)throw Error(result.error);}
  else{
    if(!token())throw Error('Cần GitHub token để yêu cầu PC đồng bộ');
    const at=new Date().toISOString(),requestId=crypto.randomUUID();await putRepoJson('data/career-request.json',{id:requestId,file:C.save.file,action:'force-sync',at});
    let received=false;if(b)b.textContent='Đang chờ PC đồng bộ…';
    for(let n=0;n<48;n++){
      await new Promise(r=>setTimeout(r,5000));const status=await readRepoJson('data/career-request-status.json');if(status?.id!==requestId||status.state!=='done')continue;const remote=await readRepoJson('data/career-state.json');
      if(remote?.save?.file===C.save.file&&remote.exportedAt>=at){latestRemote=remote;mergeReferenceData(C,remote);mergeSkillData(C,remote);await flushCareer();received=true;break;}
    }
    if(!received)throw Error('PC chưa phản hồi. Mở Career Deck trên PC rồi thử lại.');
  }
  if('serviceWorker' in navigator){const regs=await navigator.serviceWorker.getRegistrations();await Promise.all(regs.map(r=>r.update()));}
  if('caches' in window)await Promise.all((await caches.keys()).filter(k=>k.startsWith('career-deck')).map(k=>caches.delete(k)));
  location.reload();
 }catch(err){toast(err.message);if(b)b.disabled=false;}
}
async function renderPCControls(){
 if(!window.overlayApi)return;
 const cfg=await window.overlayApi.getConfig();
 if(!$('sy-repo'))return;
 $('sy-repo').value=cfg.githubRepo||repo();$('sy-token').value=cfg.githubToken||'';
 $('sy-credentials').onclick=async()=>{await window.overlayApi.saveConfig({githubRepo:$('sy-repo').value.trim(),githubToken:$('sy-token').value.trim()});toast('Đã lưu kết nối PC');};
 $('pc-controls').innerHTML=`<div class="card stack"><b>PC</b><label>Phím tắt<input id="pc-key" value="${esc(cfg.overlayKey||'Alt+O')}"></label><label>Tay cầm<input id="pc-pad" value="${esc(cfg.overlayPad||'View + Menu')}"></label><label>Độ mờ<input id="pc-opacity" type="number" min="0.3" max="1" step="0.05" value="${cfg.opacity||.94}"></label><button class="btn ghost" id="pc-folder">Chọn thư mục save</button><button class="btn ghost" id="pc-preferences">Lưu cài đặt PC</button><button class="btn ghost" id="pc-update">Kiểm tra cập nhật</button><button class="btn ghost" id="pc-apply-update" hidden>Cài bản cập nhật</button><button class="btn ghost" id="pc-hide">Ẩn cửa sổ</button></div>`;
 $('pc-hide').onclick=()=>window.overlayApi.hideOverlay();
 $('pc-folder').onclick=async()=>{await window.overlayApi.pickFolder();renderSaves();};
 $('pc-preferences').onclick=async()=>{await window.overlayApi.saveConfig({overlayKey:$('pc-key').value.trim(),overlayPad:$('pc-pad').value.trim(),opacity:Math.min(1,Math.max(.3,Number($('pc-opacity').value)||.94))});toast('Đã lưu');};
 $('pc-update').onclick=async()=>{const r=await window.overlayApi.checkUpdate();if(r.error){toast(r.error);return;}if(r.hasUpdate){$('pc-apply-update').hidden=false;toast('Bản '+r.remoteVersion);}else toast('Đã dùng bản mới nhất');};
 $('pc-apply-update').onclick=async()=>{await flushCareer();const r=await window.overlayApi.applyUpdate();if(!r.ok)toast(r.error||'Cập nhật thất bại');};

}

/* ---------- shell ---------- */
let sheetClose = null; let sheetFocus = null;
function openSheet(html, onClose) { sheetFocus = document.activeElement; $('sheet').innerHTML = html; $('sheet-bg').classList.add('on'); sheetClose = onClose || null; $('sheet').querySelector('button,input,select')?.focus(); }
function closeSheet() { $('sheet-bg').classList.remove('on'); const f = sheetClose; sheetClose = null; f?.(); sheetFocus?.focus?.(); }
$('sheet-bg').addEventListener('click', (e) => { if (e.target === $('sheet-bg') || e.target.closest('[data-close]')) closeSheet(); });
function go(p) {
  if(transitioning || advancing){toast('Đang mô phỏng, vui lòng chờ');return;}
  page = p;
  document.querySelectorAll('.page').forEach((s) => s.classList.toggle('on', s.id === 'p-' + p));
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.go === (p==='finance'?'home':p)));
  $('view').scrollTop = 0;
  renderAll();
}
function renderAll() {
  if (!S) return;
  renderTop();
  ({ home: renderHome, finance:renderFinance, squad: renderSquad, comp: renderComp, transfer: renderTransfer, inbox: renderInbox, sync: renderSync }[page])();
}
document.querySelectorAll('#nav button').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
// Native two-finger pinch remains enabled on mobile browsers.
$('top-reload').onclick=forceReload;
applyTheme();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});
initLang();
load().catch((e) => { $('loading').textContent = 'Lỗi tải Career: ' + e.message; });

function checkpoint() {
  if(!M || M.finished) return;
  // DOM nodes and derived Maps are intentionally excluded.
  const { _els, _pos, _role, ...data }=M;
  C.activeMatch=JSON.parse(JSON.stringify(data)); persist();
}
function stepDisplay() { $('mx-s').textContent=M.home.goals+' - '+M.away.goals; $('mx-m').textContent=M.minute+"′"; const h=Math.round(M.possession.home); $('mx-ph').style.width=h+'%';$('mx-ph').textContent=h+'%';$('mx-pa').style.width=(100-h)+'%';$('mx-pa').textContent=(100-h)+'%'; }
document.addEventListener('visibilitychange',()=>{if(document.hidden && C){if(M && !M.finished){pause();checkpoint();}clearTimeout(saveTimer);flushCareer().catch(()=>{});}});
function applyTheme() { document.documentElement.dataset.accent=localStorage.getItem('cd_accent')||'teal'; }
function downloadJSON(value,name) {const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}
function validateCareer(raw) {
  const next=E.loadCareer(raw);
  if(!next.save?.sha1 || !Array.isArray(next.players) || !Array.isArray(next.teams) || !Array.isArray(next.standings) || !Number.isInteger(next.progress.date) || !next.players.every(p=>Array.isArray(p)&&p.length>=8)) throw Error('Bản sao không hợp lệ');
  return next;
}
async function archiveList() {
  const db=await idb(); return new Promise((resolve,reject)=>{const req=db.transaction('kv').objectStore('kv').openCursor();const out=[];req.onsuccess=()=>{const c=req.result;if(!c){db.close();resolve(out.reverse());return;}if(String(c.key).startsWith('archive-')){try{const x=JSON.parse(c.value);out.push({key:c.key,name:x.save?.name||x.userTeamName,date:x.progress?.date});}catch{}}c.continue();};req.onerror=()=>reject(req.error);});
}
function comparePlayer(id) {
  C.compareIds ||= []; if(!C.compareIds.includes(id)) C.compareIds.push(id); C.compareIds=C.compareIds.slice(-3); persist();
  const ps=C.compareIds.map(pInfo).filter(Boolean);
  openSheet(`<b>So sánh cầu thủ</b><div class="compare"><table><thead><tr><th></th>${ps.map(p=>`<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>${[['OVR',p=>p.ovr],['POT',p=>p.pot],['Tuổi',p=>p.age],['Vị trí',p=>p.pos],['Giá trị',p=>money(E.playerValue(p))]].map(([k,fn])=>`<tr><td>${k}</td>${ps.map(p=>`<td>${esc(fn(p))}</td>`).join('')}</tr>`).join('')}</tbody></table></div><button class="btn ghost" id="compare-clear">Xóa so sánh</button><button class="btn" data-close>Đóng</button>`);
  $('compare-clear').onclick=()=>{C.compareIds=[];persist();closeSheet();};
}

document.addEventListener('keydown',e=>{if(e.key==='Escape' && $('sheet-bg').classList.contains('on')) closeSheet();});

let transitioning=false;
async function finishSeason() {
  if(transitioning)return;transitioning=true;
  const button=$('season-next');if(button)button.disabled=true;
  $('nav').inert=true;
  try {
    await flushCareer(); await kvSet('archive-'+Date.now(),JSON.stringify(C));
    const pending=E.seasonPendingFixtures(C);
    for(let i=0;i<pending.length;i++) {
      E.quickSim(C,pending[i]);
      if(i%8===0){if(button)button.textContent=`Kết thúc mùa · ${i+1}/${pending.length}`;await new Promise(r=>setTimeout(r,0));}
    }
    E.rolloverSeason(C); S=C; await flushCareer();transitioning=false;go('home');toast('Đã bắt đầu mùa mới');
  } catch(e) {toast(e.message);if(button)button.disabled=false;} finally {transitioning=false;$('nav').inert=false;}
}

let advancing=false;
async function advanceToFixture() {
  if(advancing) return null; advancing=true;
  try {
    for(let day=0;day<=330;day++) {
      const f=E.nextUserFixture(C); if(!f)return null;
      if(f[3]===C.progress.date)return f;
      const b=$('go-match'); if(b){b.disabled=true;b.textContent='Đang mô phỏng · '+fmtDate(C.progress.date);}
      await new Promise(r=>setTimeout(r,0)); E.advanceDay(C);
      if(day%7===0)await flushCareer();
    }
    throw Error('Chưa tìm được trận kế tiếp');
  } finally { advancing=false;persist();renderTop();const b=$('go-match');if(b)b.disabled=false; }
}
function showSeasonHistory(index) {
  const h=C.seasonHistory[index];
  openSheet(`<b>Mùa ${h.year}/${h.year+1}</b>${Object.entries(h.tables).map(([g,rows])=>`<details ${rows.some(r=>r[2]===S.userTeamId)?'open':''}><summary>${esc(compName(Number(g)))}</summary><table><thead><tr><th>#</th><th>CLB</th><th>Trận</th><th>Điểm</th></tr></thead><tbody>${rows.map((r,i)=>`<tr class="${r[2]===S.userTeamId?'me':''}"><td>${i+1}</td><td>${esc(teamName(r[2]))}</td><td>${r[3]+r[4]+r[5]}</td><td>${r[8]}</td></tr>`).join('')}</tbody></table></details>`).join('')}<button class="btn" data-close>Đóng</button>`);
}

