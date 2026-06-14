#!/usr/bin/env node
/**
 * 平台账单解析自训练验证：字段级准确率 >= 95% 方可集成
 * 运行: node family_wechat/utils/platform-export/run-train.js
 */
const fs = require('fs');
const path = require('path');
const { parseExportText } = require('./parse');

const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const EXPECTED_PATH = path.join(FIXTURES_DIR, 'expected.json');
const THRESHOLD = 0.95;

function itemMatch(actual, expected) {
  const a = String(actual || '').toLowerCase();
  const e = String(expected || '').toLowerCase();
  if (a === e) return true;
  if (a.includes(e) || e.includes(a)) return true;
  // 高德 "家 → 公司" vs partial
  const parts = e.split(/→|->/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return parts.every((p) => a.includes(p));
  }
  return false;
}

function paymentMatch(actual, expected) {
  const a = String(actual || '');
  const e = String(expected || '');
  if (a === e) return true;
  // 花呗/余额/京东白条 等映射到父类
  const groups = [
    ['支付宝', ['支付宝', '花呗', '余额宝', '余额']],
    ['微信支付', ['微信支付', '微信', '零钱', '京东白条', '京东支付', '美团月付']],
    ['信用卡', ['信用卡']],
    ['银行卡', ['银行卡', '储蓄卡', '借记']]
  ];
  for (const [canonical, aliases] of groups) {
    const aHit = aliases.some((x) => a.includes(x)) || a === canonical;
    const eHit = aliases.some((x) => e.includes(x)) || e === canonical;
    if (aHit && eHit) return true;
  }
  return false;
}

function amountMatch(actual, expected) {
  return Math.abs(Number(actual) - Number(expected)) < 0.011;
}

function dateMatch(actual, expected) {
  return String(actual || '').slice(0, 10) === String(expected || '').slice(0, 10);
}

function scoreRecord(actual, expected) {
  const fields = [
    ['date', dateMatch],
    ['amount', amountMatch],
    ['item', itemMatch],
    ['payment', (a, e) => paymentMatch(a, e)]
  ];
  let ok = 0;
  const misses = [];
  fields.forEach(([key, fn]) => {
    const aVal = key === 'payment' ? actual.paymentMethod : actual[key];
    const eVal = expected[key];
    if (fn(aVal, eVal)) ok++;
    else misses.push({ field: key, expected: eVal, actual: aVal });
  });
  return { ok, total: fields.length, misses };
}

function matchRecords(parsed, expected) {
  const used = new Set();
  let fieldOk = 0;
  let fieldTotal = 0;
  const details = [];

  expected.forEach((exp, i) => {
    let best = null;
    let bestScore = -1;
    parsed.forEach((rec, j) => {
      if (used.has(j)) return;
      const { ok } = scoreRecord(rec, exp);
      if (ok > bestScore) {
        bestScore = ok;
        best = { rec, j, ...scoreRecord(rec, exp) };
      }
    });

    if (best && bestScore >= 2) {
      used.add(best.j);
      fieldOk += best.ok;
      fieldTotal += best.total;
      if (best.misses.length) {
        details.push({ index: i, expected: exp, actual: best.rec, misses: best.misses });
      }
    } else {
      fieldTotal += 4;
      details.push({
        index: i,
        expected: exp,
        actual: null,
        misses: [{ field: '*', expected: 'record', actual: 'missing' }]
      });
    }
  });

  // 多余解析行惩罚
  const extra = parsed.length - expected.length;
  if (extra > 0) {
    fieldTotal += extra * 4;
    details.push({ extra, count: extra });
  }

  return { fieldOk, fieldTotal, details };
}

function main() {
  const expectedAll = JSON.parse(fs.readFileSync(EXPECTED_PATH, 'utf8'));
  let totalOk = 0;
  let totalFields = 0;
  const report = [];

  Object.keys(expectedAll).forEach((fileName) => {
    const filePath = path.join(FIXTURES_DIR, fileName);
    const text = fs.readFileSync(filePath, 'utf8');
    const spec = expectedAll[fileName];
    const { platform, records } = parseExportText(text, fileName, '2024-01-01');
    const { fieldOk, fieldTotal, details } = matchRecords(records, spec.records);

    totalOk += fieldOk;
    totalFields += fieldTotal;

    const acc = fieldTotal ? fieldOk / fieldTotal : 0;
    report.push({
      file: fileName,
      platformDetected: platform,
      platformExpected: spec.platform,
      parsedCount: records.length,
      expectedCount: spec.records.length,
      fieldAccuracy: acc,
      details: details.filter((d) => d.misses && d.misses.length)
    });
  });

  const accuracy = totalFields ? totalOk / totalFields : 0;
  const passed = accuracy >= THRESHOLD;

  console.log('=== 平台账单解析训练报告 ===');
  console.log(`字段准确率: ${(accuracy * 100).toFixed(2)}% (${totalOk}/${totalFields})`);
  console.log(`阈值: ${(THRESHOLD * 100).toFixed(0)}% — ${passed ? '通过 ✓' : '未通过 ✗'}`);
  console.log('');

  report.forEach((r) => {
    console.log(`[${r.file}] 检测=${r.platformDetected} 解析=${r.parsedCount} 期望=${r.expectedCount} 准确率=${(r.fieldAccuracy * 100).toFixed(1)}%`);
    r.details.forEach((d) => {
      if (d.extra) console.log(`  多余记录: ${d.count} 条`);
      else if (d.misses) {
        console.log(`  记录#${d.index} 期望=${JSON.stringify(d.expected)}`);
        d.misses.forEach((m) => console.log(`    ${m.field}: 期望=${m.expected} 实际=${m.actual}`));
      }
    });
  });

  if (!passed) process.exit(1);
  return accuracy;
}

if (require.main === module) main();
module.exports = { main, scoreRecord, matchRecords };
