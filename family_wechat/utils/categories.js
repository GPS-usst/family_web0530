/**
 * 消费分类：本地模式写入 wx.storage；云模式读写云数据库 category_configs
 */
const storage = require('./storage');
const auth = require('./auth');

let _cloudCache = { familyId: null, config: null };

function useCloud() {
  return auth.useCloud();
}

function invalidateCloudCache(familyId) {
  if (!_cloudCache.familyId || !familyId || _cloudCache.familyId === familyId) {
    _cloudCache = { familyId: null, config: null };
  }
}

function configFromCloudData(data) {
  return normalizeConfig({
    version: data.version,
    categories: data.tree || data.categories,
    classifyRules: data.rules || data.classifyRules,
    defaults: data.defaults
  });
}

function configToCloudPayload(config) {
  const normalized = normalizeConfig(config);
  return {
    tree: normalized.categories,
    rules: normalized.classifyRules,
    defaults: normalized.defaults,
    version: normalized.version
  };
}

let BUNDLED_CONFIG;
try {
  BUNDLED_CONFIG = require('../config/categories.default.js');
} catch (e) {
  try {
    BUNDLED_CONFIG = require('../config/categories.json');
  } catch (e2) {
    BUNDLED_CONFIG = {
      version: 2,
      categories: {
        日常生活支出: ['餐饮', '房租', '水电煤', '交通', '其他生活消费'],
        生活品质提升: ['娱乐', '购物', '旅行', '其他文化类消费'],
        储蓄投资: ['理财', '还债', '人情往来', '其他储蓄投资']
      },
      defaults: { category: '其他生活消费', parentCategory: '日常生活支出' },
      classifyRules: { itemRules: [], merchantRules: [] }
    };
  }
}

const LEGACY_TREE_KEY = 'hf-categories';
const CONFIG_KEY_PREFIX = 'hf-category-config';
const PENDING_RECLASSIFY_PREFIX = 'hf-pending-reclassify';

function categoryStorageKey(familyId) {
  return `${LEGACY_TREE_KEY}-${familyId || 'default'}`;
}

function categoryConfigStorageKey(familyId) {
  return `${CONFIG_KEY_PREFIX}-${familyId || 'default'}`;
}

function pendingReclassifyKey(familyId) {
  return `${PENDING_RECLASSIFY_PREFIX}-${familyId || 'default'}`;
}

function cloneConfig(config) {
  return JSON.parse(JSON.stringify(config));
}

