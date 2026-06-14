const storage = require('./storage');

const SESSION_KEY = 'hf-session';

function getSession() {
  return storage.getItem(SESSION_KEY, null);
}

function setSession(session) {
  if (session) storage.setItem(SESSION_KEY, session);
  else storage.removeItem(SESSION_KEY);
}

function syncFromCloudProfile(profile) {
  const session = {
    userId: profile.userId,
    openId: profile.openId,
    username: profile.nickName || '微信用户',
    nickName: profile.nickName,
    avatarUrl: profile.avatarUrl,
    familyId: profile.familyId || null,
    role: profile.role || null,
    loginAt: new Date().toISOString()
  };
  setSession(session);
  const app = typeof getApp === 'function' ? getApp() : null;
  if (app) app.globalData.userInfo = session;
  return session;
}

function logoutUser() {
  setSession(null);
  try {
    require('./categories').invalidateCloudCache();
    require('./data-source').invalidateCache();
  } catch (e) { /* ignore */ }
  const app = typeof getApp === 'function' ? getApp() : null;
  if (app) app.globalData.userInfo = null;
}

module.exports = {
  getSession,
  setSession,
  syncFromCloudProfile,
  logoutUser,
  SESSION_KEY
};
