import { MAX_TILE_ENERGY } from "../../config.js";
import { clamp, clamp01, clampFinite } from "../../utils/math.js";
import {
  buildOverlayCacheFingerprint,
  ensureOverlayCacheSurface,
  hashEnergyGrid,
  resolveOverlayCacheSlot,
} from "./overlayCache.js";
import { drawScalarHeatmap } from "./heatmapPainter.js";

function energyHeatmapAlphaAt(r, c, { energyGrid, maxTileEnergy, scale }) {
  return (energyGrid[r][c] / maxTileEnergy) * scale;
}

function formatEnergyLegendValue(value, maxTileEnergy) {
  if (!Number.isFinite(value)) return "N/A";

  const boundedMax =
    Number.isFinite(maxTileEnergy) && maxTileEnergy > 0 ? maxTileEnergy : 0;

  if (boundedMax <= 0) {
    return value.toFixed(1);
  }

  const percent = clamp01(value / boundedMax) * 100;

  return `${value.toFixed(1)} (${percent.toFixed(0)}%)`;
}

function computeEnergyStats(grid, maxTileEnergy = MAX_TILE_ENERGY) {
  const rows = grid?.rows;
  const cols = grid?.cols;
  const energyGrid = Array.isArray(grid?.energyGrid) ? grid.energyGrid : null;

  if (!energyGrid || !rows || !cols) return null;

  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;

  for (let r = 0; r < rows; r++) {
    const energyRow = energyGrid[r];

    if (!energyRow) continue;

    for (let c = 0; c < cols; c++) {
      const rawEnergy = energyRow[c];
      const value = clampFinite(rawEnergy, 0, maxTileEnergy, 0);

      if (value < min) min = value;
      if (value > max) max = value;
      sum += value;
      count++;
    }
  }

  if (count === 0) return null;

  const average = sum / count;

  return { min, max, average };
}

function drawEnergyLegend(ctx, cellSize, cols, rows, stats, maxTileEnergy) {
  if (!stats || !Number.isFinite(cols) || !Number.isFinite(rows)) return;

  const { min, max, average } = stats;

  if (!Number.isFinite(min) || !Number.isFinite(max)) return;

  const padding = 10;
  const gradientHeight = 14;
  const gradientWidth = clamp(cols * cellSize * 0.25, 120, 160);
  const textLineHeight = 14;
  const lines = [
    { label: "Min", value: min },
    Number.isFinite(average) ? { label: "Mean", value: average } : null,
    { label: "Max", value: max },
  ].filter(Boolean);
  const blockHeight =
    gradientHeight + padding * 3 + textLineHeight * Math.max(1, lines.length);
  const blockWidth = gradientWidth + padding * 2;
  const x = cols * cellSize - blockWidth - padding;
  const y = rows * cellSize - blockHeight - padding;

  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect(x, y, blockWidth, blockHeight);

  const gradientX = x + padding;
  const gradientY = y + padding;
  const gradient = ctx.createLinearGradient(
    gradientX,
    gradientY,
    gradientX + gradientWidth,
    gradientY,
  );
  const stops = [0, 0.25, 0.5, 0.75, 1];

  for (const stop of stops) {
    const alpha = clamp01(stop * 0.99);

    gradient.addColorStop(stop, `rgba(0,255,0,${alpha.toFixed(3)})`);
  }

  ctx.fillStyle = gradient;
  ctx.fillRect(gradientX, gradientY, gradientWidth, gradientHeight);

  ctx.fillStyle = "#fff";
  ctx.font = "12px sans-serif";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  let textY = gradientY + gradientHeight + padding;

  for (const { label, value } of lines) {
    ctx.fillText(
      `${label}: ${formatEnergyLegendValue(value, maxTileEnergy)}`,
      gradientX,
      textY,
    );
    textY += textLineHeight;
  }

  ctx.restore();
}

