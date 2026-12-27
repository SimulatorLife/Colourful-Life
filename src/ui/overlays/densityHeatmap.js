import { clamp, clamp01 } from "../../utils/math.js";
import { getDensityAt } from "../../grid/densityUtils.js";
import {
  buildOverlayCacheFingerprint,
  ensureOverlayCacheSurface,
  hashDensityGrid,
  resolveOverlayCacheSlot,
} from "./overlayCache.js";

const DENSITY_GRADIENT_STOPS = Object.freeze([
  Object.freeze({ t: 0, color: Object.freeze([59, 76, 192]) }),
  Object.freeze({ t: 0.5, color: Object.freeze([221, 244, 255]) }),
  Object.freeze({ t: 1, color: Object.freeze([220, 36, 31]) }),
]);

const DENSITY_GRADIENT_SEGMENTS = Object.freeze(
  DENSITY_GRADIENT_STOPS.slice(1).map((end, index) => {
    const start = DENSITY_GRADIENT_STOPS[index];
    const span = end.t - start.t || 1;

    return Object.freeze({
      startT: start.t,
      endT: end.t,
      span,
      startColor: start.color,
      deltaR: end.color[0] - start.color[0],
      deltaG: end.color[1] - start.color[1],
      deltaB: end.color[2] - start.color[2],
    });
  }),
);

const DENSITY_GRADIENT_FALLBACK_SEGMENT =
  DENSITY_GRADIENT_SEGMENTS.length > 0
    ? DENSITY_GRADIENT_SEGMENTS[DENSITY_GRADIENT_SEGMENTS.length - 1]
    : Object.freeze({
        startT: 0,
        endT: 1,
        span: 1,
        startColor: Object.freeze([59, 76, 192]),
        deltaR: 161,
        deltaG: 168,
        deltaB: -161,
      });

const DENSITY_COLOR_CACHE_SIZE = 512;
const densityColorCache = new Array(DENSITY_COLOR_CACHE_SIZE);
const densityColorCacheOpaque = new Array(DENSITY_COLOR_CACHE_SIZE);

/**
 * Converts a normalized density value into an RGBA string using the density
 * overlay palette.
 *
 * @param {number} normalizedValue - Density value in the 0..1 range.
 * @param {{opaque?: boolean}} [options] - Controls alpha output.
 * @returns {string} RGBA colour suitable for `fillStyle`.
 */
export function densityToRgba(normalizedValue, { opaque = false } = {}) {
  const normalized = clamp01(Number.isFinite(normalizedValue) ? normalizedValue : 0);
  const bucket = Math.round(normalized * (DENSITY_COLOR_CACHE_SIZE - 1));
  const cache = opaque ? densityColorCacheOpaque : densityColorCache;
  const cached = cache[bucket];

  if (cached) {
    return cached;
  }

  const segment = resolveDensityGradientSegment(normalized);
  const localT = segment.span > 0 ? (normalized - segment.startT) / segment.span : 0;
  const r = Math.round(segment.startColor[0] + segment.deltaR * localT);
  const g = Math.round(segment.startColor[1] + segment.deltaG * localT);
  const b = Math.round(segment.startColor[2] + segment.deltaB * localT);
  const alphaString = opaque ? "1" : (0.18 + 0.65 * normalized).toFixed(3);
  const color = `rgba(${r},${g},${b},${alphaString})`;

  cache[bucket] = color;

  return color;
}

function resolveDensityGradientSegment(t) {
  if (DENSITY_GRADIENT_SEGMENTS.length === 0) {
    return DENSITY_GRADIENT_FALLBACK_SEGMENT;
  }

  return (
    DENSITY_GRADIENT_SEGMENTS.find((segment) => t <= segment.endT) ??
    DENSITY_GRADIENT_FALLBACK_SEGMENT
  );
}

function formatDensityLegendValue(value) {
  if (!Number.isFinite(value)) return "N/A";

  const percent = clamp01(value) * 100;
  const percentText =
    percent >= 10 ? `${percent.toFixed(0)}%` : `${percent.toFixed(1)}%`;

  return `${value.toFixed(2)} (${percentText} occupancy)`;
}

