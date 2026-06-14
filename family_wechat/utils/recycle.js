/**
 * 回收站：支持批量移入，避免 N 次读写 storage
 */
const storage = require('./storage');

const RECYCLE_MAX = 100000;
const RECYCLE_RETAIN_MS = 90 * 24 * 60 * 60 * 1000;

function recycleStorageKey(familyId) {
  return `hf-recycle-${familyId}`;
}

function loadRecycle(familyId) {
  return storage.getItem(recycleStorageKey(familyId), []);
}

function saveRecycle(familyId, items) {
  storage.setItem(recycleStorageKey(familyId), items);
}

function purgeRecycleBin(familyId) {
  let items = loadRecycle(familyId);
  const now = Date.now();

  items = items.filter((item) => {
    const deleted = new Date(item.deletedAt).getTime();
    return now - deleted < RECYCLE_RETAIN_MS;
  });

  if (items.length > RECYCLE_MAX) {
    items.sort((a, b) => new Date(a.deletedAt) - new Date(b.deletedAt));
    items = items.slice(items.length - RECYCLE_MAX);
  }

  saveRecycle(familyId, items);
  return items;
}

function wrapRecycleItems(records, deletedBy, deletedByName, deletedAt) {
  const ts = deletedAt || new Date().toISOString();
  const out = new Array(records.length);
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    out[i] = {
      ...r,
      deletedAt: ts,
      deletedBy,
      deletedByName
    };
  }
  return out;
}

function trimRecycleItems(items) {
  if (items.length <= RECYCLE_MAX) return items;
  items.sort((a, b) => new Date(a.deletedAt) - new Date(b.deletedAt));
  return items.slice(items.length - RECYCLE_MAX);
}

/** 批量移入回收站：只读写 storage 各一次 */
function moveManyToRecycle(familyId, records, deletedBy, deletedByName) {
  if (!records || records.length === 0) return 0;
  let items = purgeRecycleBin(familyId);
  const wrapped = wrapRecycleItems(records, deletedBy, deletedByName);
  for (let i = 0; i < wrapped.length; i++) {
    items.push(wrapped[i]);
  }
  items = trimRecycleItems(items);
  saveRecycle(familyId, items);
  return wrapped.length;
}

function moveToRecycle(familyId, record, deletedBy, deletedByName) {
  return moveManyToRecycle(familyId, [record], deletedBy, deletedByName);
}

function restoreFromRecycle(familyId, recycleId) {
  const result = restoreManyFromRecycle(familyId, [recycleId]);
  return result.restored[0] || null;
}

function stripRecycleMeta(item) {
  const { deletedAt, deletedBy, deletedByName, ...record } = item;
  return record;
}

/** 批量恢复：单次读写回收站 */
function restoreManyFromRecycle(familyId, ids, canRestore) {
  const idSet = ids instanceof Set ? ids : new Set(ids || []);
  if (!familyId || idSet.size === 0) {
    return { restored: [], count: 0 };
  }
  purgeRecycleBin(familyId);
  const items = loadRecycle(familyId);
  const restored = [];
  const kept = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (idSet.has(item.id) && (!canRestore || canRestore(item))) {
      restored.push(stripRecycleMeta(item));
    } else {
      kept.push(item);
    }
  }
  saveRecycle(familyId, kept);
  return { restored, count: restored.length };
}

function permanentDeleteRecycle(familyId, recycleId) {
  return permanentDeleteMany(familyId, [recycleId]);
}

/** 批量永久删除：单次读写回收站 */
function permanentDeleteMany(familyId, ids, canDelete) {
  const idSet = ids instanceof Set ? ids : new Set(ids || []);
  if (!familyId || idSet.size === 0) return 0;
  purgeRecycleBin(familyId);
  const items = loadRecycle(familyId);
  let deleted = 0;
  const kept = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (idSet.has(item.id) && (!canDelete || canDelete(item))) {
      deleted += 1;
    } else {
      kept.push(item);
    }
  }
  saveRecycle(familyId, kept);
  return deleted;
}

function getVisibleRecycleItems(familyId) {
  const auth = require('./auth');
  const permissions = require('./permissions');
  const items = purgeRecycleBin(familyId);
  const session = auth.getSession();
  const role = permissions.getCurrentRole();
  const { ROLE_OWNER, ROLE_ADMIN } = require('./family');
  if (role === ROLE_OWNER || role === ROLE_ADMIN) return items;
  return items.filter((i) => i.deletedBy === session?.userId);
}

function useCloud() {
  const cloudConfig = require('../config/cloud');
  const cloudApi = require('./cloud-api');
  return cloudConfig.USE_CLOUD && cloudApi.isCloudEnabled();
}

async function loadRecycleAsync(familyId) {
  if (useCloud()) {
    const cloudApi = require('./cloud-api');
    const data = await cloudApi.recycle.list({ familyId });
    return (data.list || []).map((item) => ({
      id: item.snapshot?.id || item._id,
      _recycleId: item._id,
      recordType: item.recordType || 'expense',
      deletedAt: item.deletedAt,
      deletedBy: item.deletedBy,
      deletedByName: item.deletedByName,
      item: item.snapshot?.item || item.snapshot?.description || '',
      amount: item.snapshot?.amount,
      date: item.snapshot?.date,
      ...item.snapshot
    }));
  }
  return purgeRecycleBin(familyId);
}

async function restoreManyAsync(familyId, ids, canRestore) {
  if (useCloud()) {
    const cloudApi = require('./cloud-api');
    const all = await loadRecycleAsync(familyId);
    const docIds = all
      .filter((i) => ids.includes(i.id) || ids.includes(i._recycleId))
      .filter((i) => !canRestore || canRestore(i))
      .map((i) => i._recycleId);
    const res = await cloudApi.recycle.batchRestore({ familyId, ids: docIds });
    return { restored: [], count: res.restored || 0 };
  }
  return restoreManyFromRecycle(familyId, ids, canRestore);
}

async function permanentDeleteManyAsync(familyId, ids, canDelete) {
  if (useCloud()) {
    const cloudApi = require('./cloud-api');
    const all = await loadRecycleAsync(familyId);
    const docIds = all
      .filter((i) => ids.includes(i.id) || ids.includes(i._recycleId))
      .filter((i) => !canDelete || canDelete(i))
      .map((i) => i._recycleId);
    const res = await cloudApi.recycle.batchPurge({ familyId, ids: docIds });
    return res.purged || 0;
  }
  return permanentDeleteMany(familyId, ids, canDelete);
}

module.exports = {
  moveToRecycle,
  moveManyToRecycle,
  restoreFromRecycle,
  restoreManyFromRecycle,
  permanentDeleteRecycle,
  permanentDeleteMany,
  getVisibleRecycleItems,
  loadRecycleAsync,
  restoreManyAsync,
  permanentDeleteManyAsync,
  useCloud
};
