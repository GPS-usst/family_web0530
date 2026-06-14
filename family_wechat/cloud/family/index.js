const cloud = require('wx-server-sdk');
const { ok, err } = require('./common/response');
const { genId, genJoinCode } = require('./common/id-gen');
const {
  ROLE_OWNER,
  ROLE_MEMBER,
  getUserByOpenId,
  getRole,
  canManageFamily
} = require('./common/permissions');
const expenseDefault = require('./common/categories-default');
const incomeDefault = require('./common/income-categories-default');
const { ensureCollections } = require('./common/db-init');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

async function ensureUniqueJoinCode() {
  for (let i = 0; i < 8; i++) {
    const code = genJoinCode();
    const res = await db.collection('families').where({ joinCode: code }).limit(1).get();
    if (!res.data.length) return code;
  }
  return genJoinCode() + Math.random().toString(36).slice(2, 4);
}

async function initCategoryConfigs(familyId) {
  const now = new Date();
  await db.collection('category_configs').add({
    data: {
      familyId,
      type: 'expense',
      tree: expenseDefault.categories,
      rules: expenseDefault.classifyRules,
      defaults: expenseDefault.defaults,
      version: expenseDefault.version,
      updatedAt: now
    }
  });
  await db.collection('category_configs').add({
    data: {
      familyId,
      type: 'income',
      tree: incomeDefault.categories,
      rules: incomeDefault.classifyRules,
      defaults: incomeDefault.defaults,
      version: incomeDefault.version,
      updatedAt: now
    }
  });
}

async function create(event, wxContext) {
  await ensureCollections(db);
  const user = await getUserByOpenId(db, wxContext.OPENID);
  if (!user) return err(403, '请先登录');
  if (user.familyId) return err(409, '您已加入家庭');

  const familyId = genId('f');
  const joinCode = await ensureUniqueJoinCode();
  const name = (event.name || '').trim() || `${user.nickName || '我'}的家庭`;
  const now = new Date();

  await db.collection('families').add({
    data: { familyId, name, joinCode, ownerId: user.userId, createdAt: now }
  });
  await db.collection('members').add({
    data: {
      familyId,
      userId: user.userId,
      nickName: user.nickName,
      role: ROLE_OWNER,
      joinedAt: now
    }
  });
  await db.collection('users').doc(user._id).update({
    data: { familyId, role: ROLE_OWNER, updatedAt: now }
  });
  await initCategoryConfigs(familyId);

  return ok({ familyId, joinCode, name });
}

async function requestJoin(event, wxContext) {
  await ensureCollections(db);
  const user = await getUserByOpenId(db, wxContext.OPENID);
  if (!user) return err(403, '请先登录');
  if (user.familyId) return err(409, '您已加入家庭');

  const joinCode = (event.joinCode || '').trim().toUpperCase();
  const famRes = await db.collection('families').where({ joinCode }).limit(1).get();
  const family = famRes.data[0];
  if (!family) return err(404, '家庭编号不存在');

  const pending = await db.collection('join_requests')
    .where({ familyId: family.familyId, userId: user.userId, status: 'pending' })
    .limit(1).get();
  if (pending.data.length) return err(409, '已提交申请，请等待户主审核');

  const memberCheck = await db.collection('members')
    .where({ familyId: family.familyId, userId: user.userId }).limit(1).get();
  if (memberCheck.data.length) return err(409, '您已是该家庭成员');

  await db.collection('join_requests').add({
    data: {
      familyId: family.familyId,
      userId: user.userId,
      nickName: user.nickName,
      status: 'pending',
      requestedAt: new Date()
    }
  });
  return ok({ familyName: family.name });
}

async function approveJoin(event, wxContext) {
  const user = await getUserByOpenId(db, wxContext.OPENID);
  if (!canManageFamily(user?.role)) return err(403, '仅户主可审核');
  if (!user?.familyId) return err(403, '无权限');

  const reqRes = await db.collection('join_requests').doc(event.requestId).get();
  const req = reqRes.data;
  if (!req || req.status !== 'pending') return err(404, '申请不存在或已处理');
  if (req.familyId !== user.familyId) return err(403, '无权限');

  const now = new Date();
  await db.collection('members').add({
    data: {
      familyId: req.familyId,
      userId: req.userId,
      nickName: req.nickName,
      role: ROLE_MEMBER,
      joinedAt: now
    }
  });
  await db.collection('join_requests').doc(event.requestId).update({
    data: { status: 'approved', resolvedAt: now }
  });

  const applicant = await db.collection('users').where({ userId: req.userId }).limit(1).get();
  if (applicant.data[0]) {
    await db.collection('users').doc(applicant.data[0]._id).update({
      data: { familyId: req.familyId, role: ROLE_MEMBER, updatedAt: now }
    });
  }
  return ok({ familyId: req.familyId, role: ROLE_MEMBER });
}

