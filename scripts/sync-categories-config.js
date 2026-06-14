const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'config', 'categories.json');
const dest = path.join(root, 'family_wechat', 'config', 'categories.json');

fs.copyFileSync(src, dest);
console.log('Synced categories.json -> family_wechat/config/categories.json');
