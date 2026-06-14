/**
 * 消费分析：分片单遍扫描 + 聚合缓存，支持异步进度回调
 */
const auth = require('./auth');
const categories = require('./categories');
const currency = require('./currency');
const records = require('./records');
const recordStore = require('./record-store');
const COLORS = ['#07c160', '#576b95', '#fa9d3b', '#6467f0', '#fa5151', '#10aeff', '#ffc300', '#9a60b4'];
const MAX_TIME_BARS = 400;
const TIME_CHART_LINE_THRESHOLD = 20;
const TIME_BAR_COLOR = '#07c160';
const SHARD_BATCH = 16;
let _recordsCache = { familyId: null, version: -1, data: null };
let _filteredCache = { key: null, data: null };
let _aggregateCache = { key: null, agg: null };
let _aggregateInflight = { key: null, promise: null };
function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function formatTimeLabel(key, dimension) {
  if (dimension === 'month') {
    const [y, m] = key.split('-');
    return `${y}/${parseInt(m, 10)}`;
  }
  if (dimension === 'week') {
    const d = new Date(key.replace(/-/g, '/') + ' 12:00:00');
    return `${d.getMonth() + 1}/${d.getDate()}周`;
  }
  const d = new Date(key.replace(/-/g, '/') + ' 12:00:00');
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
function buildTimeTrendBars(labels, values) {
  const maxV = Math.max(...values, 1);
  return labels.map((name, i) => ({
    name,
    amount: records.formatCurrency(values[i]),
    amountNum: values[i],
    barPct: Math.round((values[i] / maxV) * 100),
    color: TIME_BAR_COLOR
  }));
}

function enrichTimeSeriesDisplay(timeSeries) {
  const n = (timeSeries?.values || []).length;
  const useTimeLineChart = n > TIME_CHART_LINE_THRESHOLD;
  return {
    useTimeLineChart,
    sampleCount: n,
    timeBars: useTimeLineChart ? [] : buildTimeTrendBars(timeSeries.labels, timeSeries.values)
  };
}

function useCloudAnalysis() {
  const cloudConfig = require('../config/cloud');
  const cloudApi = require('./cloud-api');
  return cloudConfig.USE_CLOUD && cloudApi.isCloudEnabled();
}

function buildCloudQuery(options) {
  return {
    familyId: options.familyId,
    filterStart: options.filterStart || '',
    filterEnd: options.filterEnd || '',
    parentFilters: options.parentFilters || [],
    categoryFilters: options.categoryFilters || [],
    incomeCategories: options.incomeCategories || [],
    dimension: options.dimension || 'month',
    scope: options.scope,
    mode: options.mode || 'expense'
  };
}

function computeCloudBasicAsync(options) {
  return require('./cloud-api').analysis.basic(buildCloudQuery(options));
}

function computeCloudDetailAsync(options) {
  return require('./cloud-api').analysis.detail(buildCloudQuery(options));
}

function computeCloudOverviewAsync(options) {
  return require('./cloud-api').analysis.overview(buildCloudQuery(options));
}

/** 收支总览：WXML 不能调用 .toFixed，须在 JS 中格式化 */
function formatOverviewDisplay(raw) {
  if (!raw) return null;
  const fmt = (n) => records.formatCurrency(Number(n) || 0);
  return {
    balance: fmt(raw.balance),
    totalExpense: fmt(raw.totalExpense),
    totalIncome: fmt(raw.totalIncome),
    expenseTop: (raw.expenseTop || []).map((item) => ({
      name: item.name,
      amount: fmt(item.amount)
    })),
    incomeTop: (raw.incomeTop || []).map((item) => ({
      name: item.name,
      amount: fmt(item.amount)
    })),
    stats: raw.stats
  };
}

function toBars(map, total) {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .map(([name, amount], i) => ({
      name,
      amount: records.formatCurrency(amount),
      amountNum: amount,
      pct: total > 0 ? Math.round((amount / total) * 100) : 0,
      barPct: total > 0 ? Math.round((amount / total) * 100) : 0,
      color: COLORS[i % COLORS.length]
    }));
}
function getFilterCacheKey(options) {
  const {
    familyId,
    recordsVersion = 0,
    filterStart = '',
    filterEnd = '',
    parentFilters = [],
    categoryFilters = [],
    dimension = 'month'
  } = options;
  return JSON.stringify({
    familyId,
    recordsVersion,
    filterStart,
    filterEnd,
    parentFilters,
    categoryFilters,
    dimension
  });
}
function getAmount(r) {
  if (!r) return 0;
  const a = r.amount;
  if (a != null && !isNaN(a)) return a;
  return currency.getRecordAmountCny(r);
}
function normalizeOptions(options) {
  const session = auth.getSession();
  return {
    familyId: options.familyId || session?.familyId,
    recordsVersion: options.recordsVersion ?? 0,
    filterStart: options.filterStart || '',
    filterEnd: options.filterEnd || '',
    parentFilters: options.parentFilters || [],
    categoryFilters: options.categoryFilters || [],
    dimension: options.dimension || 'month'
  };
}
function buildTimeBuckets(filterStart, filterEnd, dimension) {
  if (!filterStart || !filterEnd) {
    return { labels: null, map: {} };
  }
  const { map, labels } = groupByTime([], dimension, filterStart, filterEnd);
  if (!labels || labels.length === 0) {
    return { labels: null, map: {} };
  }
  return { labels, map };
}
function getTimeKey(r, dimension) {
  if (dimension === 'month') return r.date.slice(0, 7);
  if (dimension === 'week') {
    const d = new Date(r.date.replace(/-/g, '/') + ' 12:00:00');
    const ws = new Date(d);
    ws.setDate(d.getDate() - d.getDay());
    return toDateStr(ws);
  }
  return r.date;
}
function createAggregateState(opts) {
  const time = buildTimeBuckets(opts.filterStart, opts.filterEnd, opts.dimension);
  return {
    total: 0,
    count: 0,
    daySet: {},
    byParent: {},
    bySub: {},
    bySubCount: {},
    byCat: {},
    timeMap: time.map,
    timeLabels: time.labels
  };
}
function accumulateRecord(r, state, opts, parentSet, categorySet) {
  if (opts.filterStart && r.date < opts.filterStart) return;
  if (opts.filterEnd && r.date > opts.filterEnd) return;
  if (parentSet && !parentSet.has(r.parentCategory)) return;
  if (categorySet && !categorySet.has(r.category)) return;
  const amount = getAmount(r);
  state.total += amount;
  state.count += 1;
  state.daySet[r.date] = 1;
  const p = r.parentCategory || '未分类';
  const c = r.category || '未分类';
  state.byParent[p] = (state.byParent[p] || 0) + amount;
  state.bySub[c] = (state.bySub[c] || 0) + amount;
  state.bySubCount[c] = (state.bySubCount[c] || 0) + 1;
  const catKey = `${p}\0${c}`;
  if (!state.byCat[catKey]) {
    state.byCat[catKey] = { parent: p, category: c, amountNum: 0, count: 0 };
  }
  state.byCat[catKey].amountNum += amount;
  state.byCat[catKey].count += 1;
  const tKey = getTimeKey(r, opts.dimension);
  const usePrebuiltBuckets = Array.isArray(state.timeLabels) && state.timeLabels.length > 0;
  if (usePrebuiltBuckets) {
    if (Object.prototype.hasOwnProperty.call(state.timeMap, tKey)) {
      state.timeMap[tKey] = (state.timeMap[tKey] || 0) + amount;
    }
  } else {
    state.timeMap[tKey] = (state.timeMap[tKey] || 0) + amount;
  }
}
function processShard(shard, state, opts, parentSet, categorySet) {
  for (let i = 0; i < shard.length; i++) {
    accumulateRecord(shard[i], state, opts, parentSet, categorySet);
  }
}
function finalizeAggregateState(state) {
  state.days = Object.keys(state.daySet).length;
  if (!state.timeLabels) {
    state.timeLabels = Object.keys(state.timeMap).sort();
    if (state.timeLabels.length > MAX_TIME_BARS) {
      state.timeLabels = state.timeLabels.slice(-MAX_TIME_BARS);
    }
  }
  return state;
}
function scanAggregateSync(opts) {
  const parentSet = opts.parentFilters.length > 0 ? new Set(opts.parentFilters) : null;
  const categorySet = opts.categoryFilters.length > 0 ? new Set(opts.categoryFilters) : null;
  const state = createAggregateState(opts);
  recordStore.forEachShard(opts.familyId, (shard) => {
    processShard(shard, state, opts, parentSet, categorySet);
  });
  return finalizeAggregateState(state);
}
function getOrScanAggregate(opts) {
  const key = getFilterCacheKey(opts);
  if (_aggregateCache.key === key && _aggregateCache.agg) {
    return _aggregateCache.agg;
  }
  const agg = scanAggregateSync(opts);
  _aggregateCache = { key, agg };
  return agg;
}
function computeAggregateAsync(options, callbacks = {}) {
  const opts = normalizeOptions(options);
  const { onProgress } = callbacks;
  const key = getFilterCacheKey(opts);
  if (_aggregateCache.key === key && _aggregateCache.agg) {
    if (onProgress) onProgress(1);
    return Promise.resolve(_aggregateCache.agg);
  }
  if (_aggregateInflight.key === key && _aggregateInflight.promise) {
    return _aggregateInflight.promise.then((agg) => {
      if (onProgress) onProgress(1);
      return agg;
    });
  }

  const promise = new Promise((resolve, reject) => {
    try {
      const parentSet = opts.parentFilters.length > 0 ? new Set(opts.parentFilters) : null;
      const categorySet = opts.categoryFilters.length > 0 ? new Set(opts.categoryFilters) : null;
      const state = createAggregateState(opts);
      const { shardCount } = recordStore.getShardMeta(opts.familyId);
      if (shardCount === 0) {
        const agg = finalizeAggregateState(state);
        _aggregateCache = { key, agg };
        if (onProgress) onProgress(1);
        resolve(agg);
        return;
      }
      let shardIndex = 0;
      const step = () => {
        try {
          const end = Math.min(shardIndex + SHARD_BATCH, shardCount);
          for (; shardIndex < end; shardIndex++) {
            const shard = recordStore.loadShardCached(opts.familyId, shardIndex);
            processShard(shard, state, opts, parentSet, categorySet);
          }
          if (onProgress) onProgress(shardIndex / shardCount);
          if (shardIndex >= shardCount) {
            const agg = finalizeAggregateState(state);
            _aggregateCache = { key, agg };
            resolve(agg);
          } else if (typeof wx !== 'undefined' && wx.nextTick) {
            wx.nextTick(step);
          } else {
            setTimeout(step, 0);
          }
        } catch (err) {
          reject(err);
        }
      };
      step();
    } catch (err) {
      reject(err);
    }
  }).finally(() => {
    if (_aggregateInflight.key === key) {
      _aggregateInflight = { key: null, promise: null };
    }
  });

  _aggregateInflight = { key, promise };
  return promise;
}
function buildStatsFromAgg(agg) {
  const { total, count, days } = agg;
  const avg = count > 0 ? total / count : 0;
  const dailyAvg = days > 0 ? total / days : 0;
  return {
    total: records.formatCurrency(total),
    count,
    avg: records.formatCurrency(avg),
    dailyAvg: records.formatCurrency(dailyAvg)
  };
}
function buildTableRowsFromAgg(agg) {
  const total = agg.total;
  return Object.values(agg.byCat)
    .map((row) => ({
      parent: row.parent,
      category: row.category,
      name: `${row.parent} / ${row.category}`,
      amount: records.formatCurrency(row.amountNum),
      amountNum: row.amountNum,
      count: row.count,
      pct: total > 0 ? ((row.amountNum / total) * 100).toFixed(1) : '0'
    }))
    .sort((a, b) => b.amountNum - a.amountNum);
}
function buildTimeSeriesFromAgg(agg, opts) {
  const timeLabels = agg.timeLabels || [];
  const values = timeLabels.map((k) => agg.timeMap[k] || 0);
  const labels = timeLabels.map((k) => formatTimeLabel(k, opts.dimension));
  return { labels, values, timeMap: agg.timeMap, timeLabels };
}
function formatBasicResult(agg) {
  return {
    stats: buildStatsFromAgg(agg),
    parentBars: toBars(agg.byParent, agg.total),
    recordCount: agg.count
  };
}
function formatDetailedResult(agg, opts) {
  const timeSeries = buildTimeSeriesFromAgg(agg, opts);
  const timeDisplay = enrichTimeSeriesDisplay(timeSeries);
  return {
    categoryBars: toBars(agg.bySub, agg.total),
    timeSeries,
    timeBars: timeDisplay.timeBars,
    useTimeLineChart: timeDisplay.useTimeLineChart,
    sampleCount: timeDisplay.sampleCount,
    tableRows: buildTableRowsFromAgg(agg)
  };
}
function loadRecordsCached(familyId, recordsVersion) {
  if (
    _recordsCache.familyId === familyId
    && _recordsCache.version === recordsVersion
    && _recordsCache.data
  ) {
    return _recordsCache.data;
  }
  const data = records.loadRecords(familyId);
  _recordsCache = { familyId, version: recordsVersion, data };
  _filteredCache = { key: null, data: null };
  return data;
}
function invalidateRecordsCache() {
  _recordsCache = { familyId: null, version: -1, data: null };
  _filteredCache = { key: null, data: null };
  _aggregateCache = { key: null, agg: null };
  _aggregateInflight = { key: null, promise: null };
  recordStore.invalidateShardCache();
}
function getFilteredRecords(options) {
  const session = auth.getSession();
  const familyId = options.familyId || session?.familyId;
  if (!familyId) return [];
  const cacheKey = getFilterCacheKey({ ...options, familyId, dimension: 'month' });
  if (_filteredCache.key === cacheKey && _filteredCache.data) {
    return _filteredCache.data;
  }
  const all = options.records || loadRecordsCached(familyId, options.recordsVersion ?? 0);
  const {
    filterStart,
    filterEnd,
    parentFilters = [],
    categoryFilters = []
  } = options;
  const parentSet = parentFilters.length > 0 ? new Set(parentFilters) : null;
  const categorySet = categoryFilters.length > 0 ? new Set(categoryFilters) : null;
  const filtered = [];
  for (let i = 0; i < all.length; i++) {
    const r = all[i];
    if (filterStart && r.date < filterStart) continue;
    if (filterEnd && r.date > filterEnd) continue;
    if (parentSet && !parentSet.has(r.parentCategory)) continue;
    if (categorySet && !categorySet.has(r.category)) continue;
    filtered.push(r);
  }
  _filteredCache = { key: cacheKey, data: filtered };
  return filtered;
}
function groupByTime(filtered, dimension, filterStart, filterEnd) {
  const map = {};
  for (let i = 0; i < filtered.length; i++) {
    const r = filtered[i];
    let key;
    if (dimension === 'month') key = r.date.slice(0, 7);
    else if (dimension === 'week') {
      const d = new Date(r.date.replace(/-/g, '/') + ' 12:00:00');
      const ws = new Date(d);
      ws.setDate(d.getDate() - d.getDay());
      key = toDateStr(ws);
    } else key = r.date;
    map[key] = (map[key] || 0) + getAmount(r);
  }
  if (!filterStart || !filterEnd) {
    const labels = Object.keys(map).sort();
    return { map, labels };
  }
  const labels = [];
  const filled = {};
  if (dimension === 'month') {
    let [y, m] = filterStart.slice(0, 7).split('-').map(Number);
    const [ey, em] = filterEnd.slice(0, 7).split('-').map(Number);
    while (y < ey || (y === ey && m <= em)) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      labels.push(key);
      filled[key] = map[key] || 0;
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
  } else if (dimension === 'week') {
    const cur = new Date(filterStart.replace(/-/g, '/') + ' 12:00:00');
    cur.setDate(cur.getDate() - cur.getDay());
    const endDate = new Date(filterEnd.replace(/-/g, '/') + ' 12:00:00');
    while (cur <= endDate) {
      const key = toDateStr(cur);
      labels.push(key);
      filled[key] = map[key] || 0;
      cur.setDate(cur.getDate() + 7);
    }
  } else {
    const cur = new Date(filterStart.replace(/-/g, '/') + ' 12:00:00');
    const endDate = new Date(filterEnd.replace(/-/g, '/') + ' 12:00:00');
    const spanDays = Math.ceil((endDate - cur) / 86400000) + 1;
    let startCur = cur;
    if (spanDays > MAX_TIME_BARS) {
      startCur = new Date(endDate);
      startCur.setDate(startCur.getDate() - MAX_TIME_BARS + 1);
    }
    while (startCur <= endDate) {
      const key = toDateStr(startCur);
      labels.push(key);
      filled[key] = map[key] || 0;
      startCur.setDate(startCur.getDate() + 1);
    }
  }
  return { map: filled, labels };
}
function computeBasicAnalysis(options) {
  const opts = normalizeOptions(options);
  const agg = getOrScanAggregate(opts);
  return formatBasicResult(agg);
}
function computeDetailedAnalysis(options) {
  const opts = normalizeOptions(options);
  const agg = getOrScanAggregate(opts);
  return formatDetailedResult(agg, opts);
}
function computeAnalysis(options) {
  const opts = normalizeOptions(options);
  const agg = getOrScanAggregate(opts);
  const basic = formatBasicResult(agg);
  const detailed = formatDetailedResult(agg, opts);
  return {
    stats: basic.stats,
    parentBars: basic.parentBars,
    categoryBars: detailed.categoryBars,
    timeSeries: detailed.timeSeries,
    timeBars: detailed.timeBars,
    useTimeLineChart: detailed.useTimeLineChart,
    tableRows: detailed.tableRows,
    recordCount: basic.recordCount
  };
}
function formatFilterLabel(selected, allLabel) {
  if (!selected || selected.length === 0) return allLabel || '全部';
  if (selected.length === 1) return selected[0];
  if (selected.length === 2) return `${selected[0]}、${selected[1]}`;
  return `${selected[0]}、${selected[1]} 等 ${selected.length} 项`;
}
function buildParentFilterList(tree, selectedParents) {
  const sel = new Set(selectedParents || []);
  return categories.getAllParentCategories(tree).map((name) => ({
    name,
    checked: sel.has(name)
  }));
}
function buildCategoryFilterList(tree, selectedParents, selectedCategories) {
  const sel = new Set(selectedCategories || []);
  if (!selectedParents || selectedParents.length === 0) {
    return [{
      parent: '',
      flat: true,
      children: categories.getAllSubCategories(tree).map((name) => ({
        name,
        parent: categories.getParentCategory(tree, name) || '',
        checked: sel.has(name)
      }))
    }];
  }
  const groups = [];
  selectedParents.forEach((parent) => {
    const children = (tree[parent] || []).map((name) => ({
      name,
      parent,
      checked: sel.has(name)
    }));
    if (children.length > 0) groups.push({ parent, children });
  });
  return groups;
}
function getDefaultDateRange() {
  const now = new Date();
  const end = records.getEntryDate();
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  return { filterStart: start, filterEnd: end };
}
function buildTimeSeries(filtered, dimension, filterStart, filterEnd) {
  const { map: timeMap, labels: timeLabels } = groupByTime(
    filtered,
    dimension,
    filterStart,
    filterEnd
  );
  const values = timeLabels.map((k) => timeMap[k] || 0);
  const labels = timeLabels.map((k) => formatTimeLabel(k, dimension));
  return { labels, values, timeMap, timeLabels };
}
module.exports = {
  COLORS,
  MAX_TIME_BARS,
  TIME_CHART_LINE_THRESHOLD,
  SHARD_BATCH,
  computeAnalysis,
  computeBasicAnalysis,
  computeDetailedAnalysis,
  computeAggregateAsync,
  formatBasicResult,
  formatDetailedResult,
  getFilteredRecords,
  invalidateRecordsCache,
  formatFilterLabel,
  buildParentFilterList,
  buildCategoryFilterList,
  getDefaultDateRange,
  getFilterCacheKey,
  buildTimeTrendBars,
  enrichTimeSeriesDisplay,
  buildTimeSeries,
  useCloudAnalysis,
  computeCloudBasicAsync,
  computeCloudDetailAsync,
  computeCloudOverviewAsync,
  formatOverviewDisplay
};

