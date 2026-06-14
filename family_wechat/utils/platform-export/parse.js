/**
 * 平台账单导出解析核心
 */
const { PLATFORMS } = require('./profiles');

function normalizeCell(v) {
  if (v == null) return '';
  return String(v)
    .replace(/^`+|`+$/g, '')
    .replace(/^\uFEFF/, '')
    .trim();
}

function normalizeHeader(h) {
  return normalizeCell(h).replace(/\s+/g, '');
}

function detectDelimiter(line) {
  const tab = (line.match(/\t/g) || []).length;
  const comma = (line.match(/,/g) || []).length;
  const semi = (line.match(/;/g) || []).length;
  if (tab >= comma && tab >= semi && tab > 0) return '\t';
  if (semi > comma && semi > 0) return ';';
  return ',';
}

function splitLine(line, delimiter) {
  if (delimiter !== ',') {
    return line.split(delimiter).map(normalizeCell);
  }
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else inQ = !inQ;
    } else if (ch === ',' && !inQ) {
      out.push(normalizeCell(cur));
      cur = '';
    } else cur += ch;
  }
  out.push(normalizeCell(cur));
  return out;
}

function parseAmountRaw(raw, amountInCents) {
  let s = normalizeCell(raw);
  if (!s) return 0;
  s = s.replace(/[¥￥,\s]/g, '');
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) return 0;
  let n = parseFloat(m[0]);
  if (amountInCents) n = n / 100;
  return Math.abs(n);
}

function mapPayment(raw, platformId, fallback) {
  const s = normalizeCell(raw);
  if (!s) return fallback;
  const lower = s.toLowerCase();
  if (/微信|wechat|零钱/.test(s)) return '微信支付';
  if (/支付宝|alipay|花呗|余额宝/.test(s)) return '支付宝';
  if (/云闪付|银联/.test(s)) return '云闪付';
  if (/信用卡|贷记/.test(s)) return '信用卡';
  if (/储蓄|借记|银行卡/.test(s)) return '银行卡';
  if (/现金/.test(s)) return '现金';
  if (platformId === 'wechat') return '微信支付';
  if (platformId === 'alipay') return '支付宝';
  return fallback || '未知';
}

