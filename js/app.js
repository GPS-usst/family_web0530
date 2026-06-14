function recordsStorageKey() {
  const fid = getSession()?.familyId;
  return fid ? `hf-records-${fid}-v3` : null;
}

/**
 * Record: id, amount, item, date, paymentMethod, category, parentCategory,
 * note, source, images[], createdBy, createdByName, createdAt (录入时间, 不可改)
 */
let records = [];
let recordsRenderLimit = 200;
let editingRecordId = null;
let mainAppInited = false;
/** 分析筛选：空数组表示未筛选（全部） */
let committedParentFilters = [];
let committedCategoryFilters = [];
let categoryChart = null;
let parentChart = null;
let timeChart = null;
let pendingRecords = [];
let recognition = null;
let analysisApplyToken = 0;
let recycleBatchMode = false;
let recycleSelected = new Set();

function loadRecords() {
  const key = recordsStorageKey();
  if (!key) {
    records = [];
    return;
  }
  try {
    const raw = localStorage.getItem(key);
    records = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(records)) records = [];
  } catch {
    records = [];
  }
}

function saveRecords() {
  const key = recordsStorageKey();
  if (!key) return;
  localStorage.setItem(key, JSON.stringify(records));
}

function generateId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function formatCurrency(v) {
  return (v || 0).toFixed(2);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getEntryDate() {
  return new Date().toISOString().slice(0, 10);
}

function buildRecord(parsed, source, extras = {}) {
  const session = getSession();
  const entryDate = getEntryDate();
  const now = new Date().toISOString();
  const money = normalizeCurrencyFields(parsed);

  return {
    id: generateId(),
    amount: money.amount,
    amountOriginal: money.amountOriginal,
    currency: money.currency,
    exchangeRate: money.exchangeRate,
    item: parsed.item || "",
    merchant: parsed.merchant || "",
    date: parsed.date || entryDate,
    paymentMethod: parsed.paymentMethod || "未知",
    category: parsed.category || "购物",
    parentCategory: parsed.parentCategory || getParentCategory(parsed.category) || "日常消费",
    note: parsed.note || parsed.rawText || "",
    source,
    images: extras.images || parsed.images || [],
    rawText: parsed.rawText || "",
    ocrText: parsed.ocrText || "",
    voiceText: parsed.voiceText || "",
    createdBy: session?.userId || "",
    createdByName: session?.username || "未知",
    createdAt: now,
    updatedAt: now,
  };
}

/* ---------- Navigation ---------- */
function setupNav() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".section").forEach((s) => s.classList.add("hidden"));
      btn.classList.add("active");
      document.getElementById(`section-${btn.dataset.section}`).classList.remove("hidden");
      if (btn.dataset.section === "analysis") {
        renderAnalysisCategoryFilters();
        applyAnalysis();
        requestAnimationFrame(() => {
          categoryChart?.resize();
          parentChart?.resize();
          timeChart?.resize();
        });
      }
      if (btn.dataset.section === "records") renderRecordsTable();
      if (btn.dataset.section === "recycle") renderRecycleTable();
      if (btn.dataset.section === "settings") renderSettingsPage();
    });
  });
}

function setupEntryTabs() {
  document.querySelectorAll(".entry-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".entry-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".entry-panel").forEach((p) => p.classList.add("hidden"));
      btn.classList.add("active");
      document.getElementById(`entry-${btn.dataset.entry}`).classList.remove("hidden");
    });
  });
}

/* ---------- Preview & Save ---------- */
function bindPreviewTableEvents() {
  const tbody = document.getElementById("preview-tbody");
  if (!tbody || tbody.dataset.bound) return;
  tbody.dataset.bound = "1";
  tbody.addEventListener("change", (e) => {
    const el = e.target;
    if (!el.dataset.idx) return;
    const idx = +el.dataset.idx;
    const field = el.dataset.field;
    if (!pendingRecords[idx]) return;
    pendingRecords[idx][field] = field === "amount" ? parseFloat(el.value) : el.value;
    if (field === "category") {
      pendingRecords[idx].parentCategory =
        getParentCategory(el.value) || pendingRecords[idx].parentCategory;
      const row = el.closest("tr");
      const parentCell = row?.cells?.[5];
      if (parentCell) parentCell.textContent = pendingRecords[idx].parentCategory || "-";
    }
  });
}

