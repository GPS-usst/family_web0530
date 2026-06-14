const CURRENCY_CNY = 'CNY';

const CURRENCY_LABELS = {
  CNY: '人民币',
  USD: '美元',
  EUR: '欧元',
  HKD: '港币',
  JPY: '日元',
  GBP: '英镑',
  AUD: '澳元',
  CAD: '加元',
  SGD: '新加坡元',
  KRW: '韩元'
};

const EXCHANGE_RATES_TO_CNY = {
  CNY: 1,
  USD: 7.25,
  EUR: 7.85,
  HKD: 0.93,
  JPY: 0.048,
  GBP: 9.15,
  AUD: 4.72,
  CAD: 5.32,
  SGD: 5.38,
  KRW: 0.0052
};

function getExchangeRate(currency) {
  return EXCHANGE_RATES_TO_CNY[currency] ?? 1;
}

function convertToCny(amount, currency) {
  if (amount == null || isNaN(amount)) return 0;
  const code = currency || CURRENCY_CNY;
  const rate = getExchangeRate(code);
  return Math.round(amount * rate * 100) / 100;
}

function getRecordAmountCny(record) {
  if (!record) return 0;
  if (record.amount != null && !isNaN(record.amount)) return record.amount;
  if (record.amountOriginal != null) return convertToCny(record.amountOriginal, record.currency);
  return 0;
}

function normalizeCurrencyFields(parsed) {
  const currency = parsed.currency || CURRENCY_CNY;
  const amountOriginal =
    parsed.amountOriginal != null ? parsed.amountOriginal : parsed.amount != null ? parsed.amount : 0;
  const exchangeRate = parsed.exchangeRate ?? getExchangeRate(currency);
  const amountCny =
    parsed.amountCny != null
      ? parsed.amountCny
      : currency === CURRENCY_CNY
        ? amountOriginal
        : convertToCny(amountOriginal, currency);

  return {
    amount: amountCny,
    amountOriginal,
    currency,
    exchangeRate
  };
}

function formatRecordAmountDisplay(record) {
  const cny = getRecordAmountCny(record);
  const base = `¥${cny.toFixed(2)}`;
  if (record.currency && record.currency !== CURRENCY_CNY && record.amountOriginal != null) {
    const label = CURRENCY_LABELS[record.currency] || record.currency;
    return `${base} (${record.amountOriginal}${label})`;
  }
  return base;
}

module.exports = {
  CURRENCY_CNY,
  CURRENCY_LABELS,
  EXCHANGE_RATES_TO_CNY,
  getExchangeRate,
  convertToCny,
  getRecordAmountCny,
  normalizeCurrencyFields,
  formatRecordAmountDisplay
};
