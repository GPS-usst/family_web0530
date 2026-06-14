/**
 * 分片记录存储 v4：降低批量读写时的内存峰值
 */
const storage = require('./storage');

const SHARD_SIZE = 400;
const LEGACY_SUFFIX = '-v3';
const META_SUFFIX = '-meta-v4';
const SHARD_PREFIX = '-s-v4-';

function legacyKey(familyId) {
  return familyId ? `hf-records-${familyId}${LEGACY_SUFFIX}` : null;
}

function metaKey(familyId) {
  return familyId ? `hf-records-${familyId}${META_SUFFIX}` : null;
}

function shardKey(familyId, index) {
  return familyId ? `hf-records-${familyId}${SHARD_PREFIX}${index}` : null;
}

function loadMeta(familyId) {
  const key = metaKey(familyId);
  if (!key) return null;
  const meta = storage.getItem(key, null);
  return meta && meta.version === 4 ? meta : null;
}

function saveMeta(familyId, meta) {
  storage.setItem(metaKey(familyId), meta);
}

function loadShard(familyId, index) {
  const data = storage.getItem(shardKey(familyId, index), []);
  return Array.isArray(data) ? data : [];
}

function saveShard(familyId, index, records) {
  const key = shardKey(familyId, index);
  if (!key) return;
  if (!records || records.length === 0) {
    storage.removeItem(key);
    if (_shardCache[familyId]) delete _shardCache[familyId].shards[index];
    return;
  }
  storage.setItem(key, records);
  if (_shardCache[familyId]) _shardCache[familyId].shards[index] = records;
}

/** 内存分片缓存，避免分析时重复 JSON 解析 */
const _shardCache = {};

function invalidateShardCache(familyId) {
  if (familyId) delete _shardCache[familyId];
  else Object.keys(_shardCache).forEach((id) => delete _shardCache[id]);
}

function loadShardCached(familyId, index) {
  if (!familyId) return [];
  let bucket = _shardCache[familyId];
  if (!bucket) {
    bucket = { shards: {} };
    _shardCache[familyId] = bucket;
  }
  if (bucket.shards[index]) return bucket.shards[index];
  const data = loadShard(familyId, index);
  bucket.shards[index] = data;
  return data;
}

function forEachShard(familyId, fn) {
  if (!familyId || typeof fn !== 'function') return 0;
  migrateLegacyIfNeeded(familyId);
  const meta = loadMeta(familyId);
  if (!meta || meta.shardCount === 0) return 0;
  for (let i = 0; i < meta.shardCount; i++) {
    fn(loadShardCached(familyId, i), i);
  }
  return meta.shardCount;
}

function getShardMeta(familyId) {
  if (!familyId) return { shardCount: 0, total: 0 };
  migrateLegacyIfNeeded(familyId);
  const meta = loadMeta(familyId);
  return meta || { shardCount: 0, total: 0 };
}

function removeTrailingShards(familyId, shardCount) {
  for (let i = shardCount - 1; i >= 0; i--) {
    if (loadShard(familyId, i).length > 0) return i + 1;
    storage.removeItem(shardKey(familyId, i));
  }
  return 0;
}

function migrateLegacyIfNeeded(familyId) {
  const legKey = legacyKey(familyId);
  if (!legKey) return;
  const legacy = storage.getItem(legKey, null);
  if (!legacy || !Array.isArray(legacy)) return;
  saveAll(familyId, legacy);
  storage.removeItem(legKey);
}

function saveAll(familyId, allRecords) {
  if (!familyId) return;
  invalidateShardCache(familyId);
  const list = Array.isArray(allRecords) ? allRecords : [];
  const oldMeta = loadMeta(familyId);
  const prevShards = oldMeta?.shardCount || 0;

  if (list.length === 0) {
    for (let i = 0; i < prevShards; i++) {
      storage.removeItem(shardKey(familyId, i));
    }
    saveMeta(familyId, { version: 4, shardSize: SHARD_SIZE, total: 0, shardCount: 0 });
    return;
  }

  const shardCount = Math.ceil(list.length / SHARD_SIZE);
  for (let i = 0; i < shardCount; i++) {
    saveShard(familyId, i, list.slice(i * SHARD_SIZE, (i + 1) * SHARD_SIZE));
  }
  for (let i = shardCount; i < prevShards; i++) {
    storage.removeItem(shardKey(familyId, i));
  }

  saveMeta(familyId, {
    version: 4,
    shardSize: SHARD_SIZE,
    total: list.length,
    shardCount
  });
}

