const auth = require('../../utils/auth');
const categories = require('../../utils/categories');
const currency = require('../../utils/currency');
const permissions = require('../../utils/permissions');
const records = require('../../utils/records');
const recordList = require('../../utils/record-list');
const { applyRecordsLayout, showTabBar } = require('../../utils/layout');

const TABLE_WIDTH_RPX = 1228;
const TABLE_WIDTH_BATCH_RPX = 1284;

Page({
  data: {
    recordType: 'expense',
    list: [],
    totalCount: 0,
    search: '',
    navTop: 64,
    scrollHeight: 500,
    listScrollHeight: 400,
    batchMode: false,
    selected: {},
    selectedCount: 0,
    showBatchEdit: false,
    batchCategories: [],
    batchCategoryIndex: 0,
    batchPaymentIndex: -1,
    paymentMethods: records.PAYMENT_METHODS,
    applyCategory: true,
    applyPayment: false,
    topSpacer: 0,
    bottomSpacer: 0,
    tableWidthRpx: TABLE_WIDTH_RPX,
    tableWidthBatchRpx: TABLE_WIDTH_BATCH_RPX,
    detailRecord: null,
    loading: false,
    listHint: ''
  },

  onLoad() {
    applyRecordsLayout(this);
    this._filtered = [];
    this._scrollTop = 0;
    this._searchDebounced = recordList.debounce(() => this.refreshFromStorage(), 280);
    const app = getApp();
    if (app.globalData.recordsRecordType) {
      this.setData({ recordType: app.globalData.recordsRecordType });
    }
  },

  switchRecordType(e) {
    const type = e.currentTarget.dataset.type;
    if (type === this.data.recordType) return;
    getApp().globalData.recordsRecordType = type;
    this.setData({ recordType: type, search: '', batchMode: false, selected: {}, selectedCount: 0 });
    this.refreshFromStorage();
  },

  onShow() {
    if (!getApp().checkAuth()) return;
    showTabBar(this, 1);
    applyRecordsLayout(this);
    const session = auth.getSession();
    const applyTree = () => {
      const tree = categories.loadCategories(session.familyId);
      this.setData({
        batchCategories: categories.getAllSubCategories(tree)
      });
      this.refreshFromStorage();
    };
    if (categories.useCloud()) {
      categories.ensureCategoryConfigLoadedAsync(session.familyId)
        .then(applyTree)
        .catch(() => {
          wx.showToast({ title: '分类加载失败', icon: 'none' });
          this.refreshFromStorage();
        });
      return;
    }
    applyTree();
  },

  refreshFromStorage() {
    const session = auth.getSession();
    this.setData({ loading: true });
    const isIncome = this.data.recordType === 'income';
    const done = () => {
      this._allRecords = isIncome
        ? records.loadIncomes(session.familyId)
        : records.loadRecords(session.familyId);
      this._filtered = isIncome
        ? recordList.filterIncomes(this._allRecords, this.data.search)
        : recordList.filterRecords(this._allRecords, this.data.search);
      this._scrollTop = 0;
      this.rebuildVisibleWindow(true);
      this.setData({ loading: false });
    };
    const refresh = isIncome
      ? records.refreshIncomesAsync(session.familyId)
      : records.refreshRecordsAsync(session.familyId);
    if (records.useCloud()) {
      refresh.then(done).catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败', icon: 'none' });
      });
      return;
    }
    done();
  },

  mapRow(r) {
    const selected = this.data.batchMode ? this.data.selected : {};
    if (this.data.recordType === 'income') {
      return {
        ...r,
        amountDisplay: currency.formatRecordAmountDisplay(r),
        descShort: recordList.truncateText(r.description, 22),
        canEdit: permissions.canEditRecord(r),
        canDelete: permissions.canDeleteRecord(r),
        checked: !!selected[r.id]
      };
    }
    return {
      ...r,
      amountDisplay: currency.formatRecordAmountDisplay(r),
      itemShort: recordList.truncateText(r.item, 22),
      merchantShort: recordList.truncateText(r.merchant, 16),
      canEdit: permissions.canEditRecord(r),
      canDelete: permissions.canDeleteRecord(r),
      checked: !!selected[r.id]
    };
  },

  rebuildVisibleWindow(resetScroll) {
    const win = recordList.computeWindow(this._filtered, this._scrollTop);
    const visibleList = this._filtered.slice(win.start, win.end).map((r) => this.mapRow(r));
    const payload = {
      list: visibleList,
      totalCount: this._filtered.length,
      topSpacer: win.topSpacer,
      bottomSpacer: win.bottomSpacer,
      listHint: this._filtered.length > recordList.DEFAULT_WINDOW
        ? `共 ${this._filtered.length} 条，滚动加载更多`
        : ''
    };
    if (resetScroll) payload.scrollTop = 0;
    this.setData(payload);
  },

  onListScroll(e) {
    this._scrollTop = e.detail.scrollTop || 0;
    const win = recordList.computeWindow(this._filtered, this._scrollTop);
    const curStart = this.data.topSpacer / recordList.ROW_HEIGHT_PX;
    if (Math.abs(win.start - curStart) < 8) return;
    this.rebuildVisibleWindow(false);
  },

  onSearch(e) {
    this.setData({ search: e.detail.value });
    this._searchDebounced();
  },

  toggleBatchMode() {
    const batchMode = !this.data.batchMode;
    this.setData({ batchMode, selected: {}, selectedCount: 0, showBatchEdit: false });
    this.rebuildVisibleWindow(true);
  },

  onRecordTap(e) {
    if (!this.data.batchMode) return;
    const id = e.currentTarget.dataset.id;
    const item = this.data.list.find((r) => r.id === id);
    if (!item || (!item.canEdit && !item.canDelete)) return;
    const selected = { ...this.data.selected };
    if (selected[id]) delete selected[id];
    else selected[id] = true;
    this.setData({ selected, selectedCount: Object.keys(selected).length });
    this.rebuildVisibleWindow(false);
  },

  selectAll() {
    const selected = {};
    this._filtered.forEach((r) => {
      if (permissions.canEditRecord(r) || permissions.canDeleteRecord(r)) selected[r.id] = true;
    });
    this.setData({ selected, selectedCount: Object.keys(selected).length });
    this.rebuildVisibleWindow(false);
  },

  clearSelection() {
    this.setData({ selected: {}, selectedCount: 0 });
    this.rebuildVisibleWindow(false);
  },

  viewDetail(e) {
    const id = e.currentTarget.dataset.id;
    const rec = this._filtered.find((r) => r.id === id) || this._allRecords.find((r) => r.id === id);
    if (!rec) return;
    this.setData({
      detailRecord: {
        ...rec,
        amountDisplay: currency.formatRecordAmountDisplay(rec),
        createdAtDisplay: records.formatDateTime(rec.createdAt),
        updatedAtDisplay: records.formatDateTime(rec.updatedAt)
      }
    });
  },

  closeDetail() {
    this.setData({ detailRecord: null });
  },

  stopDetailTap() {},

  editRecord(e) {
    if (this.data.batchMode) return;
    wx.navigateTo({ url: `/pages/record-edit/record-edit?id=${e.currentTarget.dataset.id}` });
  },

  deleteRecord(e) {
    if (this.data.batchMode) return;
    this.deleteOne(e.currentTarget.dataset.id);
  },

  deleteOne(id) {
    const session = auth.getSession();
    const isIncome = this.data.recordType === 'income';
    const all = isIncome ? records.loadIncomes(session.familyId) : records.loadRecords(session.familyId);
    const record = all.find((r) => r.id === id);
    if (!record || !permissions.canDeleteRecord(record)) return;

    wx.showModal({
      title: '确认删除',
      content: '删除后将进入回收站，3个月内可恢复',
      success: (res) => {
        if (!res.confirm) return;
        const deleteFn = isIncome
          ? records.batchDeleteIncomesAsync(session.familyId, [id])
          : records.batchDeleteRecordsAsync(session.familyId, [id], {
            userId: session.userId,
            username: session.username,
            canDelete: (r) => permissions.canDeleteRecord(r)
          });
        Promise.resolve(deleteFn).then((result) => {
          if (!result || result.deleted === 0) return;
          getApp().markRecordsDirty();
          const selected = { ...this.data.selected };
          delete selected[id];
          this.setData({ selected, selectedCount: Object.keys(selected).length });
          this.refreshFromStorage();
          wx.showToast({ title: '已移入回收站', icon: 'success' });
        });
      }
    });
  },

  batchDelete() {
    const ids = Object.keys(this.data.selected);
    if (ids.length === 0) {
      wx.showToast({ title: '请先选择记录', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '批量删除',
      content: `确定将选中的 ${ids.length} 条记录移入回收站？`,
      success: (res) => {
        if (!res.confirm) return;
        const session = auth.getSession();
        wx.showLoading({ title: '删除中…', mask: true });
        this.setData({ loading: true, selected: {}, selectedCount: 0, batchMode: false });
        const isIncome = this.data.recordType === 'income';
        const deleteFn = isIncome
          ? records.batchDeleteIncomesAsync(session.familyId, ids)
          : records.batchDeleteRecordsAsync(session.familyId, ids, {
            userId: session.userId,
            username: session.username,
            canDelete: (r) => permissions.canDeleteRecord(r)
          });

        Promise.resolve(deleteFn).then((result) => {
          wx.hideLoading();
          this._allRecords = null;
          this._filtered = null;
          getApp().markRecordsDirty();
          this.setData({ loading: false });
          this.refreshFromStorage();
          if (result.deleted === 0) {
            wx.showToast({ title: '无可删除的记录', icon: 'none' });
          } else {
            wx.showToast({ title: `已删除 ${result.deleted} 条`, icon: 'success' });
          }
        }).catch((err) => {
          console.error('batchDelete error', err);
          wx.hideLoading();
          this.setData({ loading: false });
          wx.showToast({ title: '删除失败，请重试', icon: 'none' });
        });
      }
    });
  },

  openBatchEdit() {
    if (this.data.selectedCount === 0) {
      wx.showToast({ title: '请先选择记录', icon: 'none' });
      return;
    }
    this.setData({
      showBatchEdit: true,
      batchCategoryIndex: 0,
      batchPaymentIndex: -1,
      applyCategory: true,
      applyPayment: false
    });
  },

  closeBatchEdit() {
    this.setData({ showBatchEdit: false });
  },

  onBatchCategoryChange(e) {
    this.setData({ batchCategoryIndex: Number(e.detail.value) });
  },

  onBatchPaymentChange(e) {
    this.setData({ batchPaymentIndex: Number(e.detail.value) });
  },

  toggleApplyCategory() {
    this.setData({ applyCategory: !this.data.applyCategory });
  },

  toggleApplyPayment() {
    const applyPayment = !this.data.applyPayment;
    this.setData({
      applyPayment,
      batchPaymentIndex: applyPayment && this.data.batchPaymentIndex < 0 ? 0 : this.data.batchPaymentIndex
    });
  },

  applyBatchEdit() {
    if (!this.data.applyCategory && !this.data.applyPayment) {
      wx.showToast({ title: '请至少修改一项', icon: 'none' });
      return;
    }
    if (this.data.applyPayment && this.data.batchPaymentIndex < 0) {
      wx.showToast({ title: '请选择支付方式', icon: 'none' });
      return;
    }
    const ids = Object.keys(this.data.selected);
    const session = auth.getSession();
    const tree = categories.loadCategories(session.familyId);
    const all = records.loadRecords(session.familyId);
    const category = this.data.batchCategories[this.data.batchCategoryIndex];
    const payment = this.data.batchPaymentIndex >= 0
      ? this.data.paymentMethods[this.data.batchPaymentIndex]
      : null;
    const now = new Date().toISOString();
    let updated = 0;

    recordList.batchUpdateByIds(all, ids, (r) => {
      if (!permissions.canEditRecord(r)) return r;
      updated += 1;
      const next = { ...r, updatedAt: now };
      if (this.data.applyCategory && category) {
        next.category = category;
        next.parentCategory = categories.getParentCategory(tree, category) || next.parentCategory;
      }
      if (this.data.applyPayment && payment) next.paymentMethod = payment;
      return next;
    });

    if (updated === 0) {
      wx.showToast({ title: '无可编辑的记录', icon: 'none' });
      return;
    }
    records.saveRecords(session.familyId, all);
    getApp().markRecordsDirty();
    this.setData({ showBatchEdit: false, selected: {}, selectedCount: 0, batchMode: false });
    this.refreshFromStorage();
    wx.showToast({ title: `已更新 ${updated} 条`, icon: 'success' });
  },

  stopBatchTap() {}
});
