let snapshot = null;
let config = null;
let squadSort = { key: 'ovr', dir: 'desc' };
let scoutSort = { key: 'pot', dir: 'desc' };
let clubsSort = { key: 'avgOvr', dir: 'desc' };
let loansSort = { key: 'loanDelta', dir: 'desc' };
let loanMode = 'out';
let loansLimit = 300;

function updateSortIndicators(tableSelector, sortState) {
  document.querySelectorAll(`${tableSelector} th[data-sort]`).forEach((th) => {
    th.classList.remove('sorted-asc', 'sorted-desc');
    if (th.dataset.sort === sortState.key) {
      th.classList.add(sortState.dir === 'asc' ? 'sorted-asc' : 'sorted-desc');
    }
  });
}

function compareByKey(a, b, key, dir) {
  const va = a[key] ?? (typeof a[key] === 'string' ? '' : -999999);
  const vb = b[key] ?? (typeof b[key] === 'string' ? '' : -999999);
  const cmp = typeof va === 'string' || typeof vb === 'string'
    ? String(va).localeCompare(String(vb))
    : va - vb;
  return dir === 'asc' ? cmp : -cmp;
}

const el = (id) => document.getElementById(id);

// Gender filter: 'ALL' | 'M' | 'F' (players/teams/leagues carry gender 'M' or 'F')
const genderOk = (x) => {
  const g = config?.genderFilter || 'ALL';
  return g === 'ALL' || (x.gender || 'M') === g;
};

function applyGenderUi() {
  const g = config?.genderFilter || 'ALL';
  document.querySelectorAll('.gender-btn').forEach((b) => b.classList.toggle('active', b.dataset.gender === g));
}

function renderLeagueFilter() {
  const leagueSelect = el('league-filter');
  const prev = leagueSelect.value;
  const leagues = (snapshot?.leagues || []).filter(genderOk);
  leagueSelect.innerHTML = '<option value="ALL">Tất cả giải đấu</option>' +
    leagues.map((l) => `<option value="${l.leagueid}">${escapeHtml(l.name)}</option>`).join('');
  if (prev && leagues.some((l) => String(l.leagueid) === prev)) leagueSelect.value = prev;
}

function potClass(p) {
  if (p.pot >= 91) return 'pot-special';
  if (p.pot >= 86) return 'pot-exciting';
  if (p.pot >= 80) return 'pot-great';
  return 'pot-normal';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
}

function applyConfigToUi() {
  if (!config) return;
  document.documentElement.style.setProperty('--bg-alpha', String(config.opacity ?? 0.94));
  el('kbd-overlay').textContent = config.overlayKey || 'F9';
  el('kbd-clickthrough').textContent = config.clickThroughKey || 'Alt+G';
  el('pad-hint').textContent = `Tay cầm: ${config.overlayPad || 'View + Menu'}`;
  el('cfg-dir').textContent = config.settingsDir || '';
  el('cfg-hotkey').value = config.overlayKey || 'F9';
  el('cfg-pad').value = config.overlayPad || 'View + Menu';
  el('cfg-watch').checked = Boolean(config.watchSaves);
  el('cfg-tray').checked = Boolean(config.minimizeToTray);
  el('cfg-opacity').value = config.opacity ?? 0.94;
  el('opacity-val').textContent = `${Math.round((config.opacity ?? 0.94) * 100)}%`;
  applyGenderUi();
  if (el('gh-repo')) {
    el('gh-repo').value = config.githubRepo || '';
    el('gh-branch').value = config.githubBranch || 'main';
    el('gh-token').value = config.githubToken || '';
    el('gh-autosync').checked = Boolean(config.autoSyncGithub);
    updateGithubPagesPreview();
    if (config.lastGithubSync) {
      el('gh-status').textContent = `Đồng bộ gần nhất: ${new Date(config.lastGithubSync).toLocaleString('vi-VN')}`;
    }
  }
}

async function updateGithubPagesPreview() {
  if (!el('gh-pages-url')) return;
  const url = await window.overlayApi.githubPagesUrl(el('gh-repo').value);
  el('gh-pages-url').value = url || '';
}

