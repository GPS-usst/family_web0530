const auth = require('./auth');
const family = require('./family');
const { ROLE_OWNER, ROLE_ADMIN, ROLE_MEMBER } = require('./family');

function getCurrentRole() {
  const session = auth.getSession();
  if (!session?.familyId) return null;
  if (auth.useCloud() && session.role) return session.role;
  const fam = family.getFamilyById(session.familyId);
  return family.getMemberRole(fam, session.userId);
}

function canViewAll() {
  const role = getCurrentRole();
  return role === ROLE_OWNER || role === ROLE_ADMIN || role === ROLE_MEMBER;
}

function canEntry() {
  return canViewAll();
}

function canEditRecord(record) {
  const session = auth.getSession();
  if (!session) return false;
  const role = getCurrentRole();
  if (role === ROLE_OWNER || role === ROLE_ADMIN) return true;
  if (role === ROLE_MEMBER) {
    if (!record.createdBy) return false;
    return record.createdBy === session.userId;
  }
  return false;
}

function canDeleteRecord(record) {
  return canEditRecord(record);
}

function canManageCategories() {
  const role = getCurrentRole();
  return role === ROLE_OWNER || role === ROLE_ADMIN;
}

function canManageFamily() {
  return getCurrentRole() === ROLE_OWNER;
}

function canApproveJoin() {
  return getCurrentRole() === ROLE_OWNER;
}

function canManageRecycleItem(item) {
  const session = auth.getSession();
  if (!session) return false;
  const role = getCurrentRole();
  if (role === ROLE_OWNER || role === ROLE_ADMIN) return true;
  if (role === ROLE_MEMBER) return item.deletedBy === session.userId;
  return false;
}

function canViewRecycleItem(item) {
  return canManageRecycleItem(item);
}

module.exports = {
  getCurrentRole,
  canViewAll,
  canEntry,
  canEditRecord,
  canDeleteRecord,
  canManageCategories,
  canManageFamily,
  canApproveJoin,
  canManageRecycleItem,
  canViewRecycleItem
};
