import { clamp, clamp01 } from "../../utils/math.js";
import {
  buildOverlayCacheFingerprint,
  ensureOverlayCacheSurface,
  hashAgeGridData,
  resolveOverlayCacheSlot,
} from "./overlayCache.js";
import { drawScalarHeatmap, formatAlpha } from "./heatmapPainter.js";

const AGE_HEATMAP_COLOR = "255, 138, 0";
const AGE_HEATMAP_BASE_ALPHA = 0.18;

let ageFractionScratch = null;
let ageFractionScratchSize = 0;

function ensureAgeScratchSize(size) {
  if (!ageFractionScratch || ageFractionScratchSize < size) {
    ageFractionScratch = new Float32Array(size);
    ageFractionScratchSize = size;
  }

  return ageFractionScratch;
}

function summarizeAgeOverlay(grid, scratch, rows, cols) {
  const gridRows = Array.isArray(grid?.grid) ? grid.grid : null;
  let minFraction = Infinity;
  let maxFraction = -Infinity;
  let sumFraction = 0;
  let sumAge = 0;
  let tracked = 0;
  let minEntry = null;
  let maxEntry = null;

  for (let r = 0; r < rows; r++) {
    const rowCells = Array.isArray(gridRows?.[r]) ? gridRows[r] : null;

    for (let c = 0; c < cols; c++) {
      const index = r * cols + c;
      let cell = rowCells ? rowCells[c] : null;

      if (!cell && typeof grid?.getCell === "function") {
        cell = grid.getCell(r, c);
      }

      if (!cell || typeof cell !== "object") {
        scratch[index] = 0;

        continue;
      }

      const age = Number.isFinite(cell.age) && cell.age > 0 ? cell.age : 0;
      const lifespan =
        Number.isFinite(cell.lifespan) && cell.lifespan > 0 ? cell.lifespan : null;
      let normalized = 0;

      if (lifespan) {
        normalized = clamp01(age / lifespan);
      } else if (age > 0) {
        normalized = 1;
      }

      scratch[index] = normalized;

      sumFraction += normalized;
      sumAge += age;
      tracked += 1;

      if (normalized < minFraction) {
        minFraction = normalized;
        minEntry = { row: r, col: c, age, lifespan, fraction: normalized };
      }

      if (normalized > maxFraction) {
        maxFraction = normalized;
        maxEntry = { row: r, col: c, age, lifespan, fraction: normalized };
      }
    }
  }

  if (tracked === 0) {
    return null;
  }

  return {
    min: minEntry ? { ...minEntry } : null,
    max: maxEntry ? { ...maxEntry } : null,
    averageFraction: clamp01(sumFraction / tracked),
    averageAge: sumAge / tracked,
    count: tracked,
  };
}

function formatAgePercent(fraction, { approximate = false } = {}) {
  if (!Number.isFinite(fraction)) {
    return null;
  }

  const percent = clamp01(fraction) * 100;
  const precision = percent >= 10 ? 0 : 1;
  const prefix = approximate ? "~" : "";

  return `${prefix}${percent.toFixed(precision)}% lifespan`;
}

function formatAgeLegendEntry(label, entry) {
  if (!entry) {
    return null;
  }

  const ageTicks = Number.isFinite(entry.age) ? Math.round(entry.age) : 0;
  const percentText = formatAgePercent(entry.fraction);
  const locationText =
    Number.isFinite(entry.row) && Number.isFinite(entry.col)
      ? `@ (${Math.round(entry.row)}, ${Math.round(entry.col)})`
      : "";
  const percentSegment = percentText ? ` (${percentText})` : "";
  const locationSegment = locationText ? ` ${locationText}` : "";

  return `${label}: ${ageTicks} ticks${percentSegment}${locationSegment}`;
}

function formatAgeAverageLine(age, fraction) {
  const ageTicks = Number.isFinite(age) ? Math.round(age) : null;
  const percentText = formatAgePercent(fraction, { approximate: true });
  const ageSegment = ageTicks != null ? `${ageTicks} ticks` : null;
  const percentSegment = percentText ? `(${percentText})` : null;
  const parts = [ageSegment, percentSegment].filter(Boolean);

  if (parts.length === 0) {
    return null;
  }

  return `Mean: ${parts.join(" ")}`;
}

function formatAgeCountLine(count) {
  if (!Number.isFinite(count) || count <= 0) {
    return null;
  }

  const rounded = Math.round(count);
  const label = rounded === 1 ? "Tracked: 1 organism" : `Tracked: ${rounded} organisms`;

  return label;
}

