import { allocateCanvas } from "../../engine/environment.js";

// ============================================================================
// Reusable overlay tile cache. Stores an OffscreenCanvas (when available) or
// a detached <canvas> element keyed by a fingerprint that captures the
// dimensions, options, and underlying grid data. Unchanged frames blit the
// cached surface to the target context via drawImage, avoiding the per-tile
// fillRect + fillStyle churn of the scalar heatmap painter.
// ============================================================================

function createOverlayCacheSlot() {
  return {
    surface: null,
    ctx: null,
    width: 0,
    height: 0,
    fingerprint: null,
    // Structural fingerprint (rows + cols + cellSize + options + colour scale).
    // Cached alongside the full fingerprint so cache-hit detection can short
    // circuit the expensive data hash when the caller supplies a stable
    // `dataRevision` (e.g. `tickCount`). Cleared whenever the surface
    // dimensions change so the next render forces a full rebuild.
    structuralFingerprint: null,
    // Revision supplied by the caller (typically `tickCount`). When it matches
    // the cached value and the structural fingerprint matches, the cache
    // treats the frame as a hit without re-scanning the underlying grid.
    dataRevision: null,
    // Overlay-specific metadata captured on the cache miss so subsequent hits
    // can reuse it for the legend without recomputing it. Each overlay stores
    // its own shape (energy: stats, density: samples, age: summary).
    cachedMetadata: null,
    surfaceFactory: null,
  };
}

function defaultOverlaySurfaceFactory(width, height) {
  const surface = allocateCanvas(width, height);

  if (!surface || typeof surface.getContext !== "function") {
    return null;
  }

  const ctx = surface.getContext("2d");

  return ctx ? { surface, ctx } : null;
}

const overlayCacheSlots = Object.freeze({
  energy: createOverlayCacheSlot(),
  density: createOverlayCacheSlot(),
  age: createOverlayCacheSlot(),
});

export function resolveOverlayCacheSlot(candidate) {
  if (!candidate) return null;
  if (typeof candidate === "string") {
    return overlayCacheSlots[candidate] ?? null;
  }
  if (typeof candidate === "object" && "ctx" in candidate) {
    return candidate;
  }

  return null;
}

export function ensureOverlayCacheSurface(slot, width, height) {
  if (!slot) return null;
  if (slot.surface && slot.width === width && slot.height === height) {
    return slot.ctx ?? null;
  }
  const factory = slot.surfaceFactory ?? defaultOverlaySurfaceFactory;
  const produced = factory(width, height);

  if (!produced) return null;
  const { surface, ctx } = produced;

  if (!surface || !ctx) return null;
  if (ctx.imageSmoothingEnabled != null) {
    ctx.imageSmoothingEnabled = false;
  }
  slot.surface = surface;
  slot.ctx = ctx;
  slot.width = width;
  slot.height = height;
  slot.fingerprint = null;
  slot.structuralFingerprint = null;
  slot.dataRevision = null;
  slot.cachedMetadata = null;

  return ctx;
}

export function buildOverlayCacheFingerprint(parts) {
  // Stable, order-sensitive key. Cheap to compare via string equality.
  return [
    parts.rows,
    parts.cols,
    parts.cellSize,
    Number.isFinite(parts.maxTileEnergy) ? parts.maxTileEnergy : "",
    Number.isFinite(parts.scale) ? parts.scale : "",
    parts.color ?? "",
    Number.isFinite(parts.dataRevision) ? parts.dataRevision : "",
    Number.isFinite(parts.dataFingerprint) ? parts.dataFingerprint : "",
  ].join("|");
}

// FNV-1a style hash of a finite-number grid. Quantized to integer 1e-3
// precision so floating-point noise in the underlying arrays does not bust
// the cache for visually identical frames.
function hashNumberGrid(rows, cols, getter) {
  let h = (Math.imul(rows | 0, 73856093) ^ Math.imul(cols | 0, 19349663)) | 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = getter(r, c);

      if (Number.isFinite(v)) {
        const q = (v * 1000) | 0;

        h = Math.imul(h ^ q, 16777619);
      } else {
        h = Math.imul(h ^ 0x7f7f7f7f, 16777619);
      }
    }
  }

  return h | 0;
}

export function hashEnergyGrid(grid) {
  const rows = Number.isFinite(grid?.rows) ? grid.rows : 0;
  const cols = Number.isFinite(grid?.cols) ? grid.cols : 0;

  if (!rows || !cols) return null;
  const energyGrid = Array.isArray(grid?.energyGrid) ? grid.energyGrid : null;

  if (!energyGrid) return null;

  return hashNumberGrid(rows, cols, (r, c) => energyGrid[r]?.[c]);
}

export function hashAgeGridData(grid) {
  const rows = Number.isFinite(grid?.rows) ? grid.rows : 0;
  const cols = Number.isFinite(grid?.cols) ? grid.cols : 0;

  if (!rows || !cols) return null;
  const gridRows = Array.isArray(grid?.grid) ? grid.grid : null;

  if (!gridRows) return null;

  return hashNumberGrid(rows, cols, (r, c) => {
    const cell = gridRows[r]?.[c];

    if (!cell) return 0;
    const age = Number.isFinite(cell.age) ? cell.age : 0;
    const lifespan = Number.isFinite(cell.lifespan) ? cell.lifespan : 0;

    return age * 1000 + lifespan;
  });
}

export function hashDensityGrid(grid) {
  const rows = Number.isFinite(grid?.rows) ? grid.rows : 0;
  const cols = Number.isFinite(grid?.cols) ? grid.cols : 0;

  if (!rows || !cols) return null;
  const densityGrid = Array.isArray(grid?.densityGrid) ? grid.densityGrid : null;

  if (densityGrid) {
    return hashNumberGrid(rows, cols, (r, c) => densityGrid[r]?.[c]);
  }
  if (typeof grid?.getDensityAt !== "function") return null;

  return hashNumberGrid(rows, cols, (r, c) => {
    const raw = grid.getDensityAt(r, c);

    return Number.isFinite(raw) ? raw : 0;
  });
}

export function resetOverlayCaches() {
  for (const slot of Object.values(overlayCacheSlots)) {
    slot.surface = null;
    slot.ctx = null;
    slot.width = 0;
    slot.height = 0;
    slot.fingerprint = null;
    slot.structuralFingerprint = null;
    slot.dataRevision = null;
    slot.cachedMetadata = null;
  }
}
