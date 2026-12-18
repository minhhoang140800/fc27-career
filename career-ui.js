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
  if (S && remote?.stats && S !== remote && S.save?.sha1 === remote.save?.sha1) S.stats = remote.stats;
  if (!S) { $('loading').textContent = 'Chưa có dữ liệu Career. Mở app Career Deck trên PC (có save Career FC 27) để gửi lên.'; return; }
  $('loading').style.display = 'none';
  // buttons on the main page's next-match card: career.html?act=match | day
  const act = new URLSearchParams(location.search).get('act');
  history.replaceState(null, '', location.pathname);
  go('home');
  // opened from the main page: go back there afterwards (it shows the phone progress too)
  if (act) returnHome = true;
  if (act === 'match') { const fx = E.advanceToNextMatch(C); persist(); if (fx) openPreMatch(fx[0]); }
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
  if (LIVE?.date && S.date && LIVE.date !== S.date) {
    html += `<div class="card" style="border-color:#854d0e;background:rgba(245,158,11,.1)"><b>Game trên PC đang ở ngày ${fmtDate(LIVE.date)}</b><div class="sm" style="margin-top:4px">Save đang chơi trên điện thoại ở ngày ${fmtDate(S.date)}. Lưu game trên PC rồi chọn đúng save ở tab Đồng bộ để chơi tiếp đúng chỗ.</div></div>`;
  }
  html += '<div class="card match">';
  if (f) {
    const left = Math.round((ymdUTC(f[3]) - ymdUTC(today)) / 864e5);
    const side = (tid) => `<div class="t">${crest(teamName(tid), tid)}<span>${esc(teamName(tid))}</span><small>${tid === f[7] ? 'Sân nhà' : 'Sân khách'} • OVR ${teamOvr(tid)}</small><small>${rankLine(f, tid)}</small></div>`;
    html += `<div class="row sb"><span class="h2">Trận kế tiếp</span><span class="chip ok">${left <= 0 ? 'Hôm nay' : left === 1 ? 'Ngày mai' : 'Còn ' + left + ' ngày'}</span></div>
      <div class="muted sm" style="margin-top:4px">${esc(compName(f[1]))} • Vòng ${f[2]} • ${fmtDate(f[3])} ${fmtTime(f[4], f[3])}</div>
      <div class="vs">${side(f[7])}<b class="muted">VS</b>${side(f[8])}</div>
      <div class="grid2"><button class="btn" id="go-match">▶ Tới trận đấu</button><button class="btn ghost" id="go-day">Qua 1 ngày</button></div>
      <button class="btn ghost" id="go-quick" style="width:100%;margin-top:8px">⚡ Sim nhanh tới hết trận kế tiếp</button>`;
  } else html += '<div class="muted">Không còn trận nào trong lịch.</div>';
  html += '</div>';
  // tiles (line-up, table position, transfers, inbox)
  const L = lineupOk();
  const g = mainGroup();
  let rank = null;
  if (g != null) { const rows = E.table(C, g); const i = rows.findIndex((r) => r[2] === S.userTeamId); if (i >= 0) rank = { pos: i + 1, n: rows.length, pts: rows[i][8] }; }
  const form = formOf(5);
  const m = S.messages || {};
  const avg = L ? Math.round(L.slots.reduce((a, x) => a + (pInfo(x.playerid)?.ovr || 0), 0) / 11) : 0;
  html += `<div class="tiles">
    <button class="tile" id="t-xi"><b>Đội hình</b><div class="tpitch">${L ? L.slots.map((x) => { const q = slotXY(x); return `<i class="${x.posId === 0 ? 'gk' : ''}" style="left:${q.left}%;top:${q.top}%"></i>`; }).join('') : ''}</div><div class="row sb sm"><span>${esc(L?.formation || '')}</span><span class="muted">OVR ${avg}</span></div></button>
    <button class="tile" id="t-rank"><b>Xếp hạng</b>${rank ? `<div class="big">${rank.pos}<small>/${rank.n}</small></div><div class="muted sm meta1">${esc(compName(g))}</div>` : '<div class="muted sm">—</div>'}<div class="fchips">${form.map((x) => `<span class="${x.k}">${x.t}</span>`).join('')}</div>${rank ? `<div class="row sb sm"><span class="muted">${form.length ? form.length + ' trận gần nhất' : ''}</span><b>${rank.pts} điểm</b></div>` : ''}</button>
    <button class="tile" id="t-tr"><b>Chuyển nhượng</b><div class="big2">${money(C.progress?.budget)}</div><div class="row sb sm"><span class="muted">Ngân sách</span><b style="color:var(--ac)">Mua bán ›</b></div></button>
    <button class="tile" id="t-ib"><b>Hộp thư</b><div class="big">${(m.emails || []).length}</div><div class="muted sm">email • ${(m.chats || []).length} tin nhắn • ${(m.social || []).length} bài MXH</div></button>
  </div>`;
  const recent = (C.progress?.recent || []).slice(-6).reverse();
  if (recent.length) html += `<div class="card"><div class="h2">Kết quả gần đây trên điện thoại</div><div class="list">${recent.map((r) => `<div class="li"><div class="grow"><b>${esc(teamName(r.home))} ${r.homeGoals} - ${r.awayGoals} ${esc(teamName(r.away))}</b><span class="muted sm">${fmtDate(r.date)} • ${esc(compName(r.comp))}</span></div></div>`).join('')}</div></div>`;
  const news = (C.progress?.news || []).slice(-8).reverse();
  if (news.length) html += `<div class="card"><div class="h2">Tin mới</div><div class="list">${news.map((n) => `<div class="li"><div class="grow"><b>${esc(n.title || n.text || '')}</b><span class="muted sm">${fmtDate(n.date)}</span></div></div>`).join('')}</div></div>`;
  $('p-home').innerHTML = html;
  $('t-xi').onclick = () => { squadView = 'sheet'; go('squad'); };
  $('t-rank').onclick = () => { compTab = 'table'; go('comp'); };
  $('t-tr').onclick = () => go('transfer');
  $('t-ib').onclick = () => go('inbox');
  $('go-match')?.addEventListener('click', () => { const fx = E.advanceToNextMatch(C); persist(); if (fx) openPreMatch(fx[0] ?? fx.index ?? fx); });
  $('go-day')?.addEventListener('click', () => { const r = E.advanceDay(C); persist(); toast(`Ngày ${fmtDate(r.date)} • ${r.simulated} trận khác đã xong${r.userMatchToday ? ' • Hôm nay có trận của bạn' : ''}`); renderAll(); });
  $('go-quick')?.addEventListener('click', () => { const fx = E.advanceToNextMatch(C); if (fx) { E.quickSim(C, fx[0] ?? fx.index ?? fx); persist(); toast('Đã sim xong trận.'); renderAll(); } });
}

