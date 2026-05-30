/**
 * 分层消费分类体系
 * parent -> children 映射，支持自定义扩展
 */
function categoryStorageKey(familyId) {
  return `hf-categories-${familyId || "default"}`;
}

const DEFAULT_CATEGORY_TREE = {
  生活必须品: ["住房", "饮食", "交通"],
  日常消费: ["购物"],
  生活品质提升: ["旅游", "健身"],
  人生投资: ["学习", "书籍"],
};

/** 关键词 -> 子分类 自动归类规则 */
const AUTO_CLASSIFY_RULES = [
  { keywords: ["房租", "房贷", "物业", "水电", "燃气", "宽带", "住房", "租金", "电费", "水费"], category: "住房" },
  { keywords: ["餐", "饭", "菜", "外卖", "早餐", "午餐", "晚餐", "咖啡", "奶茶", "水果", "超市", "生鲜", "饮食", "吃"], category: "饮食" },
  { keywords: ["地铁", "公交", "打车", "滴滴", "出租", "高铁", "火车", "机票", "加油", "停车", "交通", "出行"], category: "交通" },
  { keywords: ["淘宝", "京东", "拼多多", "购物", "衣服", "鞋", "包", "化妆品", "日用品", "家电"], category: "购物" },
  { keywords: ["旅游", "酒店", "民宿", "景点", "门票", "度假", "旅行"], category: "旅游" },
  { keywords: ["健身", "瑜伽", "游泳", "球馆", "跑步", "运动"], category: "健身" },
  { keywords: ["课程", "培训", "学习", "网课", "教育", "考试"], category: "学习" },
  { keywords: ["书", "书籍", "图书", "阅读", "电子书"], category: "书籍" },
];

let categoryTree = {};

function loadCategories(familyId) {
  const fid = familyId || getSession()?.familyId;
  if (!fid) {
    categoryTree = JSON.parse(JSON.stringify(DEFAULT_CATEGORY_TREE));
    return;
  }
  try {
    const raw = localStorage.getItem(categoryStorageKey(fid));
    if (raw) {
      categoryTree = JSON.parse(raw);
      return;
    }
  } catch {
    /* ignore */
  }
  categoryTree = JSON.parse(JSON.stringify(DEFAULT_CATEGORY_TREE));
  saveCategories(fid);
}

function saveCategories(familyId) {
  const fid = familyId || getSession()?.familyId;
  if (!fid) return;
  localStorage.setItem(categoryStorageKey(fid), JSON.stringify(categoryTree));
}

function getParentCategory(subCategory) {
  for (const [parent, children] of Object.entries(categoryTree)) {
    if (children.includes(subCategory)) return parent;
  }
  return null;
}

function getAllSubCategories() {
  const subs = [];
  for (const children of Object.values(categoryTree)) {
    subs.push(...children);
  }
  return [...new Set(subs)];
}

function getAllParentCategories() {
  return Object.keys(categoryTree);
}

function autoClassify(text) {
  if (!text) return { category: "购物", parentCategory: "日常消费" };

  const lower = text.toLowerCase();
  for (const rule of AUTO_CLASSIFY_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw.toLowerCase()) || text.includes(kw))) {
      const parent = getParentCategory(rule.category);
      return {
        category: rule.category,
        parentCategory: parent || "日常消费",
      };
    }
  }

  return { category: "购物", parentCategory: "日常消费" };
}

function addCategory(parent, child) {
  if (!parent || !child) return false;
  if (!categoryTree[parent]) {
    categoryTree[parent] = [];
  }
  if (!categoryTree[parent].includes(child)) {
    categoryTree[parent].push(child);
    saveCategories();
    return true;
  }
  return false;
}

function addParentCategory(parent) {
  if (!parent || categoryTree[parent]) return false;
  categoryTree[parent] = [];
  saveCategories();
  return true;
}

function removeCategory(parent, child) {
  if (!categoryTree[parent]) return false;
  categoryTree[parent] = categoryTree[parent].filter((c) => c !== child);
  if (categoryTree[parent].length === 0) {
    delete categoryTree[parent];
  }
  saveCategories();
  return true;
}

function resetCategories() {
  categoryTree = JSON.parse(JSON.stringify(DEFAULT_CATEGORY_TREE));
  saveCategories();
}