/**
 * Draws the energy heatmap overlay summarising per-tile energy levels.
 *
 * @param {Object} grid - Grid snapshot containing energy data.
 * @param {CanvasRenderingContext2D} ctx - Rendering context.
 * @param {number} cellSize - Size of a single grid cell in pixels.
 * @param {number} [maxTileEnergy=MAX_TILE_ENERGY] - Energy cap used to normalise colours.
 * @param {{min:number,max:number,average:number}|null} [statsOverride] - Optional
 *   precomputed energy statistics to reuse when multiple overlays need the
 *   same summary values.
 */
export function drawEnergyHeatmap(
  grid,
  ctx,
  cellSize,
  maxTileEnergy = MAX_TILE_ENERGY,
  statsOverride = null,
  options = {},
) {
  if (!grid || !Array.isArray(grid.energyGrid) || !grid.rows || !grid.cols) return;

  const scale = 0.99;
  const color = "0,255,0";
  const rows = grid.rows;
  const cols = grid.cols;
  const width = cols * cellSize;
  const height = rows * cellSize;

  const useCache =
    options && options.cache === true && typeof ctx?.drawImage === "function";
  const slot = useCache ? resolveOverlayCacheSlot(options.cacheSlot ?? "energy") : null;
  const dataRevision =
    useCache && Number.isFinite(options?.dataRevision) ? options.dataRevision : null;
  const structuralKey = `${rows}|${cols}|${cellSize}|${maxTileEnergy}|${scale}|${color}`;

  let stats = statsOverride;
  let fingerprint = null;
  let isHit = false;

  // Quick hit: structural params + caller-supplied revision both match, so
  // the frame is unchanged and we can skip the data scan entirely.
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
    if (!stats && slot.cachedMetadata) stats = slot.cachedMetadata;
    if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
  }

  // Full hit: dataFingerprint matches (or no revision was supplied).
  if (
    !isHit &&
    useCache &&
    slot &&
    slot.surface &&
    slot.width === width &&
    slot.height === height &&
    slot.ctx
  ) {
    const dataFingerprint = hashEnergyGrid(grid);

    fingerprint = buildOverlayCacheFingerprint({
      rows,
      cols,
      cellSize,
      maxTileEnergy,
      scale,
      color,
      dataRevision,
      dataFingerprint,
    });
    if (slot.fingerprint === fingerprint) {
      isHit = true;
      if (!stats && slot.cachedMetadata) stats = slot.cachedMetadata;
      if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
    }
  }

  if (!isHit) {
    // MISS path: stats only need to be computed when we actually need them.
    if (!stats) stats = computeEnergyStats(grid, maxTileEnergy);

    if (fingerprint == null) {
      const dataFingerprint = hashEnergyGrid(grid);

      fingerprint = buildOverlayCacheFingerprint({
        rows,
        cols,
        cellSize,
        maxTileEnergy,
        scale,
        color,
        dataRevision,
        dataFingerprint,
      });
    }

    const renderToCtx = (targetCtx) => {
      drawScalarHeatmap(grid, targetCtx, cellSize, energyHeatmapAlphaAt, color, {
        energyGrid: grid.energyGrid,
        maxTileEnergy,
        scale,
      });
    };

    if (useCache && slot) {
      const cacheCtx = ensureOverlayCacheSurface(slot, width, height);

      if (cacheCtx) {
        cacheCtx.clearRect(0, 0, width, height);
        renderToCtx(cacheCtx);
        slot.fingerprint = fingerprint;
        slot.structuralFingerprint = structuralKey;
        slot.dataRevision = dataRevision;
        slot.cachedMetadata = stats;
        if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
      } else {
        // No usable cache surface — fall back to a direct render and leave
        // the slot untouched so the next call can try again.
        renderToCtx(ctx);
      }
    } else {
      renderToCtx(ctx);
    }
  }

  if (stats) {
    drawEnergyLegend(ctx, cellSize, cols, rows, stats, maxTileEnergy);
  }
}
