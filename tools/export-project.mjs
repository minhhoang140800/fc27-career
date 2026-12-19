// node tools/export-project.mjs <destination-parent>
// Includes local dependencies and test saves. Does not read external app configuration or tokens.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const parent=path.resolve(process.argv[2]||path.join(root,'exports'));
const target=path.join(parent,`Career-Deck-${pkg.version}-${new Date().toISOString().replace(/[:.]/g,'-')}`);
if(parent===root || parent.startsWith(path.join(root,'node_modules')+path.sep)) throw Error('Choose an output folder outside project files');
fs.mkdirSync(target,{recursive:true});
const files=[];
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function walk(dir,relative='') {
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    const rel=path.join(relative,entry.name),from=path.join(dir,entry.name);
    // These files are generated below. A manifest cannot hash itself; hashing
    // the old transfer guide before overwriting it also produced invalid exports.
    if(!relative && ['EXPORT-MANIFEST.json','CHUYEN-MAY.md'].includes(entry.name)) continue;
    if(['.git','.update-backup','exports'].includes(entry.name) || from===parent || from===target || entry.isSymbolicLink()) continue;
    if(entry.isDirectory())walk(from,rel);
    else if(entry.isFile()) {
      const dest=path.join(target,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(from,dest);
      const sha256=hash(from);if(hash(dest)!==sha256)throw Error('Copy failed: '+rel);
      files.push({path:rel.replaceAll('\\','/'),bytes:fs.statSync(dest).size,sha256});
    }
  }
}
walk(root);
fs.writeFileSync(path.join(target,'CHUYEN-MAY.md'),'# Career Deck '+pkg.version+'\n\nThư mục gồm mã nguồn, thư viện hiện có, Lua và dữ liệu test. Cần Node.js 22+.\n\n- Chạy `npm test`, `npm run preview`.\n- Chạy app PC: `npm install` rồi `npm start` (Electron có thể cần tải lại theo máy).\n- Xem docs/release-4.0.0.md cho Career hợp nhất, save, ngân sách và chiến thuật, docs/release-3.7.0.md để cài Lua đọc ngân sách.\n- Cấu hình APPDATA và token GitHub không nằm trong export; cấu hình riêng trên mỗi máy.\n- Tiến trình điện thoại nằm trong trình duyệt: dùng Thêm → Xuất/Nhập bản sao để chuyển.\n- Sau mỗi lần chỉnh, chạy `npm run export:project -- "<thư mục đích>"` để tạo bản xuất mới.\n');
files.push({path:'CHUYEN-MAY.md',bytes:fs.statSync(path.join(target,'CHUYEN-MAY.md')).size,sha256:hash(path.join(target,'CHUYEN-MAY.md'))});
fs.writeFileSync(path.join(target,'EXPORT-MANIFEST.json'),JSON.stringify({version:pkg.version,createdAt:new Date().toISOString(),includesDependencies:true,includesTestData:true,files},null,2));
for(const file of files) if(hash(path.join(target,file.path))!==file.sha256) throw Error('Final export verification failed: '+file.path);
console.log(JSON.stringify({folder:target,files:files.length,verified:true}));

