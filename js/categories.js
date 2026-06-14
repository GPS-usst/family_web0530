/**
 * 消费分类：读取 config/categories.json，用户修改后写入 localStorage
 */
function categoryStorageKey(familyId) {
  return `hf-categories-${familyId || "default"}`;
}

function categoryConfigStorageKey(familyId) {
  return `hf-category-config-${familyId || "default"}`;
}

function pendingReclassifyKey(familyId) {
  return `hf-pending-reclassify-${familyId || "default"}`;
}

let bundledConfig = null;
let categoryTree = {};
let categoryConfig = null;
let configLoaded = false;

function cloneConfig(config) {
  return JSON.parse(JSON.stringify(config));
}

function normalizeConfig(raw) {
  const base = cloneConfig(bundledConfig || { version: 2, categories: {}, defaults: {}, classifyRules: { itemRules: [], merchantRules: [] } });
  if (!raw || typeof raw !== "object") return base;
  if (raw.categories) base.categories = raw.categories;
  if (raw.defaults) base.defaults = { ...base.defaults, ...raw.defaults };
  if (raw.classifyRules) {
    base.classifyRules = {
      itemRules: raw.classifyRules.itemRules || base.classifyRules.itemRules,
      merchantRules: raw.classifyRules.merchantRules || base.classifyRules.merchantRules,
    };
  }
  base.version = raw.version || base.version;
  return base;
}

async function loadBundledConfig() {
  if (bundledConfig) return bundledConfig;
  const res = await fetch("./config/categories.json");
  bundledConfig = await res.json();
  return bundledConfig;
}

async function loadCategoryConfig(familyId) {
  await loadBundledConfig();
  const fid = familyId || getSession()?.familyId;
  const configKey = categoryConfigStorageKey(fid);
  let saved = null;
  try {
    const raw = localStorage.getItem(configKey);
    if (raw) saved = JSON.parse(raw);
  } catch { /* ignore */ }

  if (!saved) {
    try {
      const legacyRaw = localStorage.getItem(categoryStorageKey(fid));
      if (legacyRaw) {
        saved = normalizeConfig({
          version: 1,
          categories: JSON.parse(legacyRaw),
          classifyRules: bundledConfig.classifyRules,
          defaults: bundledConfig.defaults,
        });
      }
    } catch { /* ignore */ }
  }

  if (!saved) saved = cloneConfig(bundledConfig);
  saved = normalizeConfig(saved);

  if ((saved.version || 0) < bundledConfig.version) {
    saved = cloneConfig(bundledConfig);
    setPendingReclassify(fid, true);
  }

  categoryConfig = saved;
  categoryTree = saved.categories;
  configLoaded = true;
  return saved;
}

function loadCategories(familyId) {
  const fid = familyId || getSession()?.familyId;
  if (!configLoaded) {
    categoryTree = bundledConfig?.categories || {};
    return categoryTree;
  }
  if (fid) {
    try {
      const raw = localStorage.getItem(categoryConfigStorageKey(fid));
      if (raw) {
        const cfg = normalizeConfig(JSON.parse(raw));
        categoryTree = cfg.categories;
        categoryConfig = cfg;
        return categoryTree;
      }
    } catch { /* ignore */ }
  }
  categoryTree = bundledConfig?.categories || categoryTree;
  return categoryTree;
}

function saveCategoryConfig(familyId, config) {
  const fid = familyId || getSession()?.familyId;
  if (!fid) return;
  const normalized = normalizeConfig(config);
  localStorage.setItem(categoryConfigStorageKey(fid), JSON.stringify(normalized));
  localStorage.setItem(categoryStorageKey(fid), JSON.stringify(normalized.categories));
  categoryConfig = normalized;
  categoryTree = normalized.categories;
}

function saveCategories(familyId) {
  const fid = familyId || getSession()?.familyId;
  if (!fid) return;
  const config = categoryConfig || normalizeConfig({ categories: categoryTree });
  config.categories = categoryTree;
  saveCategoryConfig(fid, config);
}

function getParentCategory(subCategory) {
  for (const [parent, children] of Object.entries(categoryTree)) {
    if (children.includes(subCategory)) return parent;
  }
  return null;
}

function getAllSubCategories() {
  const subs = [];
  for (const children of Object.values(categoryTree)) subs.push(...children);
  return [...new Set(subs)];
}

function getAllParentCategories() {
  return Object.keys(categoryTree);
}