function normalizeConfig(raw) {
  const base = cloneConfig(BUNDLED_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  if (raw.categories && typeof raw.categories === 'object') {
    base.categories = raw.categories;
  }
  if (raw.defaults) base.defaults = { ...base.defaults, ...raw.defaults };
  if (raw.classifyRules) {
    base.classifyRules = {
      itemRules: raw.classifyRules.itemRules || base.classifyRules.itemRules,
      merchantRules: raw.classifyRules.merchantRules || base.classifyRules.merchantRules
    };
  }
  base.version = raw.version || BUNDLED_CONFIG.version;
  return base;
}

async function ensureCategoryConfigLoadedAsync(familyId) {
  if (!useCloud() || !familyId) return loadCategoryConfig(familyId);
  if (_cloudCache.familyId === familyId && _cloudCache.config) {
    return _cloudCache.config;
  }
  const cloudApi = require('./cloud-api');
  const data = await cloudApi.category.get({ familyId, type: 'expense' });
  const config = configFromCloudData(data);
  _cloudCache = { familyId, config };
  return config;
}

function loadCategoryConfig(familyId) {
  if (useCloud() && _cloudCache.familyId === familyId && _cloudCache.config) {
    return _cloudCache.config;
  }
  const configKey = categoryConfigStorageKey(familyId);
  let saved = storage.getItem(configKey, null);

  if (!saved) {
    const legacyTree = storage.getItem(categoryStorageKey(familyId), null);
    if (legacyTree && typeof legacyTree === 'object') {
      saved = normalizeConfig({
        version: 1,
        categories: legacyTree,
        classifyRules: BUNDLED_CONFIG.classifyRules,
        defaults: BUNDLED_CONFIG.defaults
      });
    } else {
      saved = cloneConfig(BUNDLED_CONFIG);
    }
    storage.setItem(configKey, saved);
    storage.setItem(categoryStorageKey(familyId), saved.categories);
    return saved;
  }

  saved = normalizeConfig(saved);
  if ((saved.version || 0) < BUNDLED_CONFIG.version) {
    saved = cloneConfig(BUNDLED_CONFIG);
    saved.categories = { ...BUNDLED_CONFIG.categories, ...saved.categories };
    storage.setItem(configKey, saved);
    storage.setItem(categoryStorageKey(familyId), saved.categories);
    setPendingReclassify(familyId, true);
  }
  return saved;
}

function saveCategoryConfig(familyId, config) {
  const normalized = normalizeConfig(config);
  if (useCloud()) {
    _cloudCache = { familyId, config: normalized };
    return;
  }
  storage.setItem(categoryConfigStorageKey(familyId), normalized);
  storage.setItem(categoryStorageKey(familyId), normalized.categories);
}

async function saveCategoryConfigAsync(familyId, config) {
  const normalized = normalizeConfig(config);
  if (useCloud()) {
    const cloudApi = require('./cloud-api');
    await cloudApi.category.update({
      familyId,
      type: 'expense',
      ...configToCloudPayload(normalized)
    });
    _cloudCache = { familyId, config: normalized };
    return normalized;
  }
  saveCategoryConfig(familyId, normalized);
  return normalized;
}

function loadCategories(familyId) {
  return loadCategoryConfig(familyId).categories;
}

function saveCategories(familyId, tree) {
  const config = loadCategoryConfig(familyId);
  config.categories = tree;
  saveCategoryConfig(familyId, config);
}

function getBundledConfig() {
  return cloneConfig(BUNDLED_CONFIG);
}

function getParentCategory(tree, subCategory) {
  for (const [parent, children] of Object.entries(tree)) {
    if (children.includes(subCategory)) return parent;
  }
  return null;
}

function getAllSubCategories(tree) {
  const subs = [];
  for (const children of Object.values(tree)) subs.push(...children);
  return [...new Set(subs)];
}

function getAllParentCategories(tree) {
  return Object.keys(tree);
}

function matchRuleCategory(rules, text, tree) {
  if (!text || !rules || !rules.length) return null;
  const lower = String(text).toLowerCase();
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    const keywords = rule.keywords || [];
    for (let j = 0; j < keywords.length; j++) {
      const kw = keywords[j];
      if (lower.includes(String(kw).toLowerCase()) || String(text).includes(kw)) {
        const parent = getParentCategory(tree, rule.category);
        if (parent) {
          return { category: rule.category, parentCategory: parent };
        }
      }
    }
  }
  return null;
}

function resolveDefaults(tree, config) {
  const defaults = config?.defaults || BUNDLED_CONFIG.defaults;
  const category = defaults.category || '其他生活消费';
  const parentCategory = defaults.parentCategory || getParentCategory(tree, category) || '日常生活支出';
  return { category, parentCategory };
}

/**
 * 自动分类：优先物品/服务，其次商家
 * @param {object} tree 分类树
 * @param {string|object} input 文本或 { item, merchant, text, note }
 * @param {object} config 可选完整配置
 */
