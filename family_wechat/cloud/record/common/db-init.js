/**
 * 云数据库集合自动初始化（云函数内调用 createCollection）
 */
const ALL_COLLECTIONS = [
  'users',
  'families',
  'members',
  'join_requests',
  'category_configs',
  'expenses',
  'incomes',
  'recycle',
  'analysis_cache'
];

function isCollectionExistsError(e) {
  const code = e.errCode || e.errorCode;
  const msg = String(e.message || e.errMsg || e.errMsg || '');
  return (
    code === -501001
    || /already exist|已存在|ResourceAlreadyExist|DATABASE_COLLECTION_ALREADY_EXIST|Table exist/i.test(msg)
  );
}

async function ensureCollection(db, name) {
  try {
    await db.createCollection(name);
  } catch (e) {
    if (isCollectionExistsError(e)) return;
    throw e;
  }
}

async function ensureCollections(db, names) {
  const list = names || ALL_COLLECTIONS;
  for (let i = 0; i < list.length; i++) {
    await ensureCollection(db, list[i]);
  }
}

module.exports = {
  ALL_COLLECTIONS,
  ensureCollection,
  ensureCollections
};