function renderPreview(items) {
  pendingRecords = items;
  const panel = document.getElementById("preview-panel");
  const tbody = document.getElementById("preview-tbody");
  const countEl = document.getElementById("preview-count");
  panel.classList.remove("hidden");
  if (countEl) countEl.textContent = String(items.length);

  const cats = getAllSubCategories();
  tbody.innerHTML = items
    .map(
      (r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><input type="date" value="${r.date}" data-field="date" data-idx="${i}" /></td>
      <td class="item-cell" title="${escapeHtml(r.merchant || "")}"><input type="text" value="${escapeHtml(r.merchant || "")}" data-field="merchant" data-idx="${i}" /></td>
      <td><input type="number" step="0.01" value="${r.amount}" data-field="amount" data-idx="${i}" /></td>
      <td class="item-cell" title="${escapeHtml(r.item)}"><input type="text" value="${escapeHtml(r.item)}" data-field="item" data-idx="${i}" /></td>
      <td>
        <select data-field="paymentMethod" data-idx="${i}">
          ${PAYMENT_METHODS.map(
            (p) => `<option value="${p}" ${r.paymentMethod === p ? "selected" : ""}>${p}</option>`
          ).join("")}
          <option value="未知" ${r.paymentMethod === "未知" ? "selected" : ""}>未知</option>
        </select>
      </td>
      <td>
        <select data-field="category" data-idx="${i}">
          ${cats.map((c) => `<option value="${c}" ${r.category === c ? "selected" : ""}>${c}</option>`).join("")}
        </select>
      </td>
      <td>${escapeHtml(r.parentCategory || getParentCategory(r.category) || "-")}</td>
    </tr>`
    )
    .join("");

  bindPreviewTableEvents();
}

function confirmSavePending(source, extras = {}) {
  if (!canEntry()) {
    showMessage("save-message", "无录入权限", "error");
    return;
  }
  if (pendingRecords.length === 0) return;
  const newRecords = pendingRecords.map((p) =>
    buildRecord(p, source, { images: p.images || extras.images || [] })
  );
  records.push(...newRecords);
  saveRecords();
  pendingRecords = [];
  document.getElementById("preview-panel").classList.add("hidden");
  renderSummary();
  showMessage("save-message", `已保存 ${newRecords.length} 条记录`, "success");
}

/* ---------- Entry handlers ---------- */
function handleTextParse() {
  const text = document.getElementById("text-input").value.trim();
  if (!text) return showMessage("text-message", "请输入消费描述", "error");
  const parsed = parseMultiExpenseText(text, getEntryDate());
  if (parsed.length === 0) return showMessage("text-message", "未识别到有效记录", "error");
  renderPreview(parsed);
  showMessage(
    "text-message",
    parsed.length > 1 ? `已解析 ${parsed.length} 条记录，请确认预览` : "解析完成，请确认预览",
    "success"
  );
}

function handleVoiceParse() {
  const text = document.getElementById("voice-input").value.trim();
  if (!text) return showMessage("voice-message", "请先录入或输入语音内容", "error");
  const parsed = parseMultiExpenseText(text, getEntryDate());
  if (parsed.length === 0) return showMessage("voice-message", "未识别到有效记录", "error");
  parsed.forEach((p) => {
    p.voiceText = text;
  });
  renderPreview(parsed);
  showMessage(
    "voice-message",
    parsed.length > 1 ? `已解析 ${parsed.length} 条记录，请确认预览` : "解析完成，请确认预览",
    "success"
  );
}

function initVoiceRecognition() {
  const startBtn = document.getElementById("voice-start");
  const stopBtn = document.getElementById("voice-stop");
  const mediaBtn = document.getElementById("voice-media-record");
  const statusEl = document.getElementById("voice-status");
  const voiceInput = document.getElementById("voice-input");

  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    statusEl.textContent = "浏览器不支持实时语音识别，请上传音频文件或使用浏览器录音";
    startBtn.disabled = true;
    initVoiceMediaRecorder(mediaBtn, statusEl, voiceInput);
    initVoiceFileUpload(voiceInput);
    return;
  }

  recognition = new SpeechRecognition();
  recognition.lang = "zh-CN";
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onstart = () => {
    statusEl.textContent = "录音中…";
    startBtn.disabled = true;
    stopBtn.disabled = false;
  };
  recognition.onend = () => {
    statusEl.textContent = "已停止";
    startBtn.disabled = false;
    stopBtn.disabled = true;
  };
  recognition.onerror = () => {
    statusEl.textContent = "识别出错";
    startBtn.disabled = false;
    stopBtn.disabled = true;
  };
  recognition.onresult = (e) => {
    let text = "";
    for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
    voiceInput.value = text;
  };

  startBtn.addEventListener("click", () => {
    try {
      recognition.start();
    } catch {
      /* ignore */
    }
  });
  stopBtn.addEventListener("click", () => recognition.stop());
  initVoiceFileUpload(voiceInput);
}

function initVoiceMediaRecorder(mediaBtn, statusEl, voiceInput) {
  if (!mediaBtn || typeof MediaRecorder === "undefined") return;

  const run = () => {
    const VA = window.VoiceAudio;
    const mime = VA?.getBestRecordMimeType?.() || "";
    if (!mime) {
      mediaBtn.classList.add("hidden");
      return;
    }
    mediaBtn.classList.remove("hidden");

    let recorder = null;
    let chunks = [];
    let stream = null;

    mediaBtn.addEventListener("click", async () => {
      if (recorder?.state === "recording") {
        recorder.stop();
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        chunks = [];
        recorder = new MediaRecorder(stream, { mimeType: mime });
        recorder.ondataavailable = (e) => {
          if (e.data?.size) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          stream?.getTracks().forEach((t) => t.stop());
          stream = null;
          mediaBtn.textContent = "浏览器录音";
          statusEl.textContent = "正在识别录音…";
          const blob = new Blob(chunks, { type: mime });
          const ext = mime.includes("webm") ? "webm" : mime.includes("mp4") ? "m4a" : "wav";
          try {
            await ensureVoiceAudioReady();
            const text = await window.VoiceAudio.transcribeBlob(blob, `record.${ext}`, (msg) => {
              statusEl.textContent = msg;
            });
            if (text) {
              voiceInput.value = voiceInput.value ? `${voiceInput.value.trim()} ${text}` : text;
              statusEl.textContent = "录音识别完成";
            } else {
              statusEl.textContent = "未识别到内容";
            }
          } catch (err) {
            statusEl.textContent = err.message || "录音识别失败";
          }
        };
        recorder.start();
        mediaBtn.textContent = "停止录音";
        statusEl.textContent = "浏览器录音中…";
      } catch {
        statusEl.textContent = "无法访问麦克风";
      }
    });
  };

  if (window.VoiceAudio) run();
  else window.addEventListener("voice-audio-ready", run, { once: true });
}

function ensureVoiceAudioReady() {
  if (window.VoiceAudio) return Promise.resolve();
  return new Promise((resolve) => {
    window.addEventListener("voice-audio-ready", () => resolve(), { once: true });
  });
}

async function transcribeVoiceFiles(files, voiceInput, progressEl) {
  await ensureVoiceAudioReady();
  const VA = window.VoiceAudio;
  if (!VA) throw new Error("语音模块未加载");

  const list = Array.from(files || []);
  if (list.length === 0) return;

  let merged = voiceInput.value.trim();
  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    const check = VA.validateAudioFile(file);
    if (!check.ok) {
      if (progressEl) progressEl.textContent = check.message;
      continue;
    }
    if (progressEl) {
      progressEl.textContent = list.length > 1
        ? `正在识别 ${i + 1}/${list.length}：${file.name}`
        : `正在识别：${file.name}`;
    }
    try {
      const text = await VA.transcribeAudioFile(file, (msg) => {
        if (progressEl) progressEl.textContent = `${file.name}：${msg}`;
      });
      if (text) merged = merged ? `${merged} ${text}` : text;
    } catch (err) {
      if (progressEl) progressEl.textContent = `${file.name} 识别失败：${err.message || "未知错误"}`;
      return;
    }
  }
  voiceInput.value = merged;
  if (progressEl) {
    progressEl.textContent = merged ? "音频识别完成，可继续编辑或智能解析" : "未识别到有效内容";
  }
}

function initVoiceFileUpload(voiceInput) {
  const input = document.getElementById("voice-audio-files");
  const zone = document.getElementById("voice-file-zone");
  const progressEl = document.getElementById("voice-file-progress");
  if (!input || !zone) return;

  input.addEventListener("change", async () => {
    if (!input.files?.length) return;
    try {
      await transcribeVoiceFiles(input.files, voiceInput, progressEl);
    } catch (err) {
      if (progressEl) progressEl.textContent = err.message || "识别失败";
    }
    input.value = "";
  });

  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("drag-over");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("drag-over"));
  zone.addEventListener("drop", async (e) => {
    e.preventDefault();
    zone.classList.remove("drag-over");
    const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
      window.VoiceAudio ? window.VoiceAudio.isAudioFile(f) : /\.(mp3|wav|m4a|aac|ogg|webm|flac|amr|3gp|caf)/i.test(f.name)
    );
    if (files.length === 0) {
      if (progressEl) progressEl.textContent = "请拖入支持的音频文件";
      return;
    }
    try {
      await transcribeVoiceFiles(files, voiceInput, progressEl);
    } catch (err) {
      if (progressEl) progressEl.textContent = err.message || "识别失败";
    }
  });
}

/* ---------- Records table ---------- */
function deleteRecordToRecycle(recordId) {
  const session = getSession();
  const record = records.find((r) => r.id === recordId);
  if (!record || !canDeleteRecord(record)) return;
  if (!confirm("确定删除该记录？删除后将进入回收站。")) return;
  moveToRecycle(session.familyId, record, session.userId, session.username);
  records = records.filter((r) => r.id !== recordId);
  saveRecords();
  renderRecordsTable();
  renderSummary();
}

function openEditModal(recordId) {
  const record = records.find((r) => r.id === recordId);
  if (!record || !canEditRecord(record)) return;
  editingRecordId = recordId;
  document.getElementById("edit-created-by").textContent = record.createdByName || "-";
  document.getElementById("edit-created-at").textContent = formatDateTime(record.createdAt);
  document.getElementById("edit-date").value = record.date;
  document.getElementById("edit-amount").value = record.amount;
  document.getElementById("edit-item").value = record.item || "";
  document.getElementById("edit-merchant").value = record.merchant || "";
  document.getElementById("edit-note").value = record.note || "";
  const paySel = document.getElementById("edit-payment");
  paySel.innerHTML = [...PAYMENT_METHODS, "未知"]
    .map((p) => `<option value="${p}" ${record.paymentMethod === p ? "selected" : ""}>${p}</option>`)
    .join("");
  const catSel = document.getElementById("edit-category");
  catSel.innerHTML = getAllSubCategories()
    .map((c) => `<option value="${c}" ${record.category === c ? "selected" : ""}>${c}</option>`)
    .join("");
  document.getElementById("edit-modal").classList.remove("hidden");
}

function saveEditModal() {
  const record = records.find((r) => r.id === editingRecordId);
  if (!record || !canEditRecord(record)) return;
  record.date = document.getElementById("edit-date").value;
  record.amount = parseFloat(document.getElementById("edit-amount").value) || 0;
  record.item = document.getElementById("edit-item").value.trim();
  record.merchant = document.getElementById("edit-merchant").value.trim();
  record.paymentMethod = document.getElementById("edit-payment").value;
  record.category = document.getElementById("edit-category").value;
  record.parentCategory = getParentCategory(record.category) || record.parentCategory;
  record.note = document.getElementById("edit-note").value.trim();
  record.updatedAt = new Date().toISOString();
  saveRecords();
  document.getElementById("edit-modal").classList.add("hidden");
  editingRecordId = null;
  renderRecordsTable();
  renderSummary();
}

function renderRecordsTable() {
  const tbody = document.getElementById("records-tbody");
  const search = (document.getElementById("records-search")?.value || "").toLowerCase();
  const filtered = records
    .filter((r) => {
      if (!search) return true;
      return [r.item, r.merchant, r.category, r.parentCategory, r.note, r.paymentMethod, r.createdByName]
        .join(" ")
        .toLowerCase()
        .includes(search);
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty">暂无记录</td></tr>`;
    return;
  }

  const slice = filtered.slice(0, recordsRenderLimit);
  tbody.innerHTML = slice
    .map((r) => {
      const canEdit = canEditRecord(r);
      const canDel = canDeleteRecord(r);
      const ops = [`<button class="btn-secondary btn-sm" data-detail="${r.id}">详情</button>`];
      if (canEdit) ops.push(`<button class="btn-secondary btn-sm" data-edit="${r.id}">编辑</button>`);
      if (canDel) ops.push(`<button class="btn-danger btn-sm" data-delete="${r.id}">删除</button>`);
      return `
    <tr>
      <td>${r.date}</td>
      <td>${escapeHtml(r.merchant || "-")}</td>
      <td>${escapeHtml(r.item)}</td>
      <td>${formatRecordAmountDisplay(r)}</td>
      <td>${escapeHtml(r.paymentMethod)}</td>
      <td><span class="badge">${escapeHtml(r.parentCategory)}</span></td>
      <td>${escapeHtml(r.category)}</td>
      <td>${escapeHtml(r.createdByName || "-")}</td>
      <td class="note-cell">${formatDateTime(r.createdAt)}</td>
      <td>${ops.join(" ")}</td>
    </tr>`;
    })
    .join("");

  if (filtered.length > recordsRenderLimit) {
    tbody.innerHTML += `<tr><td colspan="10" class="empty"><button type="button" class="btn-secondary btn-sm" id="records-load-more">加载更多（已显示 ${recordsRenderLimit}/${filtered.length}）</button></td></tr>`;
    document.getElementById("records-load-more")?.addEventListener("click", () => {
      recordsRenderLimit += 200;
      renderRecordsTable();
    });
  }

  tbody.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", () => deleteRecordToRecycle(btn.dataset.delete));
  });
  tbody.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.addEventListener("click", () => openEditModal(btn.dataset.edit));
  });
  tbody.querySelectorAll("[data-detail]").forEach((btn) => {
    btn.addEventListener("click", () => showRecordDetail(btn.dataset.detail));
  });
}

