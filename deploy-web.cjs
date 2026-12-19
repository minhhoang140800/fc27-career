const fs = require('fs');
const path = require('path');
const gs = require('./src/github-sync.js');
const cfg = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'Career Deck', 'overlay-config.json'), 'utf8'));
gs.deployMobileAppToGithub(cfg, null, path.join(__dirname, 'mobile'), path.join(__dirname, 'src', 'assets'))
  .then((r) => console.log('deployed', r.pagesUrl))
  .catch((e) => { console.error('deploy failed', e.message); process.exit(1); });
