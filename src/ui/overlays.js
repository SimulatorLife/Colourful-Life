import { MAX_TILE_ENERGY } from "../config.js";
import { toPlainObject } from "../utils/object.js";
import { drawEventOverlays, drawObstacleMask } from "./overlays/gridStateOverlays.js";
import { drawGridLines } from "./overlays/gridLines.js";
import { drawSelectionZones } from "./overlays/selectionZones.js";
import { drawLifeEventMarkers } from "./overlays/lifeEventMarkers.js";
import { drawEnergyHeatmap } from "./overlays/energyHeatmap.js";
import { drawDensityHeatmap } from "./overlays/densityHeatmap.js";
import { drawAgeHeatmap } from "./overlays/ageHeatmap.js";
import { drawFitnessHeatmap } from "./overlays/fitnessHeatmap.js";

/**
 * High-level overlay renderer orchestrating density, energy, fitness, trait,
 * and event layers.
 *
 * @param {Object} grid - Grid snapshot from {@link GridManager}.
 * @param {CanvasRenderingContext2D} ctx - Rendering context.
 * @param {number} cellSize - Size of a single grid cell in pixels.
 * @param {Object} [opts] - Overlay toggles and helpers.
 * @param {{topPercent?: number}} [opts.fitnessOverlayOptions] - Customisation hooks for
 *   {@link drawFitnessHeatmap}. Defaults preserve the original 10% highlight window.
 */
export function drawOverlays(grid, ctx, cellSize, opts = {}) {
  const {
    showEnergy,
    showDensity,
    showAge,
    showFitness,
    showLifeEventMarkers,
    showSelectionZones,
    showGridLines,
    showObstacles = true,
    maxTileEnergy = MAX_TILE_ENERGY,
    activeEvents,
    getEventColor,
    snapshot: providedSnapshot,
    fitnessOverlayOptions,
    gridLineOptions,
    lifeEvents,
    currentTick,
    lifeEventCurrentTick = currentTick,
    lifeEventFadeTicks,
    lifeEventLimit,
    selectionZones,
    selectionZoneOptions,
  } = opts;
  let snapshot = providedSnapshot;
  const rows = Number.isFinite(grid?.rows) ? grid.rows : 0;
  const cols = Number.isFinite(grid?.cols) ? grid.cols : 0;
  // Stable grid revision (typically `tickCount`) supplied by the engine so
  // each per-tile overlay can reuse the cached surface until the simulation
  // actually advances. Falls back to `null` when the caller omits it, in
  // which case the overlay helpers fall back to their data-hash fingerprint.
  const overlayDataRevision = Number.isFinite(currentTick) ? currentTick : null;

  if (Array.isArray(activeEvents) && activeEvents.length > 0) {
    drawEventOverlays(ctx, cellSize, activeEvents, getEventColor);
  }

  if (showObstacles) drawObstacleMask(grid, ctx, cellSize);

  if (showEnergy) {
    drawEnergyHeatmap(grid, ctx, cellSize, maxTileEnergy, null, {
      cache: true,
      dataRevision: overlayDataRevision,
    });
  }
  if (showDensity) {
    drawDensityHeatmap(grid, ctx, cellSize, {
      cache: true,
      dataRevision: overlayDataRevision,
    });
  }
  if (showAge) {
    drawAgeHeatmap(grid, ctx, cellSize, {
      cache: true,
      dataRevision: overlayDataRevision,
    });
  }
  if (showFitness) {
    if (typeof snapshot?.materializeEntries === "function") {
      snapshot.materializeEntries();
    } else if (!snapshot && typeof grid?.getLastSnapshot === "function") {
      snapshot = grid.getLastSnapshot({ includeEntries: true });
    }
  }
  if (showFitness) {
    drawFitnessHeatmap(snapshot, ctx, cellSize, fitnessOverlayOptions);
  }
  if (
    showSelectionZones &&
    Array.isArray(selectionZones) &&
    selectionZones.length > 0
  ) {
    drawSelectionZones(ctx, cellSize, selectionZones, {
      rows,
      cols,
      ...toPlainObject(selectionZoneOptions),
    });
  }
  if (showGridLines) {
    drawGridLines(ctx, cellSize, rows, cols, gridLineOptions);
  }
  if (showLifeEventMarkers && Array.isArray(lifeEvents) && lifeEvents.length > 0) {
    drawLifeEventMarkers(ctx, cellSize, lifeEvents, {
      currentTick: lifeEventCurrentTick,
      fadeTicks: lifeEventFadeTicks,
      limit: lifeEventLimit,
    });
  }
}

export { drawEventOverlays } from "./overlays/gridStateOverlays.js";
export { drawGridLines } from "./overlays/gridLines.js";
export { drawSelectionZones } from "./overlays/selectionZones.js";
export { drawLifeEventMarkers } from "./overlays/lifeEventMarkers.js";
export { drawEnergyHeatmap } from "./overlays/energyHeatmap.js";
export { densityToRgba, drawDensityHeatmap } from "./overlays/densityHeatmap.js";
export { drawAgeHeatmap } from "./overlays/ageHeatmap.js";
export {
  drawFitnessHeatmap,
  selectTopFitnessEntries,
} from "./overlays/fitnessHeatmap.js";
export { resetOverlayCaches } from "./overlays/overlayCache.js";

// Expose the scalar heatmap painter for profiling scripts without
// promoting it to the public API surface.
export { drawScalarHeatmap as __profileDrawScalarHeatmap } from "./overlays/heatmapPainter.js";