function autoClassify(tree, input, config) {
  const cfg = config || { classifyRules: BUNDLED_CONFIG.classifyRules, defaults: BUNDLED_CONFIG.defaults };
  let itemText = '';
  let merchantText = '';

  if (typeof input === 'string') {
    itemText = input;
  } else if (input && typeof input === 'object') {
    itemText = [input.item, input.text, input.note].filter(Boolean).join(' ');
    merchantText = input.merchant || '';
  }

  const itemRules = cfg.classifyRules?.itemRules || BUNDLED_CONFIG.classifyRules.itemRules;
  const merchantRules = cfg.classifyRules?.merchantRules || BUNDLED_CONFIG.classifyRules.merchantRules;

  const fromItem = matchRuleCategory(itemRules, itemText, tree);
  if (fromItem) return fromItem;

  const fromMerchant = matchRuleCategory(merchantRules, merchantText, tree);
  if (fromMerchant) return fromMerchant;

  return resolveDefaults(tree, cfg);
}

function autoClassifyRecord(tree, record, config) {
  return autoClassify(tree, {
    item: record?.item,
    merchant: record?.merchant,
    text: record?.rawText,
    note: record?.note
  }, config);
}

function setPendingReclassify(familyId, pending) {
  storage.setItem(pendingReclassifyKey(familyId), !!pending);
}

function isPendingReclassify(familyId) {
  return !!storage.getItem(pendingReclassifyKey(familyId), false);
}

function clearPendingReclassify(familyId) {
  storage.removeItem(pendingReclassifyKey(familyId));
}

function notifyCategoryChanged(familyId) {
  setPendingReclassify(familyId, true);
}

async function persistTreeAsync(familyId, tree) {
  const config = loadCategoryConfig(familyId);
  config.categories = tree;
  await saveCategoryConfigAsync(familyId, config);
  notifyCategoryChanged(familyId);
}

async function addCategoryAsync(tree, familyId, parent, child) {
  if (!parent || !child) return false;
  if (!tree[parent]) tree[parent] = [];
  if (!tree[parent].includes(child)) {
    tree[parent].push(child);
    await persistTreeAsync(familyId, tree);
    return true;
  }
  return false;
}

async function addParentCategoryAsync(tree, familyId, parent) {
  if (!parent || tree[parent]) return false;
  tree[parent] = [];
  await persistTreeAsync(familyId, tree);
  return true;
}

async function removeCategoryAsync(tree, familyId, parent, child) {
  if (!tree[parent]) return false;
  tree[parent] = tree[parent].filter((c) => c !== child);
  if (tree[parent].length === 0) delete tree[parent];
  await persistTreeAsync(familyId, tree);
  return true;
}

async function removeParentCategoryAsync(tree, familyId, parent) {
  if (!tree[parent]) return false;
  delete tree[parent];
  await persistTreeAsync(familyId, tree);
  return true;
}

async function resetCategoriesAsync(familyId) {
  if (useCloud()) {
    const cloudApi = require('./cloud-api');
    await cloudApi.category.reset({ familyId, type: 'expense' });
    invalidateCloudCache(familyId);
    const config = await ensureCategoryConfigLoadedAsync(familyId);
    notifyCategoryChanged(familyId);
    return config.categories;
  }
  const config = cloneConfig(BUNDLED_CONFIG);
  saveCategoryConfig(familyId, config);
  notifyCategoryChanged(familyId);
  return config.categories;
}

function addCategory(tree, familyId, parent, child) {
  if (!parent || !child) return false;
  if (!tree[parent]) tree[parent] = [];
  if (!tree[parent].includes(child)) {
    tree[parent].push(child);
    saveCategories(familyId, tree);
    notifyCategoryChanged(familyId);
    return true;
  }
  return false;
}

function addParentCategory(tree, familyId, parent) {
  if (!parent || tree[parent]) return false;
  tree[parent] = [];
  saveCategories(familyId, tree);
  notifyCategoryChanged(familyId);
  return true;
}

function removeCategory(tree, familyId, parent, child) {
  if (!tree[parent]) return false;
  tree[parent] = tree[parent].filter((c) => c !== child);
  if (tree[parent].length === 0) delete tree[parent];
  saveCategories(familyId, tree);
  notifyCategoryChanged(familyId);
  return true;
}

