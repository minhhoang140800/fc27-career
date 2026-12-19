const { app, BrowserWindow, globalShortcut, ipcMain, dialog, Tray, Menu, nativeImage, screen, clipboard, shell } = require('electron');
const { Worker } = require('node:worker_threads');
const path = require('path');
const fs = require('fs');
const os = require('os');
// Optional isolated profile for local UI smoke tests; never uses production config.
const isolatedProfile=process.env.CAREER_DECK_TEST_USER_DATA;
if(isolatedProfile){fs.mkdirSync(isolatedProfile,{recursive:true});app.setPath('userData',isolatedProfile);}
const { GamepadListener } = require('./gamepad');
const { syncDataToGithub, deployMobileAppToGithub, getPagesUrl, pollMobileCommands, getRepoJson, putRepoJson } = require('./github-sync');
const { getLocalVersion, checkGithubUpdate, applyGithubUpdate } = require('./updater');

let mainWindow = null;
let tray = null;
let saveWatcher = null;
let liveWatcher = null;
let watchDebounce = null;
let liveDebounce = null;
let gamepad = new GamepadListener();

const LIVE_SYNC_DIR = 'C:\\FC 27 Live Editor';
const LIVE_SYNC_FILE = path.join(LIVE_SYNC_DIR, 'overlay_live.tsv');
const LIVE_CMD_FILE = path.join(LIVE_SYNC_DIR, 'overlay_commands.tsv');
let cmdPollTimer = null;

let isOverlayVisible = true;
let isClickThrough = false;
let currentSnapshot = null;
let saveServicePromise = null;
let activeLoad = null;

function runParseWorker(filePath, version = 'FC 27') {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'parse-worker.mjs'), {
      workerData: { filePath, version }
    });
    worker.once('message', (msg) => {
      if (msg && msg.ok) resolve(msg.data);
      else reject(new Error(msg?.error || 'Lỗi đọc file trong worker.'));
    });
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
    });
  });
}

function getSaveService() {
  if (!saveServicePromise) {
    saveServicePromise = import('./save-service.mjs');
  }
  return saveServicePromise;
}

function getDefaultSettingsDir() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    path.join(localAppData, 'EA SPORTS FC 27', 'settings'),
    path.join(localAppData, 'EA SPORTS FC 26', 'settings'),
    path.join(os.homedir(), 'Documents', 'FC 27', 'settings'),
    path.join(os.homedir(), 'Documents', 'EA SPORTS FC 27', 'settings')
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0];
}

function getConfigPath() {
  return path.join(app.getPath('userData'), 'overlay-config.json');
}

function loadConfig() {
  const defaults = {
    settingsDir: getDefaultSettingsDir(),
    selectedFile: '',
    selectedTeamId: null,
    overlayKey: 'Alt+O',
    clickThroughKey: 'Alt+G',
    overlayPad: 'View + Menu',
    watchSaves: true,
    minimizeToTray: true,
    opacity: 0.94,
    theme: 'emerald',
    genderFilter: 'ALL',
    bounds: null,
    migratedF9: true,
    githubRepo: 'minhhoang140800/fc27-career',
    githubBranch: 'main',
    githubToken: '',
    autoSyncGithub: false,
    lastGithubSync: ''
  };
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw);
    const merged = { ...defaults, ...parsed };
    if (!merged.githubRepo) merged.githubRepo = 'minhhoang140800/fc27-career';
    // Avoid blocking Live Editor's F9 hotkey
    if (!parsed.migratedF9 && parsed.overlayKey === 'F9') {
      merged.overlayKey = 'Alt+O';
      merged.migratedF9 = true;
    }
    return merged;
  } catch {
    return defaults;
  }
}

let config = null;

// ---- Loan tracking: remember OVR/POT/goals of loaned players over time ----
function getLoanHistoryPath() {
  return path.join(app.getPath('userData'), 'loan-history.json');
}

function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function updateLoanHistory(snapshot) {
  const result = {};
  const loaned = (snapshot.players || []).filter((p) => p.isLoaned);
  if (!loaned.length) return result;

  let store = {};
  try { store = JSON.parse(fs.readFileSync(getLoanHistoryPath(), 'utf8')) || {}; } catch {}
  // Career Live: per user club; files: per file path (never mix sources)
  const scope = snapshot.userTeamId ? `cm-${snapshot.userTeamId}` : `file:${snapshot.filePath || 'unknown'}`;
  const bucket = store[scope] || (store[scope] = {});
  const date = snapshot.inGameDate || todayStr();
  let changed = false;

  for (const p of loaned) {
    const list = bucket[p.playerid] || (bucket[p.playerid] = []);
    const entry = { date, ovr: p.ovr, pot: p.pot, goals: p.goals, apps: p.apps, team: p.teamName };
    const last = list[list.length - 1];
    const same = last && last.ovr === entry.ovr && last.pot === entry.pot &&
      last.goals === entry.goals && last.apps === entry.apps && last.team === entry.team;
    if (!same) {
      list.push(entry);
      if (list.length > 120) list.splice(1, list.length - 120); // keep first entry as baseline
      changed = true;
    }
    result[p.playerid] = list;
  }

  if (changed) {
    try {
      fs.mkdirSync(path.dirname(getLoanHistoryPath()), { recursive: true });
      fs.writeFileSync(getLoanHistoryPath(), JSON.stringify(store), 'utf8');
    } catch {}
  }
  return result;
}