function showRecordDetail(recordId) {
  const r = records.find((x) => x.id === recordId);
  if (!r) return;
  const lines = [
    `日期：${r.date}`,
    `商家：${r.merchant || "-"}`,
    `物品/服务：${r.item || "-"}`,
    `金额：${formatRecordAmountDisplay(r)}`,
    `付款：${r.paymentMethod}`,
    `分类：${r.parentCategory} / ${r.category}`,
    `备注：${r.note || "-"}`,
    `录入：${r.createdByName || "-"} · ${formatDateTime(r.createdAt)}`,
  ];
  if (r.rawText) lines.push(`原始：${r.rawText}`);
  alert(lines.join("\n"));
}

/* ---------- Recycle ---------- */
function updateRecycleSelectedCount() {
  const n = recycleSelected.size;
  const c1 = document.getElementById("recycle-selected-count");
  const c2 = document.getElementById("recycle-selected-count-2");
  if (c1) c1.textContent = n;
  if (c2) c2.textContent = n;
}

function initRecycleBatchEvents() {
  const toggle = document.getElementById("recycle-toggle-batch");
  if (!toggle || toggle.dataset.bound) return;
  toggle.dataset.bound = "1";

  toggle.addEventListener("click", () => {
    recycleBatchMode = !recycleBatchMode;
    recycleSelected.clear();
    toggle.textContent = recycleBatchMode ? "退出批量" : "批量操作";
    document.getElementById("recycle-batch-actions")?.classList.toggle("hidden", !recycleBatchMode);
    document.getElementById("recycle-check-col")?.classList.toggle("hidden", !recycleBatchMode);
    document.getElementById("recycle-ops-col")?.classList.toggle("hidden", recycleBatchMode);
    updateRecycleSelectedCount();
    renderRecycleTable();
  });

  document.getElementById("recycle-select-all")?.addEventListener("click", () => {
    const session = getSession();
    getVisibleRecycleItems(session.familyId).forEach((item) => {
      if (canManageRecycleItem(item)) recycleSelected.add(item.id);
    });
    updateRecycleSelectedCount();
    renderRecycleTable();
  });

  document.getElementById("recycle-clear-selection")?.addEventListener("click", () => {
    recycleSelected.clear();
    updateRecycleSelectedCount();
    renderRecycleTable();
  });

  document.getElementById("recycle-batch-restore")?.addEventListener("click", () => {
    if (recycleSelected.size === 0) {
      alert("请先选择记录");
      return;
    }
    if (!confirm(`确定恢复选中的 ${recycleSelected.size} 条记录？`)) return;
    const session = getSession();
    const ids = [...recycleSelected];
    const hint = document.getElementById("recycle-loading-hint");
    hint?.classList.remove("hidden");
    setTimeout(() => {
      const result = restoreManyFromRecycle(session.familyId, ids, canManageRecycleItem);
      if (result.count > 0) {
        records.push(...result.restored);
        saveRecords();
        renderSummary();
      }
      recycleSelected.clear();
      recycleBatchMode = false;
      toggle.textContent = "批量操作";
      document.getElementById("recycle-batch-actions")?.classList.add("hidden");
      document.getElementById("recycle-check-col")?.classList.add("hidden");
      document.getElementById("recycle-ops-col")?.classList.remove("hidden");
      hint?.classList.add("hidden");
      updateRecycleSelectedCount();
      renderRecycleTable();
    }, 0);
  });

  document.getElementById("recycle-batch-purge")?.addEventListener("click", () => {
    if (recycleSelected.size === 0) {
      alert("请先选择记录");
      return;
    }
    if (!confirm(`永久删除 ${recycleSelected.size} 条记录后无法恢复，确定？`)) return;
    const session = getSession();
    const ids = [...recycleSelected];
    const hint = document.getElementById("recycle-loading-hint");
    hint?.classList.remove("hidden");
    setTimeout(() => {
      permanentDeleteMany(session.familyId, ids, canManageRecycleItem);
      recycleSelected.clear();
      recycleBatchMode = false;
      toggle.textContent = "批量操作";
      document.getElementById("recycle-batch-actions")?.classList.add("hidden");
      document.getElementById("recycle-check-col")?.classList.add("hidden");
      document.getElementById("recycle-ops-col")?.classList.remove("hidden");
      hint?.classList.add("hidden");
      updateRecycleSelectedCount();
      renderRecycleTable();
    }, 0);
  });
}

