const ROLE_OWNER = 'owner';
const ROLE_ADMIN = 'admin';
const ROLE_MEMBER = 'member';

async function getUserByOpenId(db, openId) {
  const res = await db.collection('users').where({ openId }).limit(1).get();
  return res.data[0] || null;
}

async function getMember(db, familyId, userId) {
  const res = await db.collection('members')
    .where({ familyId, userId })
    .limit(1)
    .get();
  return res.data[0] || null;
}

async function getRole(db, openId, familyId) {
  const user = await getUserByOpenId(db, openId);
  if (!user || !familyId) return { user: null, role: null };
  if (user.familyId !== familyId) return { user, role: null };
  const member = await getMember(db, familyId, user.userId);
  return { user, role: member?.role || user.role || null };
}

function canEditRecord(role, record, userId) {
  if (role === ROLE_OWNER || role === ROLE_ADMIN) return true;
  if (role === ROLE_MEMBER) return record.createdBy === userId;
  return false;
}

function canManageCategories(role) {
  return role === ROLE_OWNER || role === ROLE_ADMIN;
}

function canManageFamily(role) {
  return role === ROLE_OWNER;
}

function resolveAnalysisScope(role, scope, selfUserId) {
  if (role === ROLE_MEMBER) {
    return { type: 'member', userId: selfUserId };
  }
  if (scope && scope.type === 'member' && scope.userId) {
    return { type: 'member', userId: scope.userId };
  }
  return { type: 'family' };
}

module.exports = {
  ROLE_OWNER,
  ROLE_ADMIN,
  ROLE_MEMBER,
  getUserByOpenId,
  getMember,
  getRole,
  canEditRecord,
  canManageCategories,
  canManageFamily,
  resolveAnalysisScope
};