function renderClubDropdown() {
  if (!snapshot || !snapshot.teams) return;
  const q = el('club-search').value.trim().toLowerCase();
  const select = el('club-select');
  const teams = snapshot.teams.filter(genderOk);
  const filtered = q
    ? teams.filter((t) => t.name.toLowerCase().includes(q) || t.leagueName.toLowerCase().includes(q))
    : teams;

  select.innerHTML = filtered
    .map((t) => `<option value="${t.teamid}">${escapeHtml(t.name)} (${escapeHtml(t.leagueName)}) • OVR ${t.avgOvr}</option>`)
    .join('');

  if (config?.selectedTeamId && filtered.some((t) => t.teamid === config.selectedTeamId)) {
    select.value = String(config.selectedTeamId);
  } else if (filtered.length > 0) {
    select.value = String(filtered[0].teamid);
  }
}

function renderSquadTable() {
  if (!snapshot || !snapshot.players) return;
  const teamId = Number(el('club-select').value || 0);
  const team = snapshot.teams.find((t) => t.teamid === teamId);
  const statsDiv = el('club-stats');

  if (team) {
    statsDiv.innerHTML = `
      <div class="stat-pill"><span class="label">Cầu thủ</span><span class="val">${team.playerCount}</span></div>
      <div class="stat-pill"><span class="label">OVR TB</span><span class="val">${team.avgOvr}</span></div>
      <div class="stat-pill"><span class="label">POT TB</span><span class="val">${team.avgPot}</span></div>
    `;
  } else {
    statsDiv.innerHTML = '';
  }

  const list = snapshot.players.filter((p) => p.teamid === teamId);
  list.sort((a, b) => compareByKey(a, b, squadSort.key, squadSort.dir));
  updateSortIndicators('#tab-squad', squadSort);

  el('squad-tbody').innerHTML = list
    .map((p) => `
      <tr>
        <td>${p.jerseyNumber ?? '-'}</td>
        <td><strong>${escapeHtml(p.name)}</strong>${p.isLoaned ? ' <span class="muted">(Mượn)</span>' : ''}</td>
        <td><span class="pos-tag pos-${p.posGroup}">${escapeHtml(p.pos)}</span></td>
        <td>${p.age ?? '-'}</td>
        <td><span class="ovr-badge">${p.ovr}</span></td>
        <td><span class="pot-badge ${potClass(p)}">${p.pot}</span></td>
        <td class="${p.growth > 0 ? 'growth-pos' : 'muted'}">${p.growth > 0 ? '+' + p.growth : p.growth}</td>
        <td>${p.skillMoves}★ / ${p.weakFoot}★</td>
        <td>${p.goals} / ${p.apps}</td>
      </tr>
    `)
    .join('');
}

function renderScoutTable() {
  if (!snapshot || !snapshot.players) return;
  const q = el('scout-q').value.trim().toLowerCase();
  const posGroup = el('scout-pos').value;
  const maxAge = Number(el('scout-max-age').value || 99);
  const minPot = Number(el('scout-min-pot').value || 0);
  const minOvr = Number(el('scout-min-ovr').value || 0);
  const activePreset = document.querySelector('#tab-scout .preset-btn.active')?.dataset.preset;

  const matches = [];
  for (const p of snapshot.players) {
    if (!genderOk(p)) continue;
    if (activePreset === 'free-agents' && !p.isFreeAgent) continue;
    if (posGroup !== 'ALL' && p.posGroup !== posGroup) continue;
    if (p.age !== null && p.age > maxAge) continue;
    if (p.pot < minPot || p.ovr < minOvr) continue;
    if (q && !p.name.toLowerCase().includes(q) && !p.teamName.toLowerCase().includes(q)) continue;
    matches.push(p);
  }

  matches.sort((a, b) => compareByKey(a, b, scoutSort.key, scoutSort.dir) || (b.pot - a.pot) || (b.ovr - a.ovr));
  updateSortIndicators('#tab-scout', scoutSort);
  const top = matches.slice(0, 200);

  el('scout-tbody').innerHTML = top
    .map((p) => `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td class="muted">${escapeHtml(p.teamName)}</td>
        <td><span class="pos-tag pos-${p.posGroup}">${escapeHtml(p.pos)}</span></td>
        <td>${p.age ?? '-'}</td>
        <td><span class="ovr-badge">${p.ovr}</span></td>
        <td><span class="pot-badge ${potClass(p)}">${p.pot}</span></td>
        <td class="${p.growth > 0 ? 'growth-pos' : 'muted'}">${p.growth > 0 ? '+' + p.growth : p.growth}</td>
        <td>${p.skillMoves}★ / ${p.weakFoot}★</td>
      </tr>
    `)
    .join('');
}

