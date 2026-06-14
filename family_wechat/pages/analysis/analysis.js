const auth = require('../../utils/auth');
const categories = require('../../utils/categories');
const analysisUtil = require('../../utils/analysis');
const permissions = require('../../utils/permissions');
const cloudApi = require('../../utils/cloud-api');
const splineChart = require('../../utils/spline-chart');
const { applyPageLayout, showTabBar } = require('../../utils/layout');

const EMPTY_DETAILED = {
  categoryBars: [],
  tableRows: [],
  timeBars: [],
  hasTimeSeries: false,
  useTimeLineChart: false,
  timeChartHint: '',
  _timeSeries: null
};

Page({
  data: {
    analysisMode: 'expense',
    pageTitle: '分析',
    showScopePicker: false,
    scopeOptions: [{ label: '家庭总体', userId: '' }],
    scopeIndex: 0,
    scopeHint: '',
    statTotalLabel: '总支出',
    chartTitle: '大类占比',
    chartHint: '支出结构',
    overview: null,
    filterStart: '',
    filterEnd: '',
    dimensionOptions: ['按日', '按周', '按月'],
    dimensionValues: ['day', 'week', 'month'],
    dimensionIndex: 2,
    parentFilterSummary: '全部',
    categoryFilterSummary: '全部',
    parentPanelOpen: false,
    categoryPanelOpen: false,
    parentFilterSearch: '',
    categoryFilterSearch: '',
    parentFilterList: [],
    categoryFilterGroups: [],
    parentDraftFilters: [],
    categoryDraftFilters: [],
    categoryScopeHint: '',
    stats: { total: '0.00', count: 0, avg: '0.00', dailyAvg: '0.00' },
    parentBars: [],
    categoryBars: [],
    timeBars: [],
    tableRows: [],
    analyzing: false,
    analysisProgress: 0,
    analysisProgressText: '',
    detailMode: false,
    detailAnalyzing: false,
    hasTimeSeries: false,
    useTimeLineChart: false,
    timeChartHint: '',
    navTop: 64,
    scrollHeight: 500
  },

  onLoad() {
    applyPageLayout(this);
    this._lastRecordsVersion = -1;
    this._hasApplied = false;
    this._analyzeToken = 0;
    this._detailToken = 0;
    const app = getApp();
    if (app.globalData.analysisMode) {
      this.setData({ analysisMode: app.globalData.analysisMode });
      this.updateModeLabels(app.globalData.analysisMode);
    }
  },

  onHide() {
    this._hideAnalysisLoading();
    showTabBar(this);
  },

  onShow() {
    if (!getApp().checkAuth()) return;
    showTabBar(this, 2);
    applyPageLayout(this);
    const app = getApp();
    if (app.globalData.analysisMode) {
      this.setData({ analysisMode: app.globalData.analysisMode });
      this.updateModeLabels(app.globalData.analysisMode);
    }
    const session = auth.getSession();
    const afterCategories = () => {
      this.loadScopeOptions().then(() => {
        this.syncFiltersFromApp();
        const version = getApp().globalData.recordsVersion || 0;
        if (!this._hasApplied || version !== this._lastRecordsVersion) {
          this._lastRecordsVersion = version;
          this.resetDetailMode();
          this.scheduleBasicAnalysis();
        }
        this._hasApplied = true;
        this._syncTabBarForPanels();
        getApp().checkPendingReclassify(this);
      });
    };
    if (categories.useCloud() && session?.familyId) {
      categories.ensureCategoryConfigLoadedAsync(session.familyId)
        .then(afterCategories)
        .catch(afterCategories);
      return;
    }
    afterCategories();
  },

  switchAnalysisMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (mode === this.data.analysisMode) return;
    getApp().globalData.analysisMode = mode;
    this.setData({ analysisMode: mode, overview: null });
    this.updateModeLabels(mode);
    this.syncFiltersFromApp();
    this.resetDetailMode();
    this.scheduleBasicAnalysis();
  },

  updateModeLabels(mode) {
    if (mode === 'income') {
      this.setData({ statTotalLabel: '总收入', chartTitle: '收入分类占比', chartHint: '收入结构' });
    } else if (mode === 'overview') {
      this.setData({ statTotalLabel: '结余', chartTitle: '收支总览', chartHint: '' });
    } else {
      this.setData({ statTotalLabel: '总支出', chartTitle: '大类占比', chartHint: '支出结构' });
    }
  },

  async loadScopeOptions() {
    const session = auth.getSession();
    const role = permissions.getCurrentRole();
    if (role === 'member') {
      this.setData({
        showScopePicker: false,
        pageTitle: '我的收支分析',
        scopeHint: '以下为你的个人收支统计'
      });
      getApp().saveAnalysisFilters({
        scopeType: 'member',
        scopeUserId: session.userId,
        analysisMode: this.data.analysisMode
      }, this.data.analysisMode);
      return;
    }
    const options = [{ label: '家庭总体', userId: '' }];
    try {
      if (auth.useCloud()) {
        const info = await cloudApi.family.getInfo({ familyId: session.familyId });
        (info.members || []).forEach((m) => {
          options.push({ label: m.nickName || '成员', userId: m.userId });
        });
      } else {
        const family = require('../../utils/family');
        const fam = family.getFamilyById(session.familyId);
        (fam?.members || []).forEach((m) => {
          options.push({ label: m.username || m.nickName || '成员', userId: m.userId });
        });
      }
    } catch (e) { /* ignore */ }
    this.setData({ showScopePicker: true, scopeOptions: options, pageTitle: '分析', scopeHint: '' });
  },

  onScopeChange(e) {
    const idx = Number(e.detail.value);
    const opt = this.data.scopeOptions[idx] || this.data.scopeOptions[0];
    this.setData({ scopeIndex: idx });
    getApp().saveAnalysisFilters({
      scopeType: opt.userId ? 'member' : 'family',
      scopeUserId: opt.userId || '',
      analysisMode: this.data.analysisMode
    }, this.data.analysisMode);
    this.onFilterChanged();
  },

  resetDetailMode() {
    this.setData({
      detailMode: false,
      detailAnalyzing: false,
      ...EMPTY_DETAILED
    });
  },

  syncFiltersFromApp() {
    const mode = this.data.analysisMode || 'expense';
    this.updateModeLabels(mode);
    const saved = getApp().getAnalysisFilters(mode);
    const session = auth.getSession();
    const tree = categories.loadCategories(session.familyId);
    this._categoryTree = tree;
    let scopeIndex = 0;
    if (saved.scopeUserId && this.data.scopeOptions) {
      const idx = this.data.scopeOptions.findIndex((o) => o.userId === saved.scopeUserId);
      if (idx >= 0) scopeIndex = idx;
    }

    this.setData({
      filterStart: saved.filterStart,
      filterEnd: saved.filterEnd,
      dimensionIndex: saved.dimensionIndex ?? 2,
      scopeIndex,
      parentFilterSummary: analysisUtil.formatFilterLabel(saved.parentFilters, '全部'),
      categoryFilterSummary: analysisUtil.formatFilterLabel(saved.categoryFilters, '全部'),
      parentFilterList: analysisUtil.buildParentFilterList(tree, saved.parentFilters),
      categoryFilterGroups: (saved.parentFilters && saved.parentFilters.length)
        ? analysisUtil.buildCategoryFilterList(tree, saved.parentFilters, saved.categoryFilters)
        : []
    });
  },

  persistFilters(partial) {
    getApp().saveAnalysisFilters({ ...partial, analysisMode: this.data.analysisMode }, this.data.analysisMode);
  },

  _setTabBarHidden(hidden) {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ hidden: !!hidden });
    }
  },

  _ensureTabBarVisible() {
    if (!this.data.parentPanelOpen && !this.data.categoryPanelOpen) {
      showTabBar(this, 2);
    }
  },

  _syncTabBarForPanels() {
    const anyOpen = this.data.parentPanelOpen || this.data.categoryPanelOpen;
    if (anyOpen) {
      this._setTabBarHidden(true);
    } else {
      showTabBar(this, 2);
    }
  },

  _showAnalysisLoading(title) {
    if (this._analysisLoadingVisible) return;
    this._analysisLoadingVisible = true;
    wx.showLoading({ title: title || '分析中…', mask: true });
  },

  _hideAnalysisLoading() {
    if (!this._analysisLoadingVisible) return;
    this._analysisLoadingVisible = false;
    wx.hideLoading();
  },

  onFilterChanged() {
    const wasDetail = this.data.detailMode;
    this.resetDetailMode();
    this.scheduleBasicAnalysis();
    if (wasDetail) {
      this.setData({ detailMode: true });
      this.scheduleDetailedAnalysis();
    }
  },

  _getCommittedParentFilters() {
    return getApp().getAnalysisFilters(this.data.analysisMode).parentFilters || [];
  },

  _buildCategoryPanelGroups(parentFilters, categoryDraft) {
    if (!parentFilters || parentFilters.length === 0) {
      return { groups: [], hint: '请先在「大类」中选择至少一个大类' };
    }
    const groups = analysisUtil.buildCategoryFilterList(
      this._categoryTree,
      parentFilters,
      categoryDraft
    );
    const hint = parentFilters.length === 1
      ? `仅显示「${parentFilters[0]}」下的子分类`
      : `仅显示已选 ${parentFilters.length} 个大类下的子分类`;
    return { groups, hint };
  },

  onStartChange(e) {
    const filterStart = e.detail.value;
    this.persistFilters({ filterStart });
    this.setData({ filterStart });
    this.onFilterChanged();
  },

  onEndChange(e) {
    const filterEnd = e.detail.value;
    this.persistFilters({ filterEnd });
    this.setData({ filterEnd });
    this.onFilterChanged();
  },

  onDimensionChange(e) {
    const dimensionIndex = Number(e.detail.value);
    this.persistFilters({ dimensionIndex });
    this.setData({ dimensionIndex });
    if (this.data.detailMode) {
      this.scheduleDetailedAnalysis();
    }
  },

  openParentPanel() {
    const saved = getApp().getAnalysisFilters(this.data.analysisMode);
    const draft = [...(saved.parentFilters || [])];
    this.setData({
      parentPanelOpen: true,
      parentDraftFilters: draft,
      parentFilterSearch: '',
      parentFilterList: analysisUtil.buildParentFilterList(this._categoryTree, draft)
    }, () => this._syncTabBarForPanels());
  },

  closeParentPanel() {
    this.setData({ parentPanelOpen: false }, () => this._syncTabBarForPanels());
  },

  cancelParentFilter() {
    this.closeParentPanel();
  },

  onParentMaskTap() {
    this.cancelParentFilter();
  },

  openCategoryPanel() {
    const saved = getApp().getAnalysisFilters(this.data.analysisMode);
    const parentFilters = saved.parentFilters || [];
    const draft = [...(saved.categoryFilters || [])];
    const { groups, hint } = this._buildCategoryPanelGroups(parentFilters, draft);
    this.setData({
      categoryPanelOpen: true,
      categoryDraftFilters: draft,
      categoryFilterSearch: '',
      categoryScopeHint: hint,
      categoryFilterGroups: this._filterCategoryGroups(groups)
    }, () => this._syncTabBarForPanels());
  },

  closeCategoryPanel() {
    this.setData({ categoryPanelOpen: false }, () => this._syncTabBarForPanels());
  },

  cancelCategoryFilter() {
    this.closeCategoryPanel();
  },

  onCategoryMaskTap() {
    this.cancelCategoryFilter();
  },

  onParentSearch(e) {
    this.setData({ parentFilterSearch: e.detail.value });
    const list = analysisUtil.buildParentFilterList(this._categoryTree, this.data.parentDraftFilters);
    this.setData({ parentFilterList: this._filterParentList(list) });
  },

  onCategorySearch(e) {
    this.setData({ categoryFilterSearch: e.detail.value });
    const parentFilters = this._getCommittedParentFilters();
    const { groups } = this._buildCategoryPanelGroups(parentFilters, this.data.categoryDraftFilters);
    this.setData({ categoryFilterGroups: this._filterCategoryGroups(groups) });
  },

  _filterParentList(list) {
    const q = (this.data.parentFilterSearch || '').trim().toLowerCase();
    return list.map((item) => ({
      ...item,
      hidden: q.length > 0 && !item.name.toLowerCase().includes(q)
    }));
  },

  _filterCategoryGroups(groups) {
    const q = (this.data.categoryFilterSearch || '').trim().toLowerCase();
    return groups.map((g) => ({
      ...g,
      children: g.children.map((c) => ({
        ...c,
        hidden: q.length > 0 && !c.name.toLowerCase().includes(q)
      }))
    })).map((g) => ({
      ...g,
      hidden: g.children.every((c) => c.hidden)
    }));
  },

  toggleParentItem(e) {
    const name = e.currentTarget.dataset.name;
    let draft = [...this.data.parentDraftFilters];
    const idx = draft.indexOf(name);
    if (idx >= 0) draft.splice(idx, 1);
    else draft.push(name);
    this.setData({
      parentDraftFilters: draft,
      parentFilterList: this._filterParentList(analysisUtil.buildParentFilterList(this._categoryTree, draft))
    });
  },

  toggleCategoryItem(e) {
    const name = e.currentTarget.dataset.name;
    let draft = [...this.data.categoryDraftFilters];
    const idx = draft.indexOf(name);
    if (idx >= 0) draft.splice(idx, 1);
    else draft.push(name);
    const parentFilters = this._getCommittedParentFilters();
    const { groups } = this._buildCategoryPanelGroups(parentFilters, draft);
    this.setData({
      categoryDraftFilters: draft,
      categoryFilterGroups: this._filterCategoryGroups(groups)
    });
  },

  selectAllParents() {
    const all = categories.getAllParentCategories(this._categoryTree);
    this.setData({
      parentDraftFilters: all,
      parentFilterList: this._filterParentList(analysisUtil.buildParentFilterList(this._categoryTree, all))
    });
  },

  clearParents() {
    this.setData({
      parentDraftFilters: [],
      parentFilterList: this._filterParentList(analysisUtil.buildParentFilterList(this._categoryTree, []))
    });
  },

  selectAllCategories() {
    const parentFilters = this._getCommittedParentFilters();
    if (!parentFilters.length) {
      wx.showToast({ title: '请先选择大类', icon: 'none' });
      return;
    }
    const groups = analysisUtil.buildCategoryFilterList(this._categoryTree, parentFilters, []);
    const all = [];
    groups.forEach((g) => g.children.forEach((c) => all.push(c.name)));
    this.setData({
      categoryDraftFilters: all,
      categoryFilterGroups: this._filterCategoryGroups(
        analysisUtil.buildCategoryFilterList(this._categoryTree, parentFilters, all)
      )
    });
  },

  clearCategories() {
    const parentFilters = this._getCommittedParentFilters();
    const { groups } = this._buildCategoryPanelGroups(parentFilters, []);
    this.setData({
      categoryDraftFilters: [],
      categoryFilterGroups: this._filterCategoryGroups(groups)
    });
  },

  commitParentFilter() {
    const parentFilters = [...this.data.parentDraftFilters];
    const saved = getApp().getAnalysisFilters(this.data.analysisMode);
    let categoryFilters = [];
    if (parentFilters.length > 0) {
      const available = analysisUtil.buildCategoryFilterList(this._categoryTree, parentFilters, [])
        .flatMap((g) => g.children.map((c) => c.name));
      categoryFilters = (saved.categoryFilters || []).filter((c) => available.includes(c));
    }

    this.persistFilters({ parentFilters, categoryFilters });
    this.setData({
      parentPanelOpen: false,
      parentFilterSummary: analysisUtil.formatFilterLabel(parentFilters, '全部'),
      categoryFilterSummary: analysisUtil.formatFilterLabel(categoryFilters, '全部'),
      categoryFilterGroups: parentFilters.length
        ? analysisUtil.buildCategoryFilterList(this._categoryTree, parentFilters, categoryFilters)
        : []
    }, () => this._syncTabBarForPanels());
    this.onFilterChanged();
  },

  commitCategoryFilter() {
    const parentFilters = this._getCommittedParentFilters();
    if (!parentFilters.length) {
      wx.showToast({ title: '请先选择大类', icon: 'none' });
      return;
    }
    const categoryFilters = [...this.data.categoryDraftFilters];
    this.persistFilters({ categoryFilters });
    this.setData({
      categoryPanelOpen: false,
      categoryFilterSummary: analysisUtil.formatFilterLabel(categoryFilters, '全部')
    }, () => this._syncTabBarForPanels());
    this.onFilterChanged();
  },

  stopPanelTap() {},

  runDetailedAnalysis() {
    if (this.data.analyzing || this.data.detailAnalyzing) return;
    this.setData({ detailMode: true });
    this.scheduleDetailedAnalysis();
  },

  scheduleBasicAnalysis() {
    if (this._basicTimer) clearTimeout(this._basicTimer);
    this._basicTimer = setTimeout(() => this.applyBasicAnalysisAsync(), 30);
  },

  scheduleDetailedAnalysis() {
    if (this._detailTimer) clearTimeout(this._detailTimer);
    this._detailTimer = setTimeout(() => this.applyDetailedAnalysisAsync(), 30);
  },

  getAnalysisOptions() {
    const app = getApp();
    const mode = this.data.analysisMode || 'expense';
    const saved = app.getAnalysisFilters(mode);
    saved.analysisMode = mode;
    const opts = app.buildAnalysisOptions(saved);
    opts.mode = mode;
    opts.dimension = this.data.dimensionValues[this.data.dimensionIndex] || 'month';
    return opts;
  },

  drawTimeChart(series, useLineChart) {
    if (!series || !series.labels || !series.labels.length || !useLineChart) return;
    wx.nextTick(() => {
      const query = wx.createSelectorQuery();
      query.select('#time-spline-canvas').fields({ node: true, size: true }).exec((res) => {
        const info = res && res[0];
        const canvas = info?.node;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const dpr = wx.getWindowInfo?.()?.pixelRatio || wx.getSystemInfoSync().pixelRatio || 2;
        canvas.width = info.width * dpr;
        canvas.height = info.height * dpr;
        ctx.scale(dpr, dpr);
        splineChart.drawLineChart(ctx, info.width, info.height, series.labels, series.values);
      });
    });
  },

  _applyTimeTrendDisplay(detailed) {
    const series = detailed.timeSeries;
    const hasTimeSeries = !!(series && series.labels && series.labels.length);
    if (!hasTimeSeries) {
      return { timeBars: [], hasTimeSeries: false, useTimeLineChart: false, timeChartHint: '' };
    }
    const enriched = (detailed.useTimeLineChart != null)
      ? {
        useTimeLineChart: !!detailed.useTimeLineChart,
        timeBars: detailed.timeBars || [],
        sampleCount: detailed.sampleCount || series.labels.length
      }
      : analysisUtil.enrichTimeSeriesDisplay(series);
    const hint = enriched.useTimeLineChart
      ? `折线图 · ${enriched.sampleCount} 个时间点`
      : `柱形图 · ${enriched.sampleCount} 个时间点`;
    return {
      timeBars: enriched.timeBars,
      hasTimeSeries: true,
      useTimeLineChart: enriched.useTimeLineChart,
      timeChartHint: hint
    };
  },

  applyBasicAnalysisAsync() {
    const token = ++this._analyzeToken;
    const app = getApp();
    const mode = this.data.analysisMode || 'expense';
    const saved = app.getAnalysisFilters(mode);
    const cacheKey = app.getAnalysisCacheKey(saved, mode === 'overview' ? 'overview' : 'basic');
    const cached = app.globalData.cachedBasicAnalysis;
    const options = this.getAnalysisOptions();

    if (cached && cached.cacheKey === cacheKey) {
      if (mode === 'overview') {
        this._hideAnalysisLoading();
        this.setData({
          overview: analysisUtil.formatOverviewDisplay(cached.result),
          analyzing: false,
          analysisProgress: 100,
          analysisProgressText: ''
        });
        this._hasApplied = true;
        this._ensureTabBarVisible();
        return;
      }
      this._applyBasicResult(cached.result, token, cacheKey, mode);
      return;
    }

    if (mode === 'overview') {
      this.setData({ analyzing: true, analysisProgressText: '正在汇总收支…' });
      this._showAnalysisLoading('分析中…');
      const run = analysisUtil.useCloudAnalysis()
        ? analysisUtil.computeCloudOverviewAsync(options)
        : Promise.reject(new Error('overview requires cloud'));
      run.then((result) => {
        if (token !== this._analyzeToken) return;
        app.globalData.cachedBasicAnalysis = { cacheKey, result };
        this._hideAnalysisLoading();
        this.setData({
          overview: analysisUtil.formatOverviewDisplay(result),
          analyzing: false,
          analysisProgress: 100,
          analysisProgressText: ''
        });
        this._hasApplied = true;
        this._ensureTabBarVisible();
      }).catch(() => {
        if (token !== this._analyzeToken) return;
        this._hideAnalysisLoading();
        this.setData({ analyzing: false, overview: null });
        wx.showToast({ title: '收支总览需云开发', icon: 'none' });
        this._ensureTabBarVisible();
      });
      return;
    }

    this.setData({
      analyzing: true,
      analysisProgress: 0,
      analysisProgressText: '正在分析…',
      overview: null
    });
    this._showAnalysisLoading('分析中…');

    const runPromise = analysisUtil.useCloudAnalysis()
      ? analysisUtil.computeCloudBasicAsync(options)
      : analysisUtil.computeAggregateAsync(options, {
        onProgress: (ratio) => {
          if (token !== this._analyzeToken) return;
          const pct = Math.min(99, Math.round(ratio * 100));
          if (pct !== this.data.analysisProgress) {
            this.setData({ analysisProgress: pct, analysisProgressText: `正在分析… ${pct}%` });
          }
        }
      }).then((agg) => analysisUtil.formatBasicResult(agg));

    runPromise.then((result) => {
      if (token !== this._analyzeToken) return;
      app.globalData.cachedBasicAnalysis = { cacheKey, result };
      this._applyBasicResult(result, token, cacheKey, mode);
    }).catch((err) => {
      console.error('basic analysis error', err);
      if (token !== this._analyzeToken) return;
      this._hideAnalysisLoading();
      this.setData({
        stats: { total: '0.00', count: 0, avg: '0.00', dailyAvg: '0.00' },
        parentBars: [],
        analyzing: false,
        analysisProgress: 0,
        analysisProgressText: ''
      });
      wx.showToast({ title: '分析失败', icon: 'none' });
      this._ensureTabBarVisible();
    });
  },

  _applyBasicResult(result, token, cacheKey, mode) {
    if (token !== this._analyzeToken) return;
    this._hideAnalysisLoading();
    this.setData({
      stats: result.stats,
      parentBars: result.parentBars,
      analyzing: false,
      analysisProgress: 100,
      analysisProgressText: ''
    });
    this._hasApplied = true;
    this._ensureTabBarVisible();
  },

  applyDetailedAnalysisAsync() {
    const token = ++this._detailToken;
    const app = getApp();
    const saved = app.getAnalysisFilters(this.data.analysisMode);
    const cacheKey = app.getAnalysisCacheKey(saved, 'detailed');
    const cached = app.globalData.cachedDetailedAnalysis;
    const options = this.getAnalysisOptions();

    if (cached && cached.cacheKey === cacheKey) {
      this._hideAnalysisLoading();
      this._timeSeries = cached.result.timeSeries;
      const timeDisplay = this._applyTimeTrendDisplay(cached.result);
      this.setData({
        categoryBars: cached.result.categoryBars,
        tableRows: cached.result.tableRows,
        timeBars: timeDisplay.timeBars,
        hasTimeSeries: timeDisplay.hasTimeSeries,
        useTimeLineChart: timeDisplay.useTimeLineChart,
        timeChartHint: timeDisplay.timeChartHint,
        detailAnalyzing: false,
        analysisProgress: 100,
        analysisProgressText: '',
        detailMode: true
      }, () => {
        this.drawTimeChart(this._timeSeries, timeDisplay.useTimeLineChart);
        this._ensureTabBarVisible();
      });
      return;
    }

    this.setData({
      detailAnalyzing: true,
      detailMode: true,
      analysisProgress: 0,
      analysisProgressText: '正在详细分析…'
    });
    this._showAnalysisLoading('详细分析…');

    const detailPromise = analysisUtil.useCloudAnalysis()
      ? analysisUtil.computeCloudDetailAsync(options)
      : analysisUtil.computeAggregateAsync(options, {
        onProgress: (ratio) => {
          if (token !== this._detailToken) return;
          const pct = Math.min(99, Math.round(ratio * 100));
          if (pct !== this.data.analysisProgress) {
            this.setData({
              analysisProgress: pct,
              analysisProgressText: `正在详细分析… ${pct}%`
            });
          }
        }
      }).then((agg) => analysisUtil.formatDetailedResult(agg, options));

    detailPromise.then((detailed) => {
      if (token !== this._detailToken) return;
      app.globalData.cachedDetailedAnalysis = {
        cacheKey,
        result: {
          categoryBars: detailed.categoryBars,
          tableRows: detailed.tableRows,
          timeSeries: detailed.timeSeries,
          timeBars: detailed.timeBars,
          useTimeLineChart: detailed.useTimeLineChart,
          sampleCount: detailed.sampleCount
        }
      };
      this._timeSeries = detailed.timeSeries;
      this._hideAnalysisLoading();
      const timeDisplay = this._applyTimeTrendDisplay(detailed);
      this.setData({
        categoryBars: detailed.categoryBars,
        tableRows: detailed.tableRows,
        timeBars: timeDisplay.timeBars,
        hasTimeSeries: timeDisplay.hasTimeSeries,
        useTimeLineChart: timeDisplay.useTimeLineChart,
        timeChartHint: timeDisplay.timeChartHint,
        detailAnalyzing: false,
        analysisProgress: 100,
        analysisProgressText: ''
      }, () => {
        this.drawTimeChart(detailed.timeSeries, timeDisplay.useTimeLineChart);
        this._ensureTabBarVisible();
      });
    }).catch((err) => {
      console.error('detailed analysis error', err);
      if (token !== this._detailToken) return;
      this._hideAnalysisLoading();
      this.setData({
        detailAnalyzing: false,
        analysisProgress: 0,
        analysisProgressText: ''
      });
      wx.showToast({ title: '详细分析失败', icon: 'none' });
      this._ensureTabBarVisible();
    });
  },

  onRecordsReclassified() {
    this._lastRecordsVersion = -1;
    this.resetDetailMode();
    this.scheduleBasicAnalysis();
  }
});
