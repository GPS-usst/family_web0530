const auth = require('../../utils/auth');
const cloudConfig = require('../../config/cloud');

Page({
  data: {
    useCloud: false,
    mode: 'login',
    logging: false,
    message: '',
    msgType: '',
    statusBarHeight: 20
  },

  onLoad() {
    try {
      const sys = wx.getSystemInfoSync();
      this.setData({ statusBarHeight: sys.statusBarHeight || 20, useCloud: cloudConfig.USE_CLOUD });
    } catch (e) { /* ignore */ }
    const session = auth.getSession();
    if (session?.familyId) {
      wx.switchTab({ url: '/pages/entry/entry' });
    } else if (session) {
      wx.redirectTo({ url: '/pages/family-setup/family-setup' });
    }
  },

  async onWeChatLogin() {
    if (this.data.logging) return;
    this.setData({ logging: true, message: '', msgType: '' });
    try {
      const res = await auth.loginWithWeChat({ nickName: '微信用户', avatarUrl: '' });
      const session = res.session;
      if (session.familyId) {
        wx.switchTab({ url: '/pages/entry/entry' });
      } else {
        wx.redirectTo({ url: '/pages/family-setup/family-setup' });
      }
    } catch (e) {
      this.setData({
        message: e.message || '登录失败，请确认已开通云开发并部署云函数',
        msgType: 'error'
      });
    } finally {
      this.setData({ logging: false });
    }
  },

  switchMode(e) {
    this.setData({ mode: e.currentTarget.dataset.mode, message: '', msgType: '' });
  },

  onUsernameInput(e) { this.setData({ username: e.detail.value }); },
  onPasswordInput(e) { this.setData({ password: e.detail.value }); },
  onPassword2Input(e) { this.setData({ password2: e.detail.value }); },

  onSubmit() {
    const { mode, username, password, password2 } = this.data;
    if (mode === 'register') {
      if (password !== password2) {
        this.setData({ message: '两次密码不一致', msgType: 'error' });
        return;
      }
      const res = auth.registerUser(username, password);
      if (!res.ok) {
        this.setData({ message: res.error, msgType: 'error' });
        return;
      }
      auth.loginUser(username, password);
      wx.redirectTo({ url: '/pages/family-setup/family-setup' });
      return;
    }
    const res = auth.loginUser(username, password);
    if (!res.ok) {
      this.setData({ message: res.error, msgType: 'error' });
      return;
    }
    const session = auth.getSession();
    if (session.familyId) {
      const family = require('../../utils/family');
      const fam = family.getFamilyById(session.familyId);
      const role = family.getMemberRole(fam, session.userId);
      auth.updateSessionFamily(session.familyId, role);
      wx.switchTab({ url: '/pages/entry/entry' });
    } else {
      wx.redirectTo({ url: '/pages/family-setup/family-setup' });
    }
  }
});
