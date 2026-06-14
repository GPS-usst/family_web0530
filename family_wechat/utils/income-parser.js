/**
 * 收入口语化解析（简化版，对标 parser.js）
 */
const currency = require('./currency');
const parser = require('./parser');
const incomeConfig = require('../config/income-categories.default');

const RECEIVE_METHODS = ['微信', '支付宝', '银行卡', '现金', '转账'];

function extractAmount(text) {
  const info = parser.parseAmountAndCurrency(text);
  if (info.amountCny > 0) return info.amountCny;

  const cnMatches = text.match(/[零一二两三四五六七八九十百千万]+/g);
  if (cnMatches && cnMatches.length) {
    for (let i = cnMatches.length - 1; i >= 0; i--) {
      const probe = parser.parseAmountAndCurrency(`${cnMatches[i]}元`);
      if (probe.amountCny > 0) return probe.amountCny;
    }
  }

  const patterns = [
    /(\d+(?:\.\d+)?)\s*元/,
    /(\d+(?:\.\d+)?)\s*块/,
    /[收了到账](\d+(?:\.\d+)?)/,
    /(\d+(?:\.\d+)?)/
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) return parseFloat(m[1]);
  }
  return null;
}

function classifyIncome(text) {
  const rules = incomeConfig.classifyRules.keywordRules || [];
  for (const rule of rules) {
    if (rule.keywords.some((kw) => text.includes(kw))) return rule.category;
  }
  return incomeConfig.defaults.incomeCategory;
}

function inferReceiveMethod(text) {
  if (/微信/.test(text)) return '微信';
  if (/支付宝|花呗/.test(text)) return '支付宝';
  if (/银行卡|储蓄卡/.test(text)) return '银行卡';
  if (/现金/.test(text)) return '现金';
  return '转账';
}

function parseIncomeLine(line) {
  const raw = (line || '').trim();
  if (!raw) return null;
  const amount = extractAmount(raw);
  if (!amount || amount <= 0) return null;
  const money = currency.normalizeCurrencyFields({ amount, currency: 'CNY' });
  return {
    amount: money.amount,
    amountOriginal: money.amountOriginal,
    currency: money.currency,
    exchangeRate: money.exchangeRate,
    description: raw.replace(/\d+(?:\.\d+)?\s*[元块]?/g, '').trim() || '收入',
    receiveMethod: inferReceiveMethod(raw),
    incomeCategory: classifyIncome(raw),
    date: new Date().toISOString().slice(0, 10),
    rawText: raw
  };
}

function parseIncomeText(text) {
  const parts = String(text || '')
    .split(/[。！？\n\r；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.map(parseIncomeLine).filter(Boolean);
}

module.exports = {
  RECEIVE_METHODS,
  parseIncomeText,
  parseIncomeLine,
  classifyIncome
};
