const fs = require('fs');
const path = require('path');

function parseRepoInput(repoInput) {
  if (!repoInput) return null;
  let s = String(repoInput).trim();
  // Accept full GitHub URL or owner/repo
  s = s.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  const parts = s.split('/');
  if (parts.length < 2 || !parts[0] || !parts[1]) return null;
  return { owner: parts[0], repo: parts[1] };
}

function getPagesUrl(repoInput) {
  const parsed = parseRepoInput(repoInput);
  if (!parsed) return '';
  if (parsed.repo.toLowerCase() === `${parsed.owner.toLowerCase()}.github.io`) {
    return `https://${parsed.owner}.github.io/`;
  }
  return `https://${parsed.owner}.github.io/${parsed.repo}/`;
}

async function githubRequest(url, token, options = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'FC27-Career-Overlay',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(options.headers || {})
  };
  if (token) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { ok: res.ok, status: res.status, json, text };
}

async function putFileToGithub({ owner, repo, branch, token, filePath, contentBuffer, message }) {
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`;
  for(let attempt=0;attempt<3;attempt++){
    const existing=await githubRequest(`${apiUrl}?ref=${encodeURIComponent(branch)}`,token,{method:'GET'});
    if(!existing.ok&&existing.status!==404)throw Error(`GitHub (${filePath}): HTTP ${existing.status}`);
    const body={message:message||`Update ${filePath}`,content:Buffer.from(contentBuffer).toString('base64'),branch,...(existing.json?.sha?{sha:existing.json.sha}:{})};
    const result=await githubRequest(apiUrl,token,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(result.ok)return result.json;
    if(![409,422].includes(result.status)||attempt===2)throw Error(`GitHub (${filePath}): ${result.json?.message||'HTTP '+result.status}`);
  }

}

function buildCompactSnapshot(snapshot) {
  const fixtures = [...(snapshot.fixtures || [])].sort((a, b) => (a.dateNum || 0) - (b.dateNum || 0));
  return {
    updatedAt: new Date().toISOString(),
    fileName: snapshot.fileName || 'Career Deck',
    inGameDate: snapshot.inGameDate || '',
    transferBudget: snapshot.transferBudget ?? null,
    liveUpdatedAt: snapshot.mtimeMs ? new Date(snapshot.mtimeMs).toISOString() : null,
    dataSource: snapshot.dataSource || 'live',
    saveName: snapshot.saveName || null,
    userTeamId: snapshot.userTeamId || null,
    counts: snapshot.counts || { players: 0, teams: 0, leagues: 0 },
    standingsComp: snapshot.standingsComp || '',
    standings: (snapshot.standings || []).slice(0, 40),
    leagueTables: (snapshot.leagueTables || []).map((t) => ({ comp: t.comp, stageId: t.stageId, rows: t.rows.slice(0, 40) })),
    teamsheets: snapshot.teamsheets || [],
    tableRank: snapshot.tableRank || {},
    fixtures,
    nextFixture: snapshot.nextFixture || fixtures.find((f) => f.played === false) || null,
    lineup: snapshot.lineup || null,
    conditionDate: snapshot.conditionDate || null,
    leagues: (snapshot.leagues || []).map((l) => [l.leagueid, l.name]),
    teams: (snapshot.teams || []).map((t) => [
      t.teamid,
      t.name,
      t.leagueid ?? 0,
      t.leagueName || '',
      t.playerCount || 0,
      t.avgOvr || 0,
      t.avgPot || 0
    ]),
    // [id, name, teamid, pos, posGroup, age, ovr, pot, growth, sm, wf, jn, goals, apps, isFreeAgent,
    //  contractUntil, isLoaned, gender(1=F), loanFromId, assists, avgRating, nationName,
    //  form(1-5, user club only), injured(1/0), yellows, reds]
    players: (snapshot.players || []).map((p) => [
      p.playerid,
      p.name,
      p.teamid || 0,
      p.pos || 'CM',
      p.posGroup || 'MID',
      p.age ?? -1,
      p.ovr || 0,
      p.pot || 0,
      p.growth || 0,
      p.skillMoves || 1,
      p.weakFoot || 3,
      p.jerseyNumber ?? -1,
      p.goals || 0,
      p.apps || 0,
      p.isFreeAgent ? 1 : 0,
      p.contractUntil || 0,
      p.isLoaned ? 1 : 0,
      p.gender === 'F' ? 1 : 0,
      p.loanFromId || 0,
      p.assists ?? -1,
      p.avgRating ?? null,
      p.nationName || '',
      p.form ?? 0,
      p.injured ? 1 : 0,
      p.yellows ?? 0,
      p.reds ?? 0,
      p.fit ?? null,
      p.mor ?? null
    ])
  };
}

// Same data as the last push? (updatedAt is ignored) -> skip the commit
let lastPushedKey = '';
function payloadKey(obj) {
  const { updatedAt, ...rest } = obj;
  return require('crypto').createHash('sha1').update(JSON.stringify(rest)).digest('hex');
}

async function pollMobileCommands(cfg, cmdFilePath, options = {}) {
  const parsed = parseRepoInput(cfg.githubRepo);
  if (!parsed || !cfg.githubToken || !cfg.githubToken.trim()) return { count: 0 };
  const branch = (cfg.githubBranch || 'main').trim();
  const apiUrl = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/contents/data/mobile-commands.json?ref=${encodeURIComponent(branch)}`;
  const res = await githubRequest(apiUrl, cfg.githubToken, { method: 'GET' });
  if (!res.ok || !res.json || !res.json.content) return { count: 0 };

  let cmds = [];
  try {
    const decoded = Buffer.from(res.json.content, 'base64').toString('utf8');
    const obj = JSON.parse(decoded);
    cmds = Array.isArray(obj.commands) ? obj.commands : [];
  } catch {
    return { count: 0 };
  }
  if (cmds.length === 0) return { count: 0 };

  // Only whole positive ids go to Live Editor (the file is tab separated)
  const id = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  const lines = [];
  const ids = (v) => (Array.isArray(v) ? v.map(id).filter(Boolean) : []);
  for (const c of cmds) {
    if (c && c.action === 'SET_LINEUP') {
      // Team Management write-back: 11 starters in formation-slot order + subs
      const xi = ids(c.xi);
      const subs = ids(c.subs).filter((x) => !xi.includes(x)).slice(0, 12);
      const sheet = String(c.sheet || '-').replace(/[\t\r\n]/g, ' ').trim() || '-';
      if (xi.length === 11 && new Set(xi).size === 11) lines.push(['SET_LINEUP', sheet, xi.join(','), subs.join(',') || '0'].join('\t'));
      continue;
    }
    if (c && c.action === 'DISCOVER_STATUS') { lines.push('DISCOVER_STATUS\t0'); continue; }
    const pid = id(c && c.playerid);
    if (!pid) continue;
    if (c.action === 'EXTEND_CONTRACT') lines.push(`EXTEND_CONTRACT\t${pid}\t${Math.min(5, id(c.years) || 2)}`);
    else if (c.action === 'RECALL_LOAN') lines.push(`RECALL_LOAN\t${pid}`);
    else if (c.action === 'TRANSFER') lines.push(`TRANSFER\t${pid}\t${id(c.teamid)}`);
  }

  // Clear the queue first, using the sha we read: if the phone added a command in
  // between, GitHub rejects this write (409) and everything is picked up next poll.
  const putRes = await githubRequest(apiUrl.split('?')[0], cfg.githubToken, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `Processed ${lines.length} mobile command(s)`,
      content: Buffer.from(JSON.stringify({ commands: [], lastProcessedAt: new Date().toISOString() }, null, 2), 'utf8').toString('base64'),
      branch,
      sha: res.json.sha
    })
  });
  if (!putRes.ok) return { count: 0, conflict: putRes.status === 409 || putRes.status === 422 };

  if (lines.length > 0) {
    // Safety copy of the latest manual save before anything changes the career
    if (typeof options.beforeWrite === 'function') {
      try { options.beforeWrite(lines); } catch {}
    }
    fs.mkdirSync(path.dirname(cmdFilePath), { recursive: true });
    fs.appendFileSync(cmdFilePath, lines.join('\n') + '\n', 'utf8');
  }
  return { count: lines.length, skipped: cmds.length - lines.length };
}

