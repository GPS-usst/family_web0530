const cloudConfig = require('../config/cloud');
const cloudApi = require('./cloud-api');
const auth = require('./auth');
const currency = require('./currency');

const PAYMENT_METHODS = ['微信支付', '支付宝', '现金', '银行卡', '信用卡', '花呗', '云闪付'];

let _cache = { familyId: null, data: [], incomes: [] };

function useCloud() {
  return cloudConfig.USE_CLOUD && cloudApi.isCloudEnabled();
}

function formatCurrency(v) {
  return (v || 0).toFixed(2);
}

function formatDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getSummary(records) {
  const total = records.reduce((s, r) => s + currency.getRecordAmountCny(r), 0);
  const count = records.length;
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const monthRecords = records.filter((r) => r.date >= monthStart);
  const monthTotal = monthRecords.reduce((s, r) => s + currency.getRecordAmountCny(r), 0);
  return { total, count, monthTotal, monthCount: monthRecords.length };
}

function generateId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function getEntryDate() {
  return new Date().toISOString().slice(0, 10);
}

function buildRecord(parsed, source, extras = {}) {
  const session = auth.getSession();
  const entryDate = getEntryDate();
  const now = new Date().toISOString();
  const money = currency.normalizeCurrencyFields(parsed);
  return {
    id: generateId(),
    amount: money.amount,
    amountOriginal: money.amountOriginal,
    currency: money.currency,
    exchangeRate: money.exchangeRate,
    item: parsed.item || '',
    merchant: parsed.merchant || '',
    date: parsed.date || entryDate,
    paymentMethod: parsed.paymentMethod || '未知',
    category: parsed.category || '购物',
    parentCategory: parsed.parentCategory || '日常生活支出',
    note: parsed.note || parsed.rawText || '',
    source,
    createdBy: session?.userId || '',
    createdByName: session?.username || session?.nickName || '未知',
    createdAt: now,
    updatedAt: now
  };
}

function buildIncome(parsed, source) {
  const session = auth.getSession();
  const now = new Date().toISOString();
  const money = currency.normalizeCurrencyFields(parsed);
  return {
    id: generateId(),
    amount: money.amount,
    amountOriginal: money.amountOriginal,
    currency: money.currency,
    exchangeRate: money.exchangeRate,
    description: parsed.description || parsed.item || '',
    date: parsed.date || getEntryDate(),
    receiveMethod: parsed.receiveMethod || '转账',
    incomeCategory: parsed.incomeCategory || '其他',
    note: parsed.note || parsed.rawText || '',
    source,
    createdBy: session?.userId || '',
    createdByName: session?.username || session?.nickName || '未知',
    createdAt: now,
    updatedAt: now
  };
}

async function refreshRecordsAsync(familyId) {
  if (!familyId) return [];
  if (useCloud()) {
    const data = await cloudApi.record.listAll({ familyId });
    _cache.familyId = familyId;
    _cache.data = data.list || [];
    return _cache.data;
  }
  const recordStore = require('./record-store');
  recordStore.migrateLegacyIfNeeded(familyId);
  _cache.familyId = familyId;
  _cache.data = recordStore.loadAll(familyId);
  return _cache.data;
}

async function refreshIncomesAsync(familyId) {
  if (!familyId) return [];
  if (useCloud()) {
    const data = await cloudApi.income.listAll({ familyId });
    _cache.familyId = familyId;
    _cache.incomes = data.list || [];
    return _cache.incomes;
  }
  const incomeStore = require('./income-store');
  _cache.familyId = familyId;
  _cache.incomes = incomeStore.loadAll(familyId);
  return _cache.incomes;
}

function loadRecords(familyId) {
  if (_cache.familyId === familyId && _cache.data) return _cache.data;
  if (!useCloud()) {
    const recordStore = require('./record-store');
    recordStore.migrateLegacyIfNeeded(familyId);
    return recordStore.loadAll(familyId);
  }
  return _cache.data || [];
}

