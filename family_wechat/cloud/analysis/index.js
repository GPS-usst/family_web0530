const cloud = require('wx-server-sdk');
const { ok, err } = require('./common/response');
const { getRole, resolveAnalysisScope } = require('./common/permissions');
const {
  computeExpenseAgg,
  computeIncomeAgg,
  formatBasicFromAgg,
  formatDetailedFromAgg,
  buildCacheKey
} = require('./common/analysis-core');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

async function fetchRecords(collection, familyId, opts) {
  let query = { familyId };
  if (opts.filterStart) query.date = _.gte(opts.filterStart);
  if (opts.filterEnd) {
    query.date = query.date ? _.and(query.date, _.lte(opts.filterEnd)) : _.lte(opts.filterEnd);
  }
  if (opts.createdBy) query.createdBy = opts.createdBy;

  const all = [];
  const PAGE = 500;
  let skip = 0;
  while (true) {
    const res = await db.collection(collection).where(query)
      .skip(skip).limit(PAGE).get();
    all.push(...res.data);
    if (res.data.length < PAGE) break;
    skip += PAGE;
    if (skip > 20000) break;
  }
  return all;
}

async function getCached(cacheKey) {
  const res = await db.collection('analysis_cache').where({ cacheKey }).limit(1).get();
  const row = res.data[0];
  if (!row) return null;
  const age = (Date.now() - new Date(row.computedAt).getTime()) / 1000;
  if (age > (row.ttl || 3600)) return null;
  return row.payload;
}

async function setCache(cacheKey, familyId, payload) {
  const existing = await db.collection('analysis_cache').where({ cacheKey }).limit(1).get();
  const data = {
    cacheKey,
    familyId,
    payload,
    computedAt: new Date(),
    ttl: 3600
  };
  if (existing.data[0]) {
    await db.collection('analysis_cache').doc(existing.data[0]._id).update({ data });
  } else {
    await db.collection('analysis_cache').add({ data });
  }
}

function buildOpts(event, scope) {
  return {
    filterStart: event.filterStart || '',
    filterEnd: event.filterEnd || '',
    parentFilters: event.parentFilters || [],
    categoryFilters: event.categoryFilters || [],
    incomeCategories: event.incomeCategories || [],
    dimension: event.dimension || 'month',
    createdBy: scope.type === 'member' ? scope.userId : ''
  };
}

async function basic(event, wxContext) {
  const { user, role } = await getRole(db, wxContext.OPENID, event.familyId);
  if (!user || !role) return err(403, '无权限');
  const scope = resolveAnalysisScope(role, event.scope, user.userId);
  const mode = event.mode || 'expense';
  const opts = buildOpts(event, scope);
  const cacheKey = buildCacheKey(event.familyId, mode, scope, opts, 'basic');
  const cached = await getCached(cacheKey);
  if (cached) return ok(cached);

  let agg;
  if (mode === 'income') {
    const records = await fetchRecords('incomes', event.familyId, opts);
    agg = computeIncomeAgg(records, opts);
  } else {
    const records = await fetchRecords('expenses', event.familyId, opts);
    agg = computeExpenseAgg(records, opts);
  }
  const result = formatBasicFromAgg(agg);
  await setCache(cacheKey, event.familyId, result);
  return ok(result);
}

async function detail(event, wxContext) {
  const { user, role } = await getRole(db, wxContext.OPENID, event.familyId);
  if (!user || !role) return err(403, '无权限');
  const scope = resolveAnalysisScope(role, event.scope, user.userId);
  const mode = event.mode || 'expense';
  const opts = buildOpts(event, scope);
  const cacheKey = buildCacheKey(event.familyId, mode, scope, opts, 'detail');
  const cached = await getCached(cacheKey);
  if (cached) return ok(cached);

  let agg;
  if (mode === 'income') {
    const records = await fetchRecords('incomes', event.familyId, opts);
    agg = computeIncomeAgg(records, opts);
  } else {
    const records = await fetchRecords('expenses', event.familyId, opts);
    agg = computeExpenseAgg(records, opts);
  }
  const basic = formatBasicFromAgg(agg);
  const detailed = formatDetailedFromAgg(agg, opts.dimension);
  const result = { ...basic, ...detailed };
  await setCache(cacheKey, event.familyId, result);
  return ok(result);
}

async function overview(event, wxContext) {
  const { user, role } = await getRole(db, wxContext.OPENID, event.familyId);
  if (!user || !role) return err(403, '无权限');
  const scope = resolveAnalysisScope(role, event.scope, user.userId);
  const opts = buildOpts(event, scope);
  const cacheKey = buildCacheKey(event.familyId, 'overview', scope, opts, 'overview');
  const cached = await getCached(cacheKey);
  if (cached) return ok(cached);

  const expenses = await fetchRecords('expenses', event.familyId, opts);
  const incomes = await fetchRecords('incomes', event.familyId, opts);
  const expAgg = computeExpenseAgg(expenses, opts);
  const incAgg = computeIncomeAgg(incomes, opts);
  const result = {
    totalExpense: expAgg.total,
    totalIncome: incAgg.total,
    balance: incAgg.total - expAgg.total,
    expenseTop: Object.entries(expAgg.byParent)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([name, amount]) => ({ name, amount })),
    incomeTop: Object.entries(incAgg.byParent)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([name, amount]) => ({ name, amount })),
    stats: {
      expense: formatBasicFromAgg(expAgg).stats,
      income: formatBasicFromAgg(incAgg).stats
    }
  };
  await setCache(cacheKey, event.familyId, result);
  return ok(result);
}

async function invalidateCache(event, wxContext) {
  const { user, role } = await getRole(db, wxContext.OPENID, event.familyId);
  if (!user || !role) return err(403, '无权限');
  await db.collection('analysis_cache').where({ familyId: event.familyId }).remove();
  return ok(null);
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const { action } = event || {};
  try {
    const handlers = { basic, detail, overview, invalidateCache };
    if (!handlers[action]) return err(400, 'unknown action');
    return await handlers[action](event, wxContext);
  } catch (e) {
    console.error('analysis error', e);
    return err(500, e.message || 'internal error');
  }
};