/* ---------- players: fitness ring, stats ---------- */
const POS_CODE = ['GK', 'SW', 'RWB', 'RB', 'RCB', 'CB', 'LCB', 'LB', 'LWB', 'RDM', 'CDM', 'LDM', 'RM', 'RCM', 'CM', 'LCM', 'LM', 'RAM', 'CAM', 'LAM', 'RF', 'CF', 'LF', 'RW', 'RS', 'ST', 'LS', 'LW'];
const posGroup = (code) => { const i = POS_CODE.indexOf(code); return i === 0 ? 'GK' : i <= 8 ? 'DEF' : i <= 22 ? 'MID' : i > 0 ? 'FWD' : null; };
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
const slotXY = (x) => ({ left: +(8 + (x.x ?? 0.5) * 84).toFixed(1), top: +(x.posId === 0 ? 91 : 79 - Math.max(0, ((x.y ?? 0.5) - 0.12) / 0.76) * 68).toFixed(1) });
function tokHTML(id, code) {
  const p = pInfo(id); const off = p && code && posGroup(code) && p.pg !== posGroup(code);
  return `${ringFace(p)}<em class="ov">${p?.ovr ?? ''}</em><span class="snm">${esc(p ? shortName(p.name) : '—')}</span><span class="sps${off ? ' off' : ''}">${esc(code || '')}</span>`;
}
const benchHTML = (id) => { const p = pInfo(id); return `${ringFace(p)}<em class="ov">${p?.ovr ?? ''}</em><span class="snm">${esc(p ? shortName(p.name) : '')}</span><span class="sps">${esc(p?.pos || '')}</span>`; };
const PITCH_LINES = '<i class="ln" style="inset:3% 5%"></i><i class="ln" style="left:5%;right:5%;top:50%;height:0;border-width:1px 0 0"></i><i class="ln" style="left:50%;top:50%;width:24%;aspect-ratio:1;border-radius:50%;transform:translate(-50%,-50%)"></i><i class="ln" style="left:28%;right:28%;top:3%;height:13%;border-top:0"></i><i class="ln" style="left:28%;right:28%;bottom:3%;height:13%;border-bottom:0"></i>';
const idAt = (L, k) => (k.kind === 'slot' ? L.slots[k.i].playerid : k.kind === 'sub' ? L.subs[k.i] : L.reserves[k.i]);
const setAt = (L, k, id) => { if (k.kind === 'slot') L.slots[k.i].playerid = id; else if (k.kind === 'sub') L.subs[k.i] = id; else L.reserves[k.i] = id; };
function board(host, L, opts = {}) {
  let tab = 'sub'; let pick = null;
  const sum = () => {
    const ps = L.slots.map((x) => pInfo(x.playerid)).filter(Boolean);
    const ovr = ps.length ? Math.round(ps.reduce((a, p) => a + p.ovr, 0) / ps.length) : 0;
    const fits = ps.filter((p) => p.fit != null); const fit = fits.length ? Math.round(fits.reduce((a, p) => a + p.fit, 0) / fits.length) : null;
    return `<span>OVR <b>${ovr}</b></span>${fit != null ? `<span>Thể lực <b>${fit}%</b></span>` : ''}`;
  };
  const benchList = () => (tab === 'sub' ? L.subs : L.reserves) || [];
  const benchGrid = () => benchList().map((id, i) => `<button class="btok" data-k="${tab}" data-i="${i}">${benchHTML(id)}</button>`).join('') || '<div class="muted sm" style="grid-column:1/-1;padding:8px">Trống.</div>';
  const draw = () => {
    host.innerHTML = `<div class="spitch">${PITCH_LINES}${L.slots.map((x, i) => { const q = slotXY(x); return `<button class="stok" data-k="slot" data-i="${i}" style="left:${q.left}%;top:${q.top}%">${tokHTML(x.playerid, POS_CODE[x.posId])}</button>`; }).join('')}</div>
      <div class="bsum"><div class="bsv">${sum()}</div>${opts.auto === false ? '' : '<button class="btn ghost" data-auto>⟳ Tối ưu ĐH</button>'}</div>
      <div class="muted sm bhint">${opts.hint || 'Chạm 2 cầu thủ để đổi chỗ (trên sân, dự bị hoặc dự phòng). Vị trí màu vàng là đá trái sở trường.'}</div>
      <div class="seg bseg"><button data-tab="sub" class="on">Dự bị <small>${(L.subs || []).length}</small></button>${opts.reserves === false ? '' : `<button data-tab="res">Dự phòng <small>${(L.reserves || []).length}</small></button>`}</div>
      <div class="bgrid">${benchGrid()}</div>`;
  };
  const redrawBench = () => {
    host.querySelector('.bgrid').innerHTML = benchGrid();
    host.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === tab); });
    const n = host.querySelectorAll('[data-tab] small'); if (n[0]) n[0].textContent = (L.subs || []).length; if (n[1]) n[1].textContent = (L.reserves || []).length;
  };
  const tokOf = (k) => host.querySelector(k.kind === 'slot' ? `.stok[data-i="${k.i}"]` : `.btok[data-k="${k.kind}"][data-i="${k.i}"]`);
  const refresh = (k) => { const el = tokOf(k); if (el) el.innerHTML = k.kind === 'slot' ? tokHTML(L.slots[k.i].playerid, POS_CODE[L.slots[k.i].posId]) : benchHTML(idAt(L, k)); };
  const clear = () => { host.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel')); pick = null; };
  host.onclick = (e) => {
    if (e.target.closest('[data-auto]')) { autoPick(L); clear(); draw(); opts.onChange?.(); return; }
    const tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; if (pick && pick.kind !== 'slot') clear(); redrawBench(); return; }
    const t = e.target.closest('[data-k]'); if (!t) return;
    const k = { kind: t.dataset.k, i: Number(t.dataset.i) };
    if (!pick) { pick = k; t.classList.add('sel'); return; }
    if (pick.kind === k.kind && pick.i === k.i) { clear(); return; }
    const a = idAt(L, pick), b = idAt(L, k);
    if (opts.onPair) { const r = opts.onPair(pick, k, a, b); if (r !== true) { clear(); if (r === 'redraw') { refresh(pick); refresh(k); redrawBench(); host.querySelector('.bsv').innerHTML = sum(); } return; } }
    if (pick.kind !== 'slot' && k.kind !== 'slot') { clear(); return; } // bench <-> reserve: nothing to change on the pitch
    setAt(L, pick, b); setAt(L, k, a);
    refresh(pick); refresh(k); clear();
    host.querySelector('.bsv').innerHTML = sum();
    opts.onChange?.();
  };
  draw();
}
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
const tacHTML = (lv) => `<div class="tac"><div class="tlbl">${TAC[lv + 2]}</div><div class="tdots">${[-2, -1, 0, 1, 2].map((v) => `<button data-tac="${v}" class="${v === lv ? 'on' : ''}" aria-label="${TAC[v + 2]}"></button>`).join('')}</div></div>`;
function bindTac(host, onSet) {
  host.onclick = (e) => { const b = e.target.closest('[data-tac]'); if (!b) return; const v = Number(b.dataset.tac); host.querySelectorAll('[data-tac]').forEach((x) => x.classList.toggle('on', x === b)); host.querySelector('.tlbl').textContent = TAC[v + 2]; onSet(v); };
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
  if (L) board($('pm-board'), L, { onChange: persist, hint: 'Xếp đội hình cho trận này: chạm 2 cầu thủ để đổi chỗ. Vị trí màu vàng là đá trái sở trường.' });
  else $('pm-board').innerHTML = '<div class="muted">Không có đội hình từ game, máy sẽ tự xếp.</div>';
  bindTac($('pm-tac'), (v) => { tac = v; localStorage.setItem('cd_tac', v); });
  $('pm-back').onclick = () => { closeMx(); renderAll(); };
  $('pm-go').onclick = () => { persist(); openMatch(fi, tac); };
  $('pm-quick').onclick = () => { E.quickSim(C, fi); persist(); const r = C.progress.results[fi]; closeMx(); toast(r ? `Kết quả: ${teamName(f[7])} ${r.homeGoals} - ${r.awayGoals} ${teamName(f[8])}` : 'Đã sim xong trận.'); if (returnHome) { clearTimeout(saveTimer); kvSet('career', JSON.stringify(C)).finally(() => { location.href = './'; }); } else renderAll(); };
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
function matchRoles() {
  // CPU side: one role per starter from his main position (two players with the same position spread out)
  M._role = new Map();
  const used = new Map();
  for (const p of oppSide().lineup) {
    let code = pInfo(p.id)?.pos; if (!SPOT[code]) code = { GK: 'GK', DEF: 'CB', MID: 'CM', FWD: 'ST' }[p.group] || 'CM';
    let [x, y] = SPOT[code]; const n = used.get(code) || 0; used.set(code, n + 1);
    if (n) y = Math.min(92, Math.max(8, y + (n % 2 ? 14 : -14) * Math.ceil(n / 2)));
    M._role.set(p.id, { left: 100 - y, top: 6 + (x - 5) / 42 * 42, gk: code === 'GK' });
  }
}
function userXY(id) {
  const x = M._board.slots.find((s) => s.playerid === id); if (!x) return null;
  const q = slotXY(x); return { left: q.left, top: 50 + (q.top - 10) / 81 * 44, gk: x.posId === 0 };
}
function drawPlayers() {
  const pitch = $('vp'); if (!pitch || !M) return;
  if (!M._role) matchRoles();
  pitch.querySelectorAll('.md').forEach((n) => n.remove());
  PXY = new Map();
  let html = '';
  for (const [side, cls] of [[mySide(), 'u'], [oppSide(), 'o']]) {
    for (const p of side.lineup) {
      const r = cls === 'u' ? (userXY(p.id) || { left: 50, top: 75 }) : (M._role.get(p.id) || { left: 50, top: 25 });
      PXY.set(p.id, r);
      html += `<div class="md ${cls}${r.gk ? ' gk' : ''}" data-pid="${p.id}" style="left:${r.left}%;top:${r.top}%"><b>${p.ovr ?? ''}</b><span>${esc(shortName(p.name))}</span></div>`;
    }
  }
  pitch.insertAdjacentHTML('beforeend', html);
}
function openMatch(fixtureIndex, tac = 0) {
  // a new seed each time: playing the match again does not replay the same result
  M = E.startMatch(C, fixtureIndex, { userTactic: tac, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
  const f = S.fixtures.find((x) => x[0] === fixtureIndex);
  M._f = f; M._feed = []; M._panel = 'pitch';
  const mine = mySide();
  // the user's starters keep the slots of the line-up set before kick-off (same order as the slots)
  const L0 = lineupOk();
  const slots = L0 ? L0.slots.map((x, i) => ({ ...x, playerid: mine.lineup[i]?.id ?? null })) :
    mine.lineup.map((p) => { const s = SPOT[pInfo(p.id)?.pos] || SPOT.CM; return { playerid: p.id, posId: Math.max(0, POS_CODE.indexOf(pInfo(p.id)?.pos)), x: s[1] / 100, y: (s[0] - 5) / 45 }; });
  M._board = { formation: L0?.formation || '', slots, subs: mine.bench.map((p) => p.id), reserves: [] };
  $('mx').innerHTML = `
    <div class="msc"><div class="tn">${crest(teamName(f[7]), f[7], true)}<span>${esc(teamName(f[7]))}</span></div>
      <div class="mid"><div class="s" id="mx-s">0 - 0</div><div class="min" id="mx-m">0'</div></div>
      <div class="tn r"><span>${esc(teamName(f[8]))}</span>${crest(teamName(f[8]), f[8], true)}</div></div>
    <div class="pbar"><i id="mx-ph" class="${M.userSide === 'home' ? 'u' : 'o'}" style="width:50%">50%</i><i id="mx-pa" class="${M.userSide === 'away' ? 'u' : 'o'}" style="width:50%">50%</i></div>
    <div class="lastev"><span id="mx-last">Trận đấu bắt đầu</span><button class="iconb" id="mx-play">⏸</button><button class="iconb" id="mx-speed">${speed}x</button><button class="iconb" id="mx-end" aria-label="Tới cuối trận">⏭</button></div>
    <div class="mxbody">
      <div class="mpanel on" id="mp-pitch"><div class="vpitch" id="vp">${PITCH_LINES}<div class="ball" id="mx-ball"></div></div></div>
      <div class="mpanel" id="mp-subs"></div>
      <div class="mpanel" id="mp-feed"><div class="feed" id="mx-feed"></div></div>
      <div class="mpanel" id="mp-stats"></div>
    </div>
    <div class="tacbox" id="mx-tacbox">${tacHTML(tac)}</div>
    <div class="mtabs"><button data-p="subs"><i>⇄</i>Thay người <small id="mx-subn">0/5</small></button><button data-p="feed"><i>☰</i>Diễn biến</button><button data-p="stats"><i>▮▮</i>Thông số</button></div>`;
  $('mx').classList.add('on');
  drawPlayers();
  $('mx-play').onclick = () => { if (timer) pause(); else run(); };
  $('mx-speed').onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; localStorage.setItem('cd_speed2', speed); $('mx-speed').textContent = speed + 'x'; if (timer) { pause(); run(); } };
  bindTac($("mx-tacbox"), (v) => { E.setTactic(M, v); localStorage.setItem('cd_tac', v); });
  $('mx-end').onclick = () => { pause(); while (!M.finished && !M.done) step(); endMatch(); };
  document.querySelector('#mx .mtabs').onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) showPanel(M._panel === b.dataset.p ? 'pitch' : b.dataset.p); };
  run();
}
function showPanel(p) {
  const wasSubs = M._panel === 'subs';
  M._panel = p;
  document.querySelectorAll('#mx .mpanel').forEach((n) => n.classList.toggle('on', n.id === 'mp-' + p));
  document.querySelectorAll('#mx .mtabs button').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
  if (p === 'subs') { pause(); renderSubs(); }
  else if (wasSubs && !M.finished) { drawPlayers(); run(); }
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
    hint: 'Chạm cầu thủ trên sân rồi chạm người dự bị để thay. Chạm 2 người trên sân để đổi vị trí.',
    onPair: (a, b, idA, idB) => {
      if (a.kind === 'slot' && b.kind === 'slot') return idA != null && idB != null; // swap positions
      const slot = a.kind === 'slot' ? a : b.kind === 'slot' ? b : null; const sub = a.kind === 'sub' ? a : b.kind === 'sub' ? b : null;
      if (!slot || !sub) return false;
      const outId = B.slots[slot.i].playerid, inId = B.subs[sub.i];
      if (outId == null) { toast('Vị trí này trống (thẻ đỏ).'); return false; }
      if (mine.substitutions >= 5) { toast('Đã dùng hết 5 lượt thay người.'); return false; }
      if (!E.substitute(M, outId, inId)) { toast('Không thay được.'); return false; }
      B.slots[slot.i].playerid = inId; B.subs = mine.bench.map((p) => p.id);
      $('mx-subn').textContent = `${mine.substitutions}/5`;
      document.querySelector('#mp-subs .subhead b').textContent = `Thay người ${mine.substitutions}/5`;
      const ev = M.events[M.events.length - 1]; if (ev?.type === 'sub') M._feed.unshift({ min: ev.minute ?? M.minute, cls: '', text: evText(ev) });
      return 'redraw';
    } });
  $('sb-done').onclick = () => showPanel('pitch');
}
function statsHTML() {
  const ev = M.events; const h = M.home, a = M.away;
  const cnt = (type, side) => ev.filter((e) => e.type === type && e.teamId === side.teamId).length;
  const onT = (side) => cnt('goal', side) + ev.filter((e) => e.type === 'save' && e.teamId !== side.teamId && e.teamId != null).length;
  const ph = Math.round(M.possession?.home ?? 50);
  const rows = [['Sút', h.shots, a.shots], ['Sút trúng đích', onT(h), onT(a)], ['Bàn thắng kỳ vọng (xG)', (+h.xG).toFixed(2), (+a.xG).toFixed(2)],
    ['Kiểm soát bóng', ph + '%', (100 - ph) + '%', true], ['Phạt góc', cnt('corner', h), cnt('corner', a)], ['Thẻ vàng', cnt('yellow', h), cnt('yellow', a)],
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
  const myId = mySide().teamId;
  for (const e of evs) {
    const txt = evText(e);
    if (txt) { M._feed.unshift({ min: e.minute ?? M.minute, cls: e.type === 'goal' ? 'goal' : '', text: txt }); if ($('mx-last') && e.type !== 'corner') $('mx-last').textContent = `${e.minute ?? M.minute}' • ${txt}`; }
    if (e.teamId && $('mx-ball')) {
      const mineEv = e.teamId === myId; // the user attacks up
      const at = e.playerId != null ? PXY.get(e.playerId) : null;
      let x, y;
      if (e.type === 'goal') { x = 44 + Math.random() * 12; y = mineEv ? 3 : 97; }
      else if (at) { x = at.left; y = e.type === 'save' ? at.top : mineEv ? Math.max(12, at.top - 25) : Math.min(88, at.top + 25); }
      else { x = 25 + Math.random() * 50; y = mineEv ? 15 + Math.random() * 20 : 65 + Math.random() * 20; }
      $('mx-ball').style.left = x + '%'; $('mx-ball').style.top = y + '%';
      document.querySelectorAll('#vp .md.act').forEach((n) => n.classList.remove('act'));
      if (e.playerId != null) document.querySelector(`#vp .md[data-pid="${e.playerId}"]`)?.classList.add('act');
    }
    if (e.type === 'sub' && e.teamId === myId) { const s = M._board.slots.find((x) => x.playerid === e.outId); if (s) s.playerid = e.inId; }
    if (e.type === 'sub' && M._role?.has(e.outId)) M._role.set(e.inId, M._role.get(e.outId));
    if ((e.type === 'sub' || e.type === 'red') && M._panel !== 'subs') drawPlayers();
  }
  if (!evs.some((e) => e.teamId) && $('mx-ball') && M.minute % 2 === 0) {
    const ph = (M.userSide === 'away' ? 100 - (M.possession?.home ?? 50) : (M.possession?.home ?? 50));
    $('mx-ball').style.top = (50 + (Math.random() < ph / 100 ? -1 : 1) * (5 + Math.random() * 20)) + '%';
    $('mx-ball').style.left = (20 + Math.random() * 60) + '%';
  }
  $('mx-s').textContent = `${M.homeGoals ?? 0} - ${M.awayGoals ?? 0}`;
  $('mx-m').textContent = `${M.minute ?? 0}'`;
  const ph = Math.round(M.possession?.home ?? 50);
  $('mx-ph').style.width = ph + '%'; $('mx-ph').textContent = ph + '%'; $('mx-pa').style.width = (100 - ph) + '%'; $('mx-pa').textContent = (100 - ph) + '%';
  if (M._panel === 'feed') $('mx-feed').innerHTML = feedHTML();
  if (M._panel === 'stats') $('mp-stats').innerHTML = statsHTML();
}
const feedHTML = () => M._feed.slice(0, 80).map((x) => `<div class="ev ${x.cls}"><b>${x.min}'</b><span>${esc(x.text)}</span></div>`).join('') || '<div class="muted sm">Chưa có diễn biến.</div>';
function run() { if (M._panel === 'subs') return; $('mx-play').textContent = '⏸'; clearInterval(timer); timer = setInterval(() => { step(); if (M.finished || M.done) { pause(); endMatch(); } }, 1000 / speed); }
function pause() { clearInterval(timer); timer = null; if ($('mx-play')) $('mx-play').textContent = '▶'; }
function endMatch() {
  if (M._closed) return; M._closed = true;
  E.finishMatch(C, M); persist();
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
let hubSort = 'ovr';
function renderSquad() {
  const L = lineupOk();
  const seg = `<div class="seg" id="sq-seg"><button data-v="sheet" class="${squadView === 'sheet' ? 'on' : ''}">Đội hình</button><button data-v="hub" class="${squadView === 'hub' ? 'on' : ''}">Squad hub</button></div>`;
  if (squadView === 'sheet' && L) {
    $('p-squad').innerHTML = seg + `<div class="row sb"><span class="muted sm">Sơ đồ <b style="color:var(--tx)">${esc(L.formation || '')}</b></span><span class="muted sm">Dùng cho các trận đá trên điện thoại</span></div><div id="sq-board"></div>`;
    board($('sq-board'), L, { onChange: persist });
  } else {
    const list = squad(S.userTeamId).map((p) => ({ ...p, st: statsOf(p.id) }));
    const key = { ovr: (p) => p.ovr, apps: (p) => p.st.apps, g: (p) => p.st.g, a: (p) => p.st.a, avg: (p) => p.st.avg ?? 0, fit: (p) => p.fit ?? 0 }[hubSort] || ((p) => p.ovr);
    list.sort((a, b) => key(b) - key(a) || b.ovr - a.ovr);
    const th = (k, t) => `<th class="num${hubSort === k ? ' on' : ''}" data-s="${k}">${t}</th>`;
    $('p-squad').innerHTML = seg + `<div class="card" style="padding:4px 4px 8px"><div class="row sb" style="padding:6px 6px 2px"><b>${esc(S.userTeamName)}</b><span class="muted sm">${list.length} cầu thủ • chạm cột để sắp xếp</span></div>
      <table class="hub"><thead><tr><th>Cầu thủ</th>${th('ovr', 'OVR')}${th('apps', 'Tr')}${th('g', 'BT')}${th('a', 'KT')}${th('avg', 'ĐTB')}</tr></thead><tbody>
      ${list.map((p) => `<tr data-pid="${p.id}"><td><div class="hp">${ringFace(p)}<div class="grow"><b>${esc(p.name)}${p.inj ? ' <span style="color:var(--bad)">✚</span>' : ''}</b><small>${esc(p.pos)} • ${p.age > 0 ? p.age + ' t' : ''} ${mood(p)}</small></div></div></td><td class="num"><span class="ovr">${p.ovr}</span></td><td class="num">${p.st.apps}</td><td class="num">${p.st.g}</td><td class="num">${p.st.a}</td><td class="num"><b class="${(p.st.avg ?? 0) >= 7.5 ? 'hi' : ''}">${p.st.avg != null ? p.st.avg.toFixed(1) : '–'}</b></td></tr>`).join('')}
      </tbody></table></div><div class="muted sm">Chỉ số mùa giải lấy từ save trên PC, cộng thêm các trận đá trên điện thoại. Chạm cầu thủ để xem chi tiết.</div>`;
    document.querySelector('#p-squad thead').onclick = (e) => { const t = e.target.closest('[data-s]'); if (t) { hubSort = t.dataset.s; renderSquad(); } };
  }
  $('sq-seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { squadView = b.dataset.v; localStorage.setItem('cd_sqview', squadView); renderSquad(); } };
  $('p-squad').onclick = (e) => { const tr = e.target.closest('tr[data-pid]'); if (tr) playerSheet(Number(tr.dataset.pid)); };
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
  const st = statsOf(id); const gk = p.pg === 'GK';
  const cell = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  const bar = (v, l) => v == null ? '' : `<div class="cbar"><span>${l}</span><div><i style="width:${v}%;background:${fitColor(v)}"></i></div><b>${v}</b></div>`;
  openSheet(`<div class="phead">${ringFace(p)}<div class="grow"><b>${esc(p.name)}</b><small>${esc(teamName(p.teamId))}</small><small>${esc(p.pos)} • ${p.age > 0 ? p.age + ' tuổi • ' : ''}Giá trị ${money(value)}</small></div><div class="povr"><b>${p.ovr}</b><span>POT ${p.pot}</span></div></div>
    ${mine ? `<div class="h2">Mùa giải này</div><div class="stats">${cell(st.apps, 'Trận')}${cell(st.min, 'Phút')}${cell(st.avg != null ? st.avg.toFixed(1) : '–', 'Điểm TB')}${cell(st.motm, 'Hay nhất')}
      ${gk ? cell(st.cs, 'Sạch lưới') + cell(st.saves, 'Cứu thua') : cell(st.g, 'Bàn thắng') + cell(st.a, 'Kiến tạo')}${cell(st.y, 'Thẻ vàng')}${cell(st.r, 'Thẻ đỏ')}</div>
      <div class="h2">Tình trạng</div>${bar(p.fit, 'Thể lực')}${bar(p.mor, 'Tinh thần')}${bar(p.form, 'Phong độ')}${p.inj ? '<div style="color:var(--bad)">✚ Đang chấn thương</div>' : ''}
      <button class="btn ghost" id="ps-sell">Nhận đề nghị mua</button>` : `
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
const paras = (t) => esc(fillNames(t)).split(/\n{2,}/).map((x) => `<p>${x.replace(/\n/g, '<br>')}</p>`).join('');
// sender = the sign-off line of the e-mail ("Senior Physiotherapist"), else the club board
function mailFrom(x) {
  const lines = String(x.body || '').trim().split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines[lines.length - 1] || '';
  return last.length <= 40 && !/[.!?:]$/.test(last) && lines.length > 1 ? last : 'Ban lãnh đạo CLB';
}
function mailPreview(x) {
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
  $('rd-back').onclick = () => r.classList.remove('on');
}
function socialAuthor(x) {
  const t = x.teamIds?.[0];
  if (/Marquee|Preview|InterestingResult|RESULTS|FirstTo|Stat/i.test(x.key || '') || !t) return { name: 'FC Sports News', handle: '@FCSportsNews', av: '<div class="av">FS</div>' };
  return { name: `${teamName(t)} Fans`, handle: '@' + teamName(t).replace(/[^A-Za-z0-9]/g, '') + 'Fans', av: crest(teamName(t), t, true) };
}
function renderInbox() {
  const m = S.messages || {};
  for (const k of ['emails', 'chats', 'social']) if (Array.isArray(m[k])) m[k].sort(newestFirst);
  let list = '';
  if (inboxTab === 'email') list = `<div class="card list mlist">${(m.emails || []).map((x, i) => `<div class="li" data-k="e${i}"><div class="av">${initials(mailFrom(x))}</div><div class="grow"><div class="row sb"><span class="from">${esc(mailFrom(x))}</span><span class="muted sm">${fmtDate(x.date)}</span></div><b>${esc(fillNames(x.subject))}</b><span class="pv">${esc(mailPreview(x))}</span></div></div>`).join('') || '<div class="muted sm">Trống.</div>'}</div>`;
  if (inboxTab === 'chat') list = `<div class="card list mlist">${(m.chats || []).map((x, i) => { const p = pInfo(x.playerId); return `<div class="li" data-k="c${i}">${p ? face(p) : '<div class="av">?</div>'}<div class="grow"><div class="row sb"><span class="from">${esc(nameOf(x.playerId))}</span><span class="muted sm">${fmtDate(x.date)}</span></div><span class="pv">${esc(fillNames(x.message))}</span></div></div>`; }).join('') || '<div class="muted sm">Trống.</div>'}</div>`;
  if (inboxTab === 'social') list = (m.social || []).map((x) => { const a = socialAuthor(x); const cm = (x.comments || []).filter((c) => c.text && /CUSTOMCOMMENT/i.test(c.key || '')); return `<div class="card post"><div class="row">${a.av}<div class="grow"><b>${esc(a.name)} <span class="vf">✔</span></b><span class="muted sm">${esc(a.handle)} • ${x.date ? fmtDate(x.date) : 'Sắp diễn ra'}</span></div></div><div class="ptxt">${esc(fillNames(x.text))}</div>${cm.length ? `<div class="pcm">${cm.map((c, k) => `<div><b>@Fan${(x.id * 7 + k * 13) % 900 + 100}</b> ${esc(fillNames(c.text))}</div>`).join('')}</div>` : ''}<div class="muted sm">♥ ${((x.id * 37) % 180 + 12) / 10}K • 💬 ${cm.length}</div></div>`; }).join('') || '<div class="card muted sm">Trống.</div>';
  $('p-inbox').innerHTML = `<div class="seg" id="ib-seg"><button data-t="email" class="${inboxTab === 'email' ? 'on' : ''}">Email CLB <small>${(m.emails || []).length}</small></button><button data-t="chat" class="${inboxTab === 'chat' ? 'on' : ''}">Tin nhắn <small>${(m.chats || []).length}</small></button><button data-t="social" class="${inboxTab === 'social' ? 'on' : ''}">Báo chí & MXH</button></div>
    <div id="ib-list">${list}</div><div class="muted sm">Nội dung lấy từ save gần nhất trên PC (tiếng Anh như trong game).</div>`;
  $('ib-seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { inboxTab = b.dataset.t; renderInbox(); } };
  $('ib-list').onclick = (e) => {
    const li = e.target.closest('[data-k]'); if (!li) return; const k = li.dataset.k; const i = Number(k.slice(1));
    if (k[0] === 'e') { const x = m.emails[i]; openReader('Email CLB', `<div class="mhead"><div class="av">${initials(mailFrom(x))}</div><div class="grow"><b>${esc(mailFrom(x))}</b><span class="muted sm">${fmtDate(x.date)}</span></div></div><h3>${esc(fillNames(x.subject))}</h3><div class="mtext">${paras(x.body)}</div>`); }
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
