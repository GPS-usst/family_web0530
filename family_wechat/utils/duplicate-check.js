/**
 * 预览/导入时疑似重复交易检测（同日期 + 同金额 + 同商户/说明）
 */
const currency = require('./currency');

function normDate(d) {
  if (!d) return '';
  return String(d).slice(0, 10);
}

function normText(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[·•·，,。]/g, '');
}

function amountKey(record) {
  const cny = currency.getRecordAmountCny(record);
  if (!cny || cny <= 0) return 0;
  return Math.round(cny * 100) / 100;
}

function fingerprint(record, recordType) {
  const date = normDate(record.date);
  const amt = amountKey(record);
  if (!date || !amt) return '';

  if (recordType === 'income') {
    const desc = normText(record.description || record.item);
    return `${date}|${amt}|${desc}`;
  }

  const merchant = normText(record.merchant);
  const item = normText(record.item);
  const party = merchant || item;
  return `${date}|${amt}|${party}`;
}

/**
 * @param {object[]} previewItems 待保存项（已含展示字段亦可）
 * @param {object[]} existingRecords 家庭已保存记录
 * @param {'expense'|'income'} recordType
 */
function markPreviewDuplicates(previewItems, existingRecords, recordType) {
  const items = previewItems || [];
  const existing = existingRecords || [];
  const type = recordType === 'income' ? 'income' : 'expense';

  const existingKeys = new Set();
  existing.forEach((r) => {
    const k = fingerprint(r, type);
    if (k) existingKeys.add(k);
  });

  const batchCounts = new Map();
  items.forEach((item) => {
    const k = fingerprint(item, type);
    if (!k) return;
    batchCounts.set(k, (batchCounts.get(k) || 0) + 1);
  });

  return items.map((item) => {
    const k = fingerprint(item, type);
    const reasons = [];
    if (k && existingKeys.has(k)) reasons.push('与已保存记录重复');
    if (k && (batchCounts.get(k) || 0) > 1) reasons.push('本批导入重复');
    return {
      ...item,
      isDuplicate: reasons.length > 0,
      duplicateReason: reasons.join('；')
    };
  });
}

function countDuplicates(items) {
  return (items || []).filter((i) => i.isDuplicate).length;
}

module.exports = {
  fingerprint,
  markPreviewDuplicates,
  countDuplicates
};
