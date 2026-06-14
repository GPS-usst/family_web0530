const auth = require('../../utils/auth');
const family = require('../../utils/family');
const permissions = require('../../utils/permissions');
const { getMenuCapsule } = require('../../utils/layout');

Component({
  properties: {
    title: {
      type: String,
      value: '家庭财务助手'
    }
  },

  data: {
    menuOpen: false,
    statusBarHeight: 20,
    capsuleRightGap: 16,
    headerHeight: 120,
    menuTop: 100,
    username: '',
    roleLabel: '',
    familyName: '',
    avatarText: '?'
  },

  lifetimes: {
    attached() {
      this.applyLayout();
      this.refreshUser();
    }
  },

  pageLifetimes: {
    show() {
      this.applyLayout();
      this.refreshUser();
    }
  },

  methods: {
    applyLayout() {
      try {
        const sys = wx.getSystemInfoSync();
        const menu = getMenuCapsule();
        const statusBarHeight = sys.statusBarHeight || 20;
        const capsuleRightGap = sys.windowWidth - menu.left + 8;
        const headerHeight = menu.bottom + 8 + 48;
        this.setData({
          statusBarHeight,
          capsuleRightGap,
          headerHeight,
          menuTop: headerHeight
        });
      } catch (e) {
        /* ignore */
      }
    },

    refreshUser() {
      const session = auth.getSession();
      if (!session) return;
      const displayName = session.username || session.nickName || '用户';
      const role = permissions.getCurrentRole();
      const roleLabel = family.ROLE_LABELS[role] || '';

      this.setData({
        username: displayName,
        roleLabel,
        avatarText: displayName.charAt(0).toUpperCase()
      });

      if (auth.useCloud() && session.familyId) {
        const cachedName = session.familyName || '';
        this.setData({ familyName: cachedName || '…' });
        if (!cachedName) this.fetchCloudFamilyName(session);
        return;
      }

      const fam = family.getFamilyById(session.familyId);
      this.setData({
        familyName: fam ? fam.name : (session.familyName || '-')
      });
    },

    async fetchCloudFamilyName(session) {
      try {
        const cloudApi = require('../../utils/cloud-api');
        const info = await cloudApi.family.getInfo({ familyId: session.familyId });
        const familyName = info.family?.name || '-';
        session.familyName = familyName;
        auth.setSession(session);
        try {
          const app = getApp();
          if (app) app.globalData.userInfo = { ...session };
        } catch (e) { /* ignore */ }
        this.setData({ familyName });
      } catch (e) {
        this.setData({ familyName: '-' });
      }
    },

    toggleMenu() {
      this.setData({ menuOpen: !this.data.menuOpen });
    },

    closeMenu() {
      this.setData({ menuOpen: false });
    },

    noop() {},

    goRecycle() {
      this.closeMenu();
      wx.navigateTo({ url: '/pages/recycle/recycle' });
    },

    goSettings() {
      this.closeMenu();
      wx.navigateTo({ url: '/pages/settings/settings' });
    },

    logout() {
      this.closeMenu();
      wx.showModal({
        title: '退出登录',
        content: '确定退出当前账户？',
        success: (res) => {
          if (!res.confirm) return;
          auth.logoutUser();
          wx.reLaunch({ url: '/pages/login/login' });
        }
      });
    }
  }
});
