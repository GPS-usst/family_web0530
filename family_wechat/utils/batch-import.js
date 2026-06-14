const categories = require('./categories');
const currency = require('./currency');
const parser = require('./parser');
const auth = require('./auth');
const platformExport = require('./platform-export/parse');
const { BATCH_TEXT_EXT, isXlsxFileName } = require('./batch-formats');

let _xlsx = null;

function getXlsx() {
  if (!_xlsx) {
    _xlsx = require('../lib/xlsx.mini.min.js');
  }
  return _xlsx;
}

function sheetRowsToTableText(rows) {
  return rows
    .filter((row) => row && row.some((c) => String(c ?? '').trim() !== ''))
    .map((row) => row.map((c) => String(c ?? '').trim()).join('\t'))
    .join('\n');
}

function parseWithPlatformExport(text, fileName, entryDate) {
  const tree = getCategoryTree();
  return platformExport.parseExportContent(text, fileName, entryDate, {
    categories: tree,
    autoClassify: categories.autoClassify
  });
}

function parseSheetRows(rows, entryDate, fileName) {
  const text = sheetRowsToTableText(rows);
  if (!text) return [];
  const platformRows = parseWithPlatformExport(text, fileName || '', entryDate);
  if (platformRows.length > 0) return platformRows;
  const tableRows = parser.parseTableText(text, entryDate);
  if (tableRows.length > 0) return tableRows;
  return parser.parseMultiLineText(text, entryDate);
}

function parseXlsxBuffer(arrayBuffer, entryDate, fileName) {
  if (!arrayBuffer) return [];
  const XLSX = getXlsx();
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
  const results = [];

  (wb.SheetNames || []).forEach((name) => {
    const sheet = wb.Sheets[name];
    if (!sheet) return;
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
    const parsed = parseSheetRows(rows, entryDate, fileName);
    if (parsed.length > 0) results.push(...parsed);
  });

  return results;
}

function getCategoryTree() {
  const session = auth.getSession();
  return categories.loadCategories(session?.familyId);
}

function parseJsonRecords(text, entryDate) {
  try {
    const data = JSON.parse(text);
    const arr = Array.isArray(data) ? data : data.records || data.items || [];
    if (!Array.isArray(arr) || arr.length === 0) return [];

    return arr
      .map((row) => {
        const amountRaw = row.amount ?? row.金额 ?? row.消费金额;
        const currencyRaw = (row.currency ?? row.货币 ?? row.币种 ?? 'CNY').toString().toUpperCase();
        let amountInfo;
        if (typeof amountRaw === 'number' || /^\d/.test(String(amountRaw))) {
          const val = Number(amountRaw);
          amountInfo = currency.normalizeCurrencyFields({
            amountOriginal: val,
            currency: currency.EXCHANGE_RATES_TO_CNY[currencyRaw] ? currencyRaw : currency.CURRENCY_CNY
          });
        } else {
          amountInfo = currency.normalizeCurrencyFields(parser.parseAmountAndCurrency(String(amountRaw)));
        }
        if (!amountInfo.amountOriginal) return null;
        const item = String(row.item ?? row.购买物品 ?? row.商品 ?? row.note ?? '');
        const date = row.date || row.日期 ? parser.parseDateFromText(String(row.date || row.日期), entryDate) : entryDate;
        const payment = row.paymentMethod || row.付款方式 || parser.parsePaymentFromText(JSON.stringify(row));
        const cat = row.category || row.分类;
        let category = cat;
        let parentCategory = row.parentCategory || row.一级分类;
        const tree = getCategoryTree();
        const merchant = String(row.merchant ?? row.商家 ?? row.商户 ?? '');
        if (!category) {
          const auto = categories.autoClassify(tree, { item, merchant });
          category = auto.category;
          parentCategory = auto.parentCategory;
        } else if (!parentCategory) {
          parentCategory = categories.getParentCategory(tree, category) || '日常生活支出';
        }
        return {
          amount: amountInfo.amount,
          amountOriginal: amountInfo.amountOriginal,
          currency: amountInfo.currency,
          exchangeRate: amountInfo.exchangeRate,
          item,
          merchant,
          date,
          paymentMethod: payment,
          category,
          parentCategory,
          note: item,
          rawText: JSON.stringify(row)
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function parseTextFileContent(text, fileName, entryDate) {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.json')) {
    const jsonRows = parseJsonRecords(text, entryDate);
    if (jsonRows.length > 0) return jsonRows;
  }
  const platformRows = parseWithPlatformExport(text, fileName, entryDate);
  if (platformRows.length > 0) return platformRows;
  const tableRows = parser.parseTableText(text, entryDate);
  if (tableRows.length > 0) return tableRows;
  const multi = parser.parseMultiLineText(text, entryDate);
  if (multi.length > 0) return multi;
  const one = parser.parseMultiExpenseText(text, entryDate);
  return one;
}

function parseFileContent(data, fileName, entryDate) {
  if (isXlsxFileName(fileName)) {
    return parseXlsxBuffer(data, entryDate, fileName);
  }
  return parseTextFileContent(data, fileName, entryDate);
}

module.exports = {
  parseFileContent,
  parseTextFileContent,
  parseXlsxBuffer,
  parseJsonRecords,
  BATCH_TEXT_EXT
};