function removeParentCategory(tree, familyId, parent) {
  if (!tree[parent]) return false;
  delete tree[parent];
  saveCategories(familyId, tree);
  notifyCategoryChanged(familyId);
  return true;
}

function resetCategories(familyId) {
  const config = cloneConfig(BUNDLED_CONFIG);
  saveCategoryConfig(familyId, config);
  notifyCategoryChanged(familyId);
  return config.categories;
}

function initFromBundledConfig(familyId) {
  loadCategoryConfig(familyId);
}

function reclassifyAllRecords(familyId, options = {}) {
  const recordStore = require('./record-store');
  const config = loadCategoryConfig(familyId);
  const tree = config.categories;
  const meta = recordStore.getShardMeta(familyId);
  let updated = 0;
  let processed = 0;

  for (let i = 0; i < meta.shardCount; i++) {
    const shard = recordStore.loadShardCached(familyId, i);
    let changed = false;
    for (let j = 0; j < shard.length; j++) {
      const r = shard[j];
      processed += 1;
      const next = autoClassifyRecord(tree, r, config);
      if (next.category !== r.category || next.parentCategory !== r.parentCategory) {
        shard[j] = { ...r, category: next.category, parentCategory: next.parentCategory };
        changed = true;
        updated += 1;
      }
    }
    if (changed) recordStore.saveShard(familyId, i, shard);
    if (options.onProgress && meta.shardCount > 0) {
      options.onProgress((i + 1) / meta.shardCount, processed, updated);
    }
  }

  if (updated > 0) {
    recordStore.invalidateShardCache(familyId);
    try {
      require('./analysis').invalidateRecordsCache();
    } catch (e) { /* ignore */ }
  }
  clearPendingReclassify(familyId);
  return { updated, processed };
}

function reclassifyAllRecordsAsync(familyId, options = {}) {
  return new Promise((resolve, reject) => {
    const run = () => {
      try {
        resolve(reclassifyAllRecords(familyId, options));
      } catch (err) {
        reject(err);
      }
    };
    if (typeof wx !== 'undefined' && wx.nextTick) wx.nextTick(run);
    else setTimeout(run, 0);
  });
}

function showReclassifyPrompt(familyId, callbacks = {}) {
  if (!familyId || !isPendingReclassify(familyId)) return false;
  if (typeof wx === 'undefined') return false;

  wx.showModal({
    title: '分类已更新',
    content: '消费分类已调整，建议对历史记录按新规则重新分类（优先根据物品/服务，其次商家）。是否现在执行？',
    confirmText: '重新分类',
    cancelText: '稍后',
    success: (res) => {
      if (res.confirm) {
        if (callbacks.onConfirm) callbacks.onConfirm(familyId);
      } else {
        if (callbacks.onCancel) callbacks.onCancel(familyId);
      }
    }
  });
  return true;
}

module.exports = {
  BUNDLED_CONFIG,
  useCloud,
  loadCategoryConfig,
  ensureCategoryConfigLoadedAsync,
  saveCategoryConfig,
  saveCategoryConfigAsync,
  loadCategories,
  saveCategories,
  getBundledConfig,
  getParentCategory,
  getAllSubCategories,
  getAllParentCategories,
  autoClassify,
  autoClassifyRecord,
  addCategory,
  addParentCategory,
  removeCategory,
  removeParentCategory,
  addCategoryAsync,
  addParentCategoryAsync,
  removeCategoryAsync,
  removeParentCategoryAsync,
  resetCategories,
  resetCategoriesAsync,
  invalidateCloudCache,
  initFromBundledConfig,
  reclassifyAllRecords,
  reclassifyAllRecordsAsync,
  setPendingReclassify,
  isPendingReclassify,
  clearPendingReclassify,
  notifyCategoryChanged,
  showReclassifyPrompt
};