async function syncDataToGithub(cfg, snapshot, options = {}) {
  const parsed = parseRepoInput(cfg.githubRepo);
  if (!parsed) throw new Error('Chưa nhập đúng GitHub Repo (VD: username/fc27-career).');
  if (!cfg.githubToken || !cfg.githubToken.trim()) throw new Error('Chưa nhập GitHub Token (PAT).');
  if (!snapshot || snapshot.status !== 'ok') throw new Error('Chưa có dữ liệu hợp lệ để đồng bộ.');

  const branch = (cfg.githubBranch || 'main').trim();
  const compact = buildCompactSnapshot(snapshot);
  const key = payloadKey(compact) + '|' + parsed.owner + '/' + parsed.repo + '@' + branch;
  const payload = JSON.stringify(compact);
  if (options.skipUnchanged && key === lastPushedKey) {
    return { ok: true, skipped: true, pagesUrl: getPagesUrl(cfg.githubRepo), syncedAt: cfg.lastGithubSync || new Date().toISOString(), bytes: 0 };
  }

  await putFileToGithub({
    owner: parsed.owner,
    repo: parsed.repo,
    branch,
    token: cfg.githubToken,
    filePath: 'data/career-data.json',
    contentBuffer: Buffer.from(payload, 'utf8'),
    message: `Sync FC 27 Career data (${snapshot.fileName || 'update'})`
  });
  lastPushedKey = key;

  return {
    ok: true,
    pagesUrl: getPagesUrl(cfg.githubRepo),
    syncedAt: new Date().toISOString(),
    bytes: Buffer.byteLength(payload, 'utf8')
  };
}

