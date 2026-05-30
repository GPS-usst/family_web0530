/**
 * 用户注册、登录、会话（测试阶段密码明文存储于 localStorage，仅用于本地演示）
 */
const USERS_KEY = "hf-users";
const SESSION_KEY = "hf-session";

function loadUsers() {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function generateUserId() {
  return `u-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function registerUser(username, password) {
  const name = (username || "").trim();
  const pwd = password || "";
  if (!name) return { ok: false, error: "请输入账户名" };
  if (!pwd) return { ok: false, error: "请输入密码" };

  const users = loadUsers();
  if (users.some((u) => u.username.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: "账户名已存在" };
  }

  const user = {
    id: generateUserId(),
    username: name,
    password: pwd,
    createdAt: new Date().toISOString(),
    familyId: null,
  };
  users.push(user);
  saveUsers(users);
  return { ok: true, user: { id: user.id, username: user.username } };
}

function loginUser(username, password) {
  const name = (username || "").trim();
  const users = loadUsers();
  const user = users.find(
    (u) => u.username.toLowerCase() === name.toLowerCase() && u.password === password
  );
  if (!user) return { ok: false, error: "账户名或密码错误" };

  const session = {
    userId: user.id,
    username: user.username,
    familyId: user.familyId || null,
    role: null,
    loginAt: new Date().toISOString(),
  };
  setSession(session);
  return { ok: true, session };
}

function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setSession(session) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

function updateSessionFamily(familyId, role) {
  const session = getSession();
  if (!session) return;
  session.familyId = familyId;
  session.role = role;
  setSession(session);

  const users = loadUsers();
  const u = users.find((x) => x.id === session.userId);
  if (u) {
    u.familyId = familyId;
    saveUsers(users);
  }
}

function logoutUser() {
  setSession(null);
}

function getUserById(userId) {
  return loadUsers().find((u) => u.id === userId);
}
