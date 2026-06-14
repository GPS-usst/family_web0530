const cloud = require('wx-server-sdk');
const { ok, err } = require('./common/response');
const { genId } = require('./common/id-gen');
const { getRole, canEditRecord } = require('./common/permissions');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const COLLECTION = 'expenses';
const BATCH_LIMIT = 200;

async function assertFamilyMember(openId, familyId) {
  const { user, role } = await getRole(db, openId, familyId);
  if (!user || !role) return { error: err(403, '无权限') };
  return { user, role };
}

async function invalidateCache(familyId) {
  try {
    await db.collection('analysis_cache').where({ familyId }).remove();
  } catch (e) { /* ignore */ }
}

function normalizeRecord(item, user, familyId, source) {
  const now = new Date().toISOString();
  return {
    id: item.id || genId('r'),
    familyId,
    recordType: 'expense',
    amount: Number(item.amount) || 0,
    amountOriginal: Number(item.amountOriginal ?? item.amount) || 0,
    currency: item.currency || 'CNY',
    exchangeRate: Number(item.exchangeRate) || 1,
    date: item.date || now.slice(0, 10),
    note: item.note || '',
    source: source || item.source || 'text',
    item: item.item || '',
    merchant: item.merchant || '',
    paymentMethod: item.paymentMethod || '未知',
    category: item.category || '购物',
    parentCategory: item.parentCategory || '日常生活支出',
    createdBy: user.userId,
    createdByName: user.nickName || '未知',
    createdAt: now,
    updatedAt: now
  };
}

async function batchCreate(event, wxContext) {
  const { familyId, items, source } = event;
  const auth = await assertFamilyMember(wxContext.OPENID, familyId);
  if (auth.error) return auth.error;
  if (!items?.length) return err(400, '无记录');

  const docs = items.slice(0, BATCH_LIMIT).map((item) =>
    normalizeRecord(item, auth.user, familyId, source)
  );
  for (const doc of docs) {
    await db.collection(COLLECTION).add({ data: doc });
  }
  await invalidateCache(familyId);
  return ok({ count: docs.length });
}

async function list(event, wxContext) {
  const { familyId, skip = 0, limit = 50, keyword, dateFrom, dateTo, createdBy } = event;
  const auth = await assertFamilyMember(wxContext.OPENID, familyId);
  if (auth.error) return auth.error;

  let query = { familyId };
  if (dateFrom) query.date = _.gte(dateFrom);
  if (dateTo) {
    query.date = query.date ? _.and(query.date, _.lte(dateTo)) : _.lte(dateTo);
  }
  if (createdBy) query.createdBy = createdBy;

  const where = db.collection(COLLECTION).where(query);
  const countRes = await where.count();
  const total = countRes.total;

  let listRes = await where.orderBy('date', 'desc')
    .skip(skip).limit(Math.min(limit, 100)).get();
  let list = listRes.data;

  if (keyword) {
    const kw = keyword.toLowerCase();
    list = list.filter((r) =>
      [r.item, r.merchant, r.category, r.parentCategory, r.note]
        .some((f) => String(f || '').toLowerCase().includes(kw))
    );
  }

  return ok({ list, total, hasMore: skip + list.length < total });
}

async function listAll(event, wxContext) {
  const all = [];
  let skip = 0;
  const limit = 500;
  while (true) {
    const res = await list({ ...event, skip, limit }, wxContext);
    if (res.code !== 0) return res;
    all.push(...(res.data.list || []));
    if (!res.data.hasMore) break;
    skip += limit;
    if (skip > 20000) break;
  }
  return ok({ list: all, total: all.length, hasMore: false });
}

async function get(event, wxContext) {
  const auth = await assertFamilyMember(wxContext.OPENID, event.familyId);
  if (auth.error) return auth.error;
  const res = await db.collection(COLLECTION).where({
    familyId: event.familyId,
    id: event.id
  }).limit(1).get();
  if (!res.data[0]) return err(404, '记录不存在');
  return ok(res.data[0]);
}

async function update(event, wxContext) {
  const auth = await assertFamilyMember(wxContext.OPENID, event.familyId);
  if (auth.error) return auth.error;
  const res = await db.collection(COLLECTION).where({
    familyId: event.familyId,
    id: event.id
  }).limit(1).get();
  const record = res.data[0];
  if (!record) return err(404, '记录不存在');
  if (!canEditRecord(auth.role, record, auth.user.userId)) return err(403, '无权限');

  const patch = { ...event.patch, updatedAt: new Date().toISOString() };
  delete patch.id;
  delete patch.familyId;
  delete patch.createdBy;
  await db.collection(COLLECTION).doc(record._id).update({ data: patch });
  await invalidateCache(event.familyId);
  return ok(null);
}

async function deleteOne(event, wxContext) {
  return batchDelete({ ...event, ids: [event.id] }, wxContext);
}

async function batchDelete(event, wxContext) {
  const auth = await assertFamilyMember(wxContext.OPENID, event.familyId);
  if (auth.error) return auth.error;
  const ids = (event.ids || []).slice(0, BATCH_LIMIT);
  let deleted = 0;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 90 * 86400000);

  for (const id of ids) {
    const res = await db.collection(COLLECTION).where({
      familyId: event.familyId,
      id
    }).limit(1).get();
    const record = res.data[0];
    if (!record) continue;
    if (!canEditRecord(auth.role, record, auth.user.userId)) continue;
    await db.collection('recycle').add({
      data: {
        familyId: event.familyId,
        recordType: 'expense',
        snapshot: record,
        deletedBy: auth.user.userId,
        deletedByName: auth.user.nickName,
        deletedAt: now,
        expiresAt
      }
    });
    await db.collection(COLLECTION).doc(record._id).remove();
    deleted++;
  }
  if (deleted) await invalidateCache(event.familyId);
  return ok({ deleted });
}

async function batchUpdate(event, wxContext) {
  const auth = await assertFamilyMember(wxContext.OPENID, event.familyId);
  if (auth.error) return auth.error;
  const ids = (event.ids || []).slice(0, BATCH_LIMIT);
  const patch = event.patch || {};
  let updated = 0;
  for (const id of ids) {
    const res = await update({
      familyId: event.familyId,
      id,
      patch
    }, wxContext);
    if (res.code === 0) updated++;
  }
  return ok({ updated });
}

async function stats(event, wxContext) {
  const res = await listAll({ familyId: event.familyId }, wxContext);
  if (res.code !== 0) return res;
  const records = res.data.list || [];
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const monthRecords = records.filter((r) => r.date >= monthStart);
  const monthTotal = monthRecords.reduce((s, r) => s + (r.amount || 0), 0);
  const total = records.reduce((s, r) => s + (r.amount || 0), 0);
  return ok({
    count: records.length,
    monthCount: monthRecords.length,
    monthTotal,
    total
  });
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const { action } = event || {};
  try {
    const handlers = {
      batchCreate, list, listAll, get, update,
      delete: deleteOne, batchDelete, batchUpdate, stats
    };
    if (!handlers[action]) return err(400, 'unknown action');
    return await handlers[action](event, wxContext);
  } catch (e) {
    console.error('record error', e);
    return err(500, e.message || 'internal error');
  }
};