function renderClubsTable() {
  if (!snapshot || !snapshot.teams) return;
  const q = el('clubs-q').value.trim().toLowerCase();
  const leagueId = el('league-filter').value;

  const filtered = snapshot.teams.filter((t) => {
    if (!genderOk(t)) return false;
    if (leagueId !== 'ALL' && String(t.leagueid) !== leagueId) return false;
    if (q && !t.name.toLowerCase().includes(q) && !t.leagueName.toLowerCase().includes(q)) return false;
    return true;
  });

  filtered.sort((a, b) => compareByKey(a, b, clubsSort.key, clubsSort.dir));
  updateSortIndicators('#tab-clubs', clubsSort);

  el('clubs-tbody').innerHTML = filtered.slice(0, 250)
    .map((t) => `
      <tr>
        <td><strong>${escapeHtml(t.name)}</strong></td>
        <td class="muted">${escapeHtml(t.leagueName)}</td>
        <td>${t.playerCount}</td>
        <td><span class="ovr-badge">${t.avgOvr}</span></td>
        <td><span class="pot-badge pot-exciting">${t.avgPot}</span></td>
        <td><button class="btn small" data-open-team="${t.teamid}">Xem đội hình</button></td>
      </tr>
    `)
    .join('');

  el('clubs-tbody').querySelectorAll('[data-open-team]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tid = Number(btn.dataset.openTeam);
      el('club-search').value = '';
      config.selectedTeamId = tid;
      renderClubDropdown();
      el('club-select').value = String(tid);
      window.overlayApi.saveConfig({ selectedTeamId: tid });
      renderSquadTable();
      switchTab('squad');
    });
  });
}

let lastSnapshotPath = null;

// dd/mm/yyyy -> sortable yyyymmdd number
function dateSortKey(str) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(str || '');
  return m ? Number(m[3] + m[2] + m[1]) : 0;
}

// Per-competition season stats for the hover tooltip
function statsTooltip(p) {
  const lines = (p.statsBreakdown || [])
    .map((r) => `${r.team} • ${r.comp || 'Giải ?'}: ${r.app} trận, ${r.goals} bàn, ${r.assists} KT${r.avg != null ? `, điểm ${r.avg.toFixed(2)}` : ''}`);
  if (p.parentStats) lines.push(`Trước khi đi mượn (CLB chủ quản): ${p.parentStats.app} trận, ${p.parentStats.goals} bàn`);
  return lines.length ? lines.join('\n') : 'Chưa có số liệu mùa này';
}

