/**
 * 样条曲线（Catmull-Rom）折线图 — 小程序 canvas 2d
 */
const COLORS = {
  line: '#07c160',
  fill: 'rgba(7, 193, 96, 0.12)',
  grid: '#eeeeee',
  text: '#888888'
};

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function drawLineChart(ctx, width, height, labels, values, options = {}) {
  if (!ctx || !width || !height) return;
  const pad = { top: 24, right: 16, bottom: 36, left: 48 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  const maxV = Math.max(...values, 1);
  const n = values.length;

  ctx.clearRect(0, 0, width, height);

  if (n === 0) {
    ctx.fillStyle = COLORS.text;
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('暂无数据', width / 2, height / 2);
    return;
  }

  const points = values.map((v, i) => ({
    x: pad.left + (n <= 1 ? chartW / 2 : (i / (n - 1)) * chartW),
    y: pad.top + chartH - (v / maxV) * chartH
  }));

  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const y = pad.top + (g / 4) * chartH;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + chartW, y);
    ctx.stroke();
    const val = maxV * (1 - g / 4);
    ctx.fillStyle = COLORS.text;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(0), pad.left - 6, y + 3);
  }

  if (n >= 2) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, pad.top + chartH);
    points.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.lineTo(points[n - 1].x, pad.top + chartH);
    ctx.closePath();
    ctx.fillStyle = COLORS.fill;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < n; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 2;
    ctx.stroke();

    const step = n > 20 ? Math.ceil(n / 10) : 1;
    points.forEach((p, i) => {
      if (i % step !== 0 && i !== n - 1) return;
      ctx.beginPath();
      ctx.arc(p.x, p.y, n > 20 ? 2 : 3, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.line;
      ctx.fill();
    });
  } else {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, 4, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.line;
    ctx.fill();
  }

  const labelStep = n > 20 ? Math.ceil(n / 8) : (n > 12 ? Math.ceil(n / 8) : 1);
  points.forEach((p, i) => {
    if (i % labelStep !== 0 && i !== n - 1) return;
    ctx.fillStyle = COLORS.text;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(labels[i] || '', p.x, height - 8);
  });
}

function drawSplineChart(ctx, width, height, labels, values, options = {}) {
  if (!ctx || !width || !height) return;
  const pad = { top: 24, right: 16, bottom: 36, left: 48 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  const maxV = Math.max(...values, 1);
  const n = values.length;

  ctx.clearRect(0, 0, width, height);

  if (n === 0) {
    ctx.fillStyle = COLORS.text;
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('暂无数据', width / 2, height / 2);
    return;
  }

  const points = values.map((v, i) => ({
    x: pad.left + (n <= 1 ? chartW / 2 : (i / (n - 1)) * chartW),
    y: pad.top + chartH - (v / maxV) * chartH
  }));

  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const y = pad.top + (g / 4) * chartH;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + chartW, y);
    ctx.stroke();
    const val = maxV * (1 - g / 4);
    ctx.fillStyle = COLORS.text;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(0), pad.left - 6, y + 3);
  }

  if (n >= 2) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, pad.top + chartH);
    ctx.lineTo(points[0].x, points[0].y);

    const samples = Math.max(n * 8, 32);
    for (let s = 0; s <= samples; s++) {
      const t = (s / samples) * (n - 1);
      const i = Math.min(Math.floor(t), n - 2);
      const localT = t - i;
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(n - 1, i + 2)];
      const x = catmullRom(p0.x, p1.x, p2.x, p3.x, localT);
      const y = catmullRom(p0.y, p1.y, p2.y, p3.y, localT);
      ctx.lineTo(x, y);
    }

    ctx.lineTo(points[n - 1].x, pad.top + chartH);
    ctx.closePath();
    ctx.fillStyle = COLORS.fill;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let s = 0; s <= samples; s++) {
      const t = (s / samples) * (n - 1);
      const i = Math.min(Math.floor(t), n - 2);
      const localT = t - i;
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(n - 1, i + 2)];
      ctx.lineTo(catmullRom(p0.x, p1.x, p2.x, p3.x, localT), catmullRom(p0.y, p1.y, p2.y, p3.y, localT));
    }
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, 4, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.line;
    ctx.fill();
  }

  points.forEach((p, i) => {
    if (n > 12 && i % Math.ceil(n / 8) !== 0 && i !== n - 1) return;
    ctx.fillStyle = COLORS.text;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(labels[i] || '', p.x, height - 8);
  });
}

module.exports = { drawSplineChart, drawLineChart, COLORS };
