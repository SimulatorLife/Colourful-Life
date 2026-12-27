import { invokeWithErrorBoundary, warnOnce } from "../../utils/error.js";

const DEFAULT_OBSTACLE_MASK_FILL = "rgba(40, 40, 55, 0.35)";
const DEFAULT_OBSTACLE_MASK_OUTLINE = "rgba(200, 200, 255, 0.35)";
const OBSTACLE_MASK_LINE_WIDTH_SCALE = 0.12;
const OBSTACLE_MASK_ALPHA = 0.35;

/**
 * Shades active environmental event rectangles on the canvas.
 *
 * @param {CanvasRenderingContext2D} ctx - Rendering context.
 * @param {number} cellSize - Size of a single grid cell in pixels.
 * @param {Array} activeEvents - Current events supplied by
 *   {@link EventManager}.
 * @param {(event: Object) => string} getColor - Resolver that maps events to
 *   fill colours.
 */
const WARNINGS = Object.freeze({
  eventColor: "Failed to resolve event overlay color; using fallback.",
});

export function drawEventOverlays(ctx, cellSize, activeEvents, getColor) {
  if (!ctx || !Array.isArray(activeEvents) || activeEvents.length === 0) return;

  ctx.save();
  for (const event of activeEvents) {
    if (!event || !event.affectedArea) continue;

    const { affectedArea } = event;
    let color = event.color || "rgba(255, 255, 255, 0.15)";

    if (typeof getColor === "function") {
      const resolved = invokeWithErrorBoundary(getColor, [event], {
        message: WARNINGS.eventColor,
        reporter: warnOnce,
        once: true,
      });

      if (typeof resolved === "string" && resolved.length > 0) {
        color = resolved;
      }
    }

    if (!color) continue;

    ctx.fillStyle = color;
    ctx.fillRect(
      affectedArea.x * cellSize,
      affectedArea.y * cellSize,
      affectedArea.width * cellSize,
      affectedArea.height * cellSize,
    );
  }
  ctx.restore();
}

export function drawObstacleMask(
  grid,
  ctx,
  cellSize,
  { fill = DEFAULT_OBSTACLE_MASK_FILL, outline = DEFAULT_OBSTACLE_MASK_OUTLINE } = {},
) {
  const mask = grid?.obstacles;

  if (!ctx || !Array.isArray(mask) || !(cellSize > 0)) return;

  const canUseCache =
    typeof grid?.getObstacleRenderSurface === "function" &&
    fill === DEFAULT_OBSTACLE_MASK_FILL &&
    outline === DEFAULT_OBSTACLE_MASK_OUTLINE;

  if (canUseCache) {
    const surface = grid.getObstacleRenderSurface(cellSize, {
      lineWidthScale: OBSTACLE_MASK_LINE_WIDTH_SCALE,
    });

    if (surface && surface.hasAny === false) {
      return;
    }

    if (surface?.fillCanvas && surface?.strokeCanvas && surface.hasAny) {
      const alreadyPainted =
        surface.lastBasePaintRevision === surface.revision &&
        surface.lastBasePaintCellSize === cellSize;

      if (!alreadyPainted) {
        ctx.save();
        if (ctx.globalAlpha !== undefined) {
          ctx.globalAlpha = OBSTACLE_MASK_ALPHA;
        }
        ctx.drawImage(surface.fillCanvas, 0, 0);
        ctx.drawImage(surface.strokeCanvas, 0, 0);
        ctx.restore();
      }

      return;
    }
  }

  const rows = grid.rows || mask.length;
  const cols = grid.cols || (mask[0]?.length ?? 0);

  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(1, cellSize * OBSTACLE_MASK_LINE_WIDTH_SCALE);

  for (let r = 0; r < rows; r++) {
    const rowMask = mask[r];

    if (!rowMask) continue;
    for (let c = 0; c < cols; c++) {
      if (!rowMask[c]) continue;
      const x = c * cellSize;
      const y = r * cellSize;

      ctx.fillRect(x, y, cellSize, cellSize);
    }
  }

  const canStroke =
    typeof ctx.beginPath === "function" &&
    typeof ctx.moveTo === "function" &&
    typeof ctx.lineTo === "function" &&
    typeof ctx.stroke === "function";

  if (canStroke) {
    ctx.beginPath();
    const halfPixel = 0.5;

    for (let r = 0; r < rows; r++) {
      const rowMask = mask[r];

      if (!rowMask) continue;
      const prevRow = r > 0 ? mask[r - 1] : null;
      const nextRow = r + 1 < rows ? mask[r + 1] : null;

      for (let c = 0; c < cols; c++) {
        if (!rowMask[c]) continue;

        const x = c * cellSize;
        const y = r * cellSize;
        const leftBlocked = c > 0 && rowMask[c - 1];
        const rightBlocked = c + 1 < cols && rowMask[c + 1];
        const topBlocked = prevRow ? prevRow[c] : false;
        const bottomBlocked = nextRow ? nextRow[c] : false;

        if (!topBlocked) {
          ctx.moveTo(x, y + halfPixel);
          ctx.lineTo(x + cellSize, y + halfPixel);
        }

        if (!bottomBlocked) {
          const bottomY = y + cellSize - halfPixel;

          ctx.moveTo(x, bottomY);
          ctx.lineTo(x + cellSize, bottomY);
        }

        if (!leftBlocked) {
          ctx.moveTo(x + halfPixel, y);
          ctx.lineTo(x + halfPixel, y + cellSize);
        }

        if (!rightBlocked) {
          const rightX = x + cellSize - halfPixel;

          ctx.moveTo(rightX, y);
          ctx.lineTo(rightX, y + cellSize);
        }
      }
    }

    ctx.stroke();
  }

  ctx.restore();
}
