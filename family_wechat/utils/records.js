/**
 * 消费记录门面：v2.0 委托 data-source，保留原 API 签名
 */
const ds = require('./data-source');
const auth = require('./auth');

function loadRecords(familyId) {
  return ds.loadRecords(familyId);
}

function saveRecords(familyId, records) {
  return ds.saveRecords(familyId, records);
}

function appendRecords(familyId, newRecords) {
  if (ds.useCloud()) {
    return ds.appendRecordsAsync(familyId, newRecords).then((n) => n);
  }
  const recordStore = require('./record-store');
  recordStore.appendRecords(familyId, newRecords);
  try { require('./analysis').invalidateRecordsCache(); } catch (e) { /* ignore */ }
  return newRecords.length;
}

function batchDeleteRecords(familyId, ids, options) {
  if (ds.useCloud()) {
    return ds.batchDeleteRecordsAsync(familyId, ids, options);
  }
  const recycle = require('./recycle');
  const recordStore = require('./record-store');
  const result = recordStore.batchDelete(familyId, ids, options);
  if (result.deleted > 0) {
    recycle.moveManyToRecycle(familyId, result.removed, options.userId, options.username);
    try { require('./analysis').invalidateRecordsCache(); } catch (e) { /* ignore */ }
  }
  return { deleted: result.deleted, remaining: result.remaining };
}

function batchDeleteRecordsAsync(familyId, ids, options) {
  if (ds.useCloud()) {
    return ds.batchDeleteRecordsAsync(familyId, ids, options);
  }
  return Promise.resolve(batchDeleteRecords(familyId, ids, options));
}

function batchRestoreFromRecycle(familyId, ids, options) {
  const recycle = require('./recycle');
  const result = recycle.restoreManyFromRecycle(familyId, ids, options.canRestore);
  if (result.count > 0) {
    if (ds.useCloud()) {
      return ds.refreshRecordsAsync(familyId).then(() => ({
        restored: result.count,
        remaining: ds.loadRecords(familyId).length
      }));
    }
    ds.appendRecordsAsync(familyId, result.restored);
    return { restored: result.count, remaining: ds.loadRecords(familyId).length };
  }
  return { restored: 0, remaining: ds.loadRecords(familyId).length };
}

function batchRestoreFromRecycleAsync(familyId, ids, options) {
  return Promise.resolve(batchRestoreFromRecycle(familyId, ids, options));
}

module.exports = {
  PAYMENT_METHODS: ds.PAYMENT_METHODS,
  loadRecords,
  saveRecords,
  batchDeleteRecords,
  batchDeleteRecordsAsync,
  appendRecords,
  batchRestoreFromRecycle,
  batchRestoreFromRecycleAsync,
  buildRecord: ds.buildRecord,
  buildIncome: ds.buildIncome,
  generateId: ds.generateId,
  getEntryDate: ds.getEntryDate,
  formatCurrency: ds.formatCurrency,
  formatDateTime: ds.formatDateTime,
  getSummary: ds.getSummary,
  getSummaryAsync: ds.getSummaryAsync,
  refreshRecordsAsync: ds.refreshRecordsAsync,
  refreshIncomesAsync: ds.refreshIncomesAsync,
  loadIncomes: ds.loadIncomes,
  appendRecordsAsync: ds.appendRecordsAsync,
  appendIncomesAsync: ds.appendIncomesAsync,
  batchDeleteIncomesAsync: ds.batchDeleteIncomesAsync,
  useCloud: ds.useCloud,
  recordsStorageKey: (familyId) => (familyId ? `hf-records-${familyId}-v3` : null)
};
