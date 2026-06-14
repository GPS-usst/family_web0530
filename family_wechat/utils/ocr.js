/**
 * 图片 OCR 识别（微信服务市场通用印刷体识别）
 */
const parser = require('./parser');

const OCR_SERVICE = 'wx79ac3de8be320b71';
const OCR_API = 'OcrAllInOne';
const OCR_TYPES = [8, 3, 2];

function buildImageUrl(filePath) {
  if (wx.serviceMarket && typeof wx.serviceMarket.CDN === 'function') {
    return new wx.serviceMarket.CDN({ type: 'filePath', filePath });
  }
  return { type: 'filePath', filePath };
}

function extractOcrText(res) {
  const data = res?.data || res || {};
  let raw = data.ocr_comm_res || data.ocr_all_res || data.result || '';

  if (typeof raw === 'object' && raw !== null) {
    if (Array.isArray(raw.items)) {
      return raw.items.map((i) => i.text || i.itemstring || '').filter(Boolean).join('\n');
    }
    if (raw.text) return String(raw.text);
  }

  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.items)) {
        return parsed.items.map((i) => i.text || i.itemstring || '').filter(Boolean).join('\n');
      }
      if (parsed.text) return String(parsed.text);
    } catch (e) {
      return raw.trim();
    }
  }

  if (Array.isArray(data.items)) {
    return data.items.map((i) => i.text || '').filter(Boolean).join('\n');
  }

  return '';
}

function invokeOcr(filePath, ocrType) {
  return new Promise((resolve, reject) => {
    wx.serviceMarket.invokeService({
      service: OCR_SERVICE,
      api: OCR_API,
      data: {
        img_url: buildImageUrl(filePath),
        data_type: 3,
        ocr_type: ocrType
      },
      success: (res) => {
        const text = extractOcrText(res);
        if (text) resolve(text);
        else reject(new Error('未识别到文字'));
      },
      fail: reject
    });
  });
}

function recognizeImageFile(filePath) {
  return new Promise((resolve, reject) => {
    if (!wx.serviceMarket || typeof wx.serviceMarket.invokeService !== 'function') {
      reject(new Error('当前环境不支持图片 OCR，请确认已开通微信服务市场 OCR 能力'));
      return;
    }

    let idx = 0;
    const tryNext = () => {
      if (idx >= OCR_TYPES.length) {
        reject(new Error('图片识别失败，请确认已在服务市场开通 OCR 并授权本小程序'));
        return;
      }
      const ocrType = OCR_TYPES[idx++];
      invokeOcr(filePath, ocrType).then(resolve).catch(tryNext);
    };
    tryNext();
  });
}

function parseImageFile(filePath, entryDate) {
  return recognizeImageFile(filePath).then((ocrText) => {
    const records = parser.parseMultiLineText(ocrText, entryDate);
    const list = records.length > 0
      ? records
      : [parser.parseNaturalText(ocrText, entryDate)];
    return list
      .filter((r) => r && (r.amount > 0 || r.item))
      .map((r) => ({ ...r, ocrText, source: 'image' }));
  });
}

module.exports = {
  recognizeImageFile,
  parseImageFile,
  extractOcrText
};
