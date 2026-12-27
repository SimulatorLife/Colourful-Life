import { clampFinite } from "../../utils/math.js";

export function formatAlpha(alpha) {
  if (!(alpha > 0)) return "0";
  if (alpha >= 1) return "1";

  const safeAlpha = alpha < 0.001 ? 0.001 : alpha;
  const formatted = safeAlpha.toFixed(3);

  return formatted === "1.000" ? "1" : formatted;
}

const heatmapFillStyleCache = new Map();

function resolveHeatmapFillStyle(color, alpha) {
  const normalizedAlpha = clampFinite(alpha, 0, 1, 0);

  if (!(normalizedAlpha > 0)) {
    return null;
  }

  let bucket = Math.round(normalizedAlpha * 255);

  if (bucket <= 0) {
    bucket = 1;
  }

  let colorCache = heatmapFillStyleCache.get(color);

  if (!colorCache) {
    colorCache = new Array(256);
    heatmapFillStyleCache.set(color, colorCache);
  }

  let fillStyle = colorCache[bucket];

  if (!fillStyle) {
    const bucketAlpha = bucket / 255;

    fillStyle = `rgba(${color},${formatAlpha(bucketAlpha)})`;
    colorCache[bucket] = fillStyle;
  }

  return fillStyle;
}

export function drawScalarHeatmap(
  grid,
  ctx,
  cellSize,
  alphaAt,
  color = "0,0,0",
  alphaContext,
) {
  const rows = Number.isFinite(grid?.rows) ? grid.rows : 0;
  const cols = Number.isFinite(grid?.cols) ? grid.cols : 0;

  if (!(rows > 0) || !(cols > 0)) {
    return;
  }

  let lastFillStyle = null;

  for (let r = 0; r < rows; r++) {
    const y = r * cellSize;

    for (let c = 0; c < cols; c++) {
      const fillStyle = resolveHeatmapFillStyle(color, alphaAt(r, c, alphaContext));

      if (!fillStyle) continue;

      if (fillStyle !== lastFillStyle) {
        ctx.fillStyle = fillStyle;
        lastFillStyle = fillStyle;
      }

      ctx.fillRect(c * cellSize, y, cellSize, cellSize);
    }
  }
}