function formatDensityLocation(location) {
  if (!location || typeof location !== "object") {
    return "";
  }

  const row = Number.isFinite(location.row) ? Math.round(location.row) : null;
  const col = Number.isFinite(location.col) ? Math.round(location.col) : null;

  if (row == null || col == null) {
    return "";
  }

  return `@ (${row}, ${col})`;
}

function drawDensityLegend(ctx, cellSize, cols, rows, stats = {}) {
  const minDensity = stats?.min;
  const maxDensity = stats?.max;

  if (!Number.isFinite(minDensity) || !Number.isFinite(maxDensity)) {
    return;
  }

  const gradientWidth = clamp(cols * cellSize * 0.25, 120, 160);
  const gradientHeight = 14;
  const padding = 10;
  const textLineHeight = 14;
  const lines = [
    { label: "Min", value: minDensity, location: stats?.minLocation },
    Number.isFinite(stats?.average)
      ? { label: "Mean", value: stats.average, location: null }
      : null,
    { label: "Max", value: maxDensity, location: stats?.maxLocation },
  ].filter(Boolean);
  const blockWidth = gradientWidth + padding * 2;
  const blockHeight =
    gradientHeight + textLineHeight * Math.max(1, lines.length) + padding * 3;
  const x = padding;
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
    gradient.addColorStop(stop, densityToRgba(stop, { opaque: true }));
  }

  ctx.fillStyle = gradient;
  ctx.fillRect(gradientX, gradientY, gradientWidth, gradientHeight);

  ctx.fillStyle = "#fff";
  ctx.font = "12px sans-serif";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  let textY = gradientY + gradientHeight + padding;

  for (const line of lines) {
    const valueText = formatDensityLegendValue(line.value);
    const locationText = formatDensityLocation(line.location);
    const text = [`${line.label}: ${valueText}`, locationText]
      .filter(Boolean)
      .join(" ");

    ctx.fillText(text, gradientX, textY);
    textY += textLineHeight;
  }

  ctx.restore();
}

let densityScratchBuffer = null;
let densityScratchSize = 0;

function ensureDensityScratchSize(size) {
  if (!densityScratchBuffer || densityScratchSize < size) {
    densityScratchBuffer = new Float32Array(size);
    densityScratchSize = size;
  }

  return densityScratchBuffer;
}

/**
 * Renders the density heatmap overlay using density normalisation helpers.
 *
 * @param {Object} grid - Grid snapshot containing density data.
 * @param {CanvasRenderingContext2D} ctx - Rendering context.
 * @param {number} cellSize - Size of a single grid cell in pixels.
 */
function collectDensitySamples(grid, rows, cols) {
  const totalCells = rows * cols;
  const scratch = ensureDensityScratchSize(totalCells);
  let scratchIndex = 0;
  let minDensity = Infinity;
  let maxDensity = -Infinity;
  let sumDensity = 0;
  let minRow = 0;
  let minCol = 0;
  let maxRow = 0;
  let maxCol = 0;
  const densityGrid = Array.isArray(grid.densityGrid) ? grid.densityGrid : null;

  for (let r = 0; r < rows; r++) {
    const densityRow = densityGrid ? densityGrid[r] : null;

    for (let c = 0; c < cols; c++) {
      const rawDensity =
        densityRow && Number.isFinite(densityRow[c])
          ? densityRow[c]
          : getDensityAt(grid, r, c);
      const density = Number.isFinite(rawDensity) ? rawDensity : 0;

      scratch[scratchIndex++] = density;
      sumDensity += density;
      if (density < minDensity) {
        minDensity = density;
        minRow = r;
        minCol = c;
      }
      if (density > maxDensity) {
        maxDensity = density;
        maxRow = r;
        maxCol = c;
      }
    }
  }

  if (!Number.isFinite(minDensity) || !Number.isFinite(maxDensity)) {
    return null;
  }

  const originalMin = minDensity;
  const originalMax = maxDensity;
  const minLocation = Number.isFinite(minDensity) ? { row: minRow, col: minCol } : null;
  const maxLocation = Number.isFinite(maxDensity) ? { row: maxRow, col: maxCol } : null;
  const averageDensity =
    totalCells > 0 && Number.isFinite(sumDensity) ? sumDensity / totalCells : null;
  let range = maxDensity - minDensity;

  if (range <= 1e-8) {
    const epsilon = Math.abs(maxDensity) * 0.01 || 0.5;

    minDensity -= epsilon;
    maxDensity += epsilon;
    range = maxDensity - minDensity;
  }

  return {
    scratch,
    originalMin,
    originalMax,
    minLocation,
    maxLocation,
    averageDensity,
    adjustedMin: minDensity,
    adjustedMax: maxDensity,
    range,
  };
}

