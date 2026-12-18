// Career Deck – play the FC 27 career on the phone (UI). Logic lives in career-engine.js.
import * as E from './career-engine.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEFAULT_REPO = 'minhhoang140800/fc27-career';
const repo = () => localStorage.getItem('cd_gh_repo') || DEFAULT_REPO;
const token = () => localStorage.getItem('cd_gh_token') || '';
const fmtDate = (d) => { const s = String(d || ''); return s.length === 8 ? `${s.slice(6)}/${s.slice(4, 6)}/${s.slice(0, 4)}` : '--'; };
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
  return `<div class="crest${small ? ' s' : ''}" style="background:hsl(${h} 50% 35%)"><img alt="" loading="lazy" src="https://cdn.futbin.com/content/fifa25/img/clubs/${Number(id)}.png" onload="this.parentNode.classList.add('img')" onerror="this.remove()"><span>${esc(ini)}</span></div>`;
};

/* ---------- storage (IndexedDB) ---------- */
const DB = 'career_deck_mobile';
const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function kvGet(k) { const db = await idb(); return new Promise((res) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); }); }
async function kvSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(true); t.onerror = () => rej(t.error); }); }
let saveTimer = null;
const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(async () => { try { await kvSet('career', JSON.stringify(C)); $('top-sync').textContent = 'Đã lưu'; } catch (e) { toast('Không lưu được trên máy: ' + e.message); } }, 300); };

