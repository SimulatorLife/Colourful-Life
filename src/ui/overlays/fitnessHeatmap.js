import { clamp } from "../../utils/math.js";
import { createRankedBuffer } from "../../utils/collections.js";

const DEFAULT_FITNESS_TOP_PERCENT = 0.1;
const FITNESS_GRADIENT_STEPS = 5;
const FITNESS_BASE_HUE = 52;

function createFitnessPalette(steps, hue) {
  const minLightness = 32;
  const maxLightness = 82;
  const saturation = 88;
  const numericSteps = Number(steps);

  if (!Number.isFinite(numericSteps)) {
    return [];
  }

  const stepCount = Math.max(0, Math.ceil(numericSteps));

  if (stepCount <= 1) {
    const midLightness = (minLightness + maxLightness) / 2;

    return [`hsl(${hue}, ${saturation}%, ${midLightness.toFixed(1)}%)`];
  }

  const denominator = numericSteps - 1;
  const span = maxLightness - minLightness;

  return Array.from({ length: stepCount }, (_, index) => {
    const t = denominator !== 0 ? index / denominator : 0;
    const lightness = maxLightness - span * t;

    return `hsl(${hue}, ${saturation}%, ${lightness.toFixed(1)}%)`;
  });
}

/**
 * Shades the canvas to highlight the fittest organisms based on the latest
 * leaderboard snapshot.
 *
 * @param {{rows?: number, cols?: number, entries?: Array, maxFitness?: number}} snapshot - Leaderboard data.
 * @param {CanvasRenderingContext2D} ctx - Rendering context.
 * @param {number} cellSize - Size of a single grid cell in pixels.
 * @param {{topPercent?: number}} [options] - Overrides for highlight selection. `topPercent`
 *   controls the fraction of the leaderboard emphasised. Defaults to 0.1 when omitted.
 */
export function drawFitnessHeatmap(snapshot, ctx, cellSize, options = {}) {
  if (!snapshot || snapshot.maxFitness <= 0) return;

  const { rows, cols } = snapshot;
  const entries = Array.isArray(snapshot.entries) ? snapshot.entries : [];

  if (!entries.length) return;

  const topPercentCandidate = Number.isFinite(options.topPercent)
    ? clamp(options.topPercent, 0, 1)
    : DEFAULT_FITNESS_TOP_PERCENT;
  const keepCount = Math.max(1, Math.floor(entries.length * topPercentCandidate));
  const topEntries = selectTopFitnessEntries(entries, keepCount);

  if (topEntries.length === 0) {
    return;
  }
  const palette = createFitnessPalette(FITNESS_GRADIENT_STEPS, FITNESS_BASE_HUE);
  const tierSize = Math.max(1, Math.ceil(topEntries.length / palette.length));

  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.fillRect(0, 0, cols * cellSize, rows * cellSize);

  topEntries.forEach(({ row, col }, index) => {
    const paletteIndex = Math.min(palette.length - 1, Math.floor(index / tierSize));

    ctx.fillStyle = palette[paletteIndex];
    ctx.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
  });

  drawFitnessLegend(ctx, cellSize, cols, rows, palette, {
    highlighted: topEntries.length,
    total: entries.length,
    requestedPercent: topPercentCandidate,
    maxFitness: snapshot.maxFitness,
  });
}

function compareFitnessEntries(a, b) {
  const fitnessA = Number.isFinite(a?.fitness) ? a.fitness : -Infinity;
  const fitnessB = Number.isFinite(b?.fitness) ? b.fitness : -Infinity;

  if (fitnessA === fitnessB) {
    return 0;
  }

  return fitnessA > fitnessB ? -1 : 1;
}

export function selectTopFitnessEntries(entries, keepCount) {
  const list = Array.isArray(entries) ? entries : [];
  const limit = Math.max(0, Math.floor(keepCount ?? 0));

  if (limit === 0 || list.length === 0) {
    return [];
  }

  const buffer = createRankedBuffer(limit, compareFitnessEntries);

  list.forEach((entry) => {
    if (!entry || typeof entry !== "object") {
      return;
    }

    buffer.add(entry);
  });

  return buffer.getItems();
}

function drawFitnessLegend(
  ctx,
  cellSize,
  cols,
  rows,
  palette,
  {
    highlighted = 0,
    total = 0,
    requestedPercent = DEFAULT_FITNESS_TOP_PERCENT,
    maxFitness,
  },
) {
  const safePalette = Array.isArray(palette) ? palette.filter(Boolean) : [];

  if (!ctx || safePalette.length === 0) return;
  if (!Number.isFinite(cols) || !Number.isFinite(rows) || !(cellSize > 0)) return;

  const padding = 10;
  const gradientHeight = 12;
  const gradientWidth = clamp(cols * cellSize * 0.22, 120, 160);
  const textLineHeight = 14;
  const requestedPercentDisplay = clamp(requestedPercent * 100, 0, 100);
  const coveragePercent =
    total > 0 ? (highlighted / total) * 100 : requestedPercentDisplay;
  const lines = [];

  if (total > 0) {
    lines.push(
      `Highlighting ${highlighted}/${total} cells (~${coveragePercent.toFixed(1)}%)`,
    );
  } else {
    lines.push("Highlighting top performers");
  }

  if (Math.abs(coveragePercent - requestedPercentDisplay) > 0.5) {
    lines.push(`Requested top ${requestedPercentDisplay.toFixed(1)}% window`);
  }

  lines.push("Palette strongest → weaker");

  if (Number.isFinite(maxFitness)) {
    lines.push(`Peak fitness ${maxFitness.toFixed(2)}`);
  }

  const blockHeight =
    gradientHeight + padding * 3 + textLineHeight * Math.max(1, lines.length);
  const blockWidth = gradientWidth + padding * 2;
  const x = cols * cellSize - blockWidth - padding;
  const y = padding;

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
  const stopDenominator = Math.max(1, safePalette.length - 1);

  safePalette.forEach((color, index) => {
    gradient.addColorStop(index / stopDenominator, color);
  });

  ctx.fillStyle = gradient;
  ctx.fillRect(gradientX, gradientY, gradientWidth, gradientHeight);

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