function paintDensityTiles(ctx, cellSize, samples, rows, cols) {
  if (!samples) return;
  const { scratch, adjustedMin, range } = samples;
  let scratchIndex = 0;
  let lastFillStyle = null;

  for (let r = 0; r < rows; r++) {
    const y = r * cellSize;

    for (let c = 0; c < cols; c++) {
      const density = scratch[scratchIndex++];
      const normalized = (density - adjustedMin) / range;
      const fillStyle = densityToRgba(normalized);

      if (fillStyle !== lastFillStyle) {
        ctx.fillStyle = fillStyle;
        lastFillStyle = fillStyle;
      }
      ctx.fillRect(c * cellSize, y, cellSize, cellSize);
    }
  }
}

export function drawDensityHeatmap(grid, ctx, cellSize, options = {}) {
  const rows = Number.isFinite(grid?.rows) ? grid.rows : 0;
  const cols = Number.isFinite(grid?.cols) ? grid.cols : 0;

  if (!rows || !cols) return;

  const width = cols * cellSize;
  const height = rows * cellSize;
  const color = "density";

  const useCache =
    options && options.cache === true && typeof ctx?.drawImage === "function";
  const slot = useCache
    ? resolveOverlayCacheSlot(options.cacheSlot ?? "density")
    : null;
  const dataRevision =
    useCache && Number.isFinite(options?.dataRevision) ? options.dataRevision : null;
  const structuralKey = `${rows}|${cols}|${cellSize}|${color}`;

  let samples = null;
  let fingerprint = null;
  let isHit = false;

  // Quick hit: structural + caller revision match → reuse cached samples.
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
    samples = slot.cachedMetadata ?? null;
    if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
  }

  // Full hit: dataFingerprint matches (covers callers without a revision).
  if (
    !isHit &&
    useCache &&
    slot &&
    slot.surface &&
    slot.width === width &&
    slot.height === height &&
    slot.ctx
  ) {
    const dataFingerprint = hashDensityGrid(grid);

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
      samples = slot.cachedMetadata ?? null;
      if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
    }
  }

  if (!isHit) {
    // MISS path: collect samples once and stash them on the slot so future
    // hits skip the per-cell scan.
    samples = collectDensitySamples(grid, rows, cols);

    if (samples) {
      if (fingerprint == null) {
        const dataFingerprint = hashDensityGrid(grid);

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

      const renderToCtx = (targetCtx) => {
        paintDensityTiles(targetCtx, cellSize, samples, rows, cols);
      };

      if (useCache && slot) {
        const cacheCtx = ensureOverlayCacheSurface(slot, width, height);

        if (cacheCtx) {
          cacheCtx.clearRect(0, 0, width, height);
          renderToCtx(cacheCtx);
          slot.fingerprint = fingerprint;
          slot.structuralFingerprint = structuralKey;
          slot.dataRevision = dataRevision;
          slot.cachedMetadata = samples;
          if (typeof ctx?.drawImage === "function") ctx.drawImage(slot.surface, 0, 0);
        } else {
          // No cache surface — direct render, leave slot untouched.
          renderToCtx(ctx);
        }
      } else {
        renderToCtx(ctx);
      }
    } else if (useCache && slot) {
      // No samples to draw — still update the cache key so subsequent calls
      // with the same fingerprint short-circuit without rescanning.
      if (fingerprint == null) {
        const dataFingerprint = hashDensityGrid(grid);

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
      slot.fingerprint = fingerprint;
      slot.structuralFingerprint = structuralKey;
      slot.dataRevision = dataRevision;
      slot.cachedMetadata = null;
    }
  }

  if (samples) {
    drawDensityLegend(ctx, cellSize, cols, rows, {
      min: samples.originalMin,
      max: samples.originalMax,
      average: samples.averageDensity,
      minLocation: samples.minLocation,
      maxLocation: samples.maxLocation,
    });
  }
}
