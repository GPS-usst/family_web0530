const cloud = require('wx-server-sdk');
const { ok, err } = require('./common/response');
const { genId } = require('./common/id-gen');
const { getUserByOpenId } = require('./common/permissions');
const { ensureCollections } = require('./common/db-init');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

async function login(event, wxContext) {
  await ensureCollections(db);
  const openId = wxContext.OPENID;
  if (!openId) return err(403, '无法获取 OpenID');
  const now = new Date();
  const nickName = event.nickName || '微信用户';
  const avatarUrl = event.avatarUrl || '';

  let user = await getUserByOpenId(db, openId);
  if (!user) {
    const userId = genId('u');
    const doc = {
      openId,
      userId,
      nickName,
      avatarUrl,
      familyId: '',
      role: '',
      createdAt: now,
      updatedAt: now
    };
    const addRes = await db.collection('users').add({ data: doc });
    user = { _id: addRes._id, ...doc };
  } else {
    await db.collection('users').doc(user._id).update({
      data: { nickName, avatarUrl, updatedAt: now }
    });
    user.nickName = nickName;
    user.avatarUrl = avatarUrl;
  }

  return ok({
    openId: user.openId,
    userId: user.userId,
    nickName: user.nickName,
    avatarUrl: user.avatarUrl,
    familyId: user.familyId || '',
    role: user.role || ''
  });
}

async function getProfile(event, wxContext) {
  const openId = wxContext.OPENID;
  const user = await getUserByOpenId(db, openId);
  if (!user) return err(404, '用户不存在');
  return ok({
    openId: user.openId,
    userId: user.userId,
    nickName: user.nickName,
    avatarUrl: user.avatarUrl,
    familyId: user.familyId || '',
    role: user.role || ''
  });
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const { action } = event || {};
  try {
    if (action === 'login') return await login(event, wxContext);
    if (action === 'getProfile') return await getProfile(event, wxContext);
    return err(400, 'unknown action');
  } catch (e) {
    console.error('auth error', e);
    return err(500, e.message || 'internal error');
  }
};
