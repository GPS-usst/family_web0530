const cloud = require('wx-server-sdk');
const { ok, err } = require('./common/response');
const { getRole, ROLE_OWNER, ROLE_ADMIN } = require('./common/permissions');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

async function assertMember(openId, familyId) {
  const { user, role } = await getRole(db, openId, familyId);
  if (!user || !role) return { error: err(403, '无权限') };
  return { user, role };
}

function canManageItem(role, item, userId) {
  if (role === ROLE_OWNER || role === ROLE_ADMIN) return true;
  return item.deletedBy === userId;
}

async function list(event, wxContext) {
  const auth = await assertMember(wxContext.OPENID, event.familyId);
  if (auth.error) return auth.error;
  const res = await db.collection('recycle')
    .where({ familyId: event.familyId })
    .orderBy('deletedAt', 'desc')
    .limit(500)
    .get();
  const items = res.data.filter((item) => canManageItem(auth.role, item, auth.user.userId));
  return ok({ list: items, total: items.length });
}

async function restore(event, wxContext) {
  return batchRestore(event, wxContext);
}

async function batchRestore(event, wxContext) {
  const auth = await assertMember(wxContext.OPENID, event.familyId);
  if (auth.error) return auth.error;
  const ids = event.ids || [];
  let restored = 0;
  for (const docId of ids) {
    const docRes = await db.collection('recycle').doc(docId).get();
    const item = docRes.data;
    if (!item || item.familyId !== event.familyId) continue;
    if (!canManageItem(auth.role, item, auth.user.userId)) continue;
    const snap = item.snapshot;
    const col = item.recordType === 'income' ? 'incomes' : 'expenses';
    const { _id, ...data } = snap;
    data.updatedAt = new Date().toISOString();
    await db.collection(col).add({ data });
    await db.collection('recycle').doc(docId).remove();
    restored++;
  }
  if (restored) {
    try {
      await db.collection('analysis_cache').where({ familyId: event.familyId }).remove();
    } catch (e) { /* ignore */ }
  }
  return ok({ restored });
}

async function batchPurge(event, wxContext) {
  const auth = await assertMember(wxContext.OPENID, event.familyId);
  if (auth.error) return auth.error;
  let purged = 0;
  for (const docId of event.ids || []) {
    const docRes = await db.collection('recycle').doc(docId).get();
    const item = docRes.data;
    if (!item || item.familyId !== event.familyId || !canManageItem(auth.role, item, auth.user.userId)) continue;
    await db.collection('recycle').doc(docId).remove();
    purged++;
  }
  return ok({ purged });
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const { action } = event || {};
  try {
    const handlers = { list, restore, batchRestore, batchPurge };
    if (!handlers[action]) return err(400, 'unknown action');
    return await handlers[action](event, wxContext);
  } catch (e) {
    console.error('recycle error', e);
    return err(500, e.message || 'internal error');
  }
};
