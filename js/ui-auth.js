/**
 * 登录、注册、家庭选择界面
 */

function showScreen(id) {
  ["auth-screen", "family-setup-screen", "main-app"].forEach((sid) => {
    const el = document.getElementById(sid);
    if (el) el.classList.toggle("hidden", sid !== id);
  });
}

function formatDateTime(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function syncSessionRole() {
  const session = getSession();
  if (!session?.familyId) return;
  const family = getFamilyById(session.familyId);
  session.role = getMemberRole(family, session.userId);
  setSession(session);
}

function bootstrapAuth() {
  const session = getSession();
  if (!session) {
    showScreen("auth-screen");
    return;
  }
  if (!session.familyId) {
    const user = getUserById(session.userId);
    if (user?.familyId) {
      updateSessionFamily(user.familyId, null);
      syncSessionRole();
      enterMainApp();
      return;
    }
    showScreen("family-setup-screen");
    return;
  }
  syncSessionRole();
  enterMainApp();
}

function enterMainApp() {
  showScreen("main-app");
  const session = getSession();
  const family = getFamilyById(session.familyId);
  const userBar = document.getElementById("user-bar");
  if (userBar) {
    userBar.innerHTML = `
      <span class="user-info">${escapeHtml(session.username)} · ${ROLE_LABELS[session.role] || ""} · ${escapeHtml(family?.name || "")}</span>
      <button type="button" id="btn-logout" class="btn-secondary btn-sm">退出登录</button>`;
    document.getElementById("btn-logout")?.addEventListener("click", () => {
      logoutUser();
      location.reload();
    });
  }
  initMainApp();
}

function initAuthUI() {
  const authTabs = document.querySelectorAll(".auth-tab");
  const loginForm = document.getElementById("login-form");
  const registerForm = document.getElementById("register-form");

  authTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      authTabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const mode = tab.dataset.mode;
      loginForm.classList.toggle("hidden", mode !== "login");
      registerForm.classList.toggle("hidden", mode !== "register");
    });
  });

  loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const u = document.getElementById("login-username").value;
    const p = document.getElementById("login-password").value;
    const res = loginUser(u, p);
    const msg = document.getElementById("login-message");
    if (!res.ok) {
      msg.textContent = res.error;
      msg.className = "form-message error";
      return;
    }
    syncSessionRole();
    const session = getSession();
    if (!session.familyId) {
      showScreen("family-setup-screen");
    } else {
      enterMainApp();
    }
  });

  registerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const u = document.getElementById("reg-username").value;
    const p = document.getElementById("reg-password").value;
    const p2 = document.getElementById("reg-password2").value;
    const msg = document.getElementById("register-message");
    if (p !== p2) {
      msg.textContent = "两次密码不一致";
      msg.className = "form-message error";
      return;
    }
    const res = registerUser(u, p);
    if (!res.ok) {
      msg.textContent = res.error;
      msg.className = "form-message error";
      return;
    }
    loginUser(u, p);
    msg.textContent = "注册成功，请创建或加入家庭";
    msg.className = "form-message success";
    showScreen("family-setup-screen");
  });

  document.getElementById("btn-create-family")?.addEventListener("click", () => {
    const session = getSession();
    const name = document.getElementById("family-name").value.trim();
    const family = createFamily(session.userId, session.username, name);
    updateSessionFamily(family.id, ROLE_OWNER);
    syncSessionRole();
    document.getElementById("family-setup-message").textContent =
      `家庭已创建！家庭编号：${family.code}（请妥善保存并分享给家人）`;
    document.getElementById("family-setup-message").className = "form-message success";
    setTimeout(enterMainApp, 1200);
  });

  document.getElementById("btn-join-family")?.addEventListener("click", () => {
    const session = getSession();
    const code = document.getElementById("join-family-code").value;
    const res = requestJoinFamily(code, session.userId, session.username);
    const msg = document.getElementById("family-setup-message");
    if (!res.ok) {
      msg.textContent = res.error;
      msg.className = "form-message error";
      return;
    }
    msg.textContent = `已申请加入「${res.familyName}」，请等待户主审核`;
    msg.className = "form-message success";
  });

  document.getElementById("btn-check-join")?.addEventListener("click", () => {
    const session = getSession();
    const user = getUserById(session.userId);
    if (user?.familyId) {
      updateSessionFamily(user.familyId, ROLE_MEMBER);
      syncSessionRole();
      enterMainApp();
      return;
    }
    document.getElementById("family-setup-message").textContent = "尚未通过审核，请稍后再试";
    document.getElementById("family-setup-message").className = "form-message error";
  });
}