function renderRecycleTable() {
  const session = getSession();
  const tbody = document.getElementById("recycle-tbody");
  const items = getVisibleRecycleItems(session.familyId).sort(
    (a, b) => new Date(b.deletedAt) - new Date(a.deletedAt)
  );
  const colSpan = recycleBatchMode ? 7 : 6;

  if (items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${colSpan}" class="empty">回收站为空</td></tr>`;
    return;
  }

  tbody.innerHTML = items
    .map((item) => {
      if (!canViewRecycleItem(item)) return "";
      const canManage = canManageRecycleItem(item);
      const checkCol = recycleBatchMode
        ? `<td class="recycle-check-col">${canManage ? `<input type="checkbox" data-recycle-check="${item.id}" ${recycleSelected.has(item.id) ? "checked" : ""} />` : ""}</td>`
        : "";
      const opsCol = !recycleBatchMode
        ? `<td>
        ${canManage ? `<button class="btn-secondary btn-sm" data-restore="${item.id}">恢复</button>` : ""}
        ${canManage ? `<button class="btn-danger btn-sm" data-purge="${item.id}">永久删除</button>` : ""}
      </td>`
        : "";
      return `
    <tr class="${recycleSelected.has(item.id) ? "selected" : ""}">
      ${checkCol}
      <td>${formatDateTime(item.deletedAt)}</td>
      <td>${item.date}</td>
      <td>${escapeHtml(item.item)}</td>
      <td>${formatRecordAmountDisplay(item)}</td>
      <td>${escapeHtml(item.createdByName || item.deletedByName)}</td>
      ${opsCol}
    </tr>`;
    })
    .join("");

  if (recycleBatchMode) {
    tbody.querySelectorAll("[data-recycle-check]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) recycleSelected.add(cb.dataset.recycleCheck);
        else recycleSelected.delete(cb.dataset.recycleCheck);
        updateRecycleSelectedCount();
        cb.closest("tr")?.classList.toggle("selected", cb.checked);
      });
    });
    return;
  }

  tbody.querySelectorAll("[data-restore]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const restored = restoreFromRecycle(session.familyId, btn.dataset.restore);
      if (restored) {
        records.push(restored);
        saveRecords();
        renderRecycleTable();
        renderSummary();
      }
    });
  });
  tbody.querySelectorAll("[data-purge]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!confirm("永久删除后无法恢复，确定？")) return;
      permanentDeleteRecycle(session.familyId, btn.dataset.purge);
      renderRecycleTable();
    });
  });
}

/* ---------- Settings ---------- */
function renderSettingsPage() {
  const session = getSession();
  const family = getFamilyById(session.familyId);
  if (!family) return;

  document.getElementById("family-info").innerHTML = `
    <div class="family-code-box">
      <span class="label">家庭名称</span><strong>${escapeHtml(family.name)}</strong>
    </div>
    <div class="family-code-box highlight">
      <span class="label">家庭编号（唯一）</span>
      <code class="family-code">${family.code}</code>
      <button type="button" class="btn-secondary btn-sm" id="copy-family-code">复制</button>
    </div>
    <p class="help-text">家人可通过此编号申请加入，由户主审核。</p>`;

  document.getElementById("copy-family-code")?.addEventListener("click", () => {
    navigator.clipboard?.writeText(family.code);
    alert("已复制家庭编号");
  });

  renderJoinRequestsList(family);
  renderMembersTable(family);
  renderCategoryManager();

  const canCat = canManageCategories();
  document.getElementById("category-perm-hint").textContent = canCat
    ? "户主与管理员可编辑分类。"
    : "您当前为家庭成员，仅可查看分类（不可编辑）。";
  document.getElementById("category-add-form").classList.toggle("hidden", !canCat);
}

function renderJoinRequestsList(family) {
  const block = document.getElementById("join-requests-block");
  const list = document.getElementById("join-requests-list");
  const pending = getPendingRequestsForFamily(family.id);
  if (!canApproveJoin() || pending.length === 0) {
    block.classList.toggle("hidden", !canApproveJoin() || pending.length === 0);
    if (!canApproveJoin()) block.classList.add("hidden");
    return;
  }
  block.classList.remove("hidden");
  list.innerHTML = pending
    .map(
      (req) => `
    <div class="join-req-row">
      <span>${escapeHtml(req.username)} 申请加入</span>
      <button class="btn-primary btn-sm" data-approve="${req.id}">同意</button>
      <button class="btn-danger btn-sm" data-reject="${req.id}">拒绝</button>
    </div>`
    )
    .join("");

  list.querySelectorAll("[data-approve]").forEach((btn) => {
    btn.addEventListener("click", () => {
      approveJoinRequest(btn.dataset.approve, getSession().userId);
      renderSettingsPage();
    });
  });
  list.querySelectorAll("[data-reject]").forEach((btn) => {
    btn.addEventListener("click", () => {
      rejectJoinRequest(btn.dataset.reject, getSession().userId);
      renderSettingsPage();
    });
  });
}