function renderLoansTable() {
  if (!snapshot || !snapshot.players) return;
  const myTeamId = snapshot.userTeamId || config?.selectedTeamId || null;
  const myTeam = (snapshot.teams || []).find((t) => t.teamid === myTeamId);
  const q = el('loans-q').value.trim().toLowerCase();
  const history = snapshot.loanHistory || {};

  el('loans-team').textContent = loanMode === 'all'
    ? ''
    : `Đội của bạn: ${myTeam ? myTeam.name : (myTeamId ? `#${myTeamId}` : 'chưa chọn')}${snapshot.userTeamId ? '' : ' (CLB đang chọn ở tab Đội hình)'}`;

  const rows = [];
  let unknownParent = 0;
  const needTeam = loanMode !== 'all' && !myTeamId;
  for (const p of needTeam ? [] : snapshot.players) {
    if (!p.isLoaned || !genderOk(p)) continue;
    if (loanMode === 'out' && p.loanFromId !== myTeamId) {
      if (p.loanFromId == null) unknownParent++;
      continue;
    }
    if (loanMode === 'in' && p.teamid !== myTeamId) continue;
    if (q && !p.name.toLowerCase().includes(q) && !String(p.teamName).toLowerCase().includes(q) &&
        !String(p.loanFrom || '').toLowerCase().includes(q)) continue;
    const hist = history[p.playerid] || [];
    const first = hist[0];
    rows.push({
      ...p,
      loanDelta: first ? p.ovr - first.ovr : 0,
      trackedSince: first ? first.date : null,
      trackedOvr: first ? first.ovr : null,
      loanEndSort: dateSortKey(p.loanEnd)
    });
  }

  rows.sort((a, b) => compareByKey(a, b, loansSort.key, loansSort.dir) || (b.pot - a.pot));
  updateSortIndicators('#tab-loans', loansSort);

  el('loans-tbody').innerHTML = rows.slice(0, loansLimit).map((p) => {
    const delta = p.trackedSince
      ? `<span class="${p.loanDelta > 0 ? 'growth-pos' : p.loanDelta < 0 ? 'growth-neg' : 'muted'}" title="Theo dõi từ ${escapeHtml(p.trackedSince)} (OVR ${p.trackedOvr})">${p.loanDelta > 0 ? '+' : ''}${p.loanDelta}</span> <span class="muted">từ ${escapeHtml(p.trackedSince)}</span>`
      : '<span class="muted">-</span>';
    return `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong>${p.loanToBuy ? '<span class="loan-tag" title="Có điều khoản mua đứt">Mua đứt</span>' : ''}${p.isLoaned && p.loanFromId == null ? '<span class="loan-tag unknown" title="Khoản mượn mới, game chưa ghi CLB chủ quản / hạn mượn vào dữ liệu">chưa rõ</span>' : ''}</td>
        <td><span class="pos-tag pos-${p.posGroup}">${escapeHtml(p.pos)}</span></td>
        <td>${p.age ?? '-'}</td>
        <td><span class="ovr-badge">${p.ovr}</span></td>
        <td><span class="pot-badge ${potClass(p)}">${p.pot}</span></td>
        <td>${delta}</td>
        <td class="muted">${escapeHtml(p.loanFrom || '?')}</td>
        <td>${escapeHtml(p.teamName)}</td>
        <td>${escapeHtml(p.loanEnd || '-')}</td>
        <td title="${escapeHtml(statsTooltip(p))}">${p.apps}</td>
        <td title="${escapeHtml(statsTooltip(p))}">${p.goals}</td>
        <td title="${escapeHtml(statsTooltip(p))}">${p.assists ?? '-'}</td>
        <td>${p.avgRating != null ? p.avgRating.toFixed(2) : '-'}</td>
      </tr>`;
  }).join('');

  const empty = el('loans-empty');
  const notes = [];
  const isLive = /overlay_live\.tsv$/i.test(snapshot.filePath || '');
  if (needTeam) {
    notes.push('Chưa xác định được đội của bạn: chọn CLB ở tab Đội hình, hoặc xem ở "Tất cả cầu thủ đang mượn".');
  } else if (isLive && (snapshot.liveFormat || 1) < 2) {
    notes.push('File Career Live đang do script Live Editor CŨ ghi nên chưa có dữ liệu cho mượn. Khởi động lại game (kèm Live Editor), hoặc trong Live Editor mở Lua Engine và chạy lại file fc_overlay_sync.lua, rồi cho game qua 1 ngày.');
  } else if (rows.length === 0) {
    notes.push(loanMode === 'out'
      ? 'Đội của bạn hiện không cho mượn cầu thủ nào.'
      : loanMode === 'in'
        ? 'Đội của bạn hiện không mượn cầu thủ nào.'
        : 'Không có cầu thủ nào đang được cho mượn trong dữ liệu hiện tại.');
  }
  if (loanMode === 'out' && unknownParent > 0) {
    notes.push(`${unknownParent} khoản mượn chưa đọc được CLB chủ quản — xem ở "Tất cả cầu thủ đang mượn".`);
  }
  if (rows.length > loansLimit) {
    notes.push(`Đang hiện ${loansLimit} / ${rows.length} cầu thủ.`);
  }
  empty.textContent = notes.join(' ');
  empty.classList.toggle('hidden', notes.length === 0);
  const more = el('loans-more');
  more.classList.toggle('hidden', rows.length <= loansLimit);
}


function renderSnapshot(data) {
  snapshot = data;
  const banner = el('status-banner');
  if (data.status === 'ok') {
    banner.classList.add('hidden');
    el('file-badge').textContent = `${data.fileName} • ${data.counts.players.toLocaleString()} cầu thủ`;
  } else {
    banner.textContent = data.message || 'Chưa tải được dữ liệu.';
    banner.classList.remove('hidden');
    el('file-badge').textContent = data.fileName || 'Chưa có file';
  }

  renderLeagueFilter();

  // Default to the user's career team only when the data source changed or the
  // current pick no longer exists (don't override a club the user chose).
  const sourceChanged = data.filePath !== lastSnapshotPath;
  lastSnapshotPath = data.filePath;
  const pickValid = config.selectedTeamId && (data.teams || []).some((t) => t.teamid === config.selectedTeamId);
  if (data.userTeamId && (sourceChanged || !pickValid) && (data.teams || []).some((t) => t.teamid === data.userTeamId)) {
    config.selectedTeamId = data.userTeamId;
  }

  renderClubDropdown();
  renderSquadTable();
  renderScoutTable();
  renderClubsTable();
  renderLoansTable();
}

