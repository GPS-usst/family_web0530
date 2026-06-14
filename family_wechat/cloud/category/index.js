const cloud = require('wx-server-sdk');
const { ok, err } = require('./common/response');
const { getRole, canManageCategories } = require('./common/permissions');
const expenseDefault = require('./common/categories-default');
const incomeDefault = require('./common/income-categories-default');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

async function get(event, wxContext) {
  const { user, role } = await getRole(db, wxContext.OPENID, event.familyId);
  if (!user || !role) return err(403, '无权限');
  const type = event.type || 'expense';
  const res = await db.collection('category_configs')
    .where({ familyId: event.familyId, type }).limit(1).get();
  if (res.data[0]) return ok(res.data[0]);
  const def = type === 'income' ? incomeDefault : expenseDefault;
  return ok({
    familyId: event.familyId,
    type,
    tree: def.categories,
    rules: def.classifyRules,
    defaults: def.defaults,
    version: def.version
  });
}

async function update(event, wxContext) {
  const { user, role } = await getRole(db, wxContext.OPENID, event.familyId);
  if (!canManageCategories(role)) return err(403, '无权限');
  const type = event.type || 'expense';
  const res = await db.collection('category_configs')
    .where({ familyId: event.familyId, type }).limit(1).get();
  const data = {
    tree: event.tree,
    rules: event.rules,
    defaults: event.defaults,
    version: (event.version || 0) + 1,
    updatedAt: new Date()
  };
  if (res.data[0]) {
    await db.collection('category_configs').doc(res.data[0]._id).update({ data });
  } else {
    await db.collection('category_configs').add({
      data: { familyId: event.familyId, type, ...data }
    });
  }
  return ok(null);
}

async function reset(event, wxContext) {
  const { role } = await getRole(db, wxContext.OPENID, event.familyId);
  if (!canManageCategories(role)) return err(403, '无权限');
  const type = event.type || 'expense';
  const def = type === 'income' ? incomeDefault : expenseDefault;
  return update({
    familyId: event.familyId,
    type,
    tree: def.categories,
    rules: def.classifyRules,
    defaults: def.defaults,
    version: def.version
  }, wxContext);
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const { action } = event || {};
  try {
    const handlers = { get, update, reset };
    if (!handlers[action]) return err(400, 'unknown action');
    return await handlers[action](event, wxContext);
  } catch (e) {
    console.error('category error', e);
    return err(500, e.message || 'internal error');
  }
};
