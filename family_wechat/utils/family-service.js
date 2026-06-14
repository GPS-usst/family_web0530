/**
 * 家庭信息读写：云模式走云函数，本地模式走 wx.storage（family.js）
 */
const auth = require('./auth');
const family = require('./family');
const cloudApi = require('./cloud-api');
const records = require('./records');

function useCloud() {
  return auth.useCloud();
}

function formatJoinedAt(iso) {
  if (!iso) return '-';
  const s = typeof iso === 'string' ? iso : (iso.toISOString ? iso.toISOString() : String(iso));
  return records.formatDateTime(s);
}

function mapMember(m, session) {
  const role = m.role;
  return {
    userId: m.userId,
    username: m.username || m.nickName || '成员',
    role,
    joinedAt: m.joinedAt,
    roleLabel: family.ROLE_LABELS[role] || '',
    joinedAtDisplay: formatJoinedAt(m.joinedAt),
    isOwner: role === family.ROLE_OWNER,
    isSelf: m.userId === session.userId,
    roleOptions: ['admin', 'member'],
    roleOptionLabels: ['管理员', '家庭成员'],
    roleIndex: role === 'admin' ? 0 : 1
  };
}

function mapLocalFamilyPage(fam, session) {
  const role = family.getMemberRole(fam, session.userId);
  return {
    family: fam,
    familyCode: fam.code,
    members: fam.members.map((m) => mapMember(m, session)),
    joinRequests: family.getPendingRequestsForFamily(fam.id).map((r) => ({
      id: r.id,
      username: r.username,
      userId: r.userId
    })),
    roleLabel: family.ROLE_LABELS[role] || ''
  };
}

function mapCloudFamilyPage(info, session) {
  const fam = info.family || {};
  const familyId = fam.familyId || session.familyId;
  const role = session.role || family.ROLE_MEMBER;
  return {
    family: {
      id: familyId,
      name: fam.name || '',
      code: fam.joinCode || fam.code || ''
    },
    familyCode: fam.joinCode || fam.code || '',
    members: (info.members || []).map((m) => mapMember(m, session)),
    joinRequests: (info.pendingRequests || []).map((r) => ({
      id: r._id || r.id,
      username: r.username || r.nickName || '用户',
      userId: r.userId
    })),
    roleLabel: family.ROLE_LABELS[role] || ''
  };
}

async function getFamilyPageDataAsync(familyId) {
  const session = auth.getSession();
  if (!session?.familyId) return null;
  const fid = familyId || session.familyId;

  if (useCloud()) {
    const info = await cloudApi.family.getInfo({ familyId: fid });
    return mapCloudFamilyPage(info, session);
  }

  const fam = family.getFamilyById(fid);
  if (!fam) return null;
  return mapLocalFamilyPage(fam, session);
}

async function approveJoinAsync(requestId) {
  if (useCloud()) {
    await cloudApi.family.approveJoin({ requestId });
    return { ok: true };
  }
  const session = auth.getSession();
  return family.approveJoinRequest(requestId, session.userId);
}

async function rejectJoinAsync(requestId) {
  if (useCloud()) {
    await cloudApi.family.rejectJoin({ requestId });
    return { ok: true };
  }
  const session = auth.getSession();
  return family.rejectJoinRequest(requestId, session.userId);
}

async function setMemberRoleAsync(familyId, targetUserId, newRole) {
  if (useCloud()) {
    await cloudApi.family.updateMember({ familyId, targetUserId, newRole });
    return { ok: true };
  }
  const session = auth.getSession();
  return family.setMemberRole(familyId, session.userId, targetUserId, newRole);
}

async function removeMemberAsync(familyId, targetUserId) {
  if (useCloud()) {
    await cloudApi.family.removeMember({ familyId, targetUserId });
    return { ok: true };
  }
  const session = auth.getSession();
  return family.removeMember(familyId, session.userId, targetUserId);
}

module.exports = {
  useCloud,
  getFamilyPageDataAsync,
  approveJoinAsync,
  rejectJoinAsync,
  setMemberRoleAsync,
  removeMemberAsync
};