async function rejectJoin(event, wxContext) {
  const user = await getUserByOpenId(db, wxContext.OPENID);
  if (!canManageFamily(user?.role)) return err(403, '仅户主可审核');
  if (!user?.familyId) return err(403, '无权限');

  const reqRes = await db.collection('join_requests').doc(event.requestId).get();
  const req = reqRes.data;
  if (!req || req.status !== 'pending') return err(404, '申请不存在或已处理');
  if (req.familyId !== user.familyId) return err(403, '无权限');

  await db.collection('join_requests').doc(event.requestId).update({
    data: { status: 'rejected', resolvedAt: new Date() }
  });
  return ok(null);
}

async function getInfo(event, wxContext) {
  const familyId = event.familyId;
  if (!familyId) return err(400, '缺少 familyId');

  const { user, role } = await getRole(db, wxContext.OPENID, familyId);
  if (!user || !role) return err(403, '无权限');

  const famRes = await db.collection('families').where({ familyId }).limit(1).get();
  const family = famRes.data[0];
  if (!family) return err(404, '家庭不存在');

  const membersRes = await db.collection('members').where({ familyId }).get();
  const pendingRes = await db.collection('join_requests')
    .where({ familyId, status: 'pending' }).get();

  return ok({
    family,
    members: membersRes.data,
    pendingRequests: pendingRes.data
  });
}

async function updateMember(event, wxContext) {
  const user = await getUserByOpenId(db, wxContext.OPENID);
  if (!canManageFamily(user?.role)) return err(403, '仅户主可修改成员');
  const { familyId, targetUserId, newRole } = event;
  if (!familyId || familyId !== user.familyId) return err(403, '无权限');
  if (newRole === ROLE_OWNER && targetUserId !== user.userId) {
    return err(400, '户主身份不可转让');
  }
  const memRes = await db.collection('members')
    .where({ familyId, userId: targetUserId }).limit(1).get();
  const mem = memRes.data[0];
  if (!mem) return err(404, '成员不存在');
  if (mem.role === ROLE_OWNER && newRole !== ROLE_OWNER) {
    return err(400, '每个家庭只能有一名户主');
  }
  await db.collection('members').doc(mem._id).update({ data: { role: newRole } });
  const uRes = await db.collection('users').where({ userId: targetUserId }).limit(1).get();
  if (uRes.data[0]) {
    await db.collection('users').doc(uRes.data[0]._id).update({ data: { role: newRole } });
  }
  return ok(null);
}

async function removeMember(event, wxContext) {
  const user = await getUserByOpenId(db, wxContext.OPENID);
  if (!canManageFamily(user?.role)) return err(403, '仅户主可移除成员');
  const { familyId, targetUserId } = event;
  if (!familyId || familyId !== user.familyId) return err(403, '无权限');
  const memRes = await db.collection('members')
    .where({ familyId, userId: targetUserId }).limit(1).get();
  const mem = memRes.data[0];
  if (!mem) return err(404, '成员不存在');
  if (mem.role === ROLE_OWNER) return err(400, '不能移除户主');
  await db.collection('members').doc(mem._id).remove();
  const uRes = await db.collection('users').where({ userId: targetUserId }).limit(1).get();
  if (uRes.data[0]) {
    await db.collection('users').doc(uRes.data[0]._id).update({
      data: { familyId: '', role: '', updatedAt: new Date() }
    });
  }
  return ok(null);
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const { action } = event || {};
  try {
    const handlers = {
      create, requestJoin, approveJoin, rejectJoin,
      getInfo, updateMember, removeMember
    };
    if (!handlers[action]) return err(400, 'unknown action');
    return await handlers[action](event, wxContext);
  } catch (e) {
    console.error('family error', e);
    return err(500, e.message || 'internal error');
  }
};
