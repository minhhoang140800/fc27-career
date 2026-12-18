const fs = require('fs');
const path = require('path');
const { parseRepoInput } = require('./github-sync');

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

function getLocalVersion(appRoot) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
    return pkg.version || '2.0.0';
  } catch {
    return '2.0.0';
  }
}

async function fetchRawFile(owner, repo, branch, filePath, token) {
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${filePath}?t=${Date.now()}`;
  const headers = { 'User-Agent': 'Career-Deck-Updater' };
  if (token && token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  const res = await fetch(url, { headers, cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} (${filePath})`);
  return Buffer.from(await res.arrayBuffer());
}

async function checkGithubUpdate(cfg, appRoot) {
  const parsed = parseRepoInput(cfg.githubRepo || 'minhhoang140800/fc27-career');
  if (!parsed) throw new Error('GitHub Repo không hợp lệ.');
  const branch = (cfg.githubBranch || 'main').trim();
  const localVersion = getLocalVersion(appRoot);

  const buf = await fetchRawFile(parsed.owner, parsed.repo, branch, 'app-manifest.json', cfg.githubToken);
  const remote = JSON.parse(buf.toString('utf8'));
  const hasUpdate = compareSemver(remote.version, localVersion) > 0;

  return {
    ok: true,
    localVersion,
    remoteVersion: remote.version || localVersion,
    hasUpdate,
    files: remote.files || []
  };
}

async function applyGithubUpdate(cfg, appRoot) {
  const parsed = parseRepoInput(cfg.githubRepo || 'minhhoang140800/fc27-career');
  if (!parsed) throw new Error('GitHub Repo không hợp lệ.');
  const branch = (cfg.githubBranch || 'main').trim();

  const check = await checkGithubUpdate(cfg, appRoot);
  if (!check.files || check.files.length === 0) {
    throw new Error('Không tìm thấy danh sách file trong app-manifest.json trên GitHub.');
  }

  // Download everything first: a dropped connection must not leave a half-updated app
  const downloads = [];
  for (const relPath of check.files) {
    // Prevent path traversal
    const normalized = String(relPath).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.includes('..') || /^[a-z]:/i.test(normalized)) continue;
    const data = await fetchRawFile(parsed.owner, parsed.repo, branch, normalized, cfg.githubToken);
    if (!data.length) throw new Error(`File rỗng trên GitHub: ${normalized}`);
    downloads.push({ dest: path.join(appRoot, normalized), data });
  }

  // Keep the current files so a bad update can be rolled back by hand
  const backupDir = path.join(appRoot, '.update-backup');
  let updatedCount = 0;
  for (const { dest, data } of downloads) {
    if (fs.existsSync(dest)) {
      const rel = path.relative(appRoot, dest);
      fs.mkdirSync(path.dirname(path.join(backupDir, rel)), { recursive: true });
      fs.copyFileSync(dest, path.join(backupDir, rel));
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
    updatedCount++;
  }

  return {
    ok: true,
    remoteVersion: check.remoteVersion,
    updatedCount
  };
}

module.exports = {
  getLocalVersion,
  checkGithubUpdate,
  applyGithubUpdate
};