function matchRuleCategory(rules, text, tree) {
  if (!text || !rules?.length) return null;
  const lower = String(text).toLowerCase();
  for (const rule of rules) {
    for (const kw of rule.keywords || []) {
      if (lower.includes(String(kw).toLowerCase()) || String(text).includes(kw)) {
        const parent = getParentCategory(rule.category);
        if (parent) return { category: rule.category, parentCategory: parent };
      }
    }
  }
  return null;
}

function resolveDefaults(tree, config) {
  const defaults = config?.defaults || bundledConfig?.defaults || { category: "其他生活消费", parentCategory: "日常生活支出" };
  const category = defaults.category || "其他生活消费";
  const parentCategory = defaults.parentCategory || getParentCategory(tree, category) || "日常生活支出";
  return { category, parentCategory };
}

function autoClassify(input) {
  const tree = categoryTree;
  const cfg = categoryConfig || bundledConfig;
  let itemText = "";
  let merchantText = "";
  if (typeof input === "string") itemText = input;
  else if (input && typeof input === "object") {
    itemText = [input.item, input.text, input.note].filter(Boolean).join(" ");
    merchantText = input.merchant || "";
  }
  const itemRules = cfg?.classifyRules?.itemRules || [];
  const merchantRules = cfg?.classifyRules?.merchantRules || [];
  return matchRuleCategory(itemRules, itemText, tree)
    || matchRuleCategory(merchantRules, merchantText, tree)
    || resolveDefaults(tree, cfg);
}

function setPendingReclassify(familyId, pending) {
  const fid = familyId || getSession()?.familyId;
  if (!fid) return;
  localStorage.setItem(pendingReclassifyKey(fid), pending ? "1" : "");
}

function isPendingReclassify(familyId) {
  const fid = familyId || getSession()?.familyId;
  return fid ? localStorage.getItem(pendingReclassifyKey(fid)) === "1" : false;
}

function clearPendingReclassify(familyId) {
  const fid = familyId || getSession()?.familyId;
  if (fid) localStorage.removeItem(pendingReclassifyKey(fid));
}

function notifyCategoryChanged(familyId) {
  setPendingReclassify(familyId, true);
}

function addCategory(parent, child) {
  if (!parent || !child) return false;
  if (!categoryTree[parent]) categoryTree[parent] = [];
  if (!categoryTree[parent].includes(child)) {
    categoryTree[parent].push(child);
    saveCategories();
    notifyCategoryChanged();
    return true;
  }
  return false;
}

function addParentCategory(parent) {
  if (!parent || categoryTree[parent]) return false;
  categoryTree[parent] = [];
  saveCategories();
  notifyCategoryChanged();
  return true;
}

function removeCategory(parent, child) {
  if (!categoryTree[parent]) return false;
  categoryTree[parent] = categoryTree[parent].filter((c) => c !== child);
  if (categoryTree[parent].length === 0) delete categoryTree[parent];
  saveCategories();
  notifyCategoryChanged();
  return true;
}

function resetCategories() {
  categoryConfig = cloneConfig(bundledConfig);
  categoryTree = categoryConfig.categories;
  saveCategories();
  notifyCategoryChanged();
}

function reclassifyAllRecords(onProgress) {
  const cfg = categoryConfig || bundledConfig;
  let updated = 0;
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const itemText = [r.item, r.note, r.rawText].filter(Boolean).join(" ");
    const next = autoClassify({ item: itemText, merchant: r.merchant });
    if (next.category !== r.category || next.parentCategory !== r.parentCategory) {
      records[i] = { ...r, category: next.category, parentCategory: next.parentCategory };
      updated += 1;
    }
    if (onProgress && records.length > 0) onProgress((i + 1) / records.length, i + 1, updated);
  }
  if (updated > 0) saveRecords();
  clearPendingReclassify();
  return { updated, processed: records.length };
}

function showReclassifyPrompt() {
  if (!isPendingReclassify()) return false;
  if (!confirm("消费分类已更新，建议对历史记录重新分类（优先物品/服务，其次商家）。是否现在执行？")) {
    return false;
  }
  const result = reclassifyAllRecords();
  alert(`已更新 ${result.updated} 条记录的分类`);
  renderSummary();
  applyAnalysis();
  return true;
}

async function initCategories() {
  const fid = getSession()?.familyId;
  await loadCategoryConfig(fid);
}