function renderMembersTable(family) {
  const session = getSession();
  const tbody = document.getElementById("members-tbody");
  const isOwner = canManageFamily();

  tbody.innerHTML = family.members
    .map((m) => {
      let roleCell = ROLE_LABELS[m.role];
      if (isOwner && m.role !== ROLE_OWNER) {
        roleCell = `<select data-user-id="${m.userId}" class="role-select">
            <option value="admin" ${m.role === "admin" ? "selected" : ""}>管理员</option>
            <option value="member" ${m.role === "member" ? "selected" : ""}>家庭成员</option>
          </select>`;
      } else if (isOwner && m.role === ROLE_OWNER) {
        roleCell = `<span class="badge">${ROLE_LABELS.owner}</span>`;
      }
      const removeBtn =
        isOwner && m.role !== "owner" && m.userId !== session.userId
          ? `<button class="btn-danger btn-sm" data-remove="${m.userId}">移除</button>`
          : "";
      return `
    <tr>
      <td>${escapeHtml(m.username)}</td>
      <td>${roleCell}</td>
      <td>${formatDateTime(m.joinedAt)}</td>
      <td>${removeBtn}</td>
    </tr>`;
    })
    .join("");

  tbody.querySelectorAll(".role-select").forEach((sel) => {
    sel.addEventListener("change", () => {
      const res = setMemberRole(family.id, session.userId, sel.dataset.userId, sel.value);
      if (!res.ok) {
        alert(res.error);
        renderMembersTable(family);
      } else {
        syncSessionRole();
      }
    });
  });

  tbody.querySelectorAll("[data-remove]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!confirm("确定移除该成员？")) return;
      removeMember(family.id, session.userId, btn.dataset.remove);
      renderMembersTable(getFamilyById(family.id));
    });
  });
}

/* ---------- Category manager ---------- */
function renderCategoryManager() {
  const container = document.getElementById("category-tree");
  const canEdit = canManageCategories();
  container.innerHTML = Object.entries(categoryTree)
    .map(
      ([parent, children]) => `
    <div class="cat-group">
      <div class="cat-parent">
        <strong>${escapeHtml(parent)}</strong>
        ${canEdit ? `<button class="btn-danger btn-sm" data-del-parent="${escapeHtml(parent)}">删除大类</button>` : ""}
      </div>
      <ul class="cat-children">
        ${children
          .map(
            (c) => `
          <li>
            ${escapeHtml(c)}
            ${canEdit ? `<button class="btn-danger btn-sm" data-del-child="${escapeHtml(parent)}" data-child="${escapeHtml(c)}">×</button>` : ""}
          </li>`
          )
          .join("")}
      </ul>
    </div>`
    )
    .join("");

  if (!canEdit) return;

  container.querySelectorAll("[data-del-parent]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (confirm(`确定删除大类「${btn.dataset.delParent}」及其子分类？`)) {
        delete categoryTree[btn.dataset.delParent];
        saveCategories();
        renderCategoryManager();
        refreshCategorySelects();
      }
    });
  });

  container.querySelectorAll("[data-del-child]").forEach((btn) => {
    btn.addEventListener("click", () => {
      removeCategory(btn.dataset.delChild, btn.dataset.child);
      renderCategoryManager();
      refreshCategorySelects();
    });
  });
}

function refreshCategorySelects() {
  renderAnalysisCategoryFilters();
}

function getSelectedParents() {
  return [...committedParentFilters];
}

function getSelectedCategories() {
  return [...committedCategoryFilters];
}

function getSubCategoriesForParents(parents) {
  if (!parents.length) return getAllSubCategories();
  const subs = [];
  parents.forEach((p) => {
    if (categoryTree[p]) subs.push(...categoryTree[p]);
  });
  return [...new Set(subs)];
}

function formatFilterTriggerLabel(selected) {
  if (!selected.length) return "全部";
  if (selected.length === 1) return selected[0];
  if (selected.length === 2) return `${selected[0]}、${selected[1]}`;
  return `${selected[0]}、${selected[1]} 等 ${selected.length} 项`;
}

function updateFilterTriggerLabels() {
  const parentEl = document.getElementById("filter-parent-summary");
  const catEl = document.getElementById("filter-category-summary");
  if (parentEl) parentEl.textContent = formatFilterTriggerLabel(committedParentFilters);
  if (catEl) catEl.textContent = formatFilterTriggerLabel(committedCategoryFilters);

  document.getElementById("filter-parent-trigger")?.classList.toggle(
    "has-filter",
    committedParentFilters.length > 0
  );
  document.getElementById("filter-category-trigger")?.classList.toggle(
    "has-filter",
    committedCategoryFilters.length > 0
  );
}

function readCheckedFromList(listId) {
  const list = document.getElementById(listId);
  if (!list) return [];
  return [...list.querySelectorAll('input[type="checkbox"]:checked')].map((el) => el.value);
}

function renderParentFilterList(selectedSet) {
  const list = document.getElementById("filter-parent-list");
  if (!list) return;
  const selected = selectedSet || new Set(committedParentFilters);
  list.innerHTML = getAllParentCategories()
    .map(
      (p) => `
    <label class="excel-filter-item" data-label="${escapeHtml(p)}">
      <span class="excel-filter-item-text">${escapeHtml(p)}</span>
      <input type="checkbox" value="${escapeHtml(p)}" ${selected.has(p) ? "checked" : ""} />
    </label>`
    )
    .join("");
}

function renderCategoryFilterList(parentsForScope, selectedSet) {
  const list = document.getElementById("filter-category-list");
  if (!list) return;
  const parents = parentsForScope ?? committedParentFilters;
  const available = getSubCategoriesForParents(parents);
  const selected = selectedSet || new Set(committedCategoryFilters.filter((c) => available.includes(c)));

  if (parents.length === 0) {
    list.innerHTML = `<div class="excel-filter-empty">请先在「大类」中选择至少一个大类</div>`;
    return;
  }

  list.innerHTML = parents
    .map((parent) => {
      const children = categoryTree[parent] || [];
      if (children.length === 0) return "";
      return `
        <div class="excel-filter-group" data-group="${escapeHtml(parent)}">
          <div class="excel-filter-group-title">${escapeHtml(parent)}</div>
          ${children
            .map(
              (c) => `
            <label class="excel-filter-item" data-label="${escapeHtml(c)}" data-parent="${escapeHtml(parent)}">
              <span class="excel-filter-item-text">${escapeHtml(c)}</span>
              <input type="checkbox" value="${escapeHtml(c)}" ${selected.has(c) ? "checked" : ""} />
            </label>`
            )
            .join("")}
        </div>`;
    })
    .join("");
}

function renderAnalysisCategoryFilters() {
  renderParentFilterList();
  renderCategoryFilterList();
  updateFilterTriggerLabels();
}

function closeExcelFilterPanels(exceptPanelId) {
  document.querySelectorAll(".excel-filter-panel").forEach((panel) => {
    if (exceptPanelId && panel.id === exceptPanelId) return;
    panel.classList.add("hidden");
  });
  document.querySelectorAll(".excel-filter-trigger").forEach((btn) => {
    btn.setAttribute("aria-expanded", "false");
  });
}

function openExcelFilterPanel(type) {
  const panelId = type === "parent" ? "filter-parent-panel" : "filter-category-panel";
  const triggerId = type === "parent" ? "filter-parent-trigger" : "filter-category-trigger";
  const panel = document.getElementById(panelId);
  const trigger = document.getElementById(triggerId);
  const isOpen = panel && !panel.classList.contains("hidden");

  closeExcelFilterPanels();
  if (isOpen) return;

  if (type === "parent") {
    renderParentFilterList(new Set(committedParentFilters));
    document.getElementById("filter-parent-search").value = "";
    filterExcelListSearch("filter-parent-list", "");
  } else {
    renderCategoryFilterList(committedParentFilters, new Set(committedCategoryFilters));
    document.getElementById("filter-category-search").value = "";
    filterExcelListSearch("filter-category-list", "");
  }

  panel?.classList.remove("hidden");
  trigger?.setAttribute("aria-expanded", "true");
}

