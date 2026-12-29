import { assert, test } from "#tests/harness";
import TileIndexTracker from "../src/grid/tileIndexTracker.js";

test("tracker records each tile index once and reports membership", () => {
  const tracker = new TileIndexTracker(2, 3);

  assert.is(tracker.capacity, 6, "capacity should cover the whole tile space");
  assert.is(tracker.size, 0, "a fresh tracker should hold no indices");

  assert.is(tracker.add(0), true, "the first insert should report a new entry");
  assert.is(tracker.add(0), false, "a repeated insert should be rejected");
  assert.is(tracker.size, 1, "duplicate inserts should not grow the tracker");
  assert.is(tracker.has(0), true);
  assert.is(tracker.has(1), false, "untouched tiles should stay untracked");
});

test("tracker ignores indices outside the configured bounds", () => {
  const tracker = new TileIndexTracker(2, 3);

  assert.is(tracker.add(-1), false, "negative indices are not addressable");
  assert.is(tracker.add(6), false, "indices past the capacity are not addressable");
  assert.is(tracker.add(1.5), false, "fractional indices are not addressable");
  assert.is(tracker.add(Number.NaN), false, "NaN is not addressable");
  assert.is(tracker.has(-1), false);
  assert.is(tracker.has(6), false);
  assert.is(tracker.size, 0, "rejected indices should never be stored");
});

test("clearing releases tracked tiles for reuse without duplicating them", () => {
  const tracker = new TileIndexTracker(2, 2);

  tracker.add(1);
  tracker.add(3);

  assert.is(tracker.size, 2);

  tracker.clear();

  assert.is(tracker.size, 0, "clearing should drop every tracked index");
  assert.is(tracker.has(1), false);
  assert.is(tracker.has(3), false);

  assert.is(tracker.add(1), true, "cleared tiles should be insertable again");
  assert.is(tracker.size, 1, "re-inserting a cleared tile should not duplicate it");
  assert.is(tracker.has(1), true);
});

test("resizing to the same capacity clears the tracked tiles", () => {
  const tracker = new TileIndexTracker(2, 3);

  tracker.add(4);

  assert.is(tracker.size, 1);

  tracker.resize(2, 3);

  assert.is(tracker.capacity, 6, "capacity should stay unchanged");
  assert.is(tracker.size, 0, "stale coordinates should be dropped on resize");
  assert.is(tracker.has(4), false);
});

test("resizing to a new capacity rebuilds the index space", () => {
  const tracker = new TileIndexTracker(2, 2);

  tracker.add(3);
  tracker.resize(3, 3);

  assert.is(tracker.capacity, 9, "capacity should follow the new dimensions");
  assert.is(tracker.size, 0, "stale coordinates should be dropped on resize");
  assert.is(tracker.has(3), false);
  assert.is(tracker.add(8), true, "the new index space should accept tiles");
  assert.is(tracker.add(9), false, "the new index space should reject overflow");
});

test("zero-sized trackers reject every index", () => {
  const tracker = new TileIndexTracker(0, 0);

  assert.is(tracker.capacity, 0);
  assert.is(tracker.add(0), false);
  assert.is(tracker.has(0), false);
  assert.is(tracker.size, 0);
  assert.equal([...tracker], [], "an empty tracker should iterate nothing");
});

test("iteration yields tracked indices in insertion order", () => {
  const tracker = new TileIndexTracker(3, 3);

  tracker.add(4);
  tracker.add(0);
  tracker.add(8);

  assert.equal([...tracker], [4, 0, 8]);
  assert.equal([...tracker.values()], [4, 0, 8]);

  const collected = [];

  for (const index of tracker) {
    collected.push(index);
  }

  assert.equal(
    collected,
    [4, 0, 8],
    "the tracker should stay iterable in a for..of loop",
  );
});

test("GridManager records dirty tiles through the tracker contract", async () => {
  const { default: GridManager } = await import("../src/grid/gridManager.js");

  class TestGridManager extends GridManager {
    init() {}
    consumeEnergy() {}
  }

  const gm = new TestGridManager(3, 3, {
    eventManager: { activeEvents: [] },
    stats: {
      onDeath() {},
      onBirth() {},
    },
    ctx: {},
    cellSize: 1,
  });

  gm.markEnergyDirty(1, 1, { radius: 1 });

  assert.is(
    gm.energyDirtyTiles.size,
    9,
    "a radius of one should cover the whole 3x3 neighbourhood",
  );
  assert.equal(
    [...gm.energyDirtyTiles].sort((a, b) => a - b),
    [0, 1, 2, 3, 4, 5, 6, 7, 8],
  );

  gm.energyDirtyTiles.clear();
  gm.markEnergyDirty(0, 0, { radius: 1 });

  assert.equal(
    [...gm.energyDirtyTiles].sort((a, b) => a - b),
    [0, 1, 3, 4],
    "neighbours outside the grid should be skipped",
  );

  gm.energyDirtyTiles.clear();
  gm.markEnergyDirty(1, 1);

  assert.equal(
    [...gm.energyDirtyTiles],
    [4],
    "a mark without a radius should only touch the tile",
  );

  gm.markEnergyDirty(1, 1, { radius: 1 });

  assert.is(
    gm.energyDirtyTiles.size,
    9,
    "re-marking the same neighbourhood should not duplicate entries",
  );

  gm.energyDirtyTiles.clear();

  assert.is(gm.energyDirtyTiles.size, 0, "clearing should release every dirty tile");
});