/* ---------- state ---------- */
let S = null; // career state from the PC
let LIVE = null; // live game data (career-data.json): real date in the running game, transfer budget
const WRITEBACK_ON = false; // PC side keeps writing phone progress into saves OFF until date + stats are verified
const dmyToYmd = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || ''); return m ? Number(m[3] + m[2] + m[1]) : null; };
let C = null; // engine career (phone progress)
let returnHome = false; // opened from the main page's next-match card
let page = 'home';
const P = () => C.players || S.players; // engine keeps its own copy (team changes)
const playerRow = (id) => { const list = P(); return list.find ? list.find((p) => (Array.isArray(p) ? p[0] : p.id) === id) : null; };
const pv = (p) => Array.isArray(p) ? { id: p[0], name: p[1], teamId: p[2], pos: p[3], pg: p[4], age: p[5], ovr: p[6], pot: p[7], fit: p[13] ?? null, mor: p[14] ?? null, form: p[15] ?? null, inj: p[16] === 1 } : p;
const face = (p) => { const ini = esc(String(p.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()); return `<div class="face"><img alt="" loading="lazy" src="https://cdn.futwiz.com/assets/img/fc26/faces/${Number(p.id)}.png" onload="this.parentNode.classList.add('has-img')" onerror="this.remove()"><span>${ini}</span></div>`; };
const fitBar = (p) => p.fit == null ? '' : `<div class="fit"><i style="width:${p.fit}%;background:${p.fit >= 75 ? 'var(--ok)' : p.fit >= 50 ? 'var(--warn)' : 'var(--bad)'}"></i></div>`;
const mood = (p) => p.mor == null ? '' : `<span title="Tinh thần ${p.mor}">${p.mor >= 85 ? '😄' : p.mor >= 70 ? '🙂' : p.mor >= 55 ? '😐' : p.mor >= 35 ? '🙁' : '😠'}</span>`;
const teamName = (id) => (S.teams.find((t) => t[0] === id) || [])[1] || `CLB ${id}`;
const nameOf = (id) => { const p = playerRow(id); return p ? pv(p).name : `#${id}`; };
const squad = (tid) => P().map(pv).filter((p) => p.teamId === tid).sort((a, b) => b.ovr - a.ovr);
const compName = (id) => S.compNames?.[id] || `Giải #${id}`;

/* ---------- github ---------- */
async function gh(path, opts = {}) {
  const r = await fetch(`https://api.github.com/repos/${repo()}/contents/${path}`, { ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token()}`, ...(opts.headers || {}) }, cache: 'no-store' });
  return r;
}
const b64 = (txt) => { const bytes = new TextEncoder().encode(txt); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
async function sendJournal() {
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
    const r = await fetch('./data/career-state.json?t=' + Date.now(), { cache: 'no-store' });
    if (r.ok) remote = await r.json();
  } catch {}
  try { const r = await fetch('./data/career-data.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) { const j = await r.json(); LIVE = { date: dmyToYmd(j.inGameDate), budget: j.transferBudget ?? null, at: j.liveUpdatedAt || j.updatedAt }; } } catch {}
  if (remote && LIVE?.budget != null && remote.budget == null) remote.budget = LIVE.budget;
  const saved = await kvGet('career').catch(() => null);
  let local = null; try { local = saved ? E.loadCareer(JSON.parse(saved)) : null; } catch {}
  if (local && remote && local.base?.sha1 !== remote.save?.sha1 && !forceRemote) {
    // a newer save came from the PC: keep the phone progress only if it was not sent yet
    const unsent = E.buildJournal(local); const pending = (unsent.results.length || unsent.transfers.length) && local.lastJournalId !== unsent.id;
    if (pending && !confirm('PC có Career mới hơn nhưng điện thoại còn tiến trình chưa gửi. Bỏ tiến trình trên điện thoại và dùng bản mới từ PC?')) remote = null;
  }
  if (remote && (!local || forceRemote || local.base?.sha1 !== remote.save?.sha1)) { S = remote; C = E.createCareer(remote); persist(); }
  else if (local) { C = local; S = local.state || remote; }
  // e-mails / social / chats are display-only: always take the PC's latest rendering of the same save
  if (S && remote?.messages && S !== remote && S.save?.sha1 === remote.save?.sha1) S.messages = remote.messages;
  if (!S) { $('loading').textContent = 'Chưa có dữ liệu Career. Mở app Career Deck trên PC (có save Career FC 27) để gửi lên.'; return; }
  $('loading').style.display = 'none';
  // buttons on the main page's next-match card: career.html?act=match | day
  const act = new URLSearchParams(location.search).get('act');
  history.replaceState(null, '', location.pathname);
  go('home');
  // opened from the main page: go back there afterwards (it shows the phone progress too)
  if (act) returnHome = true;
  if (act === 'match') { const fx = E.advanceToNextMatch(C); persist(); if (fx) openMatch(fx[0]); }
  if (act === 'day') { document.getElementById('go-day')?.click(); setTimeout(() => { location.href = './'; }, 1500); }
}

/* ---------- header ---------- */
function renderTop() {
  $('top-crest').innerHTML = crest(S.userTeamName, S.userTeamId, true);
  $('top-club').textContent = S.userTeamName || 'CLB của bạn';
  $('top-date').textContent = fmtDate(C.progress?.date || C.date || S.date);
  $('top-budget').textContent = money(C.progress?.budget);
  const j = E.buildJournal(C); const n = j.results.length + j.transfers.length;
  const sent = C.lastJournalId === j.id;
  $('top-sync').textContent = n ? (sent ? 'Đã gửi PC' : `${n} chưa gửi`) : 'Khớp PC';
  $('top-sync').className = 'chip ' + (n && !sent ? 'warn' : 'ok');
}

/* ---------- home ---------- */
function rankLine(f, tid) {
  const st = S.standings.find((s) => s[0] === (tid === f[7] ? f[5] : f[6]));
  if (!st) return '';
  const rows = E.table(C, st[1]);
  const i = rows.findIndex((r) => (r.teamId ?? r[2]) === tid);
  return i >= 0 ? `Hạng ${i + 1}/${rows.length}` : '';
}
function renderHome() {
  const f = E.nextUserFixture(C);
  let html = '';
  if (LIVE?.date && S.date && LIVE.date !== S.date) {
    html += `<div class="card" style="border-color:#854d0e;background:rgba(245,158,11,.1)"><b>Game trên PC đang ở ngày ${fmtDate(LIVE.date)}</b><div class="sm" style="margin-top:4px">Save đang chơi trên điện thoại ở ngày ${fmtDate(S.date)}. Lưu game trên PC rồi chọn đúng save ở tab Đồng bộ để chơi tiếp đúng chỗ.</div></div>`;
  }
  html += '<div class="card match">';
  if (f) {
    const left = Math.round((Date.UTC(Math.floor(f[3] / 1e4), Math.floor(f[3] / 100) % 100 - 1, f[3] % 100) - Date.UTC(Math.floor((C.progress?.date || S.date) / 1e4), Math.floor((C.progress?.date || S.date) / 100) % 100 - 1, (C.progress?.date || S.date) % 100)) / 864e5);
    html += `<div class="row sb"><span class="h2">Trận kế tiếp</span><span class="chip ok">${left <= 0 ? 'Hôm nay' : left === 1 ? 'Ngày mai' : 'Còn ' + left + ' ngày'}</span></div>
      <div class="muted sm" style="margin-top:4px">${esc(compName(f[1]))} • Vòng ${f[2]} • ${fmtDate(f[3])} ${fmtTime(f[4], f[3])}</div>
      <div class="vs"><div class="t">${crest(teamName(f[7]), f[7])}<span>${esc(teamName(f[7]))}</span><small>${rankLine(f, f[7])}</small></div><b class="muted">VS</b>
      <div class="t">${crest(teamName(f[8]), f[8])}<span>${esc(teamName(f[8]))}</span><small>${rankLine(f, f[8])}</small></div></div>
      <div class="grid2"><button class="btn" id="go-match">▶ Tới trận đấu</button><button class="btn ghost" id="go-day">Qua 1 ngày</button></div>
      <button class="btn ghost" id="go-quick" style="width:100%;margin-top:8px">⚡ Sim nhanh tới hết trận kế tiếp</button>`;
  } else html += '<div class="muted">Không còn trận nào trong lịch.</div>';
  html += '</div>';
  const recent = (C.progress?.recent || []).slice(-6).reverse();
  html += `<div class="card"><div class="h2">Kết quả gần đây trên điện thoại</div><div class="list">${recent.map((r) => `<div class="li"><div class="grow"><b>${esc(teamName(r.home))} ${r.homeGoals} - ${r.awayGoals} ${esc(teamName(r.away))}</b><span class="muted sm">${fmtDate(r.date)} • ${esc(compName(r.comp))}</span></div></div>`).join('') || '<div class="muted sm" style="padding:8px 0">Chưa đá trận nào trên điện thoại.</div>'}</div></div>`;
  // form: last 5 results of the user's club (game + phone)
  const res = (f) => C.progress?.results?.[f[0]] || (f[11] > 0 ? { homeGoals: f[9], awayGoals: f[10] } : null);
  const played = S.fixtures.filter((f) => (f[7] === S.userTeamId || f[8] === S.userTeamId) && res(f)).sort((a, b) => a[3] - b[3] || a[4] - b[4]).slice(-5);
  if (played.length) html += `<div class="card"><div class="h2">Phong độ</div><div class="form5">${played.map((f) => { const r = res(f); const me = f[7] === S.userTeamId ? r.homeGoals - r.awayGoals : r.awayGoals - r.homeGoals; const o = f[7] === S.userTeamId ? f[8] : f[7]; return `<div class="${me > 0 ? 'W' : me < 0 ? 'L' : 'D'}"><b>${me > 0 ? 'T' : me < 0 ? 'B' : 'H'}</b><span>${r.homeGoals}-${r.awayGoals}</span><small>${esc(teamName(o).slice(0, 10))}</small></div>`; }).join('')}</div></div>`;
  const L = lineupOk();
  if (L) html += `<button class="card hubxi" id="hub-xi" style="text-align:left;width:100%"><div class="row sb"><span class="h2">Đội hình chính • ${esc(L.formation || '')}</span><span class="muted sm">Sửa ›</span></div><div class="mpitch">${L.slots.map((x) => { const p = playerRow(x.playerid) ? pv(playerRow(x.playerid)) : null; return `<div class="mt" style="left:${(8 + (x.x ?? 0.5) * 84).toFixed(1)}%;top:${slotTop(x, 89, 68).toFixed(1)}%"><b>${p ? p.ovr : ''}</b><span>${esc(p ? shortName(p.name) : '—')}</span></div>`; }).join('')}</div></button>`;
  const groups = userGroups();
  const g = groups.find((x) => /LALIGA|Liga/i.test(compName(x))) || groups[0];
  if (g != null) {
    const rows = E.table(C, g); const me = rows.findIndex((r) => r[2] === S.userTeamId);
    const from = Math.max(0, Math.min(me - 2, rows.length - 5));
    html += `<button class="card" id="hub-table" style="text-align:left;width:100%;color:inherit"><div class="row sb"><span class="h2">${esc(compName(g))}</span><span class="muted sm">BXH ›</span></div><table style="margin-top:6px"><tbody>${rows.slice(from, from + 5).map((r, k) => `<tr class="${r[2] === S.userTeamId ? 'me' : ''}"><td style="width:26px">${from + k + 1}</td><td>${esc(teamName(r[2]))}</td><td class="num muted">${r[3] + r[4] + r[5]}</td><td class="num"><b>${r[8]}</b></td></tr>`).join('')}</tbody></table></button>`;
  }
  const news = (C.progress?.news || []).slice(-8).reverse();
  if (news.length) html += `<div class="card"><div class="h2">Tin mới</div><div class="list">${news.map((n) => `<div class="li"><div class="grow"><b>${esc(n.title || n.text || '')}</b><span class="muted sm">${fmtDate(n.date)}</span></div></div>`).join('')}</div></div>`;
  $('p-home').innerHTML = html;
  $('hub-xi')?.addEventListener('click', () => { squadView = 'sheet'; go('squad'); });
  $('hub-table')?.addEventListener('click', () => { compTab = 'table'; go('comp'); });
  $('go-match')?.addEventListener('click', () => { const fx = E.advanceToNextMatch(C); persist(); if (fx) openMatch(fx[0] ?? fx.index ?? fx); });
  $('go-day')?.addEventListener('click', () => { const r = E.advanceDay(C); persist(); toast(`Ngày ${fmtDate(r.date)} • ${r.simulated} trận khác đã xong${r.userMatchToday ? ' • Hôm nay có trận của bạn' : ''}`); renderAll(); });
  $('go-quick')?.addEventListener('click', () => { const fx = E.advanceToNextMatch(C); if (fx) { E.quickSim(C, fx[0] ?? fx.index ?? fx); persist(); toast('Đã sim xong trận.'); renderAll(); } });
}

/* ---------- live match ---------- */
// 1x = 1 match minute per second (90 s per match)
let M = null; let timer = null; let speed = Number(localStorage.getItem('cd_speed2') || 1);
const SPEEDS = [1, 2, 4];
if (!SPEEDS.includes(speed)) speed = 1;
// Players on the pitch: home attacks to the right, away to the left. Spot = the player's role:
// the user's XI uses the slots of the in-game line-up, CPU sides the player's main position.
// [x towards the opponent goal, y across (0 = left wing of the attacking side)]
const SPOT = { GK: [5, 50], SW: [14, 50], RWB: [27, 88], RB: [20, 84], RCB: [17, 63], CB: [17, 50], LCB: [17, 37], LB: [20, 16], LWB: [27, 12],
  RDM: [29, 64], CDM: [29, 50], LDM: [29, 36], RM: [37, 86], RCM: [35, 68], CM: [35, 50], LCM: [35, 32], LM: [37, 14],
  RAM: [38, 70], CAM: [38, 50], LAM: [38, 30], RF: [43, 66], CF: [43, 50], LF: [43, 34], RW: [44, 86], RS: [47, 62], ST: [47, 42], LS: [47, 36], LW: [44, 14] };
const POS_CODE = ['GK', 'SW', 'RWB', 'RB', 'RCB', 'CB', 'LCB', 'LB', 'LWB', 'RDM', 'CDM', 'LDM', 'RM', 'RCM', 'CM', 'LCM', 'LM', 'RAM', 'CAM', 'LAM', 'RF', 'CF', 'LF', 'RW', 'RS', 'ST', 'LS', 'LW'];
let PXY = new Map();
function matchRoles() {
  // once per match: role of every starter; a substitute takes over the role of the player he replaces
  M._role = new Map();
  for (const side of [M.home, M.away]) {
    const used = new Map();
    side.lineup.forEach((p, i) => {
      let code = null;
      if (side.user) { const slot = (S.lineup?.slots || []).find((s) => s.playerid === p.id); if (slot) code = POS_CODE[slot.posId]; }
      if (!code) { const row = playerRow(p.id); code = row ? pv(row).pos : null; }
      if (!SPOT[code]) code = { GK: 'GK', DEF: 'CB', MID: 'CM', FWD: 'ST' }[p.group] || 'CM';
      let [x, y] = SPOT[code];
      const n = used.get(code) || 0; used.set(code, n + 1);
      if (n) y = Math.min(92, Math.max(8, y + (n % 2 ? 14 : -14) * Math.ceil(n / 2))); // two players with the same main position
      M._role.set(p.id, { x, y, gk: code === 'GK' });
    });
  }
}
function drawPlayers() {
  const pitch = document.querySelector('#mx .pitch'); if (!pitch || !M) return;
  if (!M._role) matchRoles();
  pitch.querySelectorAll('.mp').forEach((n) => n.remove());
  PXY = new Map();
  for (const [side, cls] of [[M.home, 'h'], [M.away, 'a']]) {
    for (const p of side.lineup) {
      const r = M._role.get(p.id) || { x: 32, y: 50, gk: p.group === 'GK' };
      // home attacks right (y as is), away attacks left (mirror both axes so its right wing is on top)
      const x = cls === 'h' ? r.x : 100 - r.x; const y = cls === 'h' ? r.y : 100 - r.y;
      PXY.set(p.id, { x, y });
      const short = String(p.name || '').split(/\s+/).slice(-1)[0];
      pitch.insertAdjacentHTML('beforeend', `<div class="mp ${cls}${r.gk ? ' gk' : ''}" data-pid="${p.id}" style="left:${x}%;top:${y}%"><i></i><span>${esc(short)}</span></div>`);
    }
  }
}
function takeRole(outId, inId) { if (M._role?.has(outId)) M._role.set(inId, M._role.get(outId)); }
function openMatch(fixtureIndex) {
  // a new seed each time: playing the match again does not replay the same result
  M = E.startMatch(C, fixtureIndex, { userTactic: 0, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
  const f = S.fixtures.find((x) => x[0] === fixtureIndex);
  M._f = f; M._feed = [];
  $('mx').innerHTML = `
    <div class="score"><div class="tn">${crest(teamName(f[7]), f[7], true)}<span>${esc(teamName(f[7]))}</span></div>
      <div><div class="s" id="mx-s">0 - 0</div><div class="min" id="mx-m">0'</div></div>
      <div class="tn r"><span>${esc(teamName(f[8]))}</span>${crest(teamName(f[8]), f[8], true)}</div></div>
    <div class="poss"><i id="mx-ph" style="background:var(--ac);width:50%"></i><i id="mx-pa" style="background:#60a5fa;width:50%"></i></div>
    <div class="pitch"><div class="ln" style="left:50%;top:0;bottom:0;border-width:0 0 0 2px"></div><div class="ln" style="left:50%;top:50%;width:18%;aspect-ratio:1;border-radius:50%;transform:translate(-50%,-50%)"></div><div class="ln" style="left:0;top:25%;bottom:25%;width:14%;border-left:0"></div><div class="ln" style="right:0;top:25%;bottom:25%;width:14%;border-right:0"></div><div class="ball" id="mx-ball"></div></div>
    <div class="feed" id="mx-feed"></div>
    <div class="ctrl">
      <button class="btn ghost" id="mx-play">⏸</button>
      <button class="btn ghost" id="mx-speed">${speed}x</button>
      <select id="mx-tac" style="flex:2;min-height:42px"><option value="-2">Phòng ngự chặt</option><option value="-1">Phản công</option><option value="0" selected>Cân bằng</option><option value="1">Tấn công</option><option value="2">Tổng lực</option></select>
      <button class="btn ghost" id="mx-sub">Thay người</button>
      <button class="btn" id="mx-end">Kết thúc</button>
    </div>`;
  $('mx').classList.add('on');
  drawPlayers();
  $('mx-play').onclick = () => { if (timer) pause(); else run(); };
  $('mx-speed').onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; localStorage.setItem('cd_speed2', speed); $('mx-speed').textContent = speed + 'x'; if (timer) { pause(); run(); } };
  $('mx-tac').onchange = () => E.setTactic(M, Number($('mx-tac').value));
  $('mx-sub').onclick = () => { pause(); openSubs(); };
  $('mx-end').onclick = () => { pause(); while (!M.finished && !M.done) step(); endMatch(); };
  run();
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
    case 'yellow': return `🟨 Thẻ vàng: ${who}`;
    case 'red': return `🟥 Thẻ đỏ: ${who}`;
    case 'sub': return `🔁 ${team}: ${nameOf(e.inId)} vào thay ${nameOf(e.outId)}`;
    case 'halftime': return 'Hết hiệp 1';
    case 'fulltime': return 'Hết giờ';
    case 'penalties': return `Luân lưu: ${e.home}-${e.away}`;
    default: return e.text || e.type;
  }
}
function step() {
  const evs = E.stepMinute(M) || [];
  const f = M._f;
  for (const e of evs) {
    const txt = evText(e);
    if (txt) M._feed.unshift({ min: e.minute ?? M.minute, cls: e.type === 'goal' ? 'goal' : '', text: txt });
    if (e.teamId && $('mx-ball')) {
      const home = e.teamId === f[7];
      const at = e.playerId != null ? PXY.get(e.playerId) : null;
      // the player involved steps forward with the ball; a goal ends in the net
      let x, y;
      if (e.type === 'goal') { x = home ? 97 : 3; y = 45 + Math.random() * 10; }
      else if (e.type === 'save' && at) { x = at.x + (at.x < 50 ? 3 : -3); y = at.y; }
      else if (at) { x = home ? Math.min(85, at.x + 30) : Math.max(15, at.x - 30); y = at.y; }
      else { x = home ? 70 + Math.random() * 20 : 10 + Math.random() * 20; y = 25 + Math.random() * 50; }
      $('mx-ball').style.left = x + '%'; $('mx-ball').style.top = y + '%';
      document.querySelectorAll('#mx .mp.act').forEach((n) => n.classList.remove('act'));
      if (e.playerId != null) document.querySelector(`#mx .mp[data-pid="${e.playerId}"]`)?.classList.add('act');    }
    if (e.type === 'sub') takeRole(e.outId, e.inId);
    if (e.type === 'sub' || e.type === 'red') drawPlayers();
  }
  if (!evs.some((e) => e.teamId) && $('mx-ball') && M.minute % 2 === 0) {
    // quiet minutes: the ball moves around midfield, towards the side that has more of it
    const ph = M.possession?.home ?? 50;
    const x = 50 + (Math.random() < ph / 100 ? 1 : -1) * (5 + Math.random() * 20);
    $('mx-ball').style.left = x + '%'; $('mx-ball').style.top = (20 + Math.random() * 60) + '%';
  }
  const hg = M.homeGoals ?? M.score?.home ?? 0, ag = M.awayGoals ?? M.score?.away ?? 0;
  $('mx-s').textContent = `${hg} - ${ag}`;
  $('mx-m').textContent = `${M.minute ?? 0}'`;
  const ph = Math.round(M.possession?.home ?? M.possessionHome ?? 50);
  $('mx-ph').style.width = ph + '%'; $('mx-pa').style.width = (100 - ph) + '%';
  $('mx-feed').innerHTML = M._feed.slice(0, 80).map((x) => `<div class="ev ${x.cls}"><b>${x.min}'</b><span>${esc(x.text)}</span></div>`).join('');
}
function run() { $('mx-play').textContent = '⏸'; timer = setInterval(() => { step(); if (M.finished || M.done) { pause(); endMatch(); } }, 1000 / speed); }
function pause() { clearInterval(timer); timer = null; if ($('mx-play')) $('mx-play').textContent = '▶'; }
function endMatch() {
  if (M._closed) return; M._closed = true;
  E.finishMatch(C, M); persist();
  const hg = M.homeGoals ?? M.score?.home ?? 0, ag = M.awayGoals ?? M.score?.away ?? 0;
  const motm = M.motm ? nameOf(M.motm.playerId ?? M.motm) : '';
  const stats = M.stats || {};
  openSheet(`<b style="font-size:17px">Hết trận: ${esc(teamName(M._f[7]))} ${hg} - ${ag} ${esc(teamName(M._f[8]))}</b>
    ${motm ? `<div>Cầu thủ hay nhất: <b>${esc(motm)}</b></div>` : ''}
    <div class="muted sm">${stats.shots ? `Sút ${stats.shots.home}-${stats.shots.away} • ` : ''}${stats.xg ? `xG ${(+stats.xg.home).toFixed(1)}-${(+stats.xg.away).toFixed(1)} • ` : ''}Kiểm soát ${Math.round(M.possession?.home ?? 50)}%</div>
    <div class="muted sm">Kết quả đã lưu trên điện thoại. Vào tab Đồng bộ để gửi về PC khi muốn.</div>
    <button class="btn" data-close>Xong</button>`, () => { $('mx').classList.remove('on'); if (returnHome) { clearTimeout(saveTimer); kvSet('career', JSON.stringify(C)).finally(() => { location.href = './'; }); } else renderAll(); });
}
function openSubs() {
  const mine = M.userSide === 'away' ? M.away : M.home;
  const onPitch = (mine?.onPitch || mine?.xi || []).map((x) => (typeof x === 'object' ? x.id ?? x.playerId : x));
  const bench = (mine?.bench || mine?.subs || []).map((x) => (typeof x === 'object' ? x.id ?? x.playerId : x));
  let out = null;
  openSheet(`<b>Thay người (${M.subsUsed ?? mine?.subsUsed ?? 0}/5)</b><div class="muted sm">Chọn người rời sân rồi người vào sân.</div>
    <div class="list" id="sub-out">${onPitch.map((id) => `<div class="li" data-id="${id}"><div class="grow"><b>${esc(nameOf(id))}</b></div><span class="pos">${esc(pv(playerRow(id) || [id, '', 0, '']).pos || '')}</span></div>`).join('')}</div>
    <div class="h2">Dự bị</div><div class="list" id="sub-in">${bench.map((id) => `<div class="li" data-id="${id}"><div class="grow"><b>${esc(nameOf(id))}</b></div></div>`).join('')}</div>
    <button class="btn ghost" data-close>Đóng</button>`, () => run());
  $('sub-out').onclick = (e) => { const li = e.target.closest('[data-id]'); if (!li) return; out = Number(li.dataset.id); $('sub-out').querySelectorAll('.li').forEach((x) => x.style.background = ''); li.style.background = 'rgba(45,212,191,.15)'; };
  $('sub-in').onclick = (e) => { const li = e.target.closest('[data-id]'); if (!li || !out) return; try { if (E.substitute(M, out, Number(li.dataset.id))) takeRole(out, Number(li.dataset.id)); drawPlayers(); toast('Đã thay người'); closeSheet(); } catch (err) { toast(err.message); } };
}

/* ---------- squad ---------- */
// Team sheet: the user's XI on a pitch + bench + reserves. Tap one player, then another (pitch, bench or reserve) to swap.
// Only changes the line-up used by matches on the phone (not written into the game save).
let squadView = localStorage.getItem('cd_sqview') || 'sheet';
let pick = null; // { kind: 'slot'|'sub'|'res', i }
function lineupOk() {
  const L = C.lineup; if (!L?.slots?.length) return null;
  const mine = new Set(squad(S.userTeamId).map((p) => p.id));
  if (L.slots.some((x) => x.playerid && !mine.has(x.playerid)) || (L.subs || []).some((id) => !mine.has(id))) { try { E.refreshLineup?.(C); } catch {} }
  const used = new Set([...L.slots.map((x) => x.playerid), ...(L.subs || [])]);
  L.reserves = [...mine].filter((id) => !used.has(id));
  return L;
}
function idAt(L, k) { return k.kind === 'slot' ? L.slots[k.i].playerid : k.kind === 'sub' ? L.subs[k.i] : L.reserves[k.i]; }
function setAt(L, k, id) { if (k.kind === 'slot') L.slots[k.i].playerid = id; else if (k.kind === 'sub') L.subs[k.i] = id; else L.reserves[k.i] = id; }
const shortName = (n) => { const w = String(n || '').split(' '); const last = w[w.length - 1]; return String(n).length <= 12 || last.length <= 3 ? String(n) : last; };
const slotTop = (x, top, span) => (x.posId === 0 ? top : top - 12 - Math.max(0, ((x.y ?? 0.5) - 0.12) / 0.76) * span);
function tok(id, posCode, sel) {
  const p = playerRow(id) ? pv(playerRow(id)) : null;
  const fitC = p?.fit == null ? 'var(--ok)' : p.fit >= 75 ? 'var(--ok)' : p.fit >= 50 ? 'var(--warn)' : 'var(--bad)';
  return `<div class="sface${sel ? ' sel' : ''}" style="border-color:${fitC}">${p ? face(p) : ''}<em>${p ? p.ovr : ''}</em></div><span class="snm">${esc(p ? shortName(p.name) : '—')}</span><span class="sps">${esc(posCode)}${p?.inj ? ' ✚' : ''}</span>`;
}
function renderSquad() {
  const list = squad(S.userTeamId);
  const L = lineupOk();
  const seg = `<div class="seg" id="sq-seg"><button data-v="sheet" class="${squadView === 'sheet' ? 'on' : ''}">Đội hình</button><button data-v="hub" class="${squadView === 'hub' ? 'on' : ''}">Squad hub</button></div>`;
  let body = '';
  if (squadView === 'sheet' && L) {
    const isSel = (kind, i) => pick && pick.kind === kind && pick.i === i;
    const slots = L.slots.map((x, i) => `<button class="stok" data-k="slot" data-i="${i}" style="left:${(8 + (x.x ?? 0.5) * 84).toFixed(1)}%;top:${slotTop(x, 92, 70).toFixed(1)}%">${tok(x.playerid, POS_CODE[x.posId] || '', isSel('slot', i))}</button>`).join('');
    const row = (kind, ids, title) => `<div class="card"><div class="row sb"><b>${title}</b><span class="muted sm">${ids.length}</span></div><div class="list">${ids.map((id, i) => { const p = pv(playerRow(id) || [id, '#' + id]); return `<div class="li srow${isSel(kind, i) ? ' sel' : ''}" data-k="${kind}" data-i="${i}">${face(p)}<div class="grow"><b>${esc(p.name)}${p.inj ? ' <span style="color:var(--bad)">✚</span>' : ''}</b><span class="muted sm meta1">${esc(p.pos || '')}${p.fit != null ? ' • ⚡' + p.fit : ''}</span></div>${mood(p)}<span class="ovr">${p.ovr ?? ''}</span></div>`; }).join('') || '<div class="muted sm" style="padding:8px 0">Trống.</div>'}</div></div>`;
    const avg = Math.round(L.slots.reduce((a, x) => a + (pv(playerRow(x.playerid) || [0, '', 0, '', '', 0, 0]).ovr || 0), 0) / 11);
    body = `<div class="row sb"><span class="muted sm">Sơ đồ <b style="color:var(--tx)">${esc(L.formation || '')}</b> • OVR TB <b style="color:var(--tx)">${avg}</b></span><button class="btn ghost" id="sq-auto" style="min-height:34px;font-size:12.5px">Tự xếp mạnh nhất</button></div>
      <div class="spitch" id="sq-pitch"><i class="ln" style="inset:4% 6%"></i><i class="ln" style="left:6%;right:6%;top:50%;height:0;border-width:1px 0 0"></i><i class="ln" style="left:50%;top:50%;width:22%;aspect-ratio:1;border-radius:50%;transform:translate(-50%,-50%)"></i><i class="ln" style="left:30%;right:30%;top:4%;height:12%;border-top:0"></i><i class="ln" style="left:30%;right:30%;bottom:4%;height:12%;border-bottom:0"></i>${slots}</div>
      <div class="muted sm">${pick ? 'Chọn người muốn đổi chỗ (trên sân, dự bị hoặc dự trữ). Chạm lại để bỏ chọn.' : 'Chạm 1 cầu thủ rồi chạm người muốn đổi. Đội hình này dùng cho các trận đá trên điện thoại.'}</div>
      ${row('sub', L.subs || [], 'Dự bị')}${row('res', L.reserves || [], 'Dự trữ')}`;
  } else {
    body = `<div class="card"><div class="row sb"><b>${esc(S.userTeamName)}</b><span class="muted sm">${list.length} cầu thủ • đội hình ${esc(L?.formation || '')}</span></div>
    <div class="list">${list.map((p) => `<div class="li" data-pid="${p.id}">${face(p)}<div class="grow"><b>${esc(p.name)}${p.inj ? ' <span style="color:var(--bad)">✚</span>' : ''}</b><span class="muted sm meta1">${esc(p.pos)} • ${p.age > 0 ? p.age + ' tuổi • ' : ''}${money(E.playerValue(p))}${p.fit != null ? ' • ⚡' + p.fit : ''}</span>${fitBar(p)}</div>${mood(p)}<span class="ovr">${p.ovr}</span></div>`).join('')}</div></div>`;
  }
  $('p-squad').innerHTML = seg + body;
  $('sq-seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { squadView = b.dataset.v; localStorage.setItem('cd_sqview', squadView); pick = null; renderSquad(); } };
  $('sq-auto')?.addEventListener('click', () => { autoPick(L); pick = null; persist(); toast('Đã xếp đội hình mạnh nhất'); renderSquad(); });
  $('p-squad').onclick = (e) => {
    if (e.target.closest('#sq-seg,#sq-auto')) return;
    const li = e.target.closest('[data-pid]'); if (li) { playerSheet(Number(li.dataset.pid)); return; }
    const t = e.target.closest('[data-k]'); if (!t || !L) return;
    const k = { kind: t.dataset.k, i: Number(t.dataset.i) };
    if (!pick) { pick = k; renderSquad(); return; }
    if (pick.kind === k.kind && pick.i === k.i) { pick = null; renderSquad(); return; }
    const a = idAt(L, pick), b = idAt(L, k);
    setAt(L, pick, b); setAt(L, k, a);
    L.subs = L.subs.filter((x) => x != null); L.reserves = L.reserves.filter((x) => x != null);
    pick = null; persist(); renderSquad();
  };
}
// strongest available XI for the current formation (keeps the formation's positions)
function autoPick(L) {
  const grp = (posId) => posId === 0 ? 'GK' : posId <= 8 ? 'DEF' : posId <= 22 ? 'MID' : 'FWD';
  const pool = squad(S.userTeamId).filter((p) => !p.inj).sort((a, b) => (b.ovr * (b.fit ?? 100)) - (a.ovr * (a.fit ?? 100)));
  const used = new Set();
  const exact = (code) => pool.find((p) => !used.has(p.id) && p.pos === code);
  for (const x of L.slots) { const p = exact(POS_CODE[x.posId]) || pool.find((p) => !used.has(p.id) && p.pg === grp(x.posId)) || pool.find((p) => !used.has(p.id)); x.playerid = p ? p.id : null; if (p) used.add(p.id); }
  const n = Math.max(7, L.subs?.length || 7);
  L.subs = pool.filter((p) => !used.has(p.id)).slice(0, n).map((p) => p.id); L.subs.forEach((id) => used.add(id));
  L.reserves = squad(S.userTeamId).map((p) => p.id).filter((id) => !used.has(id));
}

/* ---------- competitions ---------- */
let compTab = 'next'; let groupSel = null;
function userGroups() {
  const mine = S.standings.filter((s) => s[2] === S.userTeamId).map((s) => s[1]);
  return [...new Set(mine)].filter((g) => S.standings.filter((s) => s[1] === g).length > 2);
}
function renderComp() {
  const groups = userGroups(); if (!groupSel) groupSel = groups.find((g) => /LALIGA|Liga/i.test(compName(g))) || groups[0];
  let body = '';
  if (compTab === 'table') {
    const rows = E.table(C, groupSel);
    body = `<select id="cmp-g">${groups.map((g) => `<option value="${g}"${g === groupSel ? ' selected' : ''}>${esc(compName(g))}</option>`).join('')}</select>
      <div class="card" style="padding:4px 6px"><table><thead><tr><th>#</th><th>CLB</th><th class="num">Tr</th><th class="num">HS</th><th class="num">Đ</th></tr></thead><tbody>${rows.map((r, i) => { const tid = r[2]; const gd = r[6] - r[7]; return `<tr class="${tid === S.userTeamId ? 'me' : ''}"><td>${i + 1}</td><td>${esc(teamName(tid))}</td><td class="num">${r[3] + r[4] + r[5]}</td><td class="num">${gd > 0 ? '+' : ''}${gd}</td><td class="num"><b>${r[8]}</b></td></tr>`; }).join('')}</tbody></table></div>`;
  } else {
    const mineAll = S.fixtures.filter((f) => f[7] === S.userTeamId || f[8] === S.userTeamId).sort((a, b) => a[3] - b[3] || a[4] - b[4]);
    const res = (f) => C.progress?.results?.[f[0]] || null;
    const played = (f) => f[11] > 0 || res(f);
    const list = compTab === 'next' ? mineAll.filter((f) => !played(f)) : mineAll.filter(played).reverse();
    body = `<div class="card list">${list.map((f) => { const r = res(f); const sc = r ? `${r.homeGoals} - ${r.awayGoals}` : f[11] ? `${f[9]} - ${f[10]}` : 'vs'; return `<div class="li"><div class="grow"><span class="muted sm">${esc(compName(f[1]))} • ${fmtDate(f[3])} ${fmtTime(f[4], f[3])}</span><b>${esc(teamName(f[7]))} <span style="color:var(--ac)">${sc}</span> ${esc(teamName(f[8]))}</b></div></div>`; }).join('') || '<div class="muted sm">Không có trận.</div>'}</div>`;
  }
  $('p-comp').innerHTML = `<div class="seg" id="cmp-seg"><button data-t="next" class="${compTab === 'next' ? 'on' : ''}">Sắp tới</button><button data-t="done" class="${compTab === 'done' ? 'on' : ''}">Kết quả</button><button data-t="table" class="${compTab === 'table' ? 'on' : ''}">BXH</button></div>${body}`;
  $('cmp-seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { compTab = b.dataset.t; renderComp(); } };
  $('cmp-g')?.addEventListener('change', () => { groupSel = Number($('cmp-g').value); renderComp(); });
}

/* ---------- transfers ---------- */
let tq = '';
function renderTransfer() {
  const q = tq.toLowerCase();
  const pool = q.length >= 2 ? P().map(pv).filter((p) => p.teamId !== S.userTeamId && (p.name.toLowerCase().includes(q) || teamName(p.teamId).toLowerCase().includes(q))).sort((a, b) => b.ovr - a.ovr).slice(0, 60) : [];
  const hist = (C.progress?.transfers || []).slice().reverse();
  $('p-transfer').innerHTML = `<div class="card"><div class="row sb"><b>Ngân sách</b><b style="color:var(--ac)">${money(C.progress?.budget)}</b></div><div class="muted sm">Ngân sách chỉ tính trên điện thoại; game giữ số tiền thật của bạn.</div></div>
    <input id="tq" placeholder="Tìm cầu thủ hoặc CLB (ít nhất 2 chữ)…" value="${esc(tq)}">
    <div class="card list">${pool.map((p) => `<div class="li" data-pid="${p.id}"><span class="pos">${esc(p.pos)}</span><div class="grow"><b>${esc(p.name)}</b><span class="muted sm">${esc(teamName(p.teamId))} • ${p.age > 0 ? p.age + ' tuổi • ' : ''}${money(E.playerValue(p))}</span></div><span class="ovr">${p.ovr}</span></div>`).join('') || '<div class="muted sm">Gõ tên để tìm cầu thủ.</div>'}</div>
    <div class="card"><div class="h2">Giao dịch trên điện thoại</div><div class="list">${hist.map((t) => `<div class="li"><div class="grow"><b>${esc(nameOf(t.playerId))}</b><span class="muted sm">${esc(teamName(t.fromTeamId))} → ${esc(teamName(t.toTeamId))}${t.fee ? ' • ' + money(t.fee) : ''}</span></div></div>`).join('') || '<div class="muted sm">Chưa có.</div>'}</div></div>`;
  const inp = $('tq'); inp.oninput = () => { tq = inp.value; clearTimeout(inp.t); inp.t = setTimeout(() => { renderTransfer(); const x = $('tq'); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 300); };
  $('p-transfer').querySelector('.card.list').onclick = (e) => { const li = e.target.closest('[data-pid]'); if (li) playerSheet(Number(li.dataset.pid)); };
}
function playerSheet(id) {
  const p = pv(playerRow(id)); const mine = p.teamId === S.userTeamId; const value = E.playerValue(p);
  openSheet(`<div class="row"><span class="pos">${esc(p.pos)}</span><b style="font-size:17px">${esc(p.name)}</b></div>
    <div class="muted sm">${esc(teamName(p.teamId))} • ${p.age > 0 ? p.age + ' tuổi • ' : ''}OVR ${p.ovr} / POT ${p.pot} • Giá trị ${money(value)}</div>
    ${mine ? `<button class="btn" id="ps-sell">Nhận đề nghị mua</button>` : `
      <label class="muted sm">Giá hỏi mua (triệu €)</label><input id="ps-fee" type="number" inputmode="decimal" value="${(value / 1e6).toFixed(1)}">
      <button class="btn" id="ps-bid">Gửi đề nghị mua</button>
      <label class="muted sm">Hoặc đổi người (+ bù tiền, triệu €, âm = họ bù)</label>
      <select id="ps-mine">${squad(S.userTeamId).map((m) => `<option value="${m.id}">${esc(m.name)} (${m.ovr}, ${money(E.playerValue(m))})</option>`).join('')}</select>
      <input id="ps-cash" type="number" inputmode="decimal" value="0"><button class="btn ghost" id="ps-swap">Đề nghị trao đổi</button>`}
    <button class="btn ghost" data-close>Đóng</button>`);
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
let inboxTab = 'email';
const fillNames = (txt) => String(txt || '').replace(/%\d+s/g, '…').replace(/\b(\d{5,6})\b/g, (m) => { const p = playerRow(Number(m)); return p ? pv(p).name : m; });
// Newest first (the save keeps chats oldest-first and the social feed mixed)
const newestFirst = (a, b) => ((b.date || 0) - (a.date || 0)) || ((b.id ?? 0) - (a.id ?? 0));
function renderInbox() {
  const m = S.messages || {};
  for (const k of ['emails', 'chats', 'social']) if (Array.isArray(m[k])) m[k].sort(newestFirst);
  let list = '';
  if (inboxTab === 'email') list = (m.emails || []).map((x, i) => `<div class="li" data-k="e${i}"><div class="grow"><b>${esc(fillNames(x.subject))}</b><span class="muted sm">${fmtDate(x.date)}</span></div></div>`).join('');
  if (inboxTab === 'chat') list = (m.chats || []).map((x, i) => `<div class="li" data-k="c${i}"><div class="grow"><b>${esc(nameOf(x.playerId))}</b><span class="muted sm meta1">${fmtDate(x.date)} • ${esc(fillNames(x.message))}</span></div></div>`).join('');
  if (inboxTab === 'social') list = (m.social || []).map((x, i) => `<div class="li" data-k="s${i}"><div class="grow"><b class="clamp2">${esc(fillNames(x.text))}</b><span class="muted sm">${x.date ? fmtDate(x.date) : 'Sắp diễn ra'}${x.comments?.length ? ` • 💬 ${x.comments.length}` : ''}</span></div></div>`).join('');
  $('p-inbox').innerHTML = `<div class="seg" id="ib-seg"><button data-t="email" class="${inboxTab === 'email' ? 'on' : ''}">Email CLB</button><button data-t="chat" class="${inboxTab === 'chat' ? 'on' : ''}">Tin nhắn cầu thủ</button><button data-t="social" class="${inboxTab === 'social' ? 'on' : ''}">Mạng xã hội</button></div>
    <div class="card list" id="ib-list">${list || '<div class="muted sm">Trống.</div>'}</div><div class="muted sm">Nội dung lấy từ save gần nhất trên PC (tiếng Anh như trong game).</div>`;
  $('ib-seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { inboxTab = b.dataset.t; renderInbox(); } };
  $('ib-list').onclick = (e) => {
    const li = e.target.closest('[data-k]'); if (!li) return; const k = li.dataset.k; const i = Number(k.slice(1));
    if (k[0] === 'e') { const x = m.emails[i]; openSheet(`<b>${esc(fillNames(x.subject))}</b><div class="muted sm">${fmtDate(x.date)}</div><div class="msg">${esc(fillNames(x.body))}</div><button class="btn ghost" data-close>Đóng</button>`); }
    if (k[0] === 'c') { const x = m.chats[i]; openSheet(`<b>${esc(nameOf(x.playerId))}</b><div class="muted sm">${fmtDate(x.date)}</div><div class="msg">${esc(fillNames(x.message))}</div><div class="h2">Trả lời</div>${(x.answers || []).map((a) => `<div class="card msg" style="${a.key === x.chosen ? 'border-color:var(--ac)' : ''}">${esc(fillNames(a.text))}</div>`).join('')}<button class="btn ghost" data-close>Đóng</button>`); }
    if (k[0] === 's') { const x = m.social[i]; openSheet(`<div class="msg">${esc(fillNames(x.text))}</div><div class="muted sm">${x.date ? fmtDate(x.date) : ''}</div>${(x.comments || []).filter((c) => c.text && /CUSTOMCOMMENT/i.test(c.key || '')).map((c) => `<div class="card msg" style="padding:9px 11px">💬 ${esc(fillNames(c.text))}</div>`).join('')}<button class="btn ghost" data-close>Đóng</button>`); }
  };
}

/* ---------- sync ---------- */
async function renderSync() {
  const j = E.buildJournal(C);
  $('p-sync').innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="h2">Career đang chơi</div>
      <div>Save gốc trên PC: <b>${esc(S.save?.name || '')}</b> <span class="muted sm">(${esc(S.save?.file || '')})</span></div>
      <div>Ngày trên PC: <b>${fmtDate(S.date)}</b> → trên điện thoại: <b>${fmtDate(C.progress?.date || S.date)}</b></div>
      <div>Chưa gửi: <b>${j.results.length}</b> kết quả trận, <b>${j.transfers.length}</b> giao dịch</div>
      <button class="btn" id="sy-send" ${WRITEBACK_ON ? '' : 'disabled'}>Gửi tiến trình về PC</button>
      <div class="muted sm">${WRITEBACK_ON ? 'PC (đang mở app Career Deck) sẽ ghi thành <b>save mới</b> khi FC 27 tắt; save cũ được giữ nguyên. Sau đó vào game Load Career bản mới nhất.' : '<b>Tạm tắt:</b> ghi tiến trình điện thoại vào save game đang được sửa (game chưa nhận đúng ngày và thống kê cầu thủ). Tiến trình vẫn lưu trên điện thoại.'}</div>
      <div id="sy-status" class="muted sm">Đang xem trạng thái…</div>
      <button class="btn ghost" id="sy-reload">Tải lại Career mới nhất từ PC</button></div>
    <div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="h2">Chọn save trên PC</div>
      <div class="muted sm">Chọn save Career muốn chơi tiếp. PC (đang mở app Career Deck) sẽ gửi save đó lên trong khoảng 1 phút và từ đó luôn dùng bản mới nhất của save cùng tên.</div>
      <div class="list" id="sy-saves"><div class="muted sm">Đang tải danh sách…</div></div></div>
    <div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="h2">GitHub</div>
      <input id="sy-repo" value="${esc(repo())}"><input id="sy-tok" type="password" placeholder="github_pat_…" value="${esc(token())}"><button class="btn ghost" id="sy-save">Lưu</button>
      <a class="muted sm" href="./index.html">← Về trang Career Deck chính</a></div>`;
  $('sy-send').onclick = sendJournal;
  $('sy-reload').onclick = () => { if (confirm('Tải lại từ PC sẽ bỏ tiến trình chưa gửi trên điện thoại. Tiếp tục?')) load(true); };
  $('sy-save').onclick = () => { localStorage.setItem('cd_gh_repo', $('sy-repo').value.trim() || DEFAULT_REPO); localStorage.setItem('cd_gh_token', $('sy-tok').value.trim()); toast('Đã lưu'); renderSync(); };
  renderSaves();
  const st = await readStatus();
  if ($('sy-status')) $('sy-status').innerHTML = !st ? 'PC chưa báo trạng thái.' : st.state === 'applied' ? `✅ PC đã ghi save mới <b>${esc(st.newSave)}</b> (ngày ${fmtDate(st.date)}) lúc ${new Date(st.at).toLocaleString('vi-VN')}.` : st.state === 'waiting_game_closed' ? '⏳ PC đã nhận, đang chờ bạn tắt FC 27 để ghi save.' : `❌ PC báo lỗi: ${esc(st.error || '')}`;
}

async function readRepoJson(path) {
  // fresh copy through the API when a token is set, otherwise the (slower to update) Pages copy
  if (token()) {
    try { const r = await gh(path + '?ref=main'); if (r.ok) { const j = await r.json(); return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), (c) => c.charCodeAt(0)))); } } catch {}
  }
  try { const r = await fetch('./' + path + '?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) return await r.json(); } catch {}
  return null;
}
async function renderSaves() {
  const box = $('sy-saves'); if (!box) return;
  const data = await readRepoJson('data/career-saves.json');
  if (!$('sy-saves')) return;
  if (!data?.saves?.length) { box.innerHTML = '<div class="muted sm">Chưa có danh sách save. Mở app Career Deck trên PC (bản 3.2.1 trở lên).</div>'; return; }
  box.innerHTML = data.saves.map((s) => {
    const cur = s.file === S.save?.file;
    return `<div class="li" data-file="${esc(s.file)}" data-name="${esc(s.name)}" style="${cur ? 'background:rgba(45,212,191,.12);border-radius:10px' : ''}"><div class="grow"><b>${esc(s.name || s.file)}${cur ? ' • đang chơi' : ''}</b><span class="muted sm">${s.date ? 'Ngày trong game ' + fmtDate(s.date) + ' • ' : ''}lưu lúc ${new Date(s.savedAt).toLocaleString('vi-VN')}</span></div></div>`;
  }).join('');
  box.onclick = async (e) => {
    const li = e.target.closest('[data-file]'); if (!li) return;
    if (li.dataset.file === S.save?.file) { toast('Đang chơi save này rồi.'); return; }
    if (!token()) { toast('Nhập GitHub Token ở dưới trước.'); return; }
    const j = E.buildJournal(C);
    if ((j.results.length || j.transfers.length) && C.lastJournalId !== j.id && !confirm('Tiến trình trên điện thoại chưa gửi về PC sẽ bị bỏ khi đổi save. Tiếp tục?')) return;
    const req = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), file: li.dataset.file, name: li.dataset.name, at: new Date().toISOString() };
    const cur = await gh('data/career-request.json?ref=main');
    const sha = cur.ok ? (await cur.json()).sha : undefined;
    const put = await gh('data/career-request.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Career: phone picks ' + req.file, content: b64(JSON.stringify(req)), branch: 'main', ...(sha ? { sha } : {}) }) });
    if (!put.ok) { toast('Gửi yêu cầu lỗi: HTTP ' + put.status); return; }
    toast(`Đã chọn "${req.name}". Chờ PC gửi save lên (khoảng 1 phút)…`);
    waitForSave(req.file, 0);
  };
}
// poll the career state until the PC has sent the picked save, then switch to it
async function waitForSave(file, tries) {
  if (tries > 16) { toast('PC chưa gửi save. Kiểm tra app Career Deck trên PC đang mở.'); return; }
  const st = await readRepoJson('data/career-state.json');
  if (st?.save?.file === file || (st?.save && st.save.file !== S.save?.file)) {
    S = st; C = E.createCareer(st); persist(); toast(`Đã chuyển sang save "${st.save.name}" (${fmtDate(st.date)}).`); go('home'); return;
  }
  setTimeout(() => waitForSave(file, tries + 1), 15000);
}

/* ---------- shell ---------- */
let sheetClose = null;
function openSheet(html, onClose) { $('sheet').innerHTML = html; $('sheet-bg').classList.add('on'); sheetClose = onClose || null; }
function closeSheet() { $('sheet-bg').classList.remove('on'); const f = sheetClose; sheetClose = null; f?.(); }
$('sheet-bg').addEventListener('click', (e) => { if (e.target === $('sheet-bg') || e.target.closest('[data-close]')) closeSheet(); });
function go(p) {
  page = p;
  document.querySelectorAll('.page').forEach((s) => s.classList.toggle('on', s.id === 'p-' + p));
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.go === p));
  $('view').scrollTop = 0;
  renderAll();
}
function renderAll() {
  if (!S) return;
  renderTop();
  ({ home: renderHome, squad: renderSquad, comp: renderComp, transfer: renderTransfer, inbox: renderInbox, sync: renderSync }[page])();
}
document.querySelectorAll('#nav button').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
// app feel on iPhone: no double-tap / pinch zoom
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
load().catch((e) => { $('loading').textContent = 'Lỗi tải Career: ' + e.message; });
