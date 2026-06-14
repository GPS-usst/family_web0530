const COLORS = ['#07c160', '#576b95', '#fa9d3b', '#6467f0', '#fa5151', '#10aeff', '#ffc300', '#9a60b4'];
const MAX_TIME_BARS = 400;
const TIME_CHART_LINE_THRESHOLD = 20;

function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatCurrency(v) {
  return (Number(v) || 0).toFixed(2);
}

function getAmount(r) {
  if (!r) return 0;
  const a = r.amount;
  if (a != null && !isNaN(a)) return Number(a);
  return 0;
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
    return { map, labels: Object.keys(map).sort() };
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

function buildTimeBuckets(filterStart, filterEnd, dimension) {
  if (!filterStart || !filterEnd) return { labels: null, map: {} };
  const { map, labels } = groupByTime([], dimension, filterStart, filterEnd);
  if (!labels || labels.length === 0) return { labels: null, map: {} };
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
    byCat: {},
    timeMap: time.map,
    timeLabels: time.labels
  };
}

function accumulateExpense(r, state, opts, parentSet, categorySet) {
  if (opts.filterStart && r.date < opts.filterStart) return;
  if (opts.filterEnd && r.date > opts.filterEnd) return;
  if (opts.createdBy && r.createdBy !== opts.createdBy) return;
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
  const catKey = `${p}\0${c}`;
  if (!state.byCat[catKey]) {
    state.byCat[catKey] = { parent: p, category: c, amountNum: 0, count: 0 };
  }
  state.byCat[catKey].amountNum += amount;
  state.byCat[catKey].count += 1;
  const tKey = getTimeKey(r, opts.dimension);
  const usePrebuilt = Array.isArray(state.timeLabels) && state.timeLabels.length > 0;
  if (usePrebuilt) {
    if (Object.prototype.hasOwnProperty.call(state.timeMap, tKey)) {
      state.timeMap[tKey] = (state.timeMap[tKey] || 0) + amount;
    }
  } else {
    state.timeMap[tKey] = (state.timeMap[tKey] || 0) + amount;
  }
}

function accumulateIncome(r, state, opts, categorySet) {
  if (opts.filterStart && r.date < opts.filterStart) return;
  if (opts.filterEnd && r.date > opts.filterEnd) return;
  if (opts.createdBy && r.createdBy !== opts.createdBy) return;
  const cat = r.incomeCategory || '其他';
  if (categorySet && !categorySet.has(cat)) return;
  const amount = getAmount(r);
  state.total += amount;
  state.count += 1;
  state.daySet[r.date] = 1;
  state.byParent[cat] = (state.byParent[cat] || 0) + amount;
  state.bySub[cat] = (state.bySub[cat] || 0) + amount;
  const catKey = cat;
  if (!state.byCat[catKey]) {
    state.byCat[catKey] = { parent: cat, category: cat, amountNum: 0, count: 0 };
  }
  state.byCat[catKey].amountNum += amount;
  state.byCat[catKey].count += 1;
  const tKey = getTimeKey(r, opts.dimension);
  const usePrebuilt = Array.isArray(state.timeLabels) && state.timeLabels.length > 0;
  if (usePrebuilt) {
    if (Object.prototype.hasOwnProperty.call(state.timeMap, tKey)) {
      state.timeMap[tKey] = (state.timeMap[tKey] || 0) + amount;
    }
  } else {
    state.timeMap[tKey] = (state.timeMap[tKey] || 0) + amount;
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

function toBars(map, total) {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .map(([name, amount], i) => ({
      name,
      amount: formatCurrency(amount),
      amountNum: amount,
      pct: total > 0 ? Math.round((amount / total) * 100) : 0,
      barPct: total > 0 ? Math.round((amount / total) * 100) : 0,
      color: COLORS[i % COLORS.length]
    }));
}

function buildStats(agg) {
  const avg = agg.count > 0 ? agg.total / agg.count : 0;
  const dailyAvg = agg.days > 0 ? agg.total / agg.days : 0;
  return {
    total: formatCurrency(agg.total),
    count: agg.count,
    avg: formatCurrency(avg),
    dailyAvg: formatCurrency(dailyAvg)
  };
}

function buildTimeSeries(agg, dimension) {
  const timeLabels = agg.timeLabels || [];
  const values = timeLabels.map((k) => agg.timeMap[k] || 0);
  const labels = timeLabels.map((k) => formatTimeLabel(k, dimension));
  return { labels, values, timeMap: agg.timeMap, timeLabels };
}

function buildTimeTrendBars(labels, values) {
  const maxV = Math.max(...values, 1);
  return labels.map((name, i) => ({
    name,
    amount: formatCurrency(values[i]),
    amountNum: values[i],
    barPct: Math.round((values[i] / maxV) * 100),
    color: '#07c160'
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

function computeExpenseAgg(records, opts) {
  const parentSet = opts.parentFilters?.length ? new Set(opts.parentFilters) : null;
  const categorySet = opts.categoryFilters?.length ? new Set(opts.categoryFilters) : null;
  const state = createAggregateState(opts);
  for (let i = 0; i < records.length; i++) {
    accumulateExpense(records[i], state, opts, parentSet, categorySet);
  }
  return finalizeAggregateState(state);
}

function computeIncomeAgg(records, opts) {
  const categorySet = opts.incomeCategories?.length ? new Set(opts.incomeCategories) : null;
  const state = createAggregateState(opts);
  for (let i = 0; i < records.length; i++) {
    accumulateIncome(records[i], state, opts, categorySet);
  }
  return finalizeAggregateState(state);
}

function formatBasicFromAgg(agg) {
  return {
    stats: buildStats(agg),
    parentBars: toBars(agg.byParent, agg.total),
    recordCount: agg.count
  };
}

function formatDetailedFromAgg(agg, dimension) {
  const timeSeries = buildTimeSeries(agg, dimension);
  const timeDisplay = enrichTimeSeriesDisplay(timeSeries);
  const tableRows = Object.values(agg.byCat)
    .map((row) => ({
      parent: row.parent,
      category: row.category,
      name: `${row.parent} / ${row.category}`,
      amount: formatCurrency(row.amountNum),
      amountNum: row.amountNum,
      count: row.count,
      pct: agg.total > 0 ? ((row.amountNum / agg.total) * 100).toFixed(1) : '0'
    }))
    .sort((a, b) => b.amountNum - a.amountNum);
  return {
    categoryBars: toBars(agg.bySub, agg.total),
    timeSeries,
    timeBars: timeDisplay.timeBars,
    useTimeLineChart: timeDisplay.useTimeLineChart,
    sampleCount: timeDisplay.sampleCount,
    tableRows
  };
}

function buildCacheKey(familyId, mode, scope, opts, level) {
  return [
    familyId,
    mode,
    scope.type === 'member' ? scope.userId : 'family',
    opts.filterStart,
    opts.filterEnd,
    (opts.parentFilters || []).join(','),
    (opts.categoryFilters || []).join(','),
    (opts.incomeCategories || []).join(','),
    opts.dimension,
    level
  ].join(':');
}

module.exports = {
  COLORS,
  MAX_TIME_BARS,
  TIME_CHART_LINE_THRESHOLD,
  computeExpenseAgg,
  computeIncomeAgg,
  formatBasicFromAgg,
  formatDetailedFromAgg,
  buildCacheKey,
  formatCurrency
};
