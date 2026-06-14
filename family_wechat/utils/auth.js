const cloudConfig = require('../config/cloud');
const cloudApi = require('./cloud-api');
const sessionUtil = require('./session');
const storage = require('./storage');

const USERS_KEY = 'hf-users';
const SESSION_KEY = 'hf-session';

function useCloud() {
  return cloudConfig.USE_CLOUD && cloudApi.isCloudEnabled();
}

function loadUsers() {
  return storage.getItem(USERS_KEY, []);
}

function saveUsers(users) {
  storage.setItem(USERS_KEY, users);
}

function generateUserId() {
  return `u-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function registerUser(username, password) {
  const name = (username || '').trim();
  const pwd = password || '';
  if (!name) return { ok: false, error: '请输入账户名' };
  if (!pwd) return { ok: false, error: '请输入密码' };
  const users = loadUsers();
  if (users.some((u) => u.username.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: '账户名已存在' };
  }
  const user = {
    id: generateUserId(),
    username: name,
    password: pwd,
    createdAt: new Date().toISOString(),
    familyId: null
  };
  users.push(user);
  saveUsers(users);
  return { ok: true, user: { id: user.id, username: user.username } };
}

function loginUser(username, password) {
  const name = (username || '').trim();
  const users = loadUsers();
  const user = users.find(
    (u) => u.username.toLowerCase() === name.toLowerCase() && u.password === password
  );
  if (!user) return { ok: false, error: '账户名或密码错误' };
  const sess = {
    userId: user.id,
    username: user.username,
    familyId: user.familyId || null,
    role: null,
    loginAt: new Date().toISOString()
  };
  setSession(sess);
  return { ok: true, session: sess };
}

async function loginWithWeChat(profile) {
  const data = await cloudApi.auth.login({
    nickName: profile.nickName,
    avatarUrl: profile.avatarUrl
  });
  const sess = sessionUtil.syncFromCloudProfile(data);
  return { ok: true, session: sess };
}

function getSession() {
  if (useCloud()) {
    const s = sessionUtil.getSession();
    if (s) return s;
  }
  return storage.getItem(SESSION_KEY, null);
}

function setSession(session) {
  sessionUtil.setSession(session);
}

function updateSessionFamily(familyId, role, familyName) {
  const sess = getSession();
  if (!sess) return;
  sess.familyId = familyId;
  sess.role = role;
  if (familyName) sess.familyName = familyName;
  setSession(sess);
  try {
    const app = getApp();
    if (app) app.globalData.userInfo = { ...sess };
  } catch (e) { /* ignore */ }
  if (!useCloud()) {
    const users = loadUsers();
    const u = users.find((x) => x.id === sess.userId);
    if (u) {
      u.familyId = familyId;
      saveUsers(users);
    }
  }
}

function logoutUser() {
  sessionUtil.logoutUser();
}

function getUserById(userId) {
  return loadUsers().find((u) => u.id === userId);
}

module.exports = {
  useCloud,
  registerUser,
  loginUser,
  loginWithWeChat,
  getSession,
  setSession,
  updateSessionFamily,
  logoutUser,
  getUserById,
  loadUsers,
  saveUsers
};