function pickColumn(headers, aliases) {
  const norm = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const a = normalizeHeader(alias);
    const idx = norm.findIndex((h) => h === a || h.includes(a) || a.includes(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

function scorePlatform(profile, headers, fileName, sampleText) {
  const normH = headers.map(normalizeHeader);
  const blob = `${fileName || ''}\n${sampleText || ''}`.toLowerCase();
  let score = 0;

  profile.scoreHints.forEach((h) => {
    if (blob.includes(String(h).toLowerCase())) score += 2;
  });

  profile.headerMust.forEach((must) => {
    const m = normalizeHeader(must);
    if (normH.some((h) => h === m || h.includes(m))) score += 5;
  });

  profile.headerAny.forEach((group) => {
    const hit = group.some((alias) => {
      const a = normalizeHeader(alias);
      return normH.some((h) => h === a || h.includes(a));
    });
    if (hit) score += 3;
  });

  // column alias hits
  Object.values(profile.columns).flat().forEach((alias) => {
    const a = normalizeHeader(alias);
    if (normH.some((h) => h === a || h.includes(a))) score += 1;
  });

  return score;
}

function detectPlatform(headers, fileName, sampleText) {
  let best = null;
  let bestScore = 0;
  PLATFORMS.forEach((p) => {
    const s = scorePlatform(p, headers, fileName, sampleText);
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  });
  return bestScore >= 6 ? best : null;
}

function findHeaderRow(lines, profile) {
  const max = profile?.preambleMaxLines || 35;
  for (let i = 0; i < Math.min(lines.length, max); i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    const delimiter = detectDelimiter(line);
    const cells = splitLine(line, delimiter).map(normalizeCell);
    if (cells.length < 3) continue;
    const p = profile || detectPlatform(cells, '', lines.slice(0, 5).join('\n'));
    if (p && scorePlatform(p, cells, '', '') >= 6) {
      return { index: i, headers: cells, delimiter, platform: p };
    }
  }
  return null;
}

function normalizeDate(raw) {
  const s = normalizeCell(raw);
  if (!s) return '';
  const m = s.match(/(\d{4})[./\-年](\d{1,2})[./\-月](\d{1,2})/);
  if (m) {
    return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  }
  const m2 = s.match(/(\d{4})(\d{2})(\d{2})/);
  if (m2) {
    return `${m2[1]}-${m2[2]}-${m2[3]}`;
  }
  return s.slice(0, 10);
}

function shouldSkipRow(profile, row, colMap) {
  const status = colMap.status >= 0 ? normalizeCell(row[colMap.status]) : '';
  if (status && profile.skipStatus.some((s) => status.includes(s))) return true;

  const dir = colMap.direction >= 0 ? normalizeCell(row[colMap.direction]) : '';
  if (dir && profile.expenseDirections.length > 0) {
    const isExpense = profile.expenseDirections.some((d) => dir.includes(d));
    if (!isExpense && /收入|收/.test(dir)) return true;
  }

  const amountRaw = colMap.amount >= 0 ? normalizeCell(row[colMap.amount]) : '';
  if (amountRaw === '0' || amountRaw === '0.00' || amountRaw === '0.0') return true;

  return false;
}

function resolveItemMerchant(profile, row, colMap) {
  let merchant = colMap.counterparty >= 0 ? normalizeCell(row[colMap.counterparty]) : '';
  let item = colMap.item >= 0 ? normalizeCell(row[colMap.item]) : '';

  if (profile.buildItemFrom && profile.buildItemTo && colMap._headers) {
    const fromI = pickColumn(colMap._headers, profile.buildItemFrom);
    const toI = pickColumn(colMap._headers, profile.buildItemTo);
    const from = fromI >= 0 ? normalizeCell(row[fromI]) : '';
    const to = toI >= 0 ? normalizeCell(row[toI]) : '';
    if (from && to) {
      item = `${from} → ${to}`;
      if (!merchant) merchant = profile.name || '高德';
    } else if (from) {
      item = from;
    }
  }

  if (!item && merchant) item = '消费';
  return { item: item || '消费', merchant: merchant || '' };
}

function buildColMap(profile, headers) {
  const centsCol = (profile.amountInCents || []).find((a) =>
    headers.map(normalizeHeader).some((h) => h.includes(normalizeHeader(a)))
  );
  return {
    _headers: headers,
    date: pickColumn(headers, profile.columns.date),
    item: pickColumn(headers, profile.columns.item),
    counterparty: pickColumn(headers, profile.columns.counterparty),
    amount: pickColumn(headers, profile.columns.amount),
    direction: pickColumn(headers, profile.columns.direction),
    payment: pickColumn(headers, profile.columns.payment),
    status: pickColumn(headers, profile.columns.status),
    amountInCents: !!centsCol
  };
}

function parsePlatformRows(headers, rows, platform, entryDate, options = {}) {
  const colMap = buildColMap(platform, headers);
  if (colMap.date < 0 || colMap.amount < 0) return [];

  const categories = options.categories;
  const autoClassify = options.autoClassify;
  const results = [];

  rows.forEach((row) => {
    if (!row || row.every((c) => !normalizeCell(c))) return;
    if (shouldSkipRow(platform, row, colMap)) return;

    const amount = parseAmountRaw(
      colMap.amount >= 0 ? row[colMap.amount] : '',
      colMap.amountInCents
    );
    if (amount <= 0) return;

    const date = normalizeDate(colMap.date >= 0 ? row[colMap.date] : '') || entryDate;
    const { item, merchant } = resolveItemMerchant(platform, row, colMap);
    const paymentMethod = mapPayment(
      colMap.payment >= 0 ? row[colMap.payment] : '',
      platform.id,
      platform.defaultPayment
    );

    let category = '其他生活消费';
    let parentCategory = '日常生活支出';
    if (autoClassify) {
      const auto = categories
        ? autoClassify(categories, { item, merchant })
        : autoClassify({ item, merchant });
      if (auto) {
        category = auto.category || category;
        parentCategory = auto.parentCategory || parentCategory;
      }
    }

    results.push({
      amount,
      amountOriginal: amount,
      currency: 'CNY',
      exchangeRate: 1,
      item,
      merchant,
      date,
      paymentMethod,
      category,
      parentCategory,
      note: item,
      rawText: row.join('\t'),
      source: platform.id,
      platform: platform.name
    });
  });

  return results;
}

function parseExportText(text, fileName, entryDate, options = {}) {
  const raw = String(text || '').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return { platform: null, records: [] };

  const headerInfo = findHeaderRow(lines);
  if (!headerInfo) return { platform: null, records: [] };

  const { index, headers, delimiter, platform } = headerInfo;
  const dataRows = lines.slice(index + 1)
    .map((l) => splitLine(l, delimiter))
    .filter((r) => r.some((c) => normalizeCell(c)));

  // stop at summary section
  const trimmedRows = [];
  for (const row of dataRows) {
    const joined = row.join('');
    if (/^总计|^合计|^汇总|^---/.test(joined)) break;
    if (/^总交易单数|^收入笔数|^支出笔数/.test(joined)) break;
    trimmedRows.push(row);
  }

  const records = parsePlatformRows(headers, trimmedRows, platform, entryDate, options);
  return { platform: platform.id, platformName: platform.name, records };
}

function parseExportContent(text, fileName, entryDate, options = {}) {
  const result = parseExportText(text, fileName, entryDate, options);
  return result.records;
}

module.exports = {
  PLATFORMS,
  normalizeCell,
  detectPlatform,
  findHeaderRow,
  parseExportText,
  parseExportContent,
  parsePlatformRows,
  parseAmountRaw,
  mapPayment
};
