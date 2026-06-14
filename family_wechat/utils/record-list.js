/**
 * 大数据量记录列表：过滤、窗口渲染、批量操作（百万级友好）
 */
const BATCH_CHUNK = 50000;
const DEFAULT_WINDOW = 60;
const ROW_HEIGHT_PX = 44;

function debounce(fn, ms) {
  let t = null;
  return function (...args) {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), ms);
  };
}

function truncateText(text, max) {
  const s = String(text || '');
  if (s.length <= max) return s || '未命名';
  return s.slice(0, max) + '…';
}

function filterIncomes(all, search) {
  const q = (search || '').toLowerCase();
  const out = [];
  for (let i = 0; i < all.length; i++) {
    const r = all[i];
    if (q) {
      const blob = [r.description, r.incomeCategory, r.receiveMethod, r.note, r.createdByName]
        .join(' ')
        .toLowerCase();
      if (!blob.includes(q)) continue;
    }
    out.push(r);
  }
  out.sort((a, b) => (a.date < b.date ? 1 : -1));
  return out;
}

function filterRecords(all, search, options = {}) {
  const q = (search || '').toLowerCase();
  const parentSet = options.parentFilters?.length ? new Set(options.parentFilters) : null;
  const categorySet = options.categoryFilters?.length ? new Set(options.categoryFilters) : null;
  const { filterStart, filterEnd } = options;
  const out = [];

  for (let i = 0; i < all.length; i++) {
    const r = all[i];
    if (filterStart && r.date < filterStart) continue;
    if (filterEnd && r.date > filterEnd) continue;
    if (parentSet && !parentSet.has(r.parentCategory)) continue;
    if (categorySet && !categorySet.has(r.category)) continue;
    if (q) {
      const blob = [r.item, r.merchant, r.category, r.parentCategory, r.note, r.paymentMethod, r.createdByName]
        .join(' ')
        .toLowerCase();
      if (!blob.includes(q)) continue;
    }
    out.push(r);
  }
  out.sort((a, b) => (a.date < b.date ? 1 : -1));
  return out;
}

function computeWindow(filtered, scrollTop, windowSize = DEFAULT_WINDOW, rowHeight = ROW_HEIGHT_PX) {
  const total = filtered.length;
  if (total === 0) {
    return { start: 0, end: 0, topSpacer: 0, bottomSpacer: 0, totalHeight: 0 };
  }
  const buffer = Math.floor(windowSize / 2);
  let start = Math.floor(scrollTop / rowHeight) - buffer;
  if (start < 0) start = 0;
  let end = start + windowSize + buffer;
  if (end > total) end = total;
  if (end - start < windowSize && total > windowSize) {
    start = Math.max(0, end - windowSize);
  }
  const topSpacer = start * rowHeight;
  const bottomSpacer = Math.max(0, (total - end) * rowHeight);
  return {
    start,
    end,
    topSpacer,
    bottomSpacer,
    totalHeight: total * rowHeight
  };
}

function filterByIds(all, idsToRemove) {
  const idSet = idsToRemove instanceof Set ? idsToRemove : new Set(idsToRemove);
  const out = [];
  for (let i = 0; i < all.length; i++) {
    if (!idSet.has(all[i].id)) out.push(all[i]);
  }
  return out;
}

function batchUpdateByIds(all, ids, updater) {
  const idSet = ids instanceof Set ? ids : new Set(ids);
  for (let i = 0; i < all.length; i++) {
    if (idSet.has(all[i].id)) {
      all[i] = updater({ ...all[i] });
    }
  }
  return all;
}

function runChunked(total, chunkSize, processRange, onDone) {
  let i = 0;
  function step() {
    const end = Math.min(i + chunkSize, total);
    processRange(i, end);
    i = end;
    if (i < total) setTimeout(step, 0);
    else if (onDone) onDone();
  }
  step();
}

function batchFilterDeleteAsync(all, ids, onProgress) {
  return new Promise((resolve) => {
    const idSet = new Set(ids);
    const removed = [];
    let write = 0;
    runChunked(all.length, 500, (from, to) => {
      for (let i = from; i < to; i++) {
        if (idSet.has(all[i].id)) removed.push(all[i]);
        else all[write++] = all[i];
      }
      if (onProgress) onProgress(to / all.length);
    }, () => {
      all.length = write;
      resolve({ kept: all, removed });
    });
  });
}

module.exports = {
  BATCH_CHUNK,
  DEFAULT_WINDOW,
  ROW_HEIGHT_PX,
  debounce,
  truncateText,
  filterRecords,
  filterIncomes,
  computeWindow,
  filterByIds,
  batchUpdateByIds,
  batchFilterDeleteAsync
};
