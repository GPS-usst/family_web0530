const auth = require('../../utils/auth');
const currency = require('../../utils/currency');
const permissions = require('../../utils/permissions');
const recycle = require('../../utils/recycle');
const records = require('../../utils/records');

Page({
  data: {
    list: [],
    batchMode: false,
    selected: {},
    selectedCount: 0,
    loading: false
  },

  onShow() {
    if (!getApp().checkAuth()) return;
    this.loadList();
  },

  loadList() {
    const session = auth.getSession();
    const selected = this.data.selected;
    const mapItems = (items) => {
      const mapped = items
        .sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt))
        .map((item) => ({
          ...item,
          amountDisplay: currency.formatRecordAmountDisplay(item),
          deletedAtDisplay: records.formatDateTime(item.deletedAt),
          canManage: permissions.canManageRecycleItem(item),
          checked: !!selected[item.id]
        }));
      this.setData({ list: mapped, loading: false });
    };

    this.setData({ loading: true });
    if (recycle.useCloud()) {
      recycle.loadRecycleAsync(session.familyId)
        .then(mapItems)
        .catch(() => {
          this.setData({ loading: false });
          wx.showToast({ title: '加载失败', icon: 'none' });
        });
      return;
    }
    mapItems(recycle.getVisibleRecycleItems(session.familyId));
  },

  toggleBatchMode() {
    const batchMode = !this.data.batchMode;
    this.setData({ batchMode, selected: {}, selectedCount: 0 });
    this.loadList();
  },

  onItemTap(e) {
    if (!this.data.batchMode) return;
    const id = e.currentTarget.dataset.id;
    const item = this.data.list.find((r) => r.id === id);
    if (!item || !item.canManage) return;
    const selected = { ...this.data.selected };
    if (selected[id]) delete selected[id];
    else selected[id] = true;
    this.setData({ selected, selectedCount: Object.keys(selected).length });
    this.loadList();
  },

  selectAll() {
    const selected = {};
    this.data.list.forEach((r) => {
      if (r.canManage) selected[r.id] = true;
    });
    this.setData({ selected, selectedCount: Object.keys(selected).length });
    this.loadList();
  },

  clearSelection() {
    this.setData({ selected: {}, selectedCount: 0 });
    this.loadList();
  },

  getSelectedIds() {
    return Object.keys(this.data.selected);
  },

  async restoreSelected() {
    const ids = this.getSelectedIds();
    if (!ids.length) return;
    const session = auth.getSession();
    wx.showLoading({ title: '恢复中…' });
    try {
      if (recycle.useCloud()) {
        await recycle.restoreManyAsync(session.familyId, ids, permissions.canManageRecycleItem.bind(permissions));
        await records.refreshRecordsAsync(session.familyId);
      } else {
        await records.batchRestoreFromRecycleAsync(session.familyId, ids, {
          canRestore: permissions.canManageRecycleItem.bind(permissions)
        });
      }
      getApp().markRecordsDirty();
      wx.hideLoading();
      wx.showToast({ title: '已恢复', icon: 'success' });
      this.setData({ batchMode: false, selected: {}, selectedCount: 0 });
      this.loadList();
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '恢复失败', icon: 'none' });
    }
  },

  async purgeSelected() {
    const ids = this.getSelectedIds();
    if (!ids.length) return;
    const session = auth.getSession();
    wx.showModal({
      title: '永久删除',
      content: `确定永久删除 ${ids.length} 条记录？不可恢复。`,
      success: async (res) => {
        if (!res.confirm) return;
        wx.showLoading({ title: '删除中…' });
        try {
          if (recycle.useCloud()) {
            await recycle.permanentDeleteManyAsync(session.familyId, ids, permissions.canManageRecycleItem.bind(permissions));
          } else {
            recycle.permanentDeleteMany(session.familyId, ids, permissions.canManageRecycleItem.bind(permissions));
          }
          wx.hideLoading();
          wx.showToast({ title: '已删除', icon: 'success' });
          this.setData({ batchMode: false, selected: {}, selectedCount: 0 });
          this.loadList();
        } catch (e) {
          wx.hideLoading();
          wx.showToast({ title: '删除失败', icon: 'none' });
        }
      }
    });
  },

  async restoreOne(e) {
    const id = e.currentTarget.dataset.id;
    const session = auth.getSession();
    try {
      if (recycle.useCloud()) {
        await recycle.restoreManyAsync(session.familyId, [id], permissions.canManageRecycleItem.bind(permissions));
        await records.refreshRecordsAsync(session.familyId);
      } else {
        await records.batchRestoreFromRecycleAsync(session.familyId, [id], {
          canRestore: permissions.canManageRecycleItem.bind(permissions)
        });
      }
      getApp().markRecordsDirty();
      wx.showToast({ title: '已恢复', icon: 'success' });
      this.loadList();
    } catch (err) {
      wx.showToast({ title: '恢复失败', icon: 'none' });
    }
  },

  purgeOne(e) {
    const id = e.currentTarget.dataset.id;
    const session = auth.getSession();
    wx.showModal({
      title: '永久删除',
      content: '确定永久删除？不可恢复。',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          if (recycle.useCloud()) {
            await recycle.permanentDeleteManyAsync(session.familyId, [id], permissions.canManageRecycleItem.bind(permissions));
          } else {
            recycle.permanentDeleteMany(session.familyId, [id], permissions.canManageRecycleItem.bind(permissions));
          }
          wx.showToast({ title: '已删除', icon: 'success' });
          this.loadList();
        } catch (err) {
          wx.showToast({ title: '删除失败', icon: 'none' });
        }
      }
    });
  }
});