async function deployMobileAppToGithub(cfg, snapshot, mobileDir, assetsDir) {
  const parsed = parseRepoInput(cfg.githubRepo);
  if (!parsed) throw new Error('Chưa nhập đúng GitHub Repo (VD: username/fc27-career).');
  if (!cfg.githubToken || !cfg.githubToken.trim()) throw new Error('Chưa nhập GitHub Token (PAT).');

  const branch = (cfg.githubBranch || 'main').trim();
  const mobileIcon = fs.existsSync(path.join(assetsDir, 'icon-mobile.png'))
    ? path.join(assetsDir, 'icon-mobile.png')
    : path.join(assetsDir, 'icon.png');
  const filesToPush = [
    { local: path.join(mobileDir, 'index.html'), remote: 'index.html' },
    { local: path.join(mobileDir, 'manifest.json'), remote: 'manifest.json' },
    { local: path.join(mobileDir, 'sw.js'), remote: 'sw.js' },
    { local: path.join(mobileDir, 'career.html'), remote: 'career.html' },
    { local: path.join(mobileDir, 'career-ui.js'), remote: 'career-ui.js' },
    { local: path.join(mobileDir, 'career-engine.js'), remote: 'career-engine.js' },
    { local: path.join(mobileDir, 'career-motion.js'), remote: 'career-motion.js' },
    { local: path.join(mobileDir, 'career-skills.js'), remote: 'career-skills.js' },
    { local: path.join(mobileDir, 'career-tactics.js'), remote: 'career-tactics.js' },
    { local: path.join(mobileDir, '..', 'docs', 'third-party', 'soccer-js-LICENSE.txt'), remote: 'docs/third-party/soccer-js-LICENSE.txt' },
    { local: path.join(mobileDir, 'career-season.js'), remote: 'career-season.js' },
    { local: path.join(mobileDir, 'career-budget.js'), remote: 'career-budget.js' },
    { local: path.join(mobileDir, 'career-data.js'), remote: 'career-data.js' },
    { local: path.join(mobileDir, 'career-finance.js'), remote: 'career-finance.js' },
    { local: path.join(mobileDir, 'career-mail.js'), remote: 'career-mail.js' },
    { local: path.join(mobileDir, 'career-competitions.js'), remote: 'career-competitions.js' },
    { local: path.join(mobileDir, 'i18n.js'), remote: 'i18n.js' },
    { local: mobileIcon, remote: 'icon-192.png' },
    { local: mobileIcon, remote: 'icon-512.png' }
  ];

  for (const item of filesToPush) {
    if (!fs.existsSync(item.local)) continue;
    const buf = fs.readFileSync(item.local);
    await putFileToGithub({
      owner: parsed.owner,
      repo: parsed.repo,
      branch,
      token: cfg.githubToken,
      filePath: item.remote,
      contentBuffer: buf,
      message: `Deploy FC 27 Mobile PWA (${item.remote})`
    });
  }

  if (snapshot && snapshot.status === 'ok') {
    await syncDataToGithub(cfg, snapshot);
  }

  return {
    ok: true,
    pagesUrl: getPagesUrl(cfg.githubRepo),
    syncedAt: new Date().toISOString()
  };
}

// ---- Career (save-based) sync: data/career-state.json (PC -> phone), data/mobile-journal.json (phone -> PC)
async function getRepoJson(cfg, filePath) {
  const parsed = parseRepoInput(cfg.githubRepo);
  if (!parsed || !cfg.githubToken) return null;
  const branch = (cfg.githubBranch || 'main').trim();
  const url = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/contents/${filePath}?ref=${encodeURIComponent(branch)}`;
  const res = await githubRequest(url, cfg.githubToken, { method: 'GET' });
  if (res.status === 404) return { json: null, sha: null };
  if (!res.ok || !res.json) throw new Error(`GitHub (${filePath}): HTTP ${res.status}`);
  let text = '';
  if (res.json.content) text = Buffer.from(res.json.content, 'base64').toString('utf8');
  else if (res.json.download_url) { // files over 1 MB come without inline content
    const raw = await fetch(res.json.download_url+'?t='+Date.now(), { cache:'no-store', headers: { Authorization: `Bearer ${cfg.githubToken.trim()}` } });
    text = await raw.text();
  }
  return { json: text ? JSON.parse(text) : null, sha: res.json.sha };
}

async function putRepoJson(cfg, filePath, obj, message) {
  const parsed = parseRepoInput(cfg.githubRepo);
  if (!parsed) throw new Error('Chưa nhập đúng GitHub Repo.');
  if (!cfg.githubToken) throw new Error('Chưa nhập GitHub Token (PAT).');
  return putFileToGithub({
    owner: parsed.owner, repo: parsed.repo, branch: (cfg.githubBranch || 'main').trim(), token: cfg.githubToken,
    filePath, contentBuffer: Buffer.from(JSON.stringify(obj), 'utf8'), message
  });
}

module.exports = {
  getRepoJson,
  putRepoJson,
  parseRepoInput,
  getPagesUrl,
  buildCompactSnapshot,
  syncDataToGithub,
  deployMobileAppToGithub,
  pollMobileCommands
};
