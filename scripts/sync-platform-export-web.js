#!/usr/bin/env node
/** 将 platform-export 模块同步为 Web 浏览器版 js/platform-export.js */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const profiles = fs.readFileSync(path.join(root, 'family_wechat/utils/platform-export/profiles.js'), 'utf8');
const parseSrc = fs.readFileSync(path.join(root, 'family_wechat/utils/platform-export/parse.js'), 'utf8');

const body = profiles
  .replace(/module\.exports\s*=\s*\{[^}]*\};?\s*$/, '')
  + '\n'
  + parseSrc
    .replace(/const\s*\{\s*PLATFORMS\s*\}\s*=\s*require\('\.\/profiles'\);\s*/, '')
    .replace(/module\.exports\s*=\s*\{[\s\S]*$/, '');

const out = `/**
 * 各大平台消费账单导出解析（Web 版，由 scripts/sync-platform-export-web.js 生成）
 * 支持：微信、支付宝、淘宝、京东、美团、高德
 */
${body}

function parsePlatformExportContent(text, fileName, entryDate) {
  const result = parseExportText(text, fileName, entryDate, {
    autoClassify: typeof autoClassify === "function" ? autoClassify : null
  });
  return result.records;
}
`;

const outPath = path.join(root, 'js/platform-export.js');
fs.writeFileSync(outPath, out, 'utf8');
console.log('Wrote', outPath);
