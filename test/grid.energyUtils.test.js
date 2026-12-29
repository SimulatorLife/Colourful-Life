import { assert, test } from "#tests/harness";
import { clearTileEnergyBuffers } from "../src/grid/energyUtils.js";

const createSource = () => ({
  energyGrid: [
    [1, 2, 3],
    [4, 5, 6],
  ],
  energyNext: [
    [7, 8, 9],
    [10, 11, 12],
  ],
  energyDeltaGrid: [
    [13, 14, 15],
    [16, 17, 18],
  ],
  dirtyMarks: [],
  markEnergyDirty(row, col, options) {
    this.dirtyMarks.push({ row, col, options });
  },
});

test("clearing a tile zeroes every staged energy buffer", () => {
  const source = createSource();

  clearTileEnergyBuffers(source, 1, 0);

  assert.equal(source.energyGrid, [
    [1, 2, 3],
    [0, 5, 6],
  ]);
  assert.equal(source.energyNext, [
    [7, 8, 9],
    [0, 11, 12],
  ]);
  assert.equal(source.energyDeltaGrid, [
    [13, 14, 15],
    [0, 17, 18],
  ]);
});

test("clearing a tile marks the surrounding tiles dirty", () => {
  const source = createSource();

  clearTileEnergyBuffers(source, 1, 0);

  assert.is(source.dirtyMarks.length, 1);
  assert.is(source.dirtyMarks[0].row, 1);
  assert.is(source.dirtyMarks[0].col, 0);
  assert.equal(source.dirtyMarks[0].options, { radius: 1 });
});

test("preserveCurrent keeps the rendered energy level intact", () => {
  const source = createSource();

  clearTileEnergyBuffers(source, 0, 0, { preserveCurrent: true });

  assert.is(
    source.energyGrid[0][0],
    1,
    "the currently rendered energy level should survive the clear",
  );
  assert.is(source.energyNext[0][0], 0, "future-step buffers should still be cleared");
  assert.is(source.energyDeltaGrid[0][0], 0, "delta buffers should still be cleared");
});

test("fractional coordinates are floored to the containing tile", () => {
  const source = createSource();

  clearTileEnergyBuffers(source, 1.9, 0.5);

  assert.is(source.energyGrid[1][0], 0);
  assert.is(source.energyGrid[1][1], 5, "the neighbouring tile should be untouched");
  assert.is(source.dirtyMarks[0].row, 1, "the dirty mark should use the floored row");
  assert.is(
    source.dirtyMarks[0].col,
    0,
    "the dirty mark should use the floored column",
  );
});

test("out-of-range coordinates never write outside the buffers", () => {
  const source = createSource();

  clearTileEnergyBuffers(source, 5, 0);
  clearTileEnergyBuffers(source, 0, 9);

  assert.equal(source.energyGrid, [
    [1, 2, 3],
    [4, 5, 6],
  ]);
  assert.equal(source.energyNext, [
    [7, 8, 9],
    [10, 11, 12],
  ]);
  assert.equal(source.energyDeltaGrid, [
    [13, 14, 15],
    [16, 17, 18],
  ]);
});

test("negative coordinates are ignored entirely", () => {
  const source = createSource();

  clearTileEnergyBuffers(source, -1, 0);
  clearTileEnergyBuffers(source, 0, -2);

  assert.equal(source.energyGrid, [
    [1, 2, 3],
    [4, 5, 6],
  ]);
  assert.is(
    source.dirtyMarks.length,
    0,
    "coordinates outside the grid should not request a dirty pass",
  );
});

test("missing sources or coordinates are ignored", () => {
  const source = createSource();

  clearTileEnergyBuffers(null, 0, 0);
  clearTileEnergyBuffers(undefined, 0, 0);
  clearTileEnergyBuffers(source, null, 0);
  clearTileEnergyBuffers(source, 0, undefined);

  assert.equal(source.energyGrid, [
    [1, 2, 3],
    [4, 5, 6],
  ]);
  assert.is(source.dirtyMarks.length, 0);
});

test("partially initialised buffers are tolerated", () => {
  const source = {
    energyGrid: [[4, 5]],
    dirtyMarks: [],
    markEnergyDirty(row, col, options) {
      this.dirtyMarks.push({ row, col, options });
    },
  };

  clearTileEnergyBuffers(source, 0, 1);

  assert.equal(source.energyGrid, [[4, 0]]);
  assert.is(source.dirtyMarks.length, 1);

  const bare = {};

  clearTileEnergyBuffers(bare, 0, 0);

  assert.is(bare.energyGrid, undefined, "missing buffers should stay missing");
});
