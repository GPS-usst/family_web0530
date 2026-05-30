/**
 * 家庭、成员、加入申请
 */
const FAMILIES_KEY = "hf-families";
const JOIN_REQUESTS_KEY = "hf-join-requests";

const ROLE_OWNER = "owner";
const ROLE_ADMIN = "admin";
const ROLE_MEMBER = "member";

const ROLE_LABELS = {
  owner: "户主",
  admin: "管理员",
  member: "家庭成员",
};

function loadFamilies() {
  try {
    const raw = localStorage.getItem(FAMILIES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveFamilies(families) {
  localStorage.setItem(FAMILIES_KEY, JSON.stringify(families));
}

function loadJoinRequests() {
  try {
    const raw = localStorage.getItem(JOIN_REQUESTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveJoinRequests(requests) {
  localStorage.setItem(JOIN_REQUESTS_KEY, JSON.stringify(requests));
}

function generateFamilyId() {
  return `f-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
}

function generateFamilyCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
  const families = loadFamilies();
  if (families.some((f) => f.code === code)) return generateFamilyCode();
  return code;
}

function getFamilyById(familyId) {
  return loadFamilies().find((f) => f.id === familyId) || null;
}

function getFamilyByCode(code) {
  const c = (code || "").trim().toUpperCase();
  return loadFamilies().find((f) => f.code === c) || null;
}

function getMemberRole(family, userId) {
  const m = family?.members?.find((x) => x.userId === userId);
  return m?.role || null;
}

function createFamily(userId, username, familyName) {
  const families = loadFamilies();
  const family = {
    id: generateFamilyId(),
    code: generateFamilyCode(),
    name: (familyName || "").trim() || `${username}的家庭`,
    createdAt: new Date().toISOString(),
    members: [
      {
        userId,
        username,
        role: ROLE_OWNER,
        joinedAt: new Date().toISOString(),
      },
    ],
  };
  families.push(family);
  saveFamilies(families);
  return family;
}

function requestJoinFamily(familyCode, userId, username) {
  const family = getFamilyByCode(familyCode);
  if (!family) return { ok: false, error: "家庭编号不存在" };
  if (family.members.some((m) => m.userId === userId)) {
    return { ok: false, error: "您已是该家庭成员" };
  }

  const requests = loadJoinRequests();
  const pending = requests.find(
    (r) => r.familyId === family.id && r.userId === userId && r.status === "pending"
  );
  if (pending) return { ok: false, error: "已提交申请，请等待户主审核" };

  requests.push({
    id: `jr-${Date.now()}`,
    familyId: family.id,
    familyCode: family.code,
    userId,
    username,
    status: "pending",
    createdAt: new Date().toISOString(),
  });
  saveJoinRequests(requests);
  return { ok: true, familyName: family.name };
}

function getPendingRequestsForFamily(familyId) {
  return loadJoinRequests().filter((r) => r.familyId === familyId && r.status === "pending");
}

function approveJoinRequest(requestId, approverUserId) {
  const requests = loadJoinRequests();
  const req = requests.find((r) => r.id === requestId);
  if (!req || req.status !== "pending") return { ok: false, error: "申请不存在或已处理" };

  const families = loadFamilies();
  const family = families.find((f) => f.id === req.familyId);
  if (!family) return { ok: false, error: "家庭不存在" };

  if (!family.members.some((m) => m.userId === approverUserId && m.role === ROLE_OWNER)) {
    return { ok: false, error: "仅户主可审核加入申请" };
  }

  if (!family.members.some((m) => m.userId === req.userId)) {
    family.members.push({
      userId: req.userId,
      username: req.username,
      role: ROLE_MEMBER,
      joinedAt: new Date().toISOString(),
    });
    saveFamilies(families);
  }

  req.status = "approved";
  req.resolvedAt = new Date().toISOString();
  saveJoinRequests(requests);

  const users = loadUsers();
  const u = users.find((x) => x.id === req.userId);
  if (u) {
    u.familyId = family.id;
    saveUsers(users);
  }

  return { ok: true, familyId: family.id, role: ROLE_MEMBER };
}

function rejectJoinRequest(requestId, approverUserId) {
  const requests = loadJoinRequests();
  const req = requests.find((r) => r.id === requestId);
  if (!req) return { ok: false, error: "申请不存在" };

  const family = getFamilyById(req.familyId);
  if (!family?.members.some((m) => m.userId === approverUserId && m.role === ROLE_OWNER)) {
    return { ok: false, error: "仅户主可审核" };
  }

  req.status = "rejected";
  req.resolvedAt = new Date().toISOString();
  saveJoinRequests(requests);
  return { ok: true };
}

function setMemberRole(familyId, operatorUserId, targetUserId, newRole) {
  const families = loadFamilies();
  const family = families.find((f) => f.id === familyId);
  if (!family) return { ok: false, error: "家庭不存在" };

  const operator = family.members.find((m) => m.userId === operatorUserId);
  if (!operator || operator.role !== ROLE_OWNER) {
    return { ok: false, error: "仅户主可修改成员角色" };
  }

  const target = family.members.find((m) => m.userId === targetUserId);
  if (!target) return { ok: false, error: "成员不存在" };

  if (newRole === ROLE_OWNER) {
    if (targetUserId !== operatorUserId) {
      return { ok: false, error: "户主身份不可转让给其他成员（测试版仅支持当前户主）" };
    }
  }

  if (target.role === ROLE_OWNER && newRole !== ROLE_OWNER) {
    return { ok: false, error: "每个家庭只能有一名户主" };
  }

  if (newRole === ROLE_OWNER) {
    family.members.forEach((m) => {
      if (m.role === ROLE_OWNER && m.userId !== targetUserId) m.role = ROLE_ADMIN;
    });
  }

  target.role = newRole;
  saveFamilies(families);
  return { ok: true };
}

function removeMember(familyId, operatorUserId, targetUserId) {
  const families = loadFamilies();
  const family = families.find((f) => f.id === familyId);
  if (!family) return { ok: false, error: "家庭不存在" };

  const operator = family.members.find((m) => m.userId === operatorUserId);
  if (!operator || operator.role !== ROLE_OWNER) {
    return { ok: false, error: "仅户主可移除成员" };
  }

  const target = family.members.find((m) => m.userId === targetUserId);
  if (!target) return { ok: false, error: "成员不存在" };
  if (target.role === ROLE_OWNER) return { ok: false, error: "不能移除户主" };

  family.members = family.members.filter((m) => m.userId !== targetUserId);
  saveFamilies(families);

  const users = loadUsers();
  const u = users.find((x) => x.id === targetUserId);
  if (u) {
    u.familyId = null;
    saveUsers(users);
  }

  return { ok: true };
}
