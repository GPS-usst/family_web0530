/**
 * 批量导入：文本 / 表格 / 图片多文件自动解析
 */
function escapeHtmlBatch(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const BATCH_MAX_FILES = 50;
const BATCH_MAX_FILE_SIZE = 10 * 1024 * 1024;

const BATCH_TEXT_EXT = [".txt", ".csv", ".tsv", ".json", ".log", ".md"];
const BATCH_IMAGE_EXT = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".heic"];

function getBatchFileKind(file) {
  if (!file || !file.name) return "unknown";
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();

  if (type.startsWith("image/") || BATCH_IMAGE_EXT.some((ext) => name.endsWith(ext))) {
    return "image";
  }
  if (
    type.startsWith("text/") ||
    type === "application/csv" ||
    type === "application/json" ||
    BATCH_TEXT_EXT.some((ext) => name.endsWith(ext))
  ) {
    return "text";
  }
  return "unknown";
}

function safeReadFileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result ?? "");
    reader.onerror = () => reject(new Error("文件读取失败"));
    reader.readAsText(file, "UTF-8");
  });
}

function parseJsonRecords(text, entryDate) {
  try {
    const data = JSON.parse(text);
    const arr = Array.isArray(data) ? data : data.records || data.items || [];
    if (!Array.isArray(arr) || arr.length === 0) return [];

    return arr
      .map((row) => {
        const amountRaw = row.amount ?? row.金额 ?? row.消费金额;
        const currencyRaw = (row.currency ?? row.货币 ?? row.币种 ?? "CNY").toString().toUpperCase();
        let amountInfo;
        if (typeof amountRaw === "number" || /^\d/.test(String(amountRaw))) {
          const val = Number(amountRaw);
          amountInfo = normalizeCurrencyFields({
            amountOriginal: val,
            currency: EXCHANGE_RATES_TO_CNY[currencyRaw] ? currencyRaw : CURRENCY_CNY,
          });
        } else {
          amountInfo = normalizeCurrencyFields(parseAmountAndCurrency(String(amountRaw)));
        }
        if (!amountInfo.amountOriginal) return null;
        const item = String(row.item ?? row.购买物品 ?? row.商品 ?? row.note ?? "");
        const date = row.date || row.日期 ? parseDateFromText(String(row.date || row.日期), entryDate) : entryDate;
        const payment = row.paymentMethod || row.付款方式 || parsePaymentFromText(JSON.stringify(row));
        const cat = row.category || row.分类;
        let category = cat;
        let parentCategory = row.parentCategory || row.一级分类;
        if (!category) {
          const auto = autoClassify(item);
          category = auto.category;
          parentCategory = auto.parentCategory;
        } else if (!parentCategory) {
          parentCategory = getParentCategory(category) || "日常消费";
        }
        return {
          amount: amountInfo.amount,
          amountOriginal: amountInfo.amountOriginal,
          currency: amountInfo.currency,
          exchangeRate: amountInfo.exchangeRate,
          item,
          date,
          paymentMethod: payment,
          category,
          parentCategory,
          note: item,
          rawText: JSON.stringify(row),
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function parseTextFileContent(text, fileName, entryDate) {
  const trimmed = (text || "").trim();
  if (!trimmed) return { records: [], hint: "文件内容为空" };

  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const jsonRows = parseJsonRecords(trimmed, entryDate);
    if (jsonRows.length > 0) return { records: jsonRows };
  }

  if (typeof parsePlatformExportContent === "function") {
    try {
      const platformRows = parsePlatformExportContent(trimmed, fileName, entryDate);
      if (platformRows.length > 0) {
        return { records: platformRows, platformDetected: true };
      }
    } catch (err) {
      console.warn("平台账单解析异常:", fileName, err);
    }
  }

  let tableRows = [];
  try {
    tableRows = parseTableText(trimmed, entryDate);
  } catch (err) {
    console.warn("表格解析异常:", fileName, err);
  }
  if (tableRows.length > 0) return { records: tableRows };

  try {
    lines = parseMultiExpenseText(trimmed, entryDate);
  } catch (err) {
    console.warn("多段口语解析异常:", fileName, err);
  }
  if (lines.length > 0) return { records: lines };

  try {
    const one = parseNaturalText(trimmed, entryDate);
    if (one && (one.amount > 0 || one.item)) return { records: [one] };
  } catch (err) {
    console.warn("自然语言解析异常:", fileName, err);
  }

  return { records: [], hint: "未识别到有效消费记录" };
}

async function parseSingleBatchFile(file, entryDate) {
  const kind = getBatchFileKind(file);

  if (kind === "unknown") {
    return {
      ok: false,
      fileName: file.name,
      error: "不支持的文件格式（支持 TXT/CSV/TSV/JSON 及常见图片）",
    };
  }

  if (file.size === 0) {
    return { ok: false, fileName: file.name, error: "文件为空" };
  }

  if (file.size > BATCH_MAX_FILE_SIZE) {
    return {
      ok: false,
      fileName: file.name,
      error: `文件超过 ${BATCH_MAX_FILE_SIZE / 1024 / 1024}MB 限制`,
    };
  }

  if (kind === "image") {
    try {
      const items = await parseImageFileAll(file, entryDate);
      let dataUrl = "";
      try {
        dataUrl = await readFileAsDataURL(file);
      } catch {
        /* ignore */
      }
      const records = items.map((item) => {
        if (dataUrl) item.images = [dataUrl];
        item.source = "batch-import";
        item.importFile = file.name;
        return item;
      });
      return { ok: true, fileName: file.name, records };
    } catch (err) {
      return {
        ok: false,
        fileName: file.name,
        error: err.message || "图片 OCR 识别失败",
      };
    }
  }

  let text = "";
  try {
    text = await safeReadFileText(file);
  } catch (err) {
    return { ok: false, fileName: file.name, error: err.message || "无法读取文件" };
  }

  const { records, hint } = parseTextFileContent(text, file.name, entryDate);
  if (!records.length) {
    return { ok: false, fileName: file.name, error: hint || "未识别到有效记录" };
  }

  records.forEach((r) => {
    r.source = "batch-import";
    r.importFile = file.name;
  });

  return { ok: true, fileName: file.name, records };
}

async function parseBatchFiles(fileList) {
  const result = {
    parsed: [],
    successFiles: [],
    failedFiles: [],
    warnings: [],
  };

  let files = Array.from(fileList || []).filter((f) => f && f.name);

  if (files.length === 0) {
    result.failedFiles.push({ fileName: "-", error: "未选择任何文件" });
    return result;
  }

  if (files.length > BATCH_MAX_FILES) {
    result.warnings.push(`已选 ${files.length} 个文件，仅处理前 ${BATCH_MAX_FILES} 个`);
    files = files.slice(0, BATCH_MAX_FILES);
  }

  const entryDate = getEntryDate();

  for (const file of files) {
    try {
      const out = await parseSingleBatchFile(file, entryDate);
      if (out.ok) {
        result.parsed.push(...out.records);
        result.successFiles.push({ fileName: out.fileName, count: out.records.length });
      } else {
        result.failedFiles.push({ fileName: out.fileName, error: out.error });
      }
    } catch (err) {
      result.failedFiles.push({
        fileName: file.name,
        error: err.message || "未知错误",
      });
    }
  }

  return result;
}

function renderBatchProgress(container, fileResults) {
  if (!container) return;
  container.innerHTML = fileResults
    .map(
      (r) => `
    <div class="batch-file-item ${r.ok ? "success" : "error"}">
      <span class="batch-file-name">${escapeHtmlBatch(r.fileName)}</span>
      <span class="batch-file-status">${r.ok ? `✓ ${r.count} 条` : `✗ ${escapeHtmlBatch(r.error)}`}</span>
    </div>`
    )
    .join("");
}

function renderBatchWarnings(container, warnings) {
  if (!container || !warnings.length) return;
  const el = document.createElement("div");
  el.className = "batch-warnings";
  el.innerHTML = warnings.map((w) => `<p>⚠ ${escapeHtmlBatch(w)}</p>`).join("");
  container.appendChild(el);
}

async function runBatchImport(files) {
  const msgEl = document.getElementById("batch-message");
  const progressEl = document.getElementById("batch-progress");
  const pasteEl = document.getElementById("batch-paste");

  if (!canEntry()) {
    showMessage("batch-message", "无录入权限", "error");
    return;
  }

  if (!files || files.length === 0) {
    const pasted = pasteEl?.value?.trim();
    if (pasted) {
      return runBatchImportFromPaste(pasted);
    }
    showMessage("batch-message", "请选择文件或粘贴内容", "error");
    return;
  }

  showMessage("batch-message", `正在解析 ${files.length} 个文件…`, "");
  if (progressEl) {
    progressEl.innerHTML = `<div class="batch-file-item pending">处理中，请稍候…</div>`;
  }

  let result;
  try {
    result = await parseBatchFiles(files);
  } catch (err) {
    console.error("批量导入失败:", err);
    showMessage("batch-message", `批量导入异常：${err.message || "请稍后重试"}`, "error");
    if (progressEl) progressEl.innerHTML = "";
    return;
  }

  const fileResults = [
    ...result.successFiles.map((s) => ({ ok: true, fileName: s.fileName, count: s.count })),
    ...result.failedFiles.map((f) => ({ ok: false, fileName: f.fileName, error: f.error })),
  ];
  renderBatchProgress(progressEl, fileResults);
  renderBatchWarnings(progressEl, result.warnings);

  if (result.parsed.length === 0) {
    showMessage(
      "batch-message",
      result.failedFiles.length
        ? `全部失败（${result.failedFiles.length} 个文件）`
        : "未解析到有效记录",
      "error"
    );
    return;
  }

  try {
    renderPreview(result.parsed);
  } catch (err) {
    showMessage("batch-message", "预览渲染失败：" + (err.message || ""), "error");
    return;
  }

  let msg = `已解析 ${result.parsed.length} 条记录`;
  if (result.successFiles.length) msg += `（${result.successFiles.length} 个文件成功）`;
  if (result.failedFiles.length) msg += `，${result.failedFiles.length} 个文件失败`;
  showMessage("batch-message", msg, result.failedFiles.length && result.successFiles.length === 0 ? "error" : "success");
}

async function runBatchImportFromPaste(text) {
  const progressEl = document.getElementById("batch-progress");
  const entryDate = getEntryDate();

  showMessage("batch-message", "正在解析粘贴内容…", "");

  try {
    const { records, hint } = parseTextFileContent(text, "粘贴内容", entryDate);
    if (!records.length) {
      showMessage("batch-message", hint || "未识别到有效记录", "error");
      if (progressEl) progressEl.innerHTML = "";
      return;
    }
    records.forEach((r) => {
      r.source = "batch-import";
    });
    renderBatchProgress(progressEl, [{ ok: true, fileName: "粘贴内容", count: records.length }]);
    renderPreview(records);
    showMessage("batch-message", `已解析 ${records.length} 条，请确认预览`, "success");
  } catch (err) {
    showMessage("batch-message", "解析失败：" + (err.message || ""), "error");
  }
}

function initBatchImportUI() {
  const input = document.getElementById("batch-files");
  const dropzone = document.getElementById("batch-dropzone");
  const pasteBtn = document.getElementById("batch-paste-parse");

  input?.addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    runBatchImport(files).finally(() => {
      e.target.value = "";
    });
  });

  pasteBtn?.addEventListener("click", () => {
    const text = document.getElementById("batch-paste")?.value?.trim();
    if (!text) {
      showMessage("batch-message", "请先粘贴内容", "error");
      return;
    }
    runBatchImportFromPaste(text);
  });

  if (!dropzone) return;

  ["dragenter", "dragover"].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.add("drag-over");
    });
  });

  ["dragleave", "drop"].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove("drag-over");
    });
  });

  dropzone.addEventListener("drop", (e) => {
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) runBatchImport(files);
  });

  dropzone.addEventListener("click", (e) => {
    if (e.target.closest("label") || e.target === input) return;
    input?.click();
  });
}