function filterExcelListSearch(listId, keyword) {
  const list = document.getElementById(listId);
  if (!list) return;
  const q = keyword.trim().toLowerCase();
  list.querySelectorAll(".excel-filter-item").forEach((item) => {
    const label = (item.dataset.label || "").toLowerCase();
    item.classList.toggle("is-hidden", q.length > 0 && !label.includes(q));
  });
  list.querySelectorAll(".excel-filter-group").forEach((group) => {
    const visible = group.querySelectorAll(".excel-filter-item:not(.is-hidden)").length > 0;
    group.classList.toggle("is-hidden", !visible);
  });
}

function commitParentFilter() {
  committedParentFilters = readCheckedFromList("filter-parent-list");
  if (committedParentFilters.length === 0) {
    committedCategoryFilters = [];
  } else {
    const available = getSubCategoriesForParents(committedParentFilters);
    committedCategoryFilters = committedCategoryFilters.filter((c) => available.includes(c));
  }
  updateFilterTriggerLabels();
  closeExcelFilterPanels();
  applyAnalysis();
}

function commitCategoryFilter() {
  if (committedParentFilters.length === 0) {
    alert("请先在「大类」中选择至少一个大类");
    return;
  }
  committedCategoryFilters = readCheckedFromList("filter-category-list");
  updateFilterTriggerLabels();
  closeExcelFilterPanels();
  applyAnalysis();
}

function initAnalysisFilterEvents() {
  document.getElementById("filter-parent-trigger")?.addEventListener("click", (e) => {
    e.stopPropagation();
    openExcelFilterPanel("parent");
  });
  document.getElementById("filter-category-trigger")?.addEventListener("click", (e) => {
    e.stopPropagation();
    openExcelFilterPanel("category");
  });

  document.querySelectorAll(".excel-filter-panel").forEach((panel) => {
    panel.addEventListener("click", (e) => e.stopPropagation());
  });

  document.addEventListener("click", (e) => {
    if (e.target.closest(".excel-filter")) return;
    closeExcelFilterPanels();
  });

  document.getElementById("filter-parent-search")?.addEventListener("input", (e) => {
    filterExcelListSearch("filter-parent-list", e.target.value);
  });
  document.getElementById("filter-category-search")?.addEventListener("input", (e) => {
    filterExcelListSearch("filter-category-list", e.target.value);
  });

  document.querySelectorAll("[data-filter-all]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const type = btn.dataset.filterAll;
      const listId = type === "parent" ? "filter-parent-list" : "filter-category-list";
      document.getElementById(listId)?.querySelectorAll('.excel-filter-item:not(.is-hidden) input').forEach((el) => {
        el.checked = true;
      });
      if (type === "parent") {
        renderCategoryFilterList(readCheckedFromList("filter-parent-list"), new Set());
      }
    });
  });

  document.querySelectorAll("[data-filter-clear]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const type = btn.dataset.filterClear;
      const listId = type === "parent" ? "filter-parent-list" : "filter-category-list";
      document.getElementById(listId)?.querySelectorAll("input").forEach((el) => {
        el.checked = false;
      });
      if (type === "parent") {
        renderCategoryFilterList([], new Set());
      }
    });
  });

  document.querySelectorAll("[data-filter-ok]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.dataset.filterOk === "parent") commitParentFilter();
      else commitCategoryFilter();
    });
  });

  document.querySelectorAll("[data-filter-cancel]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeExcelFilterPanels();
    });
  });
}

/* ---------- Analysis ---------- */
const CHART_COLORS = [
  "#38bdf8", "#a855f7", "#f97316", "#22c55e", "#ec4899",
  "#eab308", "#0ea5e9", "#64748b", "#f43f5e", "#84cc16",
];

const CHART_FONT = { family: "system-ui, sans-serif", size: 12 };

function chartTooltipLabel(context) {
  const value = context.parsed || context.raw || 0;
  const dataset = context.dataset.data;
  const total = dataset.reduce((s, v) => s + v, 0);
  const pct = total > 0 ? ((value / total) * 100).toFixed(1) : 0;
  return ` ¥${formatCurrency(value)} (${pct}%)`;
}

function toggleChartEmpty(canvasId, show) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const wrap = canvas.closest(".chart-body");
  if (!wrap) return;
  let empty = wrap.querySelector(".chart-empty");
  if (!empty) {
    empty = document.createElement("div");
    empty.className = "chart-empty";
    empty.textContent = "暂无数据，请先录入或导入消费记录";
    wrap.appendChild(empty);
  }
  empty.style.display = show ? "flex" : "none";
  canvas.style.display = show ? "none" : "block";
}

function formatTimeLabel(key, dimension) {
  if (dimension === "month") {
    const [y, m] = key.split("-");
    return `${y}年${parseInt(m, 10)}月`;
  }
  if (dimension === "week") {
    const d = new Date(key + "T12:00:00");
    const end = new Date(d);
    end.setDate(d.getDate() + 6);
    return `${d.getMonth() + 1}/${d.getDate()}~${end.getMonth() + 1}/${end.getDate()}`;
  }
  const d = new Date(key + "T12:00:00");
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getFilterRange() {
  const start = document.getElementById("filter-start")?.value;
  const end = document.getElementById("filter-end")?.value;
  return { start, end };
}

function groupByTime(records, dimension) {
  const { start, end } = getFilterRange();
  const map = {};

  records.forEach((r) => {
    let key;
    if (dimension === "month") key = r.date.slice(0, 7);
    else if (dimension === "week") {
      const d = new Date(r.date + "T12:00:00");
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - d.getDay());
      key = toDateStr(weekStart);
    } else key = r.date;
    map[key] = (map[key] || 0) + getRecordAmountCny(r);
  });

  if (!start || !end) {
    return { map, labels: Object.keys(map).sort() };
  }

  const labels = [];
  const filled = {};

  if (dimension === "month") {
    let [y, m] = start.slice(0, 7).split("-").map(Number);
    const [ey, em] = end.slice(0, 7).split("-").map(Number);
    while (y < ey || (y === ey && m <= em)) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      labels.push(key);
      filled[key] = map[key] || 0;
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
  } else if (dimension === "week") {
    const cur = new Date(start + "T12:00:00");
    cur.setDate(cur.getDate() - cur.getDay());
    const endDate = new Date(end + "T12:00:00");
    while (cur <= endDate) {
      const key = toDateStr(cur);
      labels.push(key);
      filled[key] = map[key] || 0;
      cur.setDate(cur.getDate() + 7);
    }
  } else {
    const cur = new Date(start + "T12:00:00");
    const endDate = new Date(end + "T12:00:00");
    while (cur <= endDate) {
      const key = toDateStr(cur);
      labels.push(key);
      filled[key] = map[key] || 0;
      cur.setDate(cur.getDate() + 1);
    }
  }

  return { map: filled, labels };
}

