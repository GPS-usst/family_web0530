/**
 * 回收站：3 个月可恢复，超 10 万条 FIFO 清理
 */
const RECYCLE_MAX = 100000;
const RECYCLE_RETAIN_MS = 90 * 24 * 60 * 60 * 1000;

function recycleStorageKey(familyId) {
  return `hf-recycle-${familyId}`;
}

function loadRecycle(familyId) {
  try {
    const raw = localStorage.getItem(recycleStorageKey(familyId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveRecycle(familyId, items) {
  localStorage.setItem(recycleStorageKey(familyId), JSON.stringify(items));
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

function moveToRecycle(familyId, record, deletedBy, deletedByName) {
  purgeRecycleBin(familyId);
  const items = loadRecycle(familyId);
  items.push({
    ...record,
    deletedAt: new Date().toISOString(),
    deletedBy,
    deletedByName,
  });
  saveRecycle(familyId, items);
}

function restoreFromRecycle(familyId, recycleId) {
  const result = restoreManyFromRecycle(familyId, [recycleId]);
  return result.restored[0] || null;
}

function stripRecycleMeta(item) {
  const { deletedAt, deletedBy, deletedByName, ...record } = item;
  return record;
}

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
  const items = purgeRecycleBin(familyId);
  const session = getSession();
  const role = getCurrentRole();
  if (role === ROLE_OWNER || role === ROLE_ADMIN) return items;
  return items.filter((i) => i.deletedBy === session?.userId);
}
