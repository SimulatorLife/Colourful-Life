import { clamp, clamp01 } from "../../utils/math.js";
import { toPlainObject } from "../../utils/object.js";
import { resolveNonEmptyString } from "../../utils/primitives.js";

const LIFE_EVENT_MARKER_MAX_COUNT = 24;
const LIFE_EVENT_MARKER_FADE_TICKS = 36;
const LIFE_EVENT_MARKER_MIN_ALPHA = 0.18;
const LIFE_EVENT_MARKER_MAX_ALPHA = 0.92;
const LIFE_EVENT_MARKER_DEFAULT_COLORS = Object.freeze({
  birth: "#7bed9f",
  death: "#ff6b6b",
});
const LIFE_EVENT_LEGEND_MIN_WIDTH = 150;

function computeLifeEventAlpha(
  ageTicks,
  { maxAge = LIFE_EVENT_MARKER_FADE_TICKS } = {},
) {
  if (!(maxAge > 0)) return LIFE_EVENT_MARKER_MAX_ALPHA;

  if (!Number.isFinite(ageTicks) || ageTicks <= 0) {
    return LIFE_EVENT_MARKER_MAX_ALPHA;
  }

  if (ageTicks >= maxAge) {
    return LIFE_EVENT_MARKER_MIN_ALPHA;
  }

  const normalized = clamp01(ageTicks / maxAge);
  const span = LIFE_EVENT_MARKER_MAX_ALPHA - LIFE_EVENT_MARKER_MIN_ALPHA;

  return LIFE_EVENT_MARKER_MIN_ALPHA + span * (1 - normalized * normalized);
}

function resolveLifeEventLimit(limit) {
  if (limit == null) {
    return LIFE_EVENT_MARKER_MAX_COUNT;
  }

  if (typeof limit === "string") {
    const trimmed = limit.trim();

    if (trimmed.length === 0) {
      return LIFE_EVENT_MARKER_MAX_COUNT;
    }

    const parsed = Number(trimmed);

    if (!Number.isFinite(parsed)) {
      return LIFE_EVENT_MARKER_MAX_COUNT;
    }

    const floored = Math.floor(parsed);

    return floored <= 0 ? 0 : floored;
  }

  const numeric = Number(limit);

  if (!Number.isFinite(numeric)) {
    return LIFE_EVENT_MARKER_MAX_COUNT;
  }

  const floored = Math.floor(numeric);

  return floored <= 0 ? 0 : floored;
}

function resolveLifeEventColor(event, overridesInput) {
  const overrides = toPlainObject(overridesInput);

  const typeOverride = overrides[event?.type];
  const fallbackOverride = overrides.default ?? overrides.fallback ?? overrides.other;
  const isColor = (candidate) => typeof candidate === "string" && candidate.length > 0;
  const typeColor = isColor(typeOverride) ? typeOverride : null;
  const fallbackColor =
    isColor(fallbackOverride) && fallbackOverride !== typeColor
      ? fallbackOverride
      : null;

  return (
    [
      event?.highlight?.color,
      event?.color,
      typeColor,
      fallbackColor,
      LIFE_EVENT_MARKER_DEFAULT_COLORS[event?.type],
      LIFE_EVENT_MARKER_DEFAULT_COLORS.birth,
    ].find(isColor) ?? LIFE_EVENT_MARKER_DEFAULT_COLORS.birth
  );
}

function createLifeEventMarkerDescriptor(
  event,
  { currentTick, fadeWindow, colorOverrides },
  target = null,
) {
  if (!event) return null;

  const row = Number(event.row);
  const col = Number(event.col);

  if (!Number.isFinite(row) || !Number.isFinite(col)) {
    return null;
  }

  const tick = Number(event.tick);
  let alpha = LIFE_EVENT_MARKER_MAX_ALPHA;

  if (currentTick != null && Number.isFinite(tick)) {
    const age = currentTick - tick;

    if (age < 0 || age > fadeWindow) {
      return null;
    }

    alpha = clamp(computeLifeEventAlpha(age, { maxAge: fadeWindow }), 0, 1);
  }

  const color = resolveLifeEventColor(event, colorOverrides);
  const type =
    event.type === "death" ? "death" : event.type === "birth" ? "birth" : "other";

  const descriptor = target ?? {
    row,
    col,
    color,
    alpha,
    type,
  };

  descriptor.row = row;
  descriptor.col = col;
  descriptor.color = color;
  descriptor.alpha = alpha;
  descriptor.type = type;

  return descriptor;
}

