/**
 * 智能解析：口语化文本、中文数字、多币种，折算为人民币用于分析
 */
const auth = require('./auth');
const categories = require('./categories');
const currency = require('./currency');

const {
  CURRENCY_CNY,
  getExchangeRate,
  convertToCny,
  normalizeCurrencyFields,
  EXCHANGE_RATES_TO_CNY
} = currency;

function getCategoryTree() {
  const session = auth.getSession();
  return categories.loadCategories(session?.familyId);
}

const PAYMENT_METHODS = ["微信支付", "支付宝", "现金", "银行卡", "信用卡", "花呗", "云闪付"];

const PAYMENT_KEYWORDS = {
  微信支付: ["微信", "wechat"],
  支付宝: ["支付宝", "alipay", "花呗"],
  现金: ["现金"],
  银行卡: ["银行卡", "储蓄卡", "借记卡"],
  信用卡: ["信用卡"],
  花呗: ["花呗"],
  云闪付: ["云闪付", "银联"],
};

const CN_DIGITS = {
  零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 两: 2, 贰: 2, 三: 3, 叁: 3,
  四: 4, 肆: 4, 五: 5, 伍: 5, 六: 6, 陆: 6, 七: 7, 柒: 7, 八: 8, 捌: 8,
  九: 9, 玖: 9,
};

/** 外币识别规则（优先匹配） */
const FOREIGN_CURRENCY_RULES = [
  { code: "USD", re: /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:美元|美金|US\s*\$|USD)/i, prefixRe: /(?:US\s*)?\$\s*(\d+(?:\.\d+)?)/i },
  { code: "EUR", re: /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:欧元|EUR)/i, prefixRe: /€\s*(\d+(?:\.\d+)?)/ },
  { code: "HKD", re: /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:港币|港元|HKD|HK\$)/i, prefixRe: /HK\$\s*(\d+(?:\.\d+)?)/i },
  { code: "JPY", re: /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:日元|日圆|JPY)/i },
  { code: "GBP", re: /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:英镑|GBP)/i, prefixRe: /£\s*(\d+(?:\.\d+)?)/ },
  { code: "AUD", re: /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:澳元|AUD)/i },
  { code: "SGD", re: /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:新加坡元|新币|SGD)/i },
  { code: "KRW", re: /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:韩元|韩币|KRW)/i },
];

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * 中文数字 → 阿拉伯数字
 * 支持：三百、三十五、三千五(3500)、一万二(12000)、128.5
 */
function parseChineseNumber(text) {
  if (!text) return null;
  const s = String(text).trim().replace(/\s+/g, "");
  if (!s) return null;

  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);

  const shorthand = s.match(/^([一二两三四五六七八九])千([一二两三四五六七八九])$/);
  if (shorthand) {
    return CN_DIGITS[shorthand[1]] * 1000 + CN_DIGITS[shorthand[2]] * 100;
  }

  const shorthandWan = s.match(/^([一二两三四五六七八九])万([一二两三四五六七八九])?$/);
  if (shorthandWan) {
    const wan = CN_DIGITS[shorthandWan[1]] * 10000;
    return shorthandWan[2] ? wan + CN_DIGITS[shorthandWan[2]] * 1000 : wan;
  }

  let total = 0;
  let section = 0;
  let num = 0;

  for (const ch of s) {
    if (ch in CN_DIGITS) {
      num = CN_DIGITS[ch];
    } else if (ch === "十") {
      section += (num || 1) * 10;
      num = 0;
    } else if (ch === "百") {
      section += (num || 1) * 100;
      num = 0;
    } else if (ch === "千") {
      section += (num || 1) * 1000;
      num = 0;
    } else if (ch === "万") {
      section = (section + num) * 10000;
      total += section;
      section = 0;
      num = 0;
    } else {
      return null;
    }
  }
  const result = total + section + num;
  return result > 0 ? result : null;
}

function parseNumberToken(token) {
  if (!token) return null;
  const t = token.trim();
  const cn = parseChineseNumber(t);
  if (cn != null) return cn;
  const n = parseFloat(t.replace(/,/g, ""));
  return isNaN(n) ? null : n;
}

