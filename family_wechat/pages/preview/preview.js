const auth = require('../../utils/auth');
const categories = require('../../utils/categories');
const currency = require('../../utils/currency');
const duplicateCheck = require('../../utils/duplicate-check');
const permissions = require('../../utils/permissions');
const records = require('../../utils/records');

function truncateText(text, max) {
  const s = String(text || '');
  if (s.length <= max) return s || '-';
  return s.slice(0, max) + '…';
}

function stripDisplayFields(item) {
  const {
    idx,
    amountDisplay,
    itemShort,
    merchantShort,
    categoryLabel,
    isDuplicate,
    duplicateReason,
    ...raw
  } = item;
  return raw;
}

Page({
  data: {
    items: [],
    recordType: 'expense',
    duplicateCount: 0,
    loading: true
  },

  onLoad() {
    const app = getApp();
    this._rawPreview = app.globalData.pendingPreview || [];
    this.recordType = app.globalData.previewRecordType || 'expense';
    this.source = app.globalData.previewSource || 'text';
    this.extras = app.globalData.previewExtras || {};
    this._existingRecords = [];

    const session = auth.getSession();
    const afterCategories = (tree) => {
      this._categoryTree = tree || {};
      this.loadExistingAndBuild();
    };

    if (categories.useCloud() && session?.familyId) {
      categories.ensureCategoryConfigLoadedAsync(session.familyId)
        .then(() => afterCategories(categories.loadCategories(session.familyId)))
        .catch(() => afterCategories({}));
      return;
    }
    afterCategories(categories.loadCategories(session?.familyId));
  },

  async loadExistingAndBuild() {
    const session = auth.getSession();
    if (!session?.familyId) {
      this.applyBuild([]);
      return;
    }
    try {
      if (this.recordType === 'income') {
        if (records.useCloud()) await records.refreshIncomesAsync(session.familyId);
        this._existingRecords = records.loadIncomes(session.familyId);
      } else {
        if (records.useCloud()) await records.refreshRecordsAsync(session.familyId);
        this._existingRecords = records.loadRecords(session.familyId);
      }
    } catch (e) {
      console.warn('load existing for duplicate check', e);
      this._existingRecords = [];
    }
    this.applyBuild(this._rawPreview);
  },

  applyBuild(raw) {
    const recordType = this.recordType || 'expense';
    const tree = this._categoryTree || {};

    let items = (raw || []).map((r, i) => {
      if (recordType === 'income') {
        return {
          ...r,
          idx: i,
          amountDisplay: currency.formatRecordAmountDisplay(r),
          itemShort: truncateText(r.description || r.item, 24),
          categoryLabel: r.incomeCategory || '其他'
        };
      }
      const parentCategory = r.parentCategory || categories.getParentCategory(tree, r.category) || '日常消费';
      return {
        ...r,
        idx: i,
        parentCategory,
        amountDisplay: currency.formatRecordAmountDisplay(r),
        itemShort: truncateText(r.item, 24),
        merchantShort: truncateText(r.merchant, 16),
        categoryLabel: `${parentCategory}·${r.category || '购物'}`
      };
    });

    items = duplicateCheck.markPreviewDuplicates(items, this._existingRecords, recordType);
    const duplicateCount = duplicateCheck.countDuplicates(items);

    this.setData({
      items,
      recordType,
      duplicateCount,
      loading: false
    });
    this.syncPendingPreview(items);
  },

  syncPendingPreview(items) {
    getApp().globalData.pendingPreview = (items || []).map(stripDisplayFields);
  },

  deleteItem(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const items = this.data.items
      .filter((it) => it.idx !== idx)
      .map((r, i) => ({ ...r, idx: i }));
    const marked = duplicateCheck.markPreviewDuplicates(
      items,
      this._existingRecords,
      this.data.recordType
    );
    const duplicateCount = duplicateCheck.countDuplicates(marked);
    this.setData({ items: marked, duplicateCount });
    this.syncPendingPreview(marked);
    if (marked.length === 0) {
      wx.showToast({ title: '已无待保存记录', icon: 'none' });
    }
  },

  async saveAll() {
    if (!permissions.canEntry()) {
      wx.showToast({ title: '无录入权限', icon: 'none' });
      return;
    }
    const session = auth.getSession();
    if (!session?.familyId) {
      wx.showToast({ title: '请先完成家庭设置', icon: 'none' });
      return;
    }
    if (this.data.items.length === 0) {
      wx.showToast({ title: '没有可保存的记录', icon: 'none' });
      return;
    }

    const doSave = async () => {
      const app = getApp();
      const recordType = this.data.recordType || 'expense';
      wx.showLoading({ title: '保存中…', mask: true });
      try {
        let count = 0;
        const rawItems = this.data.items.map(stripDisplayFields);
        if (recordType === 'income') {
          const newRecords = rawItems.map((p) => records.buildIncome(p, this.source));
          count = await records.appendIncomesAsync(session.familyId, newRecords, this.source);
        } else {
          const newRecords = rawItems.map((p) =>
            records.buildRecord(p, this.source, { images: p.images || this.extras.images || [] })
          );
          count = await records.appendRecordsAsync(session.familyId, newRecords, this.source);
        }
        if (!count) throw new Error('未写入任何记录');
        app.markRecordsDirty();
        app.globalData.pendingPreview = null;
        wx.hideLoading();
        wx.showToast({ title: `已保存 ${count} 条`, icon: 'success' });
        setTimeout(() => wx.navigateBack(), 800);
      } catch (e) {
        wx.hideLoading();
        wx.showToast({ title: e?.message || e?.errMsg || '保存失败', icon: 'none', duration: 2800 });
        console.error('saveAll error', e);
      }
    };

    if (this.data.duplicateCount > 0) {
      wx.showModal({
        title: '仍有疑似重复',
        content: `还有 ${this.data.duplicateCount} 条与已保存记录或本批其它记录相似，建议删除或返回修改。确定仍要保存吗？`,
        confirmText: '仍要保存',
        cancelText: '再检查',
        success: (res) => {
          if (res.confirm) doSave();
        }
      });
      return;
    }
    doSave();
  },

  cancelPreview() {
    getApp().globalData.pendingPreview = null;
    wx.navigateBack();
  }
});