function drawDeathMarker(ctx, centerX, centerY, radius, color) {
  if (!ctx) return;

  const half = radius * Math.SQRT1_2;

  if (typeof ctx.beginPath === "function") {
    ctx.beginPath();
    if (typeof ctx.moveTo === "function" && typeof ctx.lineTo === "function") {
      ctx.moveTo(centerX - half, centerY - half);
      ctx.lineTo(centerX + half, centerY + half);
      ctx.moveTo(centerX - half, centerY + half);
      ctx.lineTo(centerX + half, centerY - half);
    }
    if (typeof ctx.stroke === "function") {
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  }

  if (typeof ctx.beginPath === "function" && typeof ctx.arc === "function") {
    ctx.beginPath();
    ctx.arc(centerX, centerY, Math.max(radius * 0.35, 0.75), 0, Math.PI * 2);
    if (typeof ctx.fill === "function") {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
}

function drawBirthMarker(ctx, centerX, centerY, radius, color) {
  if (!ctx) return;

  if (typeof ctx.beginPath === "function" && typeof ctx.arc === "function") {
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    if (typeof ctx.stroke === "function") {
      ctx.strokeStyle = color;
      ctx.stroke();
    }

    const innerRadiusCandidate = Math.max(radius * 0.45, 1);
    const innerRadiusLimit = Math.max(
      radius - Math.max(radius * 0.15, 0.2),
      radius * 0.6,
      0,
    );
    const innerRadius = Math.max(0, Math.min(innerRadiusCandidate, innerRadiusLimit));

    if (innerRadius > 0) {
      ctx.beginPath();
      ctx.arc(centerX, centerY, innerRadius, 0, Math.PI * 2);
      if (typeof ctx.fill === "function") {
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
  }
}

/**
 * Renders transient birth/death markers on top of the canvas so recent life
 * events are easy to spot without overwhelming other overlays.
 *
 * @param {CanvasRenderingContext2D} ctx - Rendering context.
 * @param {number} cellSize - Size of a single grid cell in pixels.
 * @param {Array} events - Queue of recent events produced by
 *   {@link GridManager}.
 * @param {{
 *   limit?: number,
 *   fadeTicks?: number,
 *   currentTick?: number,
 *   colors?: Record<string, string>,
 * }} [options] - Rendering customisations.
 */
const LIFE_EVENT_MARKER_POOL_LIMIT = 256;
let lifeEventMarkerScratch = [];
let lifeEventMarkerPool = [];

function acquireLifeEventMarker() {
  return (
    lifeEventMarkerPool.pop() ?? { row: 0, col: 0, color: "", alpha: 0, type: "other" }
  );
}

function releaseLifeEventMarker(descriptor) {
  if (!descriptor) return;

  descriptor.row = 0;
  descriptor.col = 0;
  descriptor.color = "";
  descriptor.alpha = 0;
  descriptor.type = "other";

  if (lifeEventMarkerPool.length < LIFE_EVENT_MARKER_POOL_LIMIT) {
    lifeEventMarkerPool.push(descriptor);
  }
}

export function drawLifeEventMarkers(ctx, cellSize, events, options = {}) {
  if (!ctx || !(cellSize > 0)) return;
  if (!Array.isArray(events) || events.length === 0) return;

  const maxCount = resolveLifeEventLimit(options.limit);

  if (maxCount === 0) return;

  const currentTick = Number.isFinite(options.currentTick) ? options.currentTick : null;
  const fadeWindow = Number.isFinite(options.fadeTicks)
    ? Math.max(1, options.fadeTicks)
    : LIFE_EVENT_MARKER_FADE_TICKS;
  const markerRadius = Math.max(cellSize * 0.42, cellSize * 0.24);
  const strokeWidth = Math.max(cellSize * 0.18, 1.25);
  const colorOverrides = options.colors;

  const prepared = lifeEventMarkerScratch;

  prepared.length = 0;

  for (const event of events) {
    if (!event) continue;

    const reusable = acquireLifeEventMarker();
    const descriptor = createLifeEventMarkerDescriptor(
      event,
      { currentTick, fadeWindow, colorOverrides },
      reusable,
    );

    if (descriptor) {
      prepared.push(descriptor);
    } else {
      // Reclaim the unused descriptor when validation rejects the event.
      releaseLifeEventMarker(reusable);
    }
  }

  const availableMarkers = prepared.length;

  if (availableMarkers === 0) {
    return;
  }

  const toRender = Math.min(maxCount, availableMarkers);
  const renderedCounts = { birth: 0, death: 0, other: 0 };
  const canSave = typeof ctx.save === "function";

  if (canSave) ctx.save();

  if (ctx.lineJoin !== undefined) ctx.lineJoin = "round";
  if (ctx.lineCap !== undefined) ctx.lineCap = "round";

  const previousLineWidth = ctx.lineWidth;

  if (ctx.lineWidth !== undefined) ctx.lineWidth = strokeWidth;

  let drawn = 0;

  for (let index = availableMarkers - 1; index >= 0 && drawn < toRender; index -= 1) {
    const entry = prepared[index];
    const { row, col, color: rawColor, alpha, type } = entry;

    if (ctx.globalAlpha !== undefined) {
      ctx.globalAlpha = Number.isFinite(alpha) ? alpha : LIFE_EVENT_MARKER_MAX_ALPHA;
    }

    const fallbackColor =
      type === "death"
        ? LIFE_EVENT_MARKER_DEFAULT_COLORS.death
        : LIFE_EVENT_MARKER_DEFAULT_COLORS.birth;
    const color = resolveNonEmptyString(rawColor, fallbackColor);
    const centerX = (col + 0.5) * cellSize;
    const centerY = (row + 0.5) * cellSize;

    if (type === "death") {
      drawDeathMarker(ctx, centerX, centerY, markerRadius, color);
      renderedCounts.death++;
    } else if (type === "birth") {
      drawBirthMarker(ctx, centerX, centerY, markerRadius, color);
      renderedCounts.birth++;
    } else {
      drawBirthMarker(ctx, centerX, centerY, markerRadius, color);
      renderedCounts.other++;
    }

    drawn += 1;
  }

  if (ctx.globalAlpha !== undefined) {
    ctx.globalAlpha = 1;
  }
  if (ctx.lineWidth !== undefined && Number.isFinite(previousLineWidth)) {
    ctx.lineWidth = previousLineWidth;
  }
  if (canSave && typeof ctx.restore === "function") ctx.restore();

  for (const descriptor of prepared) {
    releaseLifeEventMarker(descriptor);
  }

  prepared.length = 0;

  const legendColors = {
    birth: resolveLifeEventColor({ type: "birth" }, colorOverrides),
    death: resolveLifeEventColor({ type: "death" }, colorOverrides),
  };

  drawLifeEventLegend(ctx, cellSize, renderedCounts, {
    colors: legendColors,
    fadeWindow,
    drawnCount: drawn,
    visibleCount: availableMarkers,
  });
}

function normalizeLegendColor(candidate, fallback) {
  return resolveNonEmptyString(candidate, fallback);
}

function drawLegendBirthBadge(ctx, centerX, centerY, radius, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, radius * 0.7);
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(centerX, centerY, Math.max(radius * 0.45, 1), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawLegendDeathBadge(ctx, centerX, centerY, size, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, size * 0.75);
  const half = size / 2;

  ctx.beginPath();
  ctx.moveTo(centerX - half, centerY - half);
  ctx.lineTo(centerX + half, centerY + half);
  ctx.moveTo(centerX - half, centerY + half);
  ctx.lineTo(centerX + half, centerY - half);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(centerX, centerY, Math.max(size * 0.35, 1), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawLifeEventLegend(ctx, cellSize, counts = {}, metadata = {}) {
  if (!ctx) return;

  if (typeof ctx.fillRect !== "function" || typeof ctx.fillText !== "function") {
    return;
  }

  const drawnCount = Number.isFinite(metadata.drawnCount) ? metadata.drawnCount : 0;

  if (drawnCount <= 0) {
    return;
  }

  const fadeWindow = Number.isFinite(metadata.fadeWindow) ? metadata.fadeWindow : null;
  const visibleCount = Number.isFinite(metadata.visibleCount)
    ? metadata.visibleCount
    : drawnCount;
  const birthCount = Number.isFinite(counts.birth) ? counts.birth : 0;
  const deathCount = Number.isFinite(counts.death) ? counts.death : 0;
  const net = birthCount - deathCount;
  const birthColor = normalizeLegendColor(
    metadata.colors?.birth,
    LIFE_EVENT_MARKER_DEFAULT_COLORS.birth,
  );
  const deathColor = normalizeLegendColor(
    metadata.colors?.death,
    LIFE_EVENT_MARKER_DEFAULT_COLORS.death,
  );
  const netColor =
    net > 0 ? birthColor : net < 0 ? deathColor : "rgba(255, 255, 255, 0.85)";
  const padding = 10;
  const lineHeight = 16;
  const bulletRadius = clamp(cellSize * 0.32, 3.5, 7);
  const bulletColumnWidth = bulletRadius * 2 + 6;
  const titleFont = "bold 12px sans-serif";
  const bodyFont = "12px sans-serif";
  const title = "Life events";
  const fadeLine =
    fadeWindow && fadeWindow > 0
      ? `Fade window ≤ ${fadeWindow} tick${fadeWindow === 1 ? "" : "s"}`
      : null;
  const coverageLine =
    visibleCount > 0
      ? visibleCount > drawnCount
        ? `Markers: ${drawnCount} of ${visibleCount}`
        : `Markers: ${drawnCount}`
      : null;
  const lines = [
    fadeLine ? { text: fadeLine, type: "meta" } : null,
    coverageLine ? { text: coverageLine, type: "meta" } : null,
    { text: `Births: ${birthCount}`, type: "birth" },
    { text: `Deaths: ${deathCount}`, type: "death" },
    { text: `Net: ${net > 0 ? "+" : ""}${net}`, type: "net" },
  ].filter(Boolean);

  const canSave = typeof ctx.save === "function";

  if (canSave) ctx.save();
  ctx.textBaseline = "top";
  ctx.font = titleFont;
  const titleWidth =
    typeof ctx.measureText === "function" ? ctx.measureText(title).width : 0;

  ctx.font = bodyFont;
  const bodyWidths = lines.map((line) =>
    typeof ctx.measureText === "function" ? ctx.measureText(line.text).width : 0,
  );
  const maxBodyWidth = bodyWidths.length > 0 ? Math.max(...bodyWidths) : 0;
  const contentWidth = Math.max(titleWidth, maxBodyWidth);
  const blockWidth = Math.max(
    LIFE_EVENT_LEGEND_MIN_WIDTH,
    padding * 2 + bulletColumnWidth + contentWidth,
  );
  const blockHeight = padding * 2 + lineHeight * (1 + lines.length);
  const originX = padding;
  const originY = padding;

  ctx.fillStyle = "rgba(10, 14, 22, 0.78)";
  ctx.fillRect(originX, originY, blockWidth, blockHeight);

  const textX = originX + padding + bulletColumnWidth;
  let cursorY = originY + padding;

  ctx.font = titleFont;
  ctx.fillStyle = "#fff";
  ctx.fillText(title, textX, cursorY);
  cursorY += lineHeight;

  ctx.font = bodyFont;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const lineY = cursorY;
    const bulletCenterX = originX + padding + bulletRadius;
    const bulletCenterY = lineY + lineHeight / 2;

    if (line.type === "birth") {
      drawLegendBirthBadge(ctx, bulletCenterX, bulletCenterY, bulletRadius, birthColor);
      ctx.fillStyle = "#fff";
    } else if (line.type === "death") {
      drawLegendDeathBadge(
        ctx,
        bulletCenterX,
        bulletCenterY,
        bulletRadius * 1.15,
        deathColor,
      );
      ctx.fillStyle = "#fff";
    } else if (line.type === "net") {
      ctx.fillStyle = netColor;
    } else {
      ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
    }

    ctx.fillText(line.text, textX, lineY);
    cursorY += lineHeight;
  }

  if (canSave && typeof ctx.restore === "function") {
    ctx.restore();
  }
}