let suggestedPath = null;

async function refreshFileList() {
  const res = await window.overlayApi.listFiles();
  const files = Array.isArray(res) ? res : (res?.files || []);
  const latestReadable = res?.latestReadable || null;
  const latestCareer = res?.latestCareer || null;

  const sel = el('file-list-select');
  sel.innerHTML = files
    .map((f) => {
      const dt = f.mtimeMs ? new Date(f.mtimeMs).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
      return `<option value="${escapeHtml(f.path)}">${escapeHtml(f.name)} [${f.kind}${dt ? ' • ' + dt : ''}]</option>`;
    })
    .join('');

  const activePath = snapshot?.filePath || config?.selectedFile;
  if (activePath && files.some((f) => f.path === activePath)) {
    sel.value = activePath;
  }

  const box = el('suggest-box');
  if (latestReadable) {
    suggestedPath = latestReadable.path;
    box.classList.remove('hidden');
    if (latestReadable.kind === 'live_sync') {
      el('suggest-title').textContent = 'Đề xuất: Career Live Auto-Sync (đang đồng bộ)';
      el('suggest-desc').textContent = 'Đọc trực tiếp Career Mode từ Live Editor theo thời gian thực.';
    } else {
      const careerNote = latestCareer ? ` (Save Career mới nhất: ${latestCareer.name} — cần mở game + Live Editor để tự đồng bộ)` : '';
      el('suggest-title').textContent = `Đề xuất khả dụng mới nhất: ${latestReadable.name}`;
      el('suggest-desc').textContent = `Cập nhật gần nhất trong settings${careerNote}`;
    }
  } else {
    suggestedPath = null;
    box.classList.add('hidden');
  }
}

