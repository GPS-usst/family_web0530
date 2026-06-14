const auth = require('../../utils/auth');
const family = require('../../utils/family');
const cloudApi = require('../../utils/cloud-api');

Page({
  data: {
    familyName: '',
    joinCode: '',
    message: '',
    msgType: '',
    statusBarHeight: 20,
    loading: false
  },

  onLoad() {
    try {
      const sys = wx.getSystemInfoSync();
      this.setData({ statusBarHeight: sys.statusBarHeight || 20 });
    } catch (e) { /* ignore */ }
    if (!auth.getSession()) {
      wx.redirectTo({ url: '/pages/login/login' });
    }
  },

  onFamilyNameInput(e) { this.setData({ familyName: e.detail.value }); },
  onJoinCodeInput(e) { this.setData({ joinCode: e.detail.value.toUpperCase() }); },

  async createFamily() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const session = auth.getSession();
      if (auth.useCloud()) {
        const res = await cloudApi.family.create({ name: this.data.familyName });
        auth.updateSessionFamily(res.familyId, family.ROLE_OWNER, res.name);
      } else {
        const fam = family.createFamily(session.userId, session.username, this.data.familyName);
        auth.updateSessionFamily(fam.id, family.ROLE_OWNER, fam.name);
      }
      wx.switchTab({ url: '/pages/entry/entry' });
    } catch (e) {
      this.setData({ message: e.message || '创建失败', msgType: 'error' });
    } finally {
      this.setData({ loading: false });
    }
  },

  async joinFamily() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const session = auth.getSession();
      if (auth.useCloud()) {
        const res = await cloudApi.family.requestJoin({ joinCode: this.data.joinCode });
        this.setData({
          message: `已提交加入「${res.familyName}」的申请，请等待户主审核`,
          msgType: 'success'
        });
      } else {
        const res = family.requestJoinFamily(this.data.joinCode, session.userId, session.username);
        this.setData({
          message: res.ok ? `已提交加入「${res.familyName}」的申请，请等待户主审核` : res.error,
          msgType: res.ok ? 'success' : 'error'
        });
      }
    } catch (e) {
      this.setData({ message: e.message || '申请失败', msgType: 'error' });
    } finally {
      this.setData({ loading: false });
    }
  },

  async checkJoin() {
    if (auth.useCloud()) {
      try {
        const sessionUtil = require('../../utils/session');
        const profile = await cloudApi.auth.getProfile();
        sessionUtil.syncFromCloudProfile(profile);
        const session = auth.getSession();
        if (session.familyId && session.role) {
          wx.switchTab({ url: '/pages/entry/entry' });
          return;
        }
      } catch (e) { /* ignore */ }
      this.setData({ message: '尚未通过审核，请耐心等待', msgType: 'error' });
      return;
    }
    const session = auth.getSession();
    const user = auth.getUserById(session.userId);
    if (user?.familyId) {
      const fam = family.getFamilyById(user.familyId);
      const role = family.getMemberRole(fam, session.userId);
      if (role) {
        auth.updateSessionFamily(user.familyId, role);
        wx.switchTab({ url: '/pages/entry/entry' });
        return;
      }
    }
    this.setData({ message: '尚未通过审核，请耐心等待', msgType: 'error' });
  }
});
