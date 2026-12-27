import { assert, test } from "#tests/harness";
import { approxEqual } from "./helpers/assertions.js";

const REGEN_RATE = 0.18;
const DIFFUSION_RATE = 0.07;

function createGridManager(GridManager, rows, cols) {
  class TestGridManager extends GridManager {
    init() {}
    consumeEnergy() {}
  }

  return new TestGridManager(rows, cols, {
    stats: {},
    maxTileEnergy: 10,
  });
}

function seedEnergy(grid, rows, cols, value = 1) {
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      grid.energyGrid[r][c] = value;
      grid.energyNext[r][c] = 0;
      grid.energyDeltaGrid[r][c] = 0;
    }
  }
}

test("regenerateEnergyGrid re-aligns occupant regeneration buffers after a resize", async () => {
  const { default: GridManager } = await import("../src/grid/gridManager.js");
  const { default: DNA } = await import("../src/genome.js");

  const rows = 4;
  const cols = 4;
  const gm = createGridManager(GridManager, rows, cols);

  seedEnergy(gm, rows, cols, 2);

  gm.spawnCell(0, 0, { dna: DNA.random(), spawnEnergy: 1, recordBirth: false });

  gm.regenerateEnergyGrid(null, 1, REGEN_RATE, DIFFUSION_RATE);

  assert.is(
    gm.pendingOccupantRegen.length,
    rows,
    "occupant regeneration buffer should cover every row",
  );
  assert.is(
    gm.pendingOccupantRegen[0].length,
    cols,
    "occupant regeneration buffer should cover every column",
  );
  assert.is(
    gm.energyGrid[0][0],
    0,
    "occupied tiles must not keep tile energy alongside the organism",
  );

  const resizedRows = 6;
  const resizedCols = 5;

  gm.resize(resizedRows, resizedCols);
  seedEnergy(gm, resizedRows, resizedCols, 2);

  gm.regenerateEnergyGrid(null, 1, REGEN_RATE, DIFFUSION_RATE);

  assert.is(
    gm.pendingOccupantRegen.length,
    resizedRows,
    "occupant regeneration buffer should follow the resized row count",
  );
  assert.is(
    gm.pendingOccupantRegen[0].length,
    resizedCols,
    "occupant regeneration buffer should follow the resized column count",
  );
});

test("regenerateEnergyGrid releases the cached segmented event contribution", async () => {
  const { default: GridManager } = await import("../src/grid/gridManager.js");

  const rows = 4;
  const cols = 4;
  const gm = createGridManager(GridManager, rows, cols);

  seedEnergy(gm, rows, cols, 2);

  const event = {
    eventType: "drought",
    strength: 0.75,
    affectedArea: { x: 0, y: 0, width: 4, height: 3 },
  };
  const symbolsBefore = Object.getOwnPropertySymbols(event);

  gm.regenerateEnergyGrid([event], 1, REGEN_RATE, DIFFUSION_RATE);

  assert.equal(
    Object.getOwnPropertySymbols(event).length,
    symbolsBefore.length,
    "segmented contribution payload should not survive the regeneration pass",
  );
});

test("regenerateEnergyGrid falls back to accumulated modifiers for non-extensible events", async () => {
  const { default: GridManager } = await import("../src/grid/gridManager.js");

  const rows = 4;
  const cols = 4;

  const frozen = createGridManager(GridManager, rows, cols);
  const cached = createGridManager(GridManager, rows, cols);

  seedEnergy(frozen, rows, cols, 2);
  seedEnergy(cached, rows, cols, 2);

  const descriptor = {
    eventType: "drought",
    strength: 0.75,
    affectedArea: { x: 0, y: 0, width: 4, height: 3 },
  };

  frozen.regenerateEnergyGrid(
    [Object.freeze({ ...descriptor })],
    1,
    REGEN_RATE,
    DIFFUSION_RATE,
  );
  cached.regenerateEnergyGrid([{ ...descriptor }], 1, REGEN_RATE, DIFFUSION_RATE);

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      approxEqual(
        frozen.energyGrid[r][c],
        cached.energyGrid[r][c],
        1e-9,
        `non-extensible events should match the cached segmented path at (${r}, ${c})`,
      );
    }
  }
});

test("regenerateEnergyGrid clears stale deltas when only dirty tiles are refreshed", async () => {
  const { default: GridManager } = await import("../src/grid/gridManager.js");

  const rows = 6;
  const cols = 6;
  const strategies = [];

  class InstrumentedGridManager extends GridManager {
    init() {}
    consumeEnergy() {}
  }

  const gm = new InstrumentedGridManager(rows, cols, {
    maxTileEnergy: 10,
    stats: {
      recordEnergyStageTimings(timings) {
        strategies.push(timings.strategy);
      },
    },
  });

  seedEnergy(gm, rows, cols, 2);

  gm.regenerateEnergyGrid(null, 1, REGEN_RATE, DIFFUSION_RATE);

  assert.is(
    strategies.at(-1),
    "full-scan",
    "a pass without dirty tiles should refresh every tile",
  );
  assert.ok(
    Math.abs(gm.energyDeltaGrid[5][5]) > 1e-9,
    "a full scan should record a delta for every tile",
  );

  gm.markEnergyDirty(0, 0);

  gm.regenerateEnergyGrid(null, 1, REGEN_RATE, DIFFUSION_RATE);

  assert.is(
    strategies.at(-1),
    "sparse-dirty",
    "a pass with a single dirty tile should use the sparse strategy",
  );
  assert.ok(
    Math.abs(gm.energyDeltaGrid[0][0]) > 1e-9,
    "the refreshed tile should report its delta",
  );
  approxEqual(
    gm.energyDeltaGrid[5][5],
    0,
    1e-12,
    "tiles that were not refreshed should not keep a stale delta",
  );
});