function loadAll(familyId) {
  if (!familyId) return [];
  migrateLegacyIfNeeded(familyId);
  const meta = loadMeta(familyId);
  if (!meta || meta.shardCount === 0) return [];

  const out = [];
  for (let i = 0; i < meta.shardCount; i++) {
    const shard = loadShard(familyId, i);
    for (let j = 0; j < shard.length; j++) {
      out.push(shard[j]);
    }
  }
  return out;
}

/**
 * 按分片批量删除：峰值内存 ≈ 单分片(400条) + 待回收列表
 */
function batchDelete(familyId, ids, options = {}) {
  const idSet = ids instanceof Set ? ids : new Set(ids || []);
  const canDelete = options.canDelete || (() => true);

  if (!familyId || idSet.size === 0) {
    return { deleted: 0, removed: [], remaining: loadAll(familyId).length };
  }

  invalidateShardCache(familyId);

  migrateLegacyIfNeeded(familyId);
  const meta = loadMeta(familyId);

  if (!meta || meta.shardCount === 0) {
    return { deleted: 0, removed: [], remaining: 0 };
  }

  const removed = [];
  let totalKept = 0;

  for (let i = 0; i < meta.shardCount; i++) {
    const shard = loadShard(familyId, i);
    let write = 0;
    for (let j = 0; j < shard.length; j++) {
      const r = shard[j];
      if (idSet.has(r.id) && canDelete(r)) {
        removed.push(r);
      } else {
        shard[write++] = r;
      }
    }
    shard.length = write;
    totalKept += write;
    saveShard(familyId, i, shard);
  }

  const newShardCount = removeTrailingShards(familyId, meta.shardCount);
  saveMeta(familyId, {
    version: 4,
    shardSize: SHARD_SIZE,
    total: totalKept,
    shardCount: newShardCount
  });

  return { deleted: removed.length, removed, remaining: totalKept };
}

/** 追加记录（批量恢复时使用，按分片写入避免全量加载） */
function appendRecords(familyId, newRecords) {
  if (!familyId || !newRecords?.length) return;
  invalidateShardCache(familyId);
  migrateLegacyIfNeeded(familyId);
  const meta = loadMeta(familyId);
  if (!meta || meta.shardCount === 0) {
    saveAll(familyId, newRecords);
    return;
  }
  let remaining = newRecords.slice();
  const lastIdx = meta.shardCount - 1;
  let lastShard = loadShard(familyId, lastIdx);
  if (lastShard.length < SHARD_SIZE) {
    const space = SHARD_SIZE - lastShard.length;
    const chunk = remaining.slice(0, space);
    saveShard(familyId, lastIdx, lastShard.concat(chunk));
    remaining = remaining.slice(chunk.length);
  }
  let nextIdx = meta.shardCount;
  while (remaining.length > 0) {
    saveShard(familyId, nextIdx, remaining.slice(0, SHARD_SIZE));
    remaining = remaining.slice(SHARD_SIZE);
    nextIdx += 1;
  }
  const newTotal = meta.total + newRecords.length;
  saveMeta(familyId, {
    version: 4,
    shardSize: SHARD_SIZE,
    total: newTotal,
    shardCount: nextIdx
  });
}

module.exports = {
  SHARD_SIZE,
  loadAll,
  saveAll,
  saveShard,
  batchDelete,
  appendRecords,
  forEachShard,
  getShardMeta,
  loadShardCached,
  invalidateShardCache,
  migrateLegacyIfNeeded
};