function drawAgeLegend(ctx, cellSize, cols, rows, stats) {
  if (!ctx || !stats || stats.count <= 0) {
    return;
  }

  const padding = 10;
  const gradientHeight = 12;
  const gradientWidth = clamp(cols * cellSize * 0.22, 120, 160);
  const textLineHeight = 14;
  const lines = [
    formatAgeLegendEntry("Oldest", stats.max),
    formatAgeAverageLine(stats.averageAge, stats.averageFraction),
    formatAgeLegendEntry("Youngest", stats.min),
    formatAgeCountLine(stats.count),
  ].filter(Boolean);
  const blockHeight =
    gradientHeight + padding * 3 + textLineHeight * Math.max(1, lines.length);
  const blockWidth = gradientWidth + padding * 2;
  const x = padding;
  const y = padding;

  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect(x, y, blockWidth, blockHeight);

  const gradientX = x + padding;
  const gradientY = y + padding;
  let gradient = null;

  if (typeof ctx.createLinearGradient === "function") {
    gradient = ctx.createLinearGradient(
      gradientX,
      gradientY,
      gradientX + gradientWidth,
      gradientY,
    );
    gradient.addColorStop(
      0,
      `rgba(${AGE_HEATMAP_COLOR},${formatAlpha(AGE_HEATMAP_BASE_ALPHA)})`,
    );
    gradient.addColorStop(1, `rgba(${AGE_HEATMAP_COLOR},1)`);
  }

  ctx.fillStyle =
    gradient ?? `rgba(${AGE_HEATMAP_COLOR},${formatAlpha(AGE_HEATMAP_BASE_ALPHA)})`;
  ctx.fillRect(gradientX, gradientY, gradientWidth, gradientHeight);

  if (!gradient) {
    ctx.fillStyle = `rgba(${AGE_HEATMAP_COLOR},1)`;
    ctx.fillRect(
      gradientX + gradientWidth - Math.min(gradientWidth, 12),
      gradientY,
      Math.min(gradientWidth, 12),
      gradientHeight,
    );
  }

  ctx.fillStyle = "#fff";
  ctx.font = "12px sans-serif";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  let textY = gradientY + gradientHeight + padding;

  for (const line of lines) {
    ctx.fillText(line, gradientX, textY);
    textY += textLineHeight;
  }

  ctx.restore();
}

export function drawAgeHeatmap(grid, ctx, cellSize, options = {}) {
  if (!grid || !ctx) return;

  const rows = Number.isFinite(grid?.rows) ? grid.rows : 0;
  const cols = Number.isFinite(grid?.cols) ? grid.cols : 0;

  if (!(rows > 0) || !(cols > 0) || !(cellSize > 0)) {
    return;
  }

  const width = cols * cellSize;
  const height = rows * cellSize;
  const color = AGE_HEATMAP_COLOR;

  const useCache =
    options && options.cache === true && typeof ctx?.drawImage === "function";
  const slot = useCache ? resolveOverlayCacheSlot(options.cacheSlot ?? "age") : null;
  const dataRevision =
    useCache && Number.isFinite(options?.dataRevision) ? options.dataRevision : null;
  const structuralKey = `${rows}|${cols}|${cellSize}|${color}`;

  let stats = null;
  let scratch = null;
  let fingerprint = null;
  let isHit = false;

  // Quick hit: structural + caller revision match → reuse cached summary.
  if (
    useCache &&
    slot &&
    slot.surface &&
    slot.width === width &&
    slot.height === height &&
    slot.ctx &&
    slot.structuralFingerprint === structuralKey &&
    dataRevision != null &&
    slot.dataRevision === dataRevision
  ) {
    isHit = true;
    stats = slot.cachedMetadata?.stats ?? null;
    scratch = slot.cachedMetadata?.scratch ?? null;
    if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
  }

  // Full hit: dataFingerprint matches.
  if (
    !isHit &&
    useCache &&
    slot &&
    slot.surface &&
    slot.width === width &&
    slot.height === height &&
    slot.ctx
  ) {
    const dataFingerprint = hashAgeGridData(grid);

    fingerprint = buildOverlayCacheFingerprint({
      rows,
      cols,
      cellSize,
      maxTileEnergy: null,
      scale: null,
      color,
      dataRevision,
      dataFingerprint,
    });
    if (slot.fingerprint === fingerprint) {
      isHit = true;
      stats = slot.cachedMetadata?.stats ?? null;
      scratch = slot.cachedMetadata?.scratch ?? null;
      if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
    }
  }

  if (!isHit) {
    // MISS path: summarize once, reuse scratch + stats for the render.
    const totalTiles = rows * cols;

    scratch = ensureAgeScratchSize(totalTiles);
    stats = summarizeAgeOverlay(grid, scratch, rows, cols);

    if (fingerprint == null) {
      const dataFingerprint = hashAgeGridData(grid);

      fingerprint = buildOverlayCacheFingerprint({
        rows,
        cols,
        cellSize,
        maxTileEnergy: null,
        scale: null,
        color,
        dataRevision,
        dataFingerprint,
      });
    }

    if (stats) {
      const alphaAt = (r, c) => {
        const fraction = scratch[r * cols + c];

        if (!(fraction > 0)) return 0;
        const normalized = clamp01(fraction);
        const blended =
          AGE_HEATMAP_BASE_ALPHA + (1 - AGE_HEATMAP_BASE_ALPHA) * normalized;

        return clamp01(blended);
      };

      const renderToCtx = (targetCtx) => {
        drawScalarHeatmap(grid, targetCtx, cellSize, alphaAt, AGE_HEATMAP_COLOR);
      };

      if (useCache && slot) {
        const cacheCtx = ensureOverlayCacheSurface(slot, width, height);

        if (cacheCtx) {
          cacheCtx.clearRect(0, 0, width, height);
          renderToCtx(cacheCtx);
          slot.fingerprint = fingerprint;
          slot.structuralFingerprint = structuralKey;
          slot.dataRevision = dataRevision;
          slot.cachedMetadata = { stats, scratch };
          if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
        } else {
          renderToCtx(ctx);
        }
      } else {
        renderToCtx(ctx);
      }
    } else if (useCache && slot) {
      // Nothing to draw but record the fingerprint so identical frames skip work.
      slot.fingerprint = fingerprint;
      slot.structuralFingerprint = structuralKey;
      slot.dataRevision = dataRevision;
      slot.cachedMetadata = null;
    }
  }

  if (stats) {
    drawAgeLegend(ctx, cellSize, cols, rows, stats);
  }
}
