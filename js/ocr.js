/**
 * 图片 OCR 识别（基于 Tesseract.js）
 */
let tesseractWorker = null;

async function initOcrWorker() {
  if (tesseractWorker) return tesseractWorker;
  if (typeof Tesseract === "undefined") {
    throw new Error("Tesseract.js 未加载，请检查网络连接");
  }
  tesseractWorker = await Tesseract.createWorker("chi_sim+eng", 1, {
    logger: (m) => {
      if (m.status === "recognizing text") {
        const el = document.getElementById("batch-progress") || document.getElementById("ocr-progress");
        if (el && el.classList.contains("batch-progress")) {
          el.innerHTML = `<div class="batch-file-item pending">图片识别中 ${Math.round((m.progress || 0) * 100)}%</div>`;
        } else if (el) {
          el.textContent = `识别中 ${Math.round((m.progress || 0) * 100)}%`;
        }
      }
    },
  });
  return tesseractWorker;
}

async function recognizeImage(file) {
  const worker = await initOcrWorker();
  const { data } = await worker.recognize(file);
  return data.text || "";
}

async function recognizeImageDataUrl(dataUrl) {
  const worker = await initOcrWorker();
  const { data } = await worker.recognize(dataUrl);
  return data.text || "";
}

async function parseImageFile(file, entryDate) {
  const ocrText = await recognizeImage(file);
  const records = parseMultiExpenseText(ocrText, entryDate);
  const parsed = records.length > 0 ? records[0] : parseNaturalText(ocrText, entryDate);
  parsed.ocrText = ocrText;
  parsed.source = "image";
  return parsed;
}

async function parseImageFileAll(file, entryDate) {
  const ocrText = await recognizeImage(file);
  const records = parseMultiExpenseText(ocrText, entryDate);
  if (records.length === 0) {
    const one = parseNaturalText(ocrText, entryDate);
    one.ocrText = ocrText;
    one.source = "image";
    return [one];
  }
  return records.map((r) => ({ ...r, ocrText, source: "image" }));
}

async function parseMultipleImages(files, entryDate) {
  const results = [];
  for (const file of files) {
    try {
      const parsed = await parseImageFile(file, entryDate);
      results.push(parsed);
    } catch (err) {
      console.error("OCR 失败:", file.name, err);
      results.push({
        amount: 0,
        item: file.name,
        date: entryDate || todayStr(),
        paymentMethod: "未知",
        category: "购物",
        parentCategory: "日常消费",
        ocrText: "",
        note: `图片识别失败: ${file.name}`,
        source: "image",
      });
    }
  }
  return results;
}
