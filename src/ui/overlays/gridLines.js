import { allocateCanvas } from "../../engine/environment.js";
import { warnOnce } from "../../utils/error.js";
import { toPlainObject } from "../../utils/object.js";
import { resolveNonEmptyString } from "../../utils/primitives.js";

const GRID_LINE_COLOR = "rgba(255, 255, 255, 0.1)";
const GRID_LINE_EMPHASIS_COLOR = "rgba(255, 255, 255, 0.2)";
const GRID_LINE_EMPHASIS_STEP = 5;
const GRID_LINE_CACHE_LIMIT = 6;

const gridLineCache = new Map();
const gridLineCacheOrder = [];

function createGridLineCacheKey({
  rows,
  cols,
  cellSize,
  lineWidth,
  baseColor,
  highlightColor,
  emphasisInterval,
}) {
  return JSON.stringify([
    rows,
    cols,
    cellSize,
    lineWidth,
    baseColor,
    highlightColor,
    emphasisInterval,
  ]);
}

function createGridLineCanvas(width, height) {
  if (!(width > 0) || !(height > 0)) {
    return null;
  }

  try {
    return allocateCanvas(width, height);
  } catch (error) {
    warnOnce("Failed to allocate canvas for grid lines.", error);

    return null;
  }
}

function paintGridLinesToContext(
  ctx,
  { cellSize, rows, cols, baseColor, highlightColor, emphasisInterval, lineWidth },
) {
  if (!ctx) return false;

  const width = cols * cellSize;
  const height = rows * cellSize;

  const minorVertical = [];
  const majorVertical = [];
  const minorHorizontal = [];
  const majorHorizontal = [];

  for (let c = 1; c < cols; c += 1) {
    const target = c * cellSize;

    if (emphasisInterval > 1 && c % emphasisInterval === 0) majorVertical.push(target);
    else minorVertical.push(target);
  }

  for (let r = 1; r < rows; r += 1) {
    const target = r * cellSize;

    if (emphasisInterval > 1 && r % emphasisInterval === 0)
      majorHorizontal.push(target);
    else minorHorizontal.push(target);
  }

  const drawLines = (positions, orientation, strokeStyle) => {
    if (!positions.length) return;
    if (typeof ctx.beginPath !== "function") return;
    if (typeof ctx.moveTo !== "function" || typeof ctx.lineTo !== "function") return;
    if (typeof ctx.stroke !== "function") return;

    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    const offset = lineWidth % 2 === 0 ? 0 : 0.5;

    ctx.beginPath();

    for (const position of positions) {
      if (orientation === "vertical") {
        const x = position + offset;

        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      } else {
        const y = position + offset;

        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
    }

    ctx.stroke();
  };

  drawLines(minorVertical, "vertical", baseColor);
  drawLines(minorHorizontal, "horizontal", baseColor);
  drawLines(majorVertical, "vertical", highlightColor);
  drawLines(majorHorizontal, "horizontal", highlightColor);

  return true;
}

function getGridLineSurface(config) {
  const { cellSize, rows, cols } = config;
  const width = cols * cellSize;
  const height = rows * cellSize;

  if (!(width > 0) || !(height > 0)) {
    return null;
  }

  const key = createGridLineCacheKey(config);
  let entry = gridLineCache.get(key);

  if (entry && entry.width === width && entry.height === height) {
    return entry;
  }

  const canvas = createGridLineCanvas(width, height);

  if (!canvas) {
    gridLineCache.delete(key);

    return null;
  }

  const context = canvas.getContext("2d");

  if (!context) {
    gridLineCache.delete(key);

    return null;
  }

  if (context.imageSmoothingEnabled != null) {
    context.imageSmoothingEnabled = false;
  }

  const painted = paintGridLinesToContext(context, config);

  if (!painted) {
    gridLineCache.delete(key);

    return null;
  }

  entry = { canvas, width, height };
  gridLineCache.set(key, entry);

  const existingIndex = gridLineCacheOrder.indexOf(key);

  if (existingIndex !== -1) {
    gridLineCacheOrder.splice(existingIndex, 1);
  }

  gridLineCacheOrder.push(key);

  if (gridLineCacheOrder.length > GRID_LINE_CACHE_LIMIT) {
    const evictKey = gridLineCacheOrder.shift();

    if (evictKey && evictKey !== key) {
      gridLineCache.delete(evictKey);
    }
  }

  return entry;
}

export function drawGridLines(ctx, cellSize, rows, cols, options = {}) {
  if (!ctx || !(cellSize > 0) || !(rows > 0) || !(cols > 0)) return;

  const { color, emphasisColor, emphasisStep, lineWidth } = toPlainObject(options);
  const baseColor = resolveNonEmptyString(color, GRID_LINE_COLOR);
  const highlightColor = resolveNonEmptyString(emphasisColor, GRID_LINE_EMPHASIS_COLOR);
  const emphasisInterval =
    Number.isFinite(emphasisStep) && emphasisStep > 1
      ? Math.floor(emphasisStep)
      : GRID_LINE_EMPHASIS_STEP;
  const resolvedLineWidth =
    Number.isFinite(lineWidth) && lineWidth > 0 ? lineWidth : cellSize >= 18 ? 2 : 1;

  const config = {
    cellSize,
    rows,
    cols,
    baseColor,
    highlightColor,
    emphasisInterval,
    lineWidth: resolvedLineWidth,
  };

  const surface = getGridLineSurface(config);

  if (surface && typeof ctx.drawImage === "function") {
    const { width, height } = surface;
    const previousSmoothing = ctx.imageSmoothingEnabled;

    if (typeof ctx.save === "function") ctx.save();

    if (ctx.imageSmoothingEnabled != null) {
      ctx.imageSmoothingEnabled = false;
    }

    ctx.drawImage(
      surface.canvas,
      0,
      0,
      width,
      height,
      0,
      0,
      cols * cellSize,
      rows * cellSize,
    );

    if (ctx.imageSmoothingEnabled != null) {
      ctx.imageSmoothingEnabled = previousSmoothing;
    }

    if (typeof ctx.restore === "function") ctx.restore();

    return;
  }

  if (typeof ctx.save === "function") ctx.save();
  paintGridLinesToContext(ctx, config);
  if (typeof ctx.restore === "function") ctx.restore();
}
