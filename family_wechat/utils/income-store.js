/**
 * 本地收入记录存储（非云模式）
 */
const storage = require('./storage');

function storageKey(familyId) {
  return familyId ? `hf-incomes-${familyId}` : null;
}

function loadAll(familyId) {
  const key = storageKey(familyId);
  if (!key) return [];
  const data = storage.getItem(key, []);
  return Array.isArray(data) ? data : [];
}

function saveAll(familyId, records) {
  const key = storageKey(familyId);
  if (!key) return;
  storage.setItem(key, Array.isArray(records) ? records : []);
}

function appendRecords(familyId, newRecords) {
  if (!familyId || !newRecords?.length) return 0;
  const list = loadAll(familyId);
  list.push(...newRecords);
  saveAll(familyId, list);
  return newRecords.length;
}

function batchDelete(familyId, ids) {
  const idSet = ids instanceof Set ? ids : new Set(ids || []);
  if (!familyId || idSet.size === 0) {
    return { deleted: 0, removed: [], remaining: loadAll(familyId).length };
  }
  const list = loadAll(familyId);
  const removed = [];
  const kept = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (idSet.has(r.id)) removed.push(r);
    else kept.push(r);
  }
  saveAll(familyId, kept);
  return { deleted: removed.length, removed, remaining: kept.length };
}

module.exports = {
  loadAll,
  saveAll,
  appendRecords,
  batchDelete
};
