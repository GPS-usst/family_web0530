const auth = require('../../utils/auth');

const categories = require('../../utils/categories');

const familyService = require('../../utils/family-service');

const permissions = require('../../utils/permissions');



Page({

  data: {

    family: null,

    familyCode: '',

    members: [],

    joinRequests: [],

    categoryTree: [],

    canManageFamily: false,

    canManageCategories: false,

    canApproveJoin: false,

    newParent: '',

    newChild: '',

    newChildParent: '',

    parentOptions: [],

    username: '',

    roleLabel: '',

    loading: false

  },



  onShow() {

    if (!getApp().checkAuth()) return;

    this.loadPage();

  },



  async loadPage() {

    const session = auth.getSession();

    if (!session?.familyId) return;



    this.setData({ loading: true });

    try {

      if (categories.useCloud()) {

        await categories.ensureCategoryConfigLoadedAsync(session.familyId);

      }

      const pageData = await familyService.getFamilyPageDataAsync(session.familyId);

      if (!pageData) {

        wx.showToast({ title: '家庭信息加载失败', icon: 'none' });

        return;

      }



      const tree = categories.loadCategories(session.familyId);

      const treeList = Object.entries(tree).map(([parent, children]) => ({ parent, children }));



      this.setData({

        family: pageData.family,

        familyCode: pageData.familyCode,

        members: pageData.members,

        joinRequests: permissions.canApproveJoin() ? pageData.joinRequests : [],

        categoryTree: treeList,

        canManageFamily: permissions.canManageFamily(),

        canManageCategories: permissions.canManageCategories(),

        canApproveJoin: permissions.canApproveJoin(),

        parentOptions: categories.getAllParentCategories(tree),

        username: session.username,

        roleLabel: pageData.roleLabel

      });

    } catch (e) {

      console.error('settings loadPage', e);

      wx.showToast({ title: e.message || '加载失败', icon: 'none' });

    } finally {

      this.setData({ loading: false });

    }

  },



  copyCode() {

    wx.setClipboardData({

      data: this.data.familyCode,

      success: () => wx.showToast({ title: '已复制', icon: 'success' })

    });

  },



  async approveJoin(e) {

    try {

      const res = await familyService.approveJoinAsync(e.currentTarget.dataset.id);

      if (!res.ok) {

        wx.showToast({ title: res.error, icon: 'none' });

        return;

      }

      await this.loadPage();

      wx.showToast({ title: '已同意', icon: 'success' });

    } catch (err) {

      wx.showToast({ title: err.message || '操作失败', icon: 'none' });

    }

  },



  async rejectJoin(e) {

    try {

      const res = await familyService.rejectJoinAsync(e.currentTarget.dataset.id);

      if (!res.ok) {

        wx.showToast({ title: res.error, icon: 'none' });

        return;

      }

      await this.loadPage();

      wx.showToast({ title: '已拒绝', icon: 'success' });

    } catch (err) {

      wx.showToast({ title: err.message || '操作失败', icon: 'none' });

    }

  },



  async onRoleChange(e) {

    const userId = e.currentTarget.dataset.userid;

    const session = auth.getSession();

    const roles = ['admin', 'member'];

    const newRole = roles[e.detail.value];

    try {

      const res = await familyService.setMemberRoleAsync(session.familyId, userId, newRole);

      if (!res.ok) {

        wx.showToast({ title: res.error, icon: 'none' });

      } else {

        wx.showToast({ title: '角色已更新', icon: 'success' });

      }

      await this.loadPage();

    } catch (err) {

      wx.showToast({ title: err.message || '操作失败', icon: 'none' });

    }

  },



  removeMember(e) {

    const userId = e.currentTarget.dataset.userid;

    const session = auth.getSession();

    wx.showModal({

      title: '移除成员',

      content: '确定移除该成员？',

      success: async (res) => {

        if (!res.confirm) return;

        try {

          const r = await familyService.removeMemberAsync(session.familyId, userId);

          if (!r.ok) wx.showToast({ title: r.error, icon: 'none' });

          else await this.loadPage();

        } catch (err) {

          wx.showToast({ title: err.message || '操作失败', icon: 'none' });

        }

      }

    });

  },



  onNewParent(e) { this.setData({ newParent: e.detail.value }); },

  onNewChild(e) { this.setData({ newChild: e.detail.value }); },

  onNewChildParentChange(e) {

    this.setData({ newChildParent: this.data.parentOptions[e.detail.value] });

  },



  async addParent() {

    const session = auth.getSession();

    const tree = categories.loadCategories(session.familyId);

    const mutate = categories.useCloud()

      ? categories.addParentCategoryAsync

      : (t, fid, p) => Promise.resolve(categories.addParentCategory(t, fid, p));

    try {

      const ok = await mutate(tree, session.familyId, this.data.newParent.trim());

      if (ok) {

        this.setData({ newParent: '' });

        await this._afterCategoryChange();

      } else {

        wx.showToast({ title: '添加失败', icon: 'none' });

      }

    } catch (err) {

      wx.showToast({ title: err.message || '添加失败', icon: 'none' });

    }

  },



  async addChild() {

    const session = auth.getSession();

    const tree = categories.loadCategories(session.familyId);

    const parent = this.data.newChildParent || this.data.parentOptions[0];

    const mutate = categories.useCloud()

      ? categories.addCategoryAsync

      : (t, fid, p, c) => Promise.resolve(categories.addCategory(t, fid, p, c));

    try {

      const ok = await mutate(tree, session.familyId, parent, this.data.newChild.trim());

      if (ok) {

        this.setData({ newChild: '' });

        await this._afterCategoryChange();

      } else {

        wx.showToast({ title: '添加失败', icon: 'none' });

      }

    } catch (err) {

      wx.showToast({ title: err.message || '添加失败', icon: 'none' });

    }

  },



  async removeChild(e) {

    const { parent, child } = e.currentTarget.dataset;

    const session = auth.getSession();

    const tree = categories.loadCategories(session.familyId);

    const mutate = categories.useCloud()

      ? categories.removeCategoryAsync

      : (t, fid, p, c) => Promise.resolve(categories.removeCategory(t, fid, p, c));

    try {

      await mutate(tree, session.familyId, parent, child);

      await this._afterCategoryChange();

    } catch (err) {

      wx.showToast({ title: err.message || '删除失败', icon: 'none' });

    }

  },



  removeParent(e) {

    const parent = e.currentTarget.dataset.parent;

    wx.showModal({

      title: '删除大类',

      content: `确定删除「${parent}」及其子分类？`,

      success: async (res) => {

        if (!res.confirm) return;

        const session = auth.getSession();

        const tree = categories.loadCategories(session.familyId);

        const mutate = categories.useCloud()

          ? categories.removeParentCategoryAsync

          : (t, fid, p) => Promise.resolve(categories.removeParentCategory(t, fid, p));

        try {

          await mutate(tree, session.familyId, parent);

          await this._afterCategoryChange();

        } catch (err) {

          wx.showToast({ title: err.message || '删除失败', icon: 'none' });

        }

      }

    });

  },



  async _afterCategoryChange() {

    await this.loadPage();

    wx.showToast({ title: '分类已保存', icon: 'success' });

    getApp().checkPendingReclassify(this);

  },



  reclassifyRecords() {

    if (auth.useCloud()) {

      wx.showModal({

        title: '重新分类',

        content: '云开发模式下批量重新分类功能尚未上线，可在记录页逐条编辑分类。',

        showCancel: false

      });

      return;

    }

    const session = auth.getSession();

    wx.showModal({

      title: '重新分类历史记录',

      content: '将按新分类规则（优先物品/服务，其次商家）更新全部历史记录，是否继续？',

      success: (res) => {

        if (!res.confirm) return;

        getApp().runReclassify(session.familyId, this);

      }

    });

  },



  resetCategories() {

    wx.showModal({

      title: '恢复默认分类',

      content: '确定恢复默认分类体系？',

      success: async (res) => {

        if (!res.confirm) return;

        const session = auth.getSession();

        try {

          if (categories.useCloud()) {

            await categories.resetCategoriesAsync(session.familyId);

          } else {

            categories.resetCategories(session.familyId);

          }

          await this._afterCategoryChange();

        } catch (err) {

          wx.showToast({ title: err.message || '恢复失败', icon: 'none' });

        }

      }

    });

  },



  onRecordsReclassified() {

    this.loadPage();

  },



  logout() {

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

});

