import { assert, test } from "#tests/harness";
import TileIndexTracker from "../src/grid/tileIndexTracker.js";

test("constructor derives capacity from rows and cols", () => {
  const tracker = new TileIndexTracker(2, 3);

  assert.is(tracker.capacity, 6);
  assert.is(tracker.size, 0);
});

test("constructor tolerates missing/invalid dimensions", () => {
  const empty = new TileIndexTracker();

  assert.is(empty.capacity, 0);
  assert.is(empty.add(0), false);
  assert.is(empty.has(0), false);

  const floored = new TileIndexTracker(2.9, 3.1);

  assert.is(floored.capacity, 6);
});

test("add inserts new indices and rejects duplicates within the same revision", () => {
  const tracker = new TileIndexTracker(2, 2);

  assert.is(tracker.add(0), true);
  assert.is(tracker.add(0), false, "re-adding the same index is a no-op");
  assert.is(tracker.add(3), true);
  assert.is(tracker.size, 2);
});

test("add rejects indices outside the valid bounds", () => {
  const tracker = new TileIndexTracker(2, 2);

  assert.is(tracker.add(-1), false);
  assert.is(
    tracker.add(4),
    false,
    "capacity is rows * cols = 4, so index 4 is out of range",
  );
  assert.is(tracker.add(1.5), false, "non-integer indices are rejected");
  assert.is(tracker.add(NaN), false);
  assert.is(tracker.size, 0);
});

test("has reflects current membership without mutating state", () => {
  const tracker = new TileIndexTracker(2, 2);

  tracker.add(2);

  assert.is(tracker.has(2), true);
  assert.is(tracker.has(0), false);
  assert.is(tracker.has(-1), false);
  assert.is(tracker.has(4), false);
  assert.is(tracker.size, 1, "has() must not add the index as a side effect");
});

test("clear empties the tracker and allows re-adding previously tracked indices", () => {
  const tracker = new TileIndexTracker(2, 2);

  tracker.add(0);
  tracker.add(1);
  tracker.clear();

  assert.is(tracker.size, 0);
  assert.is(tracker.has(0), false);
  assert.is(tracker.has(1), false);
  assert.is(tracker.add(0), true, "indices should be insertable again after clear");
  assert.is(tracker.size, 1);
});

test("iterates tracked indices in insertion order via both iteration protocols", () => {
  const tracker = new TileIndexTracker(2, 3);

  tracker.add(4);
  tracker.add(1);
  tracker.add(5);

  assert.equal([...tracker], [4, 1, 5]);
  assert.equal(Array.from(tracker.values()), [4, 1, 5]);
});

test("resize to a new dimension resets capacity, revision, and membership", () => {
  const tracker = new TileIndexTracker(2, 2);

  tracker.add(0);
  tracker.add(3);
  tracker.resize(3, 3);

  assert.is(tracker.capacity, 9);
  assert.is(tracker.size, 0);
  assert.is(tracker.has(0), false, "old indices are invalid after a capacity change");

  assert.is(
    tracker.add(8),
    true,
    "newly valid indices under the larger capacity can be added",
  );
  assert.is(tracker.add(3), true);
});

test("resize to the same dimensions clears membership without changing capacity", () => {
  const tracker = new TileIndexTracker(2, 2);

  tracker.add(0);
  tracker.add(1);
  tracker.resize(2, 2);

  assert.is(tracker.capacity, 4);
  assert.is(tracker.size, 0);
  assert.is(
    tracker.add(0),
    true,
    "indices are insertable again after a same-size resize",
  );
});

test("resize down to zero capacity rejects all further additions", () => {
  const tracker = new TileIndexTracker(2, 2);

  tracker.add(0);
  tracker.resize(0, 0);

  assert.is(tracker.capacity, 0);
  assert.is(tracker.size, 0);
  assert.is(tracker.add(0), false);
  assert.is(tracker.has(0), false);
});
