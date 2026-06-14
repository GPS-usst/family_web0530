/**
 * 将 cloud-shared/common/ 同步到各云函数目录下的 common/（部署前运行）
 * 用法：node scripts/sync-cloud-common.js
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'cloud');
const src = path.join(__dirname, '..', 'cloud-shared', 'common');
const functions = ['auth', 'family', 'record', 'income', 'recycle', 'category', 'analysis'];

if (!fs.existsSync(src)) {
  console.error('Missing cloud-shared/common/');
  process.exit(1);
}

const files = fs.readdirSync(src).filter((f) => f.endsWith('.js'));

functions.forEach((name) => {
  const dest = path.join(root, name, 'common');
  fs.mkdirSync(dest, { recursive: true });
  files.forEach((file) => {
    fs.copyFileSync(path.join(src, file), path.join(dest, file));
  });
  console.log(`synced ${files.length} files -> cloud/${name}/common/`);
});

console.log('Done. Deploy each cloud function folder (NOT cloud/ root).');
