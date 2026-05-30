/**
 * 角色权限
 * 户主：全部权限
 * 管理员：查看全部、消费录入、编辑全部记录、编辑分类
 * 家庭成员：查看全部、消费录入、仅编辑自己的记录；回收站仅自己的
 */

function getCurrentRole() {
  const session = getSession();
  if (!session?.familyId) return null;
  const family = getFamilyById(session.familyId);
  return getMemberRole(family, session.userId);
}

function canViewAll() {
  const role = getCurrentRole();
  return role === ROLE_OWNER || role === ROLE_ADMIN || role === ROLE_MEMBER;
}

function canEntry() {
  return canViewAll();
}

function canEditRecord(record) {
  const session = getSession();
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
  const session = getSession();
  if (!session) return false;
  const role = getCurrentRole();
  if (role === ROLE_OWNER || role === ROLE_ADMIN) return true;
  if (role === ROLE_MEMBER) return item.deletedBy === session.userId;
  return false;
}

function canViewRecycleItem(item) {
  return canManageRecycleItem(item);
}