function loadIncomes(familyId) {
  if (_cache.familyId === familyId && _cache.incomes) return _cache.incomes;
  if (!useCloud()) {
    const incomeStore = require('./income-store');
    return incomeStore.loadAll(familyId);
  }
  return _cache.incomes || [];
}

function saveRecords(familyId, records) {
  if (useCloud()) {
    _cache.familyId = familyId;
    _cache.data = records;
    return;
  }
  const recordStore = require('./record-store');
  recordStore.saveAll(familyId, Array.isArray(records) ? records : []);
}

async function appendRecordsAsync(familyId, newRecords, source) {
  if (!familyId || !newRecords?.length) return 0;
  if (useCloud()) {
    await cloudApi.record.batchCreate({ familyId, items: newRecords, source });
    await refreshRecordsAsync(familyId);
    return newRecords.length;
  }
  const recordStore = require('./record-store');
  recordStore.appendRecords(familyId, newRecords);
  await refreshRecordsAsync(familyId);
  try { require('./analysis').invalidateRecordsCache(); } catch (e) { /* ignore */ }
  return newRecords.length;
}

async function appendIncomesAsync(familyId, newRecords, source) {
  if (!familyId || !newRecords?.length) return 0;
  if (useCloud()) {
    await cloudApi.income.batchCreate({ familyId, items: newRecords, source });
    await refreshIncomesAsync(familyId);
    return newRecords.length;
  }
  const incomeStore = require('./income-store');
  incomeStore.appendRecords(familyId, newRecords);
  await refreshIncomesAsync(familyId);
  try { require('./analysis').invalidateRecordsCache(); } catch (e) { /* ignore */ }
  return newRecords.length;
}

async function batchDeleteRecordsAsync(familyId, ids, options = {}) {
  if (useCloud()) {
    const res = await cloudApi.record.batchDelete({ familyId, ids });
    await refreshRecordsAsync(familyId);
    return { deleted: res.deleted, remaining: _cache.data.length };
  }
  const recycle = require('./recycle');
  const recordStore = require('./record-store');
  const result = recordStore.batchDelete(familyId, ids, options);
  if (result.deleted > 0) {
    recycle.moveManyToRecycle(familyId, result.removed, options.userId, options.username);
    await refreshRecordsAsync(familyId);
  }
  return { deleted: result.deleted, remaining: result.remaining };
}

async function getSummaryAsync(familyId, recordType) {
  if (useCloud()) {
    const api = recordType === 'income' ? cloudApi.income : cloudApi.record;
    const s = await api.stats({ familyId });
    return {
      total: s.total,
      count: s.count,
      monthTotal: s.monthTotal,
      monthCount: s.monthCount
    };
  }
  const list = recordType === 'income' ? loadIncomes(familyId) : loadRecords(familyId);
  return getSummary(list);
}

async function batchDeleteIncomesAsync(familyId, ids) {
  if (!familyId || !ids?.length) return { deleted: 0, remaining: 0 };
  if (useCloud()) {
    const res = await cloudApi.income.batchDelete({ familyId, ids });
    await refreshIncomesAsync(familyId);
    return { deleted: res.deleted, remaining: _cache.incomes.length };
  }
  const incomeStore = require('./income-store');
  const result = incomeStore.batchDelete(familyId, ids);
  await refreshIncomesAsync(familyId);
  return { deleted: result.deleted, remaining: result.remaining };
}

function invalidateCache() {
  _cache = { familyId: null, data: [], incomes: [] };
}

module.exports = {
  PAYMENT_METHODS,
  useCloud,
  loadRecords,
  loadIncomes,
  saveRecords,
  refreshRecordsAsync,
  refreshIncomesAsync,
  appendRecordsAsync,
  appendIncomesAsync,
  batchDeleteIncomesAsync,
  batchDeleteRecordsAsync,
  buildRecord,
  buildIncome,
  generateId,
  getEntryDate,
  formatCurrency,
  formatDateTime,
  getSummary,
  getSummaryAsync,
  invalidateCache
};