function parseDateFromText(text, fallbackDate) {
  if (!text) return fallbackDate || todayStr();

  const isoMatch = text.match(/(\d{4})[-\/年](\d{1,2})[-\/月](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  const shortMatch = text.match(/(\d{1,2})月(\d{1,2})[日号]/);
  if (shortMatch) {
    const year = new Date().getFullYear();
    const [, m, d] = shortMatch;
    return `${year}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  const now = new Date();
  if (/今天|今日|刚才|刚刚/.test(text)) return todayStr();
  if (/昨天|昨日/.test(text)) {
    now.setDate(now.getDate() - 1);
    return now.toISOString().slice(0, 10);
  }
  if (/前天/.test(text)) {
    now.setDate(now.getDate() - 2);
    return now.toISOString().slice(0, 10);
  }
  if (/上周|上个星期/.test(text)) {
    now.setDate(now.getDate() - 7);
    return now.toISOString().slice(0, 10);
  }

  return fallbackDate || todayStr();
}

const AMOUNT_PATTERNS = [
  /(?:合计|总计|总额|实付|应付|一共|共|花费|花了|花|消费|支付|付了|付了款|付款)[了过]?\s*[：:是为]?\s*(?:约|大概|大约)?\s*[¥￥$€£]?\s*(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:元|块|块钱|元钱)?/i,
  /[¥￥]\s*(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)/,
  /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:元|块|块钱|元钱)(?!美|欧|港|日|英)/,
  /(\d+(?:\.\d+)?)\s*(?:rmb|RMB|cnv|CNY)(?!)/i,
];

function parseForeignAmount(text) {
  for (const rule of FOREIGN_CURRENCY_RULES) {
    if (rule.prefixRe) {
      const pm = text.match(rule.prefixRe);
      if (pm) {
        const val = parseNumberToken(pm[1]);
        if (val != null && val > 0) {
          return { amountOriginal: val, currency: rule.code, matched: pm[0] };
        }
      }
    }
    const m = text.match(rule.re);
    if (m) {
      const val = parseNumberToken(m[1]);
      if (val != null && val > 0) {
        return { amountOriginal: val, currency: rule.code, matched: m[0] };
      }
    }
  }
  return null;
}

function parseAmountAndCurrency(text) {
  if (!text) return { amountOriginal: 0, currency: CURRENCY_CNY, amountCny: 0, matched: "" };

  const foreign = parseForeignAmount(text);
  if (foreign) {
    const rate = getExchangeRate(foreign.currency);
    return {
      amountOriginal: foreign.amountOriginal,
      currency: foreign.currency,
      exchangeRate: rate,
      amountCny: convertToCny(foreign.amountOriginal, foreign.currency),
      matched: foreign.matched,
    };
  }

  for (const re of AMOUNT_PATTERNS) {
    const m = text.match(re);
    if (m) {
      const val = parseNumberToken(m[1]);
      if (val != null && val > 0) {
        return {
          amountOriginal: val,
          currency: CURRENCY_CNY,
          exchangeRate: 1,
          amountCny: val,
          matched: m[0],
        };
      }
    }
  }

  const nums = text.match(/\d+(?:\.\d+)?/g);
  if (nums && nums.length > 0) {
    const candidates = nums.map(Number).filter((n) => n > 0 && n < 10000000);
    if (candidates.length > 0) {
      const val = candidates[candidates.length - 1];
      return {
        amountOriginal: val,
        currency: CURRENCY_CNY,
        exchangeRate: 1,
        amountCny: val,
        matched: String(val),
      };
    }
  }

  const cnOnly = text.match(/([零一二两三四五六七八九十百千万]+)\s*[块元元钱]/);
  if (cnOnly) {
    const val = parseNumberToken(cnOnly[1]);
    if (val != null && val > 0) {
      return {
        amountOriginal: val,
        currency: CURRENCY_CNY,
        exchangeRate: 1,
        amountCny: val,
        matched: cnOnly[0],
      };
    }
  }

  return { amountOriginal: 0, currency: CURRENCY_CNY, exchangeRate: 1, amountCny: 0, matched: "" };
}

function parseAmountFromText(text) {
  return parseAmountAndCurrency(text).amountCny || null;
}

function parsePaymentFromText(text) {
  if (!text) return "未知";
  for (const [method, keywords] of Object.entries(PAYMENT_KEYWORDS)) {
    if (keywords.some((kw) => text.toLowerCase().includes(kw.toLowerCase()) || text.includes(kw))) {
      return method;
    }
  }
  return "未知";
}

const ITEM_PATTERNS = [
  /(?:吃|喝|点)(?:了|过|的)?\s*([^，,。！!？?\s\d]{2,40}?)(?:[，,。！!？?\s]|花了|花|共|一共|消费|支付|付了)/,
  /(?:买|购买|买了|购入|下单|订)(?:了|过|的)?\s*([^，,。！!？?\s\d]{2,40}?)(?:[，,。！!？?\s]|花了|花|共|一共|消费|支付)/,
  /(?:去|在|到)([^，,。！!？?\s\d]{2,25}?)(?:吃|喝|买|逛|玩|消费)/,
  /(?:给|帮)(?:自己|家人|朋友)?(?:买|购)(?:了|过)?\s*([^，,。！!？?\s\d]{2,30}?)(?:[，,。]|花了)/,
  /(?:报|报了|上了|报名)(?:了|过)?\s*([^，,。！!？?\s\d]{2,30}?)(?:[，,。]|花了)/,
];

function cleanItemText(item) {
  return (item || "")
    .replace(/^[了过的]/, "")
    .replace(/[，,。.；;！!？?\s]+$/g, "")
    .trim();
}

function hasExpenseSignal(text) {
  return /花了|花\s*[零一二两三四五六七八九十百千万\d]|[零一二两三四五六七八九十百千万\d]+\s*[块元]|美元|欧元|港币|日元/.test(
    text
  );
}

function hasDateKeyword(text) {
  return /今天|今日|昨天|昨日|前天|刚才|刚刚|上周|\d{4}[-\/年]|\d{1,2}月\d{1,2}/.test(text);
}

function splitByCommaIfMultipleExpenses(part) {
  const segments = part
    .split(/[，,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length <= 1) return [part];

  const expenseSegs = segments.filter(hasExpenseSignal);
  if (expenseSegs.length >= 2) return expenseSegs;
  return [part];
}

/**
 * 将一段口语拆成多条消费片段（句号、换行分隔；逗号仅在多笔消费时拆分）
 */
function splitMultiExpenseText(text) {
  const trimmed = (text || "").trim();
  if (!trimmed) return [];

  let parts = trimmed
    .split(/[。！？；\n\r]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const result = [];
  for (const part of parts) {
    result.push(...splitByCommaIfMultipleExpenses(part));
  }

  if (result.length === 0) return [trimmed];
  return result;
}

/**
 * 将识别/输入文本格式化为「多条消费一行一条」的展示文本
 */
function formatMultiExpenseDisplayText(text) {
  const trimmed = (text || "").trim();
  if (!trimmed) return "";
  const segments = splitMultiExpenseText(trimmed);
  if (segments.length <= 1) return trimmed;
  return segments.join("\n");
}

function parseMealItem(text) {
  if (/早餐|早饭|早点/.test(text)) return "早餐";
  if (/午餐|午饭|中饭|中午(?:吃|的)?(?:饭|餐)/.test(text)) return "午餐";
  if (/晚餐|晚饭|晚上(?:吃|的)?(?:饭|餐)/.test(text)) return "晚餐";
  if (/夜宵|宵夜/.test(text)) return "夜宵";
  return null;
}

function parseItemFromText(text, amountInfo) {
  if (!text) return "";

  const meal = parseMealItem(text);
  if (meal) return meal;

  for (const re of ITEM_PATTERNS) {
    const m = text.match(re);
    if (m && m[1]) {
      const item = cleanItemText(m[1]);
      if (item.length >= 2) return item;
    }
  }

  const buyMatch = text.match(/(?:买|购买|买了|点了|吃了|喝了)(?:了|过)?(.{2,40}?)(?:花了|花|消费|支付|¥|￥|\d)/);
  if (buyMatch) {
    const item = cleanItemText(buyMatch[1]);
    if (item.length >= 2) return item;
  }

  let item = text
    .replace(/(\d{4})[-\/年](\d{1,2})[-\/月](\d{1,2})[日号]?/g, "")
    .replace(/\d{1,2}月\d{1,2}[日号]/g, "")
    .replace(/今天|今日|昨天|昨日|前天|刚才|刚刚/g, "")
    .replace(/(?:合计|总计|总额|实付|应付|一共|共|金额|花费|花了|花|消费|支付|付了)[了过]?[：:\s]*[¥￥$€£]?\s*(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:元|块|块钱|元钱|美元|欧元|港币)?/gi, "")
    .replace(/[¥￥$€£]\s*(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)/g, "")
    .replace(/(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+)\s*(?:元|块|块钱|元钱|美元|欧元|港币|美金)/g, "")
    .replace(/微信|支付宝|现金|银行卡|信用卡|花呗|云闪付|银联/g, "")
    .replace(/^(?:我|我们|今天|刚才|刚刚)/, "")
    .replace(/[，,。.；;！!？?\s]+/g, " ")
    .trim();

  return item.length >= 2 ? item.slice(0, 80) : text.slice(0, 40).trim();
}

function parseNaturalTextSegment(text, entryDate, ctx = {}) {
  const fallback = entryDate || todayStr();
  const amountInfo = parseAmountAndCurrency(text);
  const date = hasDateKeyword(text)
    ? parseDateFromText(text, fallback)
    : ctx.globalDate || parseDateFromText(text, fallback);

  const segPayment = parsePaymentFromText(text);
  const paymentMethod =
    segPayment !== "未知" ? segPayment : ctx.globalPayment && ctx.globalPayment !== "未知" ? ctx.globalPayment : "未知";

  const item = parseItemFromText(text, amountInfo);
  const { category, parentCategory } = categories.autoClassify(getCategoryTree(), {
    item,
    text,
    note: text
  });
  const normalized = normalizeCurrencyFields({
    amountOriginal: amountInfo.amountOriginal,
    currency: amountInfo.currency,
    exchangeRate: amountInfo.exchangeRate,
    amountCny: amountInfo.amountCny,
  });

  return {
    amount: normalized.amount,
    amountOriginal: normalized.amountOriginal,
    currency: normalized.currency,
    exchangeRate: normalized.exchangeRate,
    item,
    date,
    paymentMethod,
    category,
    parentCategory,
    rawText: text,
    note: text,
  };
}

function parseNaturalText(text, entryDate) {
  return parseNaturalTextSegment(text, entryDate, {});
}

/**
 * 智能解析：自动识别一条或多条口语化消费（共享日期/付款方式等上下文）
 */
function parseMultiExpenseText(text, entryDate) {
  const fallback = entryDate || todayStr();
  const trimmed = (text || "").trim();
  if (!trimmed) return [];

  const ctx = {
    globalDate: parseDateFromText(trimmed, fallback),
    globalPayment: parsePaymentFromText(trimmed),
  };

  const segments = splitMultiExpenseText(trimmed);

  if (segments.length <= 1) {
    const one = parseNaturalTextSegment(trimmed, fallback, ctx);
    return one.amount > 0 || one.item ? [one] : [];
  }

  const results = segments
    .map((seg) => parseNaturalTextSegment(seg, fallback, ctx))
    .filter((r) => r.amount > 0 || (r.item && r.item.length >= 1));

  return results.length > 0 ? results : [];
}

function parseTableRow(cells, headerMap, entryDate) {
  const fallback = entryDate || todayStr();
  const get = (keys) => {
    for (const key of keys) {
      const idx = headerMap[key];
      if (idx !== undefined && cells[idx]) return cells[idx].trim();
    }
    return "";
  };

  const dateStr = get(["date", "日期", "消费日期", "时间"]);
  const amountStr = get(["amount", "金额", "消费金额", "花费"]);
  const item = get(["item", "物品", "购买物品", "商品", "内容", "说明"]);
  const merchant = get(["merchant", "商家", "店铺", "商户", "交易对方", "卖家", "门店"]);
  const payment = get(["payment", "付款方式", "支付方式", "支付"]);
  const categoryStr = get(["category", "分类", "消费分类"]);
  const parentStr = get(["parent", "大类", "一级分类"]);
  const currencyStr = get(["currency", "货币", "币种"]);

  const combined = amountStr + " " + cells.join(" ");
  const amountInfo = parseAmountAndCurrency(combined);
  if (amountStr && !amountInfo.matched) {
    const n = parseFloat(amountStr.replace(/[¥￥,]/g, ""));
    if (!isNaN(n)) {
      amountInfo.amountOriginal = n;
      amountInfo.amountCny = n;
      amountInfo.currency = CURRENCY_CNY;
    }
  }

  if (currencyStr && EXCHANGE_RATES_TO_CNY[currencyStr.toUpperCase()]) {
    amountInfo.currency = currencyStr.toUpperCase();
    amountInfo.exchangeRate = getExchangeRate(amountInfo.currency);
    amountInfo.amountCny = convertToCny(amountInfo.amountOriginal, amountInfo.currency);
  }

  const normalized = normalizeCurrencyFields(amountInfo);
  const date = dateStr ? parseDateFromText(dateStr, fallback) : fallback;
  const paymentMethod = payment ? parsePaymentFromText(payment) : parsePaymentFromText(cells.join(" "));

  let category = categoryStr;
  let parentCategory = parentStr;
  if (!category) {
    const auto = categories.autoClassify(getCategoryTree(), { item, merchant });
    category = auto.category;
    parentCategory = auto.parentCategory;
  } else if (!parentCategory) {
    parentCategory = categories.getParentCategory(getCategoryTree(), category) || "日常消费";
  }

  return {
    amount: normalized.amount,
    amountOriginal: normalized.amountOriginal,
    currency: normalized.currency,
    exchangeRate: normalized.exchangeRate,
    item: item || parseItemFromText(cells.join(" "), amountInfo),
    merchant: merchant || "",
    date,
    paymentMethod: paymentMethod === "未知" && payment ? payment : paymentMethod,
    category,
    parentCategory,
    rawText: cells.join("\t"),
    note: get(["note", "备注"]) || item,
  };
}

function detectDelimiter(line) {
  if (line.includes("\t")) return "\t";
  if (line.split(";").length >= 3) return ";";
  if (line.split("|").length >= 3) return "|";
  if (line.split(",").length >= 3) return ",";
  return "\t";
}

function buildHeaderMap(headerCells) {
  const map = {};
  headerCells.forEach((h, i) => {
    const key = h.trim().toLowerCase();
    map[key] = i;
    map[h.trim()] = i;
  });
  return map;
}

const HEADER_ALIASES = {
  date: ["date", "日期", "消费日期", "时间"],
  amount: ["amount", "金额", "消费金额", "花费"],
  item: ["item", "物品", "购买物品", "商品", "内容", "说明"],
  merchant: ["merchant", "商家", "店铺", "商户", "交易对方", "卖家", "门店"],
  payment: ["payment", "付款方式", "支付方式", "支付"],
  category: ["category", "分类", "消费分类"],
  parent: ["parent", "大类", "一级分类"],
  currency: ["currency", "货币", "币种"],
};

function normalizeHeaderMap(rawMap) {
  const map = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) {
      if (rawMap[alias] !== undefined) {
        map[field] = rawMap[alias];
        break;
      }
      if (rawMap[alias.toLowerCase()] !== undefined) {
        map[field] = rawMap[alias.toLowerCase()];
        break;
      }
    }
  }
  return map;
}

function parseTableText(text, entryDate) {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const delimiter = detectDelimiter(lines[0]);
  const firstCells = lines[0].split(delimiter).map((c) => c.trim());

  const isHeader = HEADER_ALIASES.date.some((a) =>
    firstCells.some((c) => c.toLowerCase() === a.toLowerCase() || c === a)
  );

  let headerMap = {};
  let startIdx = 0;

  if (isHeader) {
    headerMap = normalizeHeaderMap(buildHeaderMap(firstCells));
    startIdx = 1;
  } else {
    headerMap = { date: 0, amount: 1, item: 2, payment: 3, category: 4, parent: 5 };
  }

  const results = [];
  for (let i = startIdx; i < lines.length; i++) {
    const cells = lines[i].split(delimiter).map((c) => c.trim());
    if (cells.length < 1) continue;
    const parsed = cells.length >= 2 ? parseTableRow(cells, headerMap, entryDate) : parseNaturalText(cells.join(" "), entryDate);
    if (parsed.amount > 0 || parsed.item) {
      results.push(parsed);
    }
  }
  return results;
}

function parseMultiLineText(text, entryDate) {
  return text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .flatMap((line) => parseMultiExpenseText(line, entryDate));
}

module.exports = {
  PAYMENT_METHODS,
  splitMultiExpenseText,
  formatMultiExpenseDisplayText,
  parseMultiExpenseText,
  parseNaturalText,
  parseTableText,
  parseMultiLineText,
  parseTableRow,
  parseAmountAndCurrency,
  parseDateFromText,
  parsePaymentFromText,
  todayStr
};