function renderAnalysisStats(filtered) {
  const container = document.getElementById("analysis-stats");
  if (!container) return;

  const total = filtered.reduce((s, r) => s + getRecordAmountCny(r), 0);
  const count = filtered.length;
  const avg = count > 0 ? total / count : 0;
  const days = new Set(filtered.map((r) => r.date)).size;
  const dailyAvg = days > 0 ? total / days : 0;

  container.innerHTML = `
    <div class="stat-chip"><div class="label">筛选总支出</div><div class="value">¥ ${formatCurrency(total)}</div></div>
    <div class="stat-chip"><div class="label">消费笔数</div><div class="value">${count} 笔</div></div>
    <div class="stat-chip"><div class="label">单笔均值</div><div class="value">¥ ${formatCurrency(avg)}</div></div>
    <div class="stat-chip"><div class="label">日均支出</div><div class="value">¥ ${formatCurrency(dailyAvg)}</div></div>`;
}

function getFilteredRecords() {
  const start = document.getElementById("filter-start")?.value;
  const end = document.getElementById("filter-end")?.value;
  const parents = getSelectedParents();
  const categories = getSelectedCategories();

  return records.filter((r) => {
    if (start && r.date < start) return false;
    if (end && r.date > end) return false;
    if (parents.length > 0 && !parents.includes(r.parentCategory)) return false;
    if (categories.length > 0 && !categories.includes(r.category)) return false;
    return true;
  });
}

function setAnalysisLoading(show, text) {
  const el = document.getElementById("analysis-loading");
  const textEl = document.getElementById("analysis-loading-text");
  if (!el) return;
  el.classList.toggle("hidden", !show);
  if (textEl && text) textEl.textContent = text;
}

function applyAnalysis() {
  const token = ++analysisApplyToken;
  setAnalysisLoading(true, "正在分析消费数据…");

  const run = () => {
    if (token !== analysisApplyToken) return;

    const start = document.getElementById("filter-start")?.value;
    const end = document.getElementById("filter-end")?.value;
    const parents = getSelectedParents();
    const categories = getSelectedCategories();
    const dimension = document.getElementById("time-dimension")?.value || "month";
    const parentSet = parents.length > 0 ? new Set(parents) : null;
    const categorySet = categories.length > 0 ? new Set(categories) : null;

    const filtered = [];
    const bySub = {};
    const byParent = {};
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (start && r.date < start) continue;
      if (end && r.date > end) continue;
      if (parentSet && !parentSet.has(r.parentCategory)) continue;
      if (categorySet && !categorySet.has(r.category)) continue;
      filtered.push(r);
      const amt = getRecordAmountCny(r);
      bySub[r.category] = (bySub[r.category] || 0) + amt;
      byParent[r.parentCategory] = (byParent[r.parentCategory] || 0) + amt;
    }

    if (token !== analysisApplyToken) return;

    renderAnalysisStats(filtered);
    renderAnalysisTable(filtered);
    buildDoughnutChart("parent-chart", parentChart, (c) => { parentChart = c; }, byParent);
    buildDoughnutChart("category-chart", categoryChart, (c) => { categoryChart = c; }, bySub);

    const { map, labels } = groupByTime(filtered, dimension);
    buildTimeChart(map, labels, dimension);
    setAnalysisLoading(false);
  };

  if (records.length > 8000) {
    setTimeout(run, 0);
  } else {
    requestAnimationFrame(run);
  }
}

function buildDoughnutChart(canvasId, existing, setter, data) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  if (existing) existing.destroy();

  const labels = Object.keys(data);
  const values = Object.values(data);

  if (labels.length === 0) {
    setter(null);
    toggleChartEmpty(canvasId, true);
    return;
  }

  toggleChartEmpty(canvasId, false);

  setter(
    new Chart(canvas.getContext("2d"), {
      type: "doughnut",
      data: {
        labels,
        datasets: [{
          data: values,
          backgroundColor: CHART_COLORS.slice(0, labels.length),
          borderColor: "rgba(15, 23, 42, 0.9)",
          borderWidth: 2,
          hoverOffset: 8,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "62%",
        plugins: {
          legend: {
            position: "bottom",
            labels: {
              color: "#cbd5e1",
              boxWidth: 10,
              padding: 12,
              font: CHART_FONT,
            },
          },
          tooltip: {
            backgroundColor: "rgba(15, 23, 42, 0.95)",
            titleColor: "#e5e7eb",
            bodyColor: "#94a3b8",
            borderColor: "rgba(56, 189, 248, 0.3)",
            borderWidth: 1,
            padding: 10,
            callbacks: {
              label: chartTooltipLabel,
            },
          },
        },
      },
    })
  );
}

function buildTimeChart(timeMap, labels, dimension) {
  const canvas = document.getElementById("time-chart");
  if (!canvas) return;
  if (timeChart) timeChart.destroy();

  const hintEl = document.getElementById("time-chart-hint");
  const hintMap = { day: "按日支出走势", week: "按周支出走势", month: "按月支出走势" };
  const baseHint = hintMap[dimension] || "支出走势";

  const values = labels.map((k) => timeMap[k] || 0);
  const displayLabels = labels.map((k) => formatTimeLabel(k, dimension));
  const useLineChart = labels.length > 20;

  if (hintEl) {
    hintEl.textContent = labels.length
      ? `${baseHint} · ${useLineChart ? "折线图" : "柱形图"}（${labels.length} 个时间点）`
      : baseHint;
  }

  if (labels.length === 0 || values.every((v) => v === 0)) {
    toggleChartEmpty("time-chart", true);
    timeChart = null;
    return;
  }

  toggleChartEmpty("time-chart", false);

  const ctx = canvas.getContext("2d");
  const tooltipConfig = {
    backgroundColor: "rgba(15, 23, 42, 0.95)",
    titleColor: "#e5e7eb",
    bodyColor: "#94a3b8",
    borderColor: "rgba(56, 189, 248, 0.3)",
    borderWidth: 1,
    padding: 10,
    callbacks: {
      label: (ctx) => ` 支出 ¥${formatCurrency(ctx.parsed.y)}`,
    },
  };

  if (useLineChart) {
    const gradient = ctx.createLinearGradient(0, 0, 0, 280);
    gradient.addColorStop(0, "rgba(56, 189, 248, 0.35)");
    gradient.addColorStop(1, "rgba(56, 189, 248, 0.02)");

    timeChart = new Chart(ctx, {
      type: "line",
      data: {
        labels: displayLabels,
        datasets: [{
          label: "支出金额",
          data: values,
          borderColor: "#38bdf8",
          backgroundColor: gradient,
          borderWidth: 2.5,
          tension: 0.35,
          cubicInterpolationMode: "monotone",
          fill: true,
          pointRadius: values.length > 40 ? 0 : 2,
          pointHoverRadius: 6,
          pointBackgroundColor: "#38bdf8",
          pointBorderColor: "#0f172a",
          pointBorderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          x: {
            ticks: {
              color: "#94a3b8",
              font: CHART_FONT,
              maxRotation: 45,
              minRotation: 0,
              autoSkip: true,
              maxTicksLimit: dimension === "day" ? 12 : 10,
            },
            grid: { color: "rgba(51, 65, 85, 0.4)", drawBorder: false },
          },
          y: {
            beginAtZero: true,
            ticks: {
              color: "#94a3b8",
              font: CHART_FONT,
              callback: (v) => "¥" + v,
            },
            grid: { color: "rgba(51, 65, 85, 0.4)", drawBorder: false },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: tooltipConfig,
        },
      },
    });
    return;
  }

  timeChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: displayLabels,
      datasets: [{
        label: "支出金额",
        data: values,
        backgroundColor: "rgba(56, 189, 248, 0.72)",
        borderColor: "#38bdf8",
        borderWidth: 1,
        borderRadius: 6,
        maxBarThickness: 48,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      scales: {
        x: {
          ticks: {
            color: "#94a3b8",
            font: CHART_FONT,
            maxRotation: 45,
            minRotation: 0,
          },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          ticks: {
            color: "#94a3b8",
            font: CHART_FONT,
            callback: (v) => "¥" + v,
          },
          grid: { color: "rgba(51, 65, 85, 0.4)", drawBorder: false },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: tooltipConfig,
      },
    },
  });
}

function renderAnalysisTable(filtered) {
  const tbody = document.getElementById("analysis-tbody");
  const byCat = {};
  filtered.forEach((r) => {
    const key = `${r.parentCategory} / ${r.category}`;
    if (!byCat[key]) byCat[key] = { parent: r.parentCategory, category: r.category, total: 0, count: 0 };
    byCat[key].total += getRecordAmountCny(r);
    byCat[key].count += 1;
  });

  const rows = Object.values(byCat).sort((a, b) => b.total - a.total);
  const grandTotal = rows.reduce((s, r) => s + r.total, 0);

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty">暂无数据</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((r) => {
      const pct = grandTotal > 0 ? (r.total / grandTotal) * 100 : 0;
      return `
    <tr>
      <td>${escapeHtml(r.parent)}</td>
      <td>${escapeHtml(r.category)}</td>
      <td>${r.count}</td>
      <td>¥ ${formatCurrency(r.total)}</td>
      <td>
        <div class="pct-bar-cell">
          <div class="pct-bar"><div class="pct-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
          <span class="pct-text">${pct.toFixed(1)}%</span>
        </div>
      </td>
    </tr>`;
    })
    .join("");
}

function renderSummary() {
  const container = document.getElementById("summary-cards");
  const total = records.reduce((s, r) => s + getRecordAmountCny(r), 0);
  const today = todayStr();
  const monthStart = today.slice(0, 8) + "01";
  const monthTotal = records.filter((r) => r.date >= monthStart).reduce((s, r) => s + getRecordAmountCny(r), 0);

  const byParent = {};
  records.forEach((r) => {
    byParent[r.parentCategory] = (byParent[r.parentCategory] || 0) + getRecordAmountCny(r);
  });
  const topParent = Object.entries(byParent).sort((a, b) => b[1] - a[1])[0];

  container.innerHTML = `
    <div class="summary-card"><h3>累计支出</h3><div class="summary-value">¥ ${formatCurrency(total)}</div><div class="summary-sub"><span>${records.length} 笔</span></div></div>
    <div class="summary-card"><h3>本月支出</h3><div class="summary-value">¥ ${formatCurrency(monthTotal)}</div><div class="summary-sub"><span>${monthStart} 起</span></div></div>
    <div class="summary-card"><h3>最大支出大类</h3><div class="summary-value">${topParent ? topParent[0] : "暂无"}</div><div class="summary-sub"><span>${topParent ? "¥ " + formatCurrency(topParent[1]) : ""}</span></div></div>`;
}

function showMessage(id, text, type) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className = `form-message ${type || ""}`;
}