function saveConfigToDisk() {
  try {
    fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
    fs.writeFileSync(getConfigPath(), JSON.stringify(config, null, 2), 'utf8');
  } catch {}
}

function getAppIconPath() {
  // Same file as the Desktop shortcut; the .ico has hand-drawn 16-256px frames -> crisp on Windows
  const ico = path.join(__dirname, 'assets', 'icon.ico');
  const png = path.join(__dirname, 'assets', 'icon.png');
  if (process.platform === 'win32' && fs.existsSync(ico)) return ico;
  return fs.existsSync(png) ? png : null;
}

function createTrayIcon() {
  const iconPath = getAppIconPath();
  if (iconPath) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) return iconPath.endsWith('.ico') ? img : img.resize({ width: 16, height: 16 });
  }
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
      <rect width="32" height="32" rx="8" fill="#0d1520"/>
      <rect x="1.5" y="1.5" width="29" height="29" rx="6.5" fill="none" stroke="#10b981" stroke-width="2"/>
      <path d="M9 10h14v3H12.5v3.5h8.5v3H12.5V23H9V10z" fill="#10b981"/>
    </svg>
  `.trim();
  const img = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
  return img.resize({ width: 16, height: 16 });
}

function toggleOverlayVisibility() {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
    isOverlayVisible = false;
  } else {
    mainWindow.show();
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.focus();
    isOverlayVisible = true;
  }
  updateTrayMenu();
}

function setClickThroughMode(enabled) {
  isClickThrough = Boolean(enabled);
  if (mainWindow) {
    if (isClickThrough) {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      mainWindow.setIgnoreMouseEvents(false);
    }
    mainWindow.webContents.send('click-through-changed', isClickThrough);
  }
  updateTrayMenu();
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  if (config.overlayKey) {
    try {
      globalShortcut.register(config.overlayKey, () => toggleOverlayVisibility());
    } catch {}
  }
  if (config.clickThroughKey) {
    try {
      globalShortcut.register(config.clickThroughKey, () => setClickThroughMode(!isClickThrough));
    } catch {}
  }
}

// Auto-push to GitHub at most once a minute (every in-game day rewrites the live file;
// each push is a commit + a GitHub Pages rebuild). Unchanged data is not pushed.
const AUTO_SYNC_MIN_MS = 60 * 1000;
let autoSyncTimer = null;
let autoSyncRunning = false;
let lastAutoSyncAt = 0;

function scheduleAutoSync() {
  if (!config.autoSyncGithub || !config.githubRepo || !config.githubToken) return;
  if (autoSyncTimer) return; // a push is already planned and will use the newest snapshot
  const wait = Math.max(0, lastAutoSyncAt + AUTO_SYNC_MIN_MS - Date.now());
  autoSyncTimer = setTimeout(runAutoSync, wait);
}

// Small diagnostic log in %APPDATA%\Career Deck\career-deck.log (last ~200 lines kept)
function appLog(msg) {
  try {
    const file = path.join(app.getPath('userData'), 'career-deck.log');
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').slice(-200) : [];
    old.push(`${new Date().toISOString()} ${msg}`);
    fs.writeFileSync(file, old.join('\n'));
  } catch {}
}

async function runAutoSync() {
  autoSyncTimer = null;
  if (autoSyncRunning) { scheduleAutoSync(); return; }
  if (!currentSnapshot || currentSnapshot.status !== 'ok') { appLog('autosync: no snapshot ' + currentSnapshot?.status); return; }
  autoSyncRunning = true;
  lastAutoSyncAt = Date.now();
  try {
    const res = await syncDataToGithub(config, currentSnapshot, { skipUnchanged: true });
    appLog(`autosync: ${res.skipped ? 'unchanged' : 'pushed ' + res.bytes + ' B'} (cond ${currentSnapshot.conditionDate || currentSnapshot.conditionError || '-'})`);
    if (!res.skipped) {
      config.lastGithubSync = res.syncedAt;
      saveConfigToDisk();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('github-sync-status', { ok: true, ...res });
      }
    }
  } catch (err) {
    appLog('autosync error: ' + err.message);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('github-sync-status', { ok: false, error: err.message });
    }
  } finally {
    autoSyncRunning = false;
  }
}

// Keep Live Editor's autorun copy of the sync script identical to the project one,
// so the game never runs an outdated script after an app update.
const LIVE_AUTORUN_LUA = path.join(LIVE_SYNC_DIR, 'lua', 'autorun', 'fc_overlay_sync.lua');
function installLiveEditorScript() {
  try {
    const src = path.join(__dirname, '..', 'lua', 'fc_overlay_sync.lua');
    const dir = path.dirname(LIVE_AUTORUN_LUA);
    if (!fs.existsSync(src) || !fs.existsSync(dir)) return { installed: false };
    const want = fs.readFileSync(src);
    const have = fs.existsSync(LIVE_AUTORUN_LUA) ? fs.readFileSync(LIVE_AUTORUN_LUA) : null;
    if (have && have.equals(want)) return { installed: false };
    if (have) fs.writeFileSync(LIVE_AUTORUN_LUA + '.bak', have);
    fs.writeFileSync(LIVE_AUTORUN_LUA, want);
    return { installed: true };
  } catch (err) {
    return { installed: false, error: err.message };
  }
}

// Before any phone command changes the career, copy the newest manual career save
// (CmMgr* in the FC settings folder) to %APPDATA%\Career Deck\save-backups. Keeps the last 10.
const SAVE_BACKUP_KEEP = 10;
function backupLatestCareerSave() {
  const dir = config?.settingsDir;
  if (!dir || !fs.existsSync(dir)) return null;
  const saves = fs.readdirSync(dir)
    .filter((n) => /^CmMgr/i.test(n))
    .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  if (!saves.length) return null;
  const latest = saves[0];
  const root = path.join(app.getPath('userData'), 'save-backups');
  fs.mkdirSync(root, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const already = fs.readdirSync(root).some((n) => n.endsWith(`_${latest.n}_${Math.round(latest.t)}`));
  if (!already) {
    fs.copyFileSync(path.join(dir, latest.n), path.join(root, `${stamp}_${latest.n}_${Math.round(latest.t)}`));
  }
  const all = fs.readdirSync(root).sort();
  for (const old of all.slice(0, Math.max(0, all.length - SAVE_BACKUP_KEEP))) {
    try { fs.unlinkSync(path.join(root, old)); } catch {}
  }
  return latest.n;
}

// Fitness / morale / form are not readable through Live Editor; they are decoded from the
// career save in play (values as of the last save). Cached per save file + mtime.
let conditionCache = { key: '', map: null, date: null };
async function attachCondition(snapshot) {
  try {
    const ex = await import('./career-export.mjs');
    const save = pickCareerSave(ex);
    if (!save) return;
    const key = save.path + ':' + save.mtimeMs;
    if (conditionCache.key !== key) {
      const cs = await import('./career-save.mjs');
      const cond = await import('./career-condition.mjs');
      const dt = await import('./career-date.mjs');
      const payload = cs.readCareerSave(save.path).payload;
      conditionCache = { key, map: cond.readCondition(payload), date: dt.readTrueDate(payload)?.date || null };
    }
    for (const p of snapshot.players || []) {
      const c = conditionCache.map.get(p.playerid);
      if (!c) continue;
      p.fit = c.fitness; p.mor = c.morale; p.formValue = c.form;
      if (c.injury) p.injured = true;
    }
    snapshot.conditionDate = conditionCache.date;
  } catch (err) { snapshot.conditionError = err.message; }
}

// The live file belongs to whatever save the game ran last. When that is not the save picked in
// Settings (other squad), or the picked save is newer, show the picked save itself: its data is
// rebuilt into the live format (src/save-live.mjs). Cached per save file + mtime.
let saveViewCache = { key: '', file: '' };
async function selectedSaveView(liveParsed) {
  try {
    const ex = await import('./career-export.mjs');
    const save = pickCareerSave(ex);
    if (!save) return null;
    const sl = await import('./save-live.mjs');
    const viewFile = path.join(app.getPath('userData'), 'save-view.tsv');
    const key = `${save.path}:${save.mtimeMs}:${Math.round(liveParsed.mtimeMs || 0)}`;
    if (saveViewCache.key !== key || !fs.existsSync(viewFile)) {
      const r = await sl.liveTsvFromSave(save.path, { liveFile: LIVE_SYNC_FILE });
      fs.writeFileSync(viewFile, r.text);
      const liveText = fs.readFileSync(LIVE_SYNC_FILE, 'utf8');
      const useSave = save.mtimeMs > (liveParsed.mtimeMs || 0) || !sl.liveMatchesSave(liveText, r.text);
      saveViewCache = { key, file: useSave ? viewFile : '' };
      appLog(`save view: ${save.name} (${save.file}) ${useSave ? 'USED (live file is another save or older)' : 'not needed (live = this save)'}`);
    }
    if (!saveViewCache.file) return null;
    const parsed = await runParseWorker(saveViewCache.file, 'FC 27');
    return { ...parsed, fileName: `Save ${save.name} • ${parsed.inGameDate || ''}`, mtimeMs: save.mtimeMs, dataSource: 'save', saveName: save.name };
  } catch (err) {
    appLog('save view error: ' + err.message);
    return null;
  }
}

// ---- Career save sync (phone plays the career, PC turns the phone journal into a new save) ----
// PC -> phone: newest real career save -> data/career-state.json (re-sent when a newer save appears)
// phone -> PC: data/mobile-journal.json -> applied when FC 27 is closed -> NEW save file next to the old one
//              (the old save is never touched); result reported in data/career-status.json
let careerBusy = false;
let careerTimer = null;
let careerDebounce = null;
const ymdText = (d) => { const s = String(d || ''); return s.length === 8 ? `${s.slice(6)}/${s.slice(4, 6)}/${s.slice(0, 4)}` : s; };
const careerNote = (note, ok = true) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('github-sync-status', { ok, syncedAt: new Date().toISOString(), note });
};
// The save the phone plays: the one picked on the phone (followed by name, so newer files of the
// same save slot / journal outputs keep being used), else the newest career save.
function pickCareerSave(ex) {
  const saves = ex.listCareerSaves(config.settingsDir);
  if(config.careerSelectedFile)return saves.find(s=>s.file===config.careerSelectedFile)||null;
  if (config.careerSelectedName) {
    const same = saves.filter((s) => s.name === config.careerSelectedName);
    if (same.length) return same[0];
  }
  return saves[0];
}
let savePublication=null;
async function publishCareerSaves(force=false){
 if(savePublication){const previous=await savePublication;if(!force)return previous;}
 const task=doPublishCareerSaves(force);savePublication=task;
 try{return await task;}finally{if(savePublication===task)savePublication=null;}
}
async function doPublishCareerSaves(force=false) {
  if (!config?.githubRepo || !config?.githubToken) return;
  try {
    const ex = await import('./career-export.mjs');
    const dt = await import('./career-date.mjs');
    const cs = await import('./career-save.mjs');
    const saves=ex.listCareerSaves(config.settingsDir).slice(0,15);
    const key='v4-schema-'+ex.CAREER_EXPORT_SCHEMA+'-'+JSON.stringify(saves.map(s=>[s.file,s.mtimeMs]));
    if(!force&&key===config.careerSavesKey)return true;
    const list=[];config.careerSnapshots||={};
    for(const s of saves){
      const hash=ex.sha1(fs.readFileSync(s.path));
      const snapshot=`data/careers/${s.file}-${hash}.json`;
      if(force||config.careerSnapshots[s.file]!==ex.CAREER_EXPORT_SCHEMA+':'+hash){
        const state=await ex.exportCareerState(s.path,{liveFile:LIVE_SYNC_FILE});
        await putRepoJson(config,snapshot,state,'Career snapshot '+s.name);
        config.careerSnapshots[s.file]=ex.CAREER_EXPORT_SCHEMA+':'+hash;
      }
      let date=null;try{date=dt.readTrueDate(cs.readCareerSave(s.path).payload)?.date||null;}catch{}
      list.push({file:s.file,name:s.name,savedAt:new Date(s.mtimeMs).toISOString(),date,sha1:hash,snapshot});
    }
    await putRepoJson(config, 'data/career-saves.json', { updatedAt: new Date().toISOString(), selectedName: config.careerSelectedName || null, saves: list }, 'Career saves list');
    config.careerSavesKey = key; saveConfigToDisk();return true;
  } catch(err) {careerNote('Gửi danh sách save lỗi: '+err.message,false);return false;}
}
let careerRequestBusy=false;
async function pollCareerRequest(){
 if(careerRequestBusy)return;
 careerRequestBusy=true;
 try{return await doPollCareerRequest();}finally{careerRequestBusy=false;}
}
async function doPollCareerRequest() {
  if (!config?.githubRepo || !config?.githubToken) return;
  let got; try { got = await getRepoJson(config, 'data/career-request.json'); } catch { return; }
  const req = got?.json;
  if (!req?.id || req.id === config.careerRequestDone) return;
  // Mark only after the requested file was exported successfully.
  const ex = await import('./career-export.mjs');
  const save = ex.listCareerSaves(config.settingsDir).find((s) => s.file === req.file);
  if (!save) { careerNote('Điện thoại chọn save không còn trên máy: ' + req.file, false); saveConfigToDisk(); return; }
  config.careerSelectedFile=save.file; config.careerSelectedName = save.name; config.careerSavesKey = null; saveConfigToDisk();
  careerNote(`Điện thoại chọn save "${save.name}". Đang gửi…`);
  saveViewCache.key = '';
  if (fs.existsSync(LIVE_SYNC_FILE)) await loadTargetFile(LIVE_SYNC_FILE);
  const sent=await pushCareerState(true);
  if(!sent)return;
  if(!await publishCareerSaves(req.action==='force-sync'))return;
  if(req.action==='force-sync'&&currentSnapshot)await syncDataToGithub(config,currentSnapshot);
  await putRepoJson(config,'data/career-request-status.json',{id:req.id,state:'done',file:req.file,at:new Date().toISOString()},'Career sync complete');
  config.careerRequestDone=req.id;saveConfigToDisk();
}
async function pushCareerState(force = false) {
  if (!config?.githubRepo || !config?.githubToken || careerBusy) return;
  careerBusy = true;
  try {
    const ex = await import('./career-export.mjs');
    const latest = pickCareerSave(ex);
    if (!latest) return;
    const sha = ex.sha1(fs.readFileSync(latest.path));
    const schemaChanged=config.careerExportSchema!==ex.CAREER_EXPORT_SCHEMA;
    let budgetStamp=0; try {budgetStamp=fs.statSync(LIVE_SYNC_FILE).mtimeMs;} catch {}
    if (!force && !schemaChanged && config.careerPushedSha === sha && config.careerBudgetCapture?.saveSha1===sha) return;
    if (!force && !schemaChanged && config.careerPushedSha === sha && config.careerBudgetCheckedStamp===budgetStamp) return;
    const state = await ex.exportCareerState(latest.path, { liveFile: LIVE_SYNC_FILE });
    const {selectBudgetCapture}=await import('./career-budget.mjs');
    const capture=selectBudgetCapture(state.budgetSource,config.careerBudgetCapture,state);
    state.budget=capture?.amount ?? null;state.budgetSource=capture;
    if(!force && !schemaChanged && config.careerPushedSha===sha && !capture) {
      config.careerBudgetCheckedStamp=budgetStamp;saveConfigToDisk();return;
    }
    await putRepoJson(config, `data/careers/${state.save.file}-${state.save.sha1}.json`, state, 'Career snapshot');
    await putRepoJson(config, 'data/career-state.json', state, `Career state ${state.date} (${latest.file})`);
    config.careerBudgetCapture=capture; config.careerBudgetCheckedStamp=budgetStamp;
    config.careerExportSchema=state.exportSchema;
    config.careerPushedSha = sha; config.careerPushedAt = new Date().toISOString(); saveConfigToDisk();
    careerNote(`Đã gửi Career ${state.userTeamName} ngày ${ymdText(state.date)} lên điện thoại (save ${latest.name}).`);
    return true;
  } catch (err) {
    careerNote('Gửi Career lỗi: ' + err.message, false);
  } finally { careerBusy = false; }
}
// Writing phone progress into a save is OFF until the real career date and player stats are written
// correctly (in-game test 18/12: the game kept its own date and skipped a match marked as played).
const CAREER_WRITEBACK_ENABLED = false;
const PHONE_COMMANDS_ENABLED = false;
async function pollCareerJournal() {
  if (!CAREER_WRITEBACK_ENABLED) return;
  if (!config?.githubRepo || !config?.githubToken || careerBusy) return;
  let got;
  try { got = await getRepoJson(config, 'data/mobile-journal.json'); } catch { return; }
  const journal = got?.json;
  if (!journal || !journal.id || journal.id === config.careerJournalDone) return;
  careerBusy = true;
  let pushAfter = false;
  try {
    const jr = await import('./career-journal.mjs');
    if (await jr.isGameRunning()) {
      if (config.careerJournalWaiting !== journal.id) {
        config.careerJournalWaiting = journal.id; saveConfigToDisk();
        careerNote('Có tiến trình mới từ điện thoại. Tắt FC 27 để app ghi vào save.');
        await putRepoJson(config, 'data/career-status.json', { journalId: journal.id, state: 'waiting_game_closed', at: new Date().toISOString() }, 'Career: waiting for FC 27 to close');
      }
      return;
    }
    const ex = await import('./career-export.mjs');
    const base = ex.listCareerSaves(config.settingsDir).find((s) => s.file === journal.base?.file);
    if (!base) throw new Error('Không thấy save gốc ' + journal.base?.file);
    backupLatestCareerSave();
    const r = await jr.applyJournalToSave(base.path, journal, { userTeamId: journal.userTeamId });
    config.careerJournalDone = journal.id; saveConfigToDisk();
    await putRepoJson(config, 'data/career-status.json', { journalId: journal.id, state: 'applied', newSave: path.basename(r.outPath), date: r.date, log: r.log.slice(-60), at: new Date().toISOString() }, 'Career: journal applied');
    careerNote(`Đã ghi tiến trình điện thoại vào save mới (ngày ${ymdText(r.date)}). Mở game, Load Career bản mới nhất.`);
    pushAfter = true;
  } catch (err) {
    config.careerJournalDone = journal.id; saveConfigToDisk(); // do not retry a broken journal forever
    await putRepoJson(config, 'data/career-status.json', { journalId: journal.id, state: 'error', error: err.message, at: new Date().toISOString() }, 'Career: journal error').catch(() => {});
    careerNote('Ghi tiến trình điện thoại lỗi: ' + err.message, false);
  } finally { careerBusy = false; }
  if (pushAfter) await pushCareerState(true);
}
function startCareerSync() {
  setTimeout(async () => { await pushCareerState(false); await publishCareerSaves(); }, 8000);
  careerTimer = setInterval(async () => { await pollCareerRequest(); await pollCareerJournal(); }, 30000);
  try {
    fs.watch(config.settingsDir, (_ev, name) => {
      if (!name || !/^CmMgr/i.test(name)) return;
      clearTimeout(careerDebounce);
      careerDebounce = setTimeout(async () => {
        if (config.selectedFile === LIVE_SYNC_FILE && fs.existsSync(LIVE_SYNC_FILE)) await loadTargetFile(LIVE_SYNC_FILE);
        await pushCareerState(false); await publishCareerSaves();
      }, 15000);
    });
  } catch {}
}

// Same path while loading -> share the running load; a different path waits
// for the current load and then runs, so the user's latest choice always wins.
async function loadTargetFile(filePath) {
  const key = filePath || '';
  if (activeLoad && activeLoad.key === key) return activeLoad.promise;
  const prev = activeLoad ? activeLoad.promise.catch(() => {}) : Promise.resolve();
  const entry = { key, promise: prev.then(() => doLoadTargetFile(filePath)) };
  activeLoad = entry;
  try {
    return await entry.promise;
  } finally {
    if (activeLoad === entry) activeLoad = null;
  }
}

async function doLoadTargetFile(filePath) {
  {
    const { scanSettingsFiles } = await getSaveService();
    let target = filePath || config.selectedFile;

    if (!target || !fs.existsSync(target)) {
      if (fs.existsSync(LIVE_SYNC_FILE)) {
        target = LIVE_SYNC_FILE;
      } else {
        const files = await scanSettingsFiles(config.settingsDir);
        const preferred =
          files.find((f) => f.kind === 'squads') ||
          files.find((f) => f.kind === 'online_squads') ||
          files.find((f) => f.kind === 'db') ||
          files[0];
        target = preferred ? preferred.path : '';
      }
    }

    if (!target) {
      currentSnapshot = {
        status: 'empty',
        message: `Không tìm thấy file dữ liệu FC 27 trong ${config.settingsDir}`,
        fileName: null,
        counts: { players: 0, teams: 0, leagues: 0 },
        players: [],
        teams: [],
        leagues: []
      };
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('snapshot-updated', currentSnapshot);
      }
      return { status: currentSnapshot.status };
    }

    // Career saves (CmMgr*/CmPlyr*) are compressed and can't be parsed directly:
    // prefer Live Sync / last readable file instead of getting stuck on an error.
    const isCareerSave = (p) => /^(CmMgr|CmPlyr)/i.test(path.basename(p)) || /\.career$/i.test(p);
    const canFallback = isCareerSave(target) || target === LIVE_SYNC_FILE;

    try {
      let parsed;
      try {
        parsed = await runParseWorker(target, 'FC 27');
      } catch (err) {
        if (!canFallback) throw err;
        const files = await scanSettingsFiles(config.settingsDir);
        const readable = ['squads', 'online_squads', 'db']
          .flatMap((kind) => files.filter((f) => f.kind === kind).map((f) => f.path));
        const fallbacks = [LIVE_SYNC_FILE, config.lastValidFile, ...readable]
          .filter((p, i, a) => p && p !== target && a.indexOf(p) === i && fs.existsSync(p));
        let lastErr = err;
        for (const alt of fallbacks) {
          try {
            parsed = await runParseWorker(alt, 'FC 27');
            target = alt;
            break;
          } catch (e) {
            lastErr = e;
          }
        }
        if (!parsed) throw lastErr;
      }
      if (target === LIVE_SYNC_FILE) {
        const fromSave = await selectedSaveView(parsed);
        if (fromSave) parsed = fromSave;
      }
      config.selectedFile = target;
      config.lastValidFile = target;
      saveConfigToDisk();
      currentSnapshot = {
        status: 'ok',
        message: null,
        ...parsed
      };
      await attachCondition(currentSnapshot);
      scheduleAutoSync();
      currentSnapshot.loanHistory = updateLoanHistory(currentSnapshot);
    } catch (err) {
      config.selectedFile = target;
      saveConfigToDisk();
      currentSnapshot = {
        status: 'error',
        message: `Không đọc được file "${path.basename(target)}": ${err.message}. (File CmMgrC/CmMgrL FC 27 bị nén — hãy chạy game kèm Live Editor để tự đồng bộ qua Career Live Sync, hoặc chọn file Squads* / .db)`,
        fileName: path.basename(target),
        filePath: target,
        counts: { players: 0, teams: 0, leagues: 0 },
        players: [],
        teams: [],
        leagues: []
      };
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('snapshot-updated', currentSnapshot);
    }
    return { status: currentSnapshot.status };
  }
}

function setupSaveWatcher() {
  if (saveWatcher) {
    try { saveWatcher.close(); } catch {}
    saveWatcher = null;
  }
  if (!config.watchSaves || !config.settingsDir || !fs.existsSync(config.settingsDir)) return;
  try {
    saveWatcher = fs.watch(config.settingsDir, (_eventType, filename) => {
      if (!filename) return;
      if (watchDebounce) clearTimeout(watchDebounce);
      watchDebounce = setTimeout(() => {
        if (config.selectedFile && path.basename(config.selectedFile) === filename) {
          loadTargetFile(config.selectedFile);
        }
      }, 900);
    });
  } catch {}

  if (liveWatcher) {
    try { liveWatcher.close(); } catch {}
    liveWatcher = null;
  }
  if (fs.existsSync(LIVE_SYNC_DIR)) {
    try {
      liveWatcher = fs.watch(LIVE_SYNC_DIR, (_eventType, filename) => {
        if (filename !== 'overlay_live.tsv') return;
        if (liveDebounce) clearTimeout(liveDebounce);
        liveDebounce = setTimeout(() => {
          if (fs.existsSync(LIVE_SYNC_FILE)) {
            loadTargetFile(LIVE_SYNC_FILE);
          }
        }, 450);
      });
    } catch {}
  }
}

function updateTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: isOverlayVisible ? `Ẩn Overlay (${config.overlayKey})` : `Hiện Overlay (${config.overlayKey})`,
      click: () => toggleOverlayVisibility()
    },
    {
      label: isClickThrough ? `Tắt Xuyên Chuột (${config.clickThroughKey})` : `Bật Xuyên Chuột (${config.clickThroughKey})`,
      click: () => setClickThroughMode(!isClickThrough)
    },
    {
      label: 'Làm mới dữ liệu',
      click: () => loadTargetFile(config.selectedFile)
    },
    { type: 'separator' },
    {
      label: 'Thoát Career Deck',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
}

function createWindow() {
  const display = screen.getPrimaryDisplay().workAreaSize;
  const width = config.bounds?.width || Math.min(1120, Math.round(display.width * 0.78));
  const height = config.bounds?.height || Math.min(720, Math.round(display.height * 0.8));

  const iconPath = getAppIconPath();
  mainWindow = new BrowserWindow({
    width,
    height,
    x: config.bounds?.x,
    y: config.bounds?.y,
    minWidth: 780,
    minHeight: 500,
    icon: iconPath || undefined,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.loadFile(path.join(__dirname, '..', 'mobile', 'career.html'));

  mainWindow.on('close', (e) => {
    if (!app.isQuitting && config.minimizeToTray) {
      e.preventDefault();
      mainWindow.hide();
      isOverlayVisible = false;
      updateTrayMenu();
    }
  });

  const saveBounds = () => {
    if (!mainWindow || mainWindow.isMinimized()) return;
    config.bounds = mainWindow.getBounds();
    saveConfigToDisk();
  };
  mainWindow.on('moved', saveBounds);
  mainWindow.on('resized', saveBounds);
}

// Only one overlay at a time (double-clicking the shortcut again just shows it)
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isVisible()) toggleOverlayVisibility();
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('FC27.CareerOverlay');
}

app.whenReady().then(async () => {
  if (!app.hasSingleInstanceLock()) return;
  config = loadConfig();
  if(isolatedProfile){app.setAccessibilitySupportEnabled(true);createWindow();return;}
  const luaInstall = installLiveEditorScript();
  createWindow();
  if (luaInstall.installed) {
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow.webContents.send('github-sync-status', {
        ok: true,
        syncedAt: new Date().toISOString(),
        note: 'Đã cập nhật script đồng bộ trong Live Editor (có hiệu lực khi mở lại game).'
      });
    });
  }

  tray = new Tray(createTrayIcon());
  tray.setToolTip('Career Deck');
  tray.on('click', () => toggleOverlayVisibility());
  updateTrayMenu();

  registerShortcuts();
  gamepad.setCombo(config.overlayPad);
  gamepad.on('toggle', () => toggleOverlayVisibility());
  gamepad.start();

  setupSaveWatcher();
  await loadTargetFile(config.selectedFile);

  // Poll mobile commands from GitHub every 15s and forward to Live Editor
  startCareerSync();

  cmdPollTimer = setInterval(async () => {
    // Phone -> game commands are blocked while the user tests on the phone (18/12): nothing reaches Live Editor
    if (!PHONE_COMMANDS_ENABLED) return;
    if (!config?.githubRepo || !config?.githubToken) return;
    try {
      const res = await pollMobileCommands(config, LIVE_CMD_FILE, { beforeWrite: backupLatestCareerSave });
      if (res && res.count > 0 && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('github-sync-status', {
          ok: true,
          syncedAt: new Date().toISOString(),
          note: `Đã nhận ${res.count} lệnh từ Mobile → Live Editor`
        });
      }
    } catch {}
  }, 15000);
});

app.on('will-quit', () => {
  if (cmdPollTimer) clearInterval(cmdPollTimer);
  if (careerTimer) clearInterval(careerTimer);
  globalShortcut.unregisterAll();
  gamepad.stop();
  if (saveWatcher) {
    try { saveWatcher.close(); } catch {}
  }
  if (liveWatcher) {
    try { liveWatcher.close(); } catch {}
  }
});

// IPC handlers
ipcMain.handle('get-snapshot', async () => {
  if (!currentSnapshot) await loadTargetFile(config.selectedFile);
  return currentSnapshot;
});

ipcMain.handle('list-files', async () => {
  const { scanSettingsFiles } = await getSaveService();
  const files = await scanSettingsFiles(config.settingsDir);
  if (fs.existsSync(LIVE_SYNC_FILE)) {
    const stat = fs.statSync(LIVE_SYNC_FILE);
    files.unshift({
      name: 'overlay_live.tsv (Career Live Auto-Sync)',
      path: LIVE_SYNC_FILE,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      kind: 'live_sync'
    });
  }
  const latestCareer = files.find((f) => f.kind === 'career') || null;
  const latestReadable =
    files.find((f) => f.kind === 'live_sync') ||
    files.find((f) => f.kind === 'db') ||
    files.find((f) => f.kind === 'squads') ||
    files.find((f) => f.kind === 'online_squads') ||
    null;

  return {
    files,
    latestCareer,
    latestReadable
  };
});

ipcMain.handle('load-file', async (_ev, filePath) => {
  return loadTargetFile(filePath);
});

ipcMain.handle('pick-file', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Chọn file Squads hoặc Career Save EA SPORTS FC',
    defaultPath: config.settingsDir,
    properties: ['openFile']
  });
  if (res.canceled || !res.filePaths.length) return null;
  return loadTargetFile(res.filePaths[0]);
});

ipcMain.handle('pick-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Chọn thư mục settings của EA SPORTS FC',
    defaultPath: config.settingsDir,
    properties: ['openDirectory']
  });
  if (res.canceled || !res.filePaths.length) return null;
  config.settingsDir = res.filePaths[0];
  config.selectedFile = '';
  saveConfigToDisk();
  setupSaveWatcher();
  await loadTargetFile('');
  return config.settingsDir;
});

ipcMain.handle('get-config', () => config);

ipcMain.handle('save-config', (_ev, partial) => {
  config = { ...config, ...partial };
  saveConfigToDisk();
  registerShortcuts();
  gamepad.setCombo(config.overlayPad);
  setupSaveWatcher();
  updateTrayMenu();
  return config;
});

ipcMain.handle('toggle-overlay', () => toggleOverlayVisibility());
ipcMain.handle('hide-overlay', () => {
  if (mainWindow && mainWindow.isVisible()) {
    mainWindow.hide();
    isOverlayVisible = false;
    updateTrayMenu();
  }
});
ipcMain.handle('set-click-through', (_ev, enabled) => setClickThroughMode(enabled));
ipcMain.handle('quit-app', () => {
  app.isQuitting = true;
  app.quit();
});

ipcMain.handle('career-get-state',async()=>{const ex=await import('./career-export.mjs');const save=pickCareerSave(ex);if(!save)throw Error('Không có save Career');return ex.exportCareerState(save.path,{liveFile:LIVE_SYNC_FILE});});
ipcMain.handle('career-list-saves',async()=>{const ex=await import('./career-export.mjs');return {saves:ex.listCareerSaves(config.settingsDir).map(s=>({file:s.file,name:s.name,savedAt:new Date(s.mtimeMs).toISOString()}))};});
ipcMain.handle('career-select-save',async(_ev,file)=>{const ex=await import('./career-export.mjs');const save=ex.listCareerSaves(config.settingsDir).find(s=>s.file===file);if(!save)throw Error('Save không còn trên PC');const state=await ex.exportCareerState(save.path,{liveFile:LIVE_SYNC_FILE});config.careerSelectedFile=file;config.careerSelectedName=save.name;saveConfigToDisk();return state;});
ipcMain.handle('career-force-sync',async()=>{try{saveViewCache.key='';if(config.selectedFile&&fs.existsSync(config.selectedFile))await loadTargetFile(config.selectedFile);const sent=await pushCareerState(true);if(!sent)throw Error('Chưa gửi được save. Kiểm tra kết nối GitHub.');config.careerSavesKey=null;if(!await publishCareerSaves(true))throw Error('Chưa gửi đủ danh sách save');if(currentSnapshot)await syncDataToGithub(config,currentSnapshot);return {ok:true};}catch(err){return {ok:false,error:err.message};}});

ipcMain.handle('github-sync-data', async () => {
  try {
    const res = await syncDataToGithub(config, currentSnapshot);
    config.lastGithubSync = res.syncedAt;
    saveConfigToDisk();
    return res;
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('github-deploy-mobile', async () => {
  try {
    const mobileDir = path.join(__dirname, '..', 'mobile');
    const assetsDir = path.join(__dirname, 'assets');
    const res = await deployMobileAppToGithub(config, currentSnapshot, mobileDir, assetsDir);
    config.lastGithubSync = res.syncedAt;
    saveConfigToDisk();
    return res;
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('github-pages-url', (_ev, repo) => getPagesUrl(repo || config.githubRepo));
ipcMain.handle('copy-text', (_ev, txt) => { clipboard.writeText(String(txt || '')); return true; });
ipcMain.handle('open-external', (_ev, url) => { if (url) shell.openExternal(url); return true; });

ipcMain.handle('app-version', () => getLocalVersion(path.join(__dirname, '..')));
ipcMain.handle('check-update', async () => {
  try {
    return await checkGithubUpdate(config, path.join(__dirname, '..'));
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('apply-update', async () => {
  try {
    const res = await applyGithubUpdate(config, path.join(__dirname, '..'));
    if (res.ok) {
      setTimeout(() => {
        app.relaunch();
        app.isQuitting = true;
        app.quit();
      }, 1200);
    }
    return res;
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