async function init() {
  config = await window.overlayApi.getConfig();
  applyConfigToUi();
  await refreshFileList();
  const initial = await window.overlayApi.getSnapshot();
  renderSnapshot(initial);

  window.overlayApi.onSnapshot(async (data) => {
    const btnRefresh = el('btn-refresh');
    btnRefresh.disabled = false;
    btnRefresh.textContent = '↻ Làm mới';
    config = await window.overlayApi.getConfig();
    renderSnapshot(data);
    refreshFileList();
  });

  window.overlayApi.onClickThroughChanged((enabled) => {
    el('overlay-shell').classList.toggle('click-through', enabled);
    el('btn-clickthrough').classList.toggle('active', enabled);
  });

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  el('btn-hide').addEventListener('click', () => window.overlayApi.hideOverlay());
  el('btn-quit').addEventListener('click', () => window.overlayApi.quitApp());
  el('btn-refresh').addEventListener('click', async () => {
    const btn = el('btn-refresh');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '⏳ Đang tải...';
    try {
      await window.overlayApi.loadFile(snapshot?.filePath || config?.selectedFile || '');
    } finally {
      btn.disabled = false;
      btn.textContent = '↻ Làm mới';
    }
  });
  el('btn-clickthrough').addEventListener('click', () => {
    const next = !el('btn-clickthrough').classList.contains('active');
    window.overlayApi.setClickThrough(next);
  });

  el('club-search').addEventListener('input', () => {
    renderClubDropdown();
    renderSquadTable();
  });

  document.querySelectorAll('.gender-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      config.genderFilter = btn.dataset.gender;
      applyGenderUi();
      window.overlayApi.saveConfig({ genderFilter: config.genderFilter });
      renderLeagueFilter();
      renderClubDropdown();
      renderSquadTable();
      renderScoutTable();
      renderClubsTable();
      renderLoansTable();
    });
  });

  document.querySelectorAll('.loan-mode').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.loan-mode').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loanMode = btn.dataset.loanMode;
      loansLimit = 300;
      renderLoansTable();
    });
  });
  el('loans-q').addEventListener('input', () => { loansLimit = 300; renderLoansTable(); });
  el('loans-more').addEventListener('click', () => { loansLimit += 300; renderLoansTable(); });

  el('club-select').addEventListener('change', () => {
    const tid = Number(el('club-select').value);
    config.selectedTeamId = tid;
    window.overlayApi.saveConfig({ selectedTeamId: tid });
    renderSquadTable();
    renderLoansTable();
  });

  const bindSortHeaders = (selector, sortState, renderFn) => {
    document.querySelectorAll(`${selector} th[data-sort]`).forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (sortState.key === key) {
          sortState.dir = sortState.dir === 'asc' ? 'desc' : 'asc';
        } else {
          sortState.key = key;
          sortState.dir = (key === 'name' || key === 'teamName' || key === 'leagueName' || key === 'pos') ? 'asc' : 'desc';
        }
        renderFn();
      });
    });
  };

  bindSortHeaders('#tab-squad', squadSort, renderSquadTable);
  bindSortHeaders('#tab-scout', scoutSort, renderScoutTable);
  bindSortHeaders('#tab-clubs', clubsSort, renderClubsTable);
  bindSortHeaders('#tab-loans', loansSort, renderLoansTable);

  document.querySelectorAll('#tab-scout .preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#tab-scout .preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const p = btn.dataset.preset;
      if (p === 'wonderkids') {
        el('scout-max-age').value = 21;
        el('scout-min-pot').value = 85;
        el('scout-min-ovr').value = 60;
      } else if (p === 'top-pot') {
        el('scout-max-age').value = 35;
        el('scout-min-pot').value = 88;
        el('scout-min-ovr').value = 65;
      } else if (p === 'free-agents' || p === 'all') {
        el('scout-max-age').value = 45;
        el('scout-min-pot').value = 50;
        el('scout-min-ovr').value = 50;
      }
      renderScoutTable();
    });
  });

  ['scout-q', 'scout-pos', 'scout-max-age', 'scout-min-pot', 'scout-min-ovr'].forEach((id) => {
    el(id).addEventListener('input', renderScoutTable);
  });

  ['clubs-q', 'league-filter'].forEach((id) => {
    el(id).addEventListener('input', renderClubsTable);
  });

  el('btn-pick-folder').addEventListener('click', async () => {
    const dir = await window.overlayApi.pickFolder();
    if (dir) {
      config = await window.overlayApi.getConfig();
      applyConfigToUi();
      await refreshFileList();
    }
  });

  el('btn-pick-file').addEventListener('click', () => window.overlayApi.pickFile());
  el('btn-use-suggested').addEventListener('click', async () => {
    if (suggestedPath) {
      await window.overlayApi.loadFile(suggestedPath);
      config = await window.overlayApi.getConfig();
      await refreshFileList();
    }
  });

  el('file-list-select').addEventListener('change', async () => {
    const path = el('file-list-select').value;
    if (path) await window.overlayApi.loadFile(path);
  });

  const saveSettings = async () => {
    config = await window.overlayApi.saveConfig({
      overlayKey: el('cfg-hotkey').value,
      overlayPad: el('cfg-pad').value,
      watchSaves: el('cfg-watch').checked,
      minimizeToTray: el('cfg-tray').checked,
      opacity: Number(el('cfg-opacity').value)
    });
    applyConfigToUi();
  };

  ['cfg-hotkey', 'cfg-pad', 'cfg-watch', 'cfg-tray'].forEach((id) => {
    el(id).addEventListener('change', saveSettings);
  });

  el('cfg-opacity').addEventListener('input', () => {
    el('opacity-val').textContent = `${Math.round(Number(el('cfg-opacity').value) * 100)}%`;
    document.documentElement.style.setProperty('--bg-alpha', el('cfg-opacity').value);
  });
  el('cfg-opacity').addEventListener('change', saveSettings);

  const saveGithubSettings = async () => {
    config = await window.overlayApi.saveConfig({
      githubRepo: el('gh-repo').value.trim(),
      githubBranch: el('gh-branch').value.trim() || 'main',
      githubToken: el('gh-token').value.trim(),
      autoSyncGithub: el('gh-autosync').checked
    });
    updateGithubPagesPreview();
  };

  ['gh-repo', 'gh-branch', 'gh-token', 'gh-autosync'].forEach((id) => {
    if (el(id)) el(id).addEventListener('change', saveGithubSettings);
  });
  if (el('gh-repo')) el('gh-repo').addEventListener('input', updateGithubPagesPreview);

  if (el('btn-copy-url')) {
    el('btn-copy-url').addEventListener('click', async () => {
      const url = el('gh-pages-url').value;
      if (!url) return;
      await window.overlayApi.copyText(url);
      el('btn-copy-url').textContent = 'Đã copy!';
      setTimeout(() => { el('btn-copy-url').textContent = 'Copy Link'; }, 1500);
    });
  }

  if (el('btn-open-url')) {
    el('btn-open-url').addEventListener('click', () => {
      const url = el('gh-pages-url').value;
      if (url) window.overlayApi.openExternal(url);
    });
  }

  if (el('btn-gh-deploy')) {
    el('btn-gh-deploy').addEventListener('click', async () => {
      await saveGithubSettings();
      const btn = el('btn-gh-deploy');
      btn.disabled = true;
      el('gh-status').textContent = '⏳ Đang đẩy Web Mobile PWA + dữ liệu lên GitHub...';
      try {
        const res = await window.overlayApi.githubDeployMobile();
        if (res.ok) {
          el('gh-status').textContent = `✅ Đã đẩy Web Mobile & dữ liệu thành công (${new Date(res.syncedAt).toLocaleTimeString('vi-VN')})!`;
        } else {
          el('gh-status').textContent = `❌ Lỗi: ${res.error}`;
        }
      } finally {
        btn.disabled = false;
      }
    });
  }

  if (el('btn-gh-sync')) {
    el('btn-gh-sync').addEventListener('click', async () => {
      await saveGithubSettings();
      const btn = el('btn-gh-sync');
      btn.disabled = true;
      el('gh-status').textContent = '⏳ Đang đồng bộ dữ liệu lên GitHub...';
      try {
        const res = await window.overlayApi.githubSyncData();
        if (res.ok) {
          const kb = Math.round((res.bytes || 0) / 1024);
          el('gh-status').textContent = `✅ Đã đồng bộ (${kb} KB) lúc ${new Date(res.syncedAt).toLocaleTimeString('vi-VN')}.`;
        } else {
          el('gh-status').textContent = `❌ Lỗi: ${res.error}`;
        }
      } finally {
        btn.disabled = false;
      }
    });
  }

  window.overlayApi.onGithubSyncStatus((res) => {
    if (!el('gh-status')) return;
    if (res.ok && res.note) {
      el('gh-status').textContent = `✅ ${res.note}`;
    } else if (res.ok) {
      el('gh-status').textContent = `✅ Tự động đồng bộ thành công lúc ${new Date(res.syncedAt).toLocaleTimeString('vi-VN')}.`;
    } else {
      el('gh-status').textContent = `❌ Tự động đồng bộ lỗi: ${res.error}`;
    }
  });

  if (el('app-ver')) {
    window.overlayApi.getAppVersion().then((v) => {
      el('app-ver').textContent = 'v' + v;
    });
  }

  if (el('btn-check-update')) {
    el('btn-check-update').addEventListener('click', async () => {
      const btn = el('btn-check-update');
      btn.disabled = true;
      el('update-status').textContent = '⏳ Đang kiểm tra bản mới trên GitHub...';
      try {
        const res = await window.overlayApi.checkUpdate();
        if (!res.ok) {
          el('update-status').textContent = `❌ Không kiểm tra được: ${res.error}`;
        } else if (res.hasUpdate) {
          el('update-status').textContent = `🎉 Có bản mới v${res.remoteVersion} (hiện tại v${res.localVersion})!`;
          el('btn-apply-update').classList.remove('hidden');
        } else {
          el('update-status').textContent = `✅ Bạn đang dùng bản mới nhất (v${res.localVersion}).`;
          el('btn-apply-update').classList.add('hidden');
        }
      } finally {
        btn.disabled = false;
      }
    });
  }

  if (el('btn-apply-update')) {
    el('btn-apply-update').addEventListener('click', async () => {
      const btn = el('btn-apply-update');
      btn.disabled = true;
      el('update-status').textContent = '⏳ Đang tải bản cập nhật từ GitHub và khởi động lại...';
      try {
        const res = await window.overlayApi.applyUpdate();
        if (res.ok) {
          el('update-status').textContent = `✅ Đã cập nhật ${res.updatedCount} file lên v${res.remoteVersion}. Đang khởi động lại Career Deck...`;
        } else {
          el('update-status').textContent = `❌ Cập nhật thất bại: ${res.error}`;
          btn.disabled = false;
        }
      } catch (e) {
        el('update-status').textContent = `❌ Lỗi: ${e.message}`;
        btn.disabled = false;
      }
    });
  }
}

init();