async function importSampleData() {
  try {
    const resp = await fetch("./sample-data.csv");
    const text = await resp.text();
    const parsed = parseTableText(text, getEntryDate());
    const newRecords = parsed.map((p) => buildRecord(p, "import"));
    records.push(...newRecords);
    saveRecords();
    renderSummary();
    showMessage("import-message", `已导入 ${newRecords.length} 条测试数据`, "success");
    applyAnalysis();
    renderRecordsTable();
  } catch (err) {
    showMessage("import-message", "导入失败：" + err.message, "error");
  }
}

function initMainApp() {
  const session = getSession();
  initCategories().then(() => {
    loadCategories(session.familyId);
    loadRecords();
    refreshCategorySelects();
    renderSummary();
    if (isPendingReclassify()) showReclassifyPrompt();

    if (mainAppInited) return;
    mainAppInited = true;
    bindMainAppEvents();
  });
}

function bindMainAppEvents() {
  setupNav();
  setupEntryTabs();
  initVoiceRecognition();
  initAnalysisFilterEvents();
  initRecycleBatchEvents();

  document.getElementById("text-parse").addEventListener("click", handleTextParse);
  initBatchImportUI();
  document.getElementById("voice-parse").addEventListener("click", handleVoiceParse);

  document.getElementById("preview-save").addEventListener("click", () => {
    const activeEntry = document.querySelector(".entry-tab.active")?.dataset.entry || "text";
    confirmSavePending(activeEntry);
  });
  document.getElementById("preview-cancel").addEventListener("click", () => {
    pendingRecords = [];
    document.getElementById("preview-panel").classList.add("hidden");
  });

  document.getElementById("filter-apply").addEventListener("click", applyAnalysis);
  document.getElementById("time-dimension").addEventListener("change", applyAnalysis);
  document.getElementById("records-search")?.addEventListener("input", () => {
    recordsRenderLimit = 200;
    renderRecordsTable();
  });
  document.getElementById("import-sample")?.addEventListener("click", importSampleData);

  document.getElementById("add-parent-btn")?.addEventListener("click", () => {
    if (!canManageCategories()) return;
    const v = document.getElementById("new-parent").value.trim();
    if (addParentCategory(v)) {
      document.getElementById("new-parent").value = "";
      renderCategoryManager();
      refreshCategorySelects();
      if (isPendingReclassify()) showReclassifyPrompt();
    }
  });

  document.getElementById("add-child-btn")?.addEventListener("click", () => {
    if (!canManageCategories()) return;
    const parent = document.getElementById("new-child-parent").value;
    const child = document.getElementById("new-child").value.trim();
    if (addCategory(parent, child)) {
      document.getElementById("new-child").value = "";
      renderCategoryManager();
      refreshCategorySelects();
      if (isPendingReclassify()) showReclassifyPrompt();
    }
  });

  document.getElementById("reset-categories")?.addEventListener("click", () => {
    if (!canManageCategories()) return;
    if (confirm("恢复默认分类体系？")) {
      resetCategories();
      renderCategoryManager();
      refreshCategorySelects();
      if (isPendingReclassify()) showReclassifyPrompt();
    }
  });

  document.getElementById("reclassify-records")?.addEventListener("click", () => {
    if (!canManageCategories()) return;
    showReclassifyPrompt();
  });

  document.getElementById("edit-save")?.addEventListener("click", saveEditModal);
  document.getElementById("edit-cancel")?.addEventListener("click", () => {
    document.getElementById("edit-modal").classList.add("hidden");
    editingRecordId = null;
  });

  const parentSelect = document.getElementById("new-child-parent");
  if (parentSelect) {
    parentSelect.innerHTML = getAllParentCategories().map((p) => `<option value="${p}">${p}</option>`).join("");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initAuthUI();
  bootstrapAuth();
});
