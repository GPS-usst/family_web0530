const auth = require('../../utils/auth');
const categories = require('../../utils/categories');
const permissions = require('../../utils/permissions');
const records = require('../../utils/records');

Page({
  data: {
    record: null,
    categories: [],
    paymentMethods: records.PAYMENT_METHODS.concat(['未知'])
  },

  onLoad(options) {
    const session = auth.getSession();
    if (!session) return;
    const all = records.loadRecords(session.familyId);
    const record = all.find((r) => r.id === options.id);
    if (!record || !permissions.canEditRecord(record)) {
      wx.showToast({ title: '无法编辑', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 500);
      return;
    }
    const tree = categories.loadCategories(session.familyId);
    this.recordId = options.id;
    this.setData({
      record,
      categories: categories.getAllSubCategories(tree),
      createdAtDisplay: records.formatDateTime(record.createdAt),
      createdByName: record.createdByName
    });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    const record = { ...this.data.record, [field]: e.detail.value };
    this.setData({ record });
  },

  onCategoryChange(e) {
    const val = this.data.categories[e.detail.value];
    const session = auth.getSession();
    const tree = categories.loadCategories(session.familyId);
    this.setData({
      'record.category': val,
      'record.parentCategory': categories.getParentCategory(tree, val)
    });
  },

  onPaymentChange(e) {
    this.setData({ 'record.paymentMethod': this.data.paymentMethods[e.detail.value] });
  },

  save() {
    const session = auth.getSession();
    const all = records.loadRecords(session.familyId);
    const idx = all.findIndex((r) => r.id === this.recordId);
    if (idx < 0) return;
    const updated = { ...all[idx], ...this.data.record };
    updated.amount = parseFloat(updated.amount) || 0;
    updated.updatedAt = new Date().toISOString();
    all[idx] = updated;
    records.saveRecords(session.familyId, all);
    getApp().markRecordsDirty();
    wx.showToast({ title: '已保存', icon: 'success' });
    setTimeout(() => wx.navigateBack(), 500);
  }
});
