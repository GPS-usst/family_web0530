const auth = require('./utils/auth');
const cloudConfig = require('./config/cloud');

App({
  globalData: {
    userInfo: null,
    pendingPreview: null,
    previewSource: 'text',
    previewRecordType: 'expense',
    previewExtras: {},
    recordsVersion: 0,
    analysisFilters: null,
    analysisMode: 'expense',
    cachedBasicAnalysis: null,
    cachedDetailedAnalysis: null,
    entryDrafts: { expense: {}, income: {} },
    entryRecordType: 'expense',
    recordsRecordType: 'expense'
  },

  onLaunch() {
    if (cloudConfig.USE_CLOUD && wx.cloud) {
      const initOpt = { traceUser: true };
      if (cloudConfig.ENV_ID) initOpt.env = cloudConfig.ENV_ID;
      wx.cloud.init(initOpt);
    }
    try {
      const session = auth.getSession();
      if (session) {
        this.globalData.userInfo = session;
        if (auth.useCloud() && session.familyId) {
          require('./utils/categories').ensureCategoryConfigLoadedAsync(session.familyId).catch(() => {});
        } else if (!auth.useCloud()) {
          const categories = require('./utils/categories');
          if (session.familyId) categories.initFromBundledConfig(session.familyId);
        }
      }
    } catch (e) { /* ignore */ }
  },

  checkPendingReclassify(pageCtx) {
    if (auth.useCloud()) return;
    const categories = require('./utils/categories');
    const session = auth.getSession();
    if (!session?.familyId || !categories.isPendingReclassify(session.familyId)) return;
    if (this._reclassifyPromptShown) return;
    this._reclassifyPromptShown = true;
    categories.showReclassifyPrompt(session.familyId, {
      onConfirm: (familyId) => this.runReclassify(familyId, pageCtx),
      onCancel: () => { this._reclassifyPromptShown = false; }
    });
  },

  runReclassify(familyId, pageCtx) {
    const categories = require('./utils/categories');
    wx.showLoading({ title: '重新分类中…', mask: true });
    categories.reclassifyAllRecordsAsync(familyId).then((result) => {
      wx.hideLoading();
      this._reclassifyPromptShown = false;
      this.markRecordsDirty();
      wx.showToast({ title: `已更新 ${result.updated} 条`, icon: 'success' });
      if (pageCtx && typeof pageCtx.onRecordsReclassified === 'function') {
        pageCtx.onRecordsReclassified(result);
      }
    }).catch((err) => {
      wx.hideLoading();
      this._reclassifyPromptShown = false;
      console.error('reclassify error', err);
      wx.showToast({ title: '重新分类失败', icon: 'none' });
    });
  },

  checkAuth() {
    const session = auth.getSession();
    if (!session?.userId) {
      wx.redirectTo({ url: '/pages/login/login' });
      return false;
    }
    if (!session.familyId) {
      wx.redirectTo({ url: '/pages/family-setup/family-setup' });
      return false;
    }
    return true;
  },

  markRecordsDirty() {
    this.globalData.recordsVersion = (this.globalData.recordsVersion || 0) + 1;
    this.globalData.cachedDetailedAnalysis = null;
    this.globalData.cachedBasicAnalysis = null;
    try {
      require('./utils/analysis').invalidateRecordsCache();
      require('./utils/data-source').invalidateCache();
      const session = auth.getSession();
      if (auth.useCloud() && session?.familyId) {
        require('./utils/cloud-api').analysis.invalidateCache({ familyId: session.familyId });
      }
    } catch (e) { /* ignore */ }
    this.scheduleBackgroundBasicAnalysis();
  },

  getAnalysisFilters(mode) {
    const key = mode || 'expense';
    if (!this.globalData.analysisFilters) {
      this.globalData.analysisFilters = {};
    }
    if (!this.globalData.analysisFilters[key]) {
      const analysis = require('./utils/analysis');
      const range = analysis.getDefaultDateRange();
      this.globalData.analysisFilters[key] = {
        filterStart: range.filterStart,
        filterEnd: range.filterEnd,
        parentFilters: [],
        categoryFilters: [],
        incomeCategories: [],
        dimensionIndex: 2,
        scopeType: 'family',
        scopeUserId: ''
      };
    }
    return this.globalData.analysisFilters[key];
  },

  getAnalysisCacheKey(saved, mode) {
    const dimensions = ['day', 'week', 'month'];
    return JSON.stringify({
      mode: mode || 'basic',
      analysisMode: saved.analysisMode || 'expense',
      version: this.globalData.recordsVersion,
      filterStart: saved.filterStart,
      filterEnd: saved.filterEnd,
      parentFilters: saved.parentFilters || [],
      categoryFilters: saved.categoryFilters || [],
      incomeCategories: saved.incomeCategories || [],
      dimension: dimensions[saved.dimensionIndex ?? 2] || 'month',
      scopeType: saved.scopeType || 'family',
      scopeUserId: saved.scopeUserId || ''
    });
  },

  buildAnalysisOptions(saved) {
    const dimensions = ['day', 'week', 'month'];
    const session = auth.getSession();
    const scope = saved.scopeType === 'member' && saved.scopeUserId
      ? { type: 'member', userId: saved.scopeUserId }
      : { type: 'family' };
    return {
      familyId: session?.familyId,
      recordsVersion: this.globalData.recordsVersion || 0,
      filterStart: saved.filterStart,
      filterEnd: saved.filterEnd,
      parentFilters: saved.parentFilters || [],
      categoryFilters: saved.categoryFilters || [],
      incomeCategories: saved.incomeCategories || [],
      dimension: dimensions[saved.dimensionIndex ?? 2] || 'month',
      mode: saved.analysisMode || 'expense',
      scope
    };
  },

  scheduleBackgroundBasicAnalysis() {
    if (this._bgBasicTimer) clearTimeout(this._bgBasicTimer);
    this._bgBasicTimer = setTimeout(() => {
      try {
        const analysisUtil = require('./utils/analysis');
        const saved = this.getAnalysisFilters('expense');
        const options = this.buildAnalysisOptions(saved);
        const cacheKey = this.getAnalysisCacheKey(saved, 'basic');
        if (analysisUtil.useCloudAnalysis()) {
          analysisUtil.computeCloudBasicAsync(options).then((result) => {
            this.globalData.cachedBasicAnalysis = { cacheKey, result };
          }).catch(() => {});
          return;
        }
        this.globalData.cachedBasicAnalysis = {
          cacheKey,
          result: analysisUtil.computeBasicAnalysis(options)
        };
      } catch (err) {
        console.error('background basic analysis failed', err);
      }
    }, 120);
  },

  saveAnalysisFilters(partial, mode) {
    const f = this.getAnalysisFilters(mode || partial.analysisMode || 'expense');
    Object.assign(f, partial);
    this.globalData.cachedDetailedAnalysis = null;
    this.scheduleBackgroundBasicAnalysis();
  }
});
