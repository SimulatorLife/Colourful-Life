import { assert, test } from "#tests/harness";
import { createRNG } from "../src/utils/math.js";

const simulationModulePromise = import("../src/main.js");

const SIMULATION_SEED = 1337;
const GRID_ROWS = 24;
const GRID_COLS = 24;
const REPRODUCTION_WINDOW_TICKS = 420;
const POST_COLLAPSE_TICKS = 180;

async function runSeededSimulation(seed, reproductionTicks) {
  const { createSimulation } = await simulationModulePromise;
  const simulation = createSimulation({
    headless: true,
    autoStart: false,
    config: { rows: GRID_ROWS, cols: GRID_COLS },
    rng: createRNG(seed),
  });

  try {
    const { engine, grid, stats } = simulation;

    simulation.stop();

    const updatesPerSecond = Math.max(
      1,
      engine.getStateSnapshot().updatesPerSecond ?? 60,
    );
    const delta = 1000 / updatesPerSecond;
    let timestamp = 0;

    timestamp += delta;
    assert.ok(
      simulation.tick(timestamp),
      "manual ticks should advance even while the engine is idle",
    );

    for (let index = 1; index < reproductionTicks; index += 1) {
      timestamp += delta;
      simulation.tick(timestamp);
    }

    const outcome = {
      births: stats.totals.births,
      population: grid.getLastSnapshot()?.population ?? 0,
    };

    grid.resetWorld();

    const birthsBeforeCollapse = stats.totals.births;

    for (let index = 0; index < POST_COLLAPSE_TICKS; index += 1) {
      timestamp += delta;
      simulation.tick(timestamp);
    }

    outcome.birthsBeforeCollapse = birthsBeforeCollapse;
    outcome.birthsAfterCollapse = stats.totals.births;
    outcome.populationAfterCollapse = grid.getLastSnapshot()?.population ?? 0;

    return outcome;
  } finally {
    simulation.destroy();
  }
}

test("auto-start controllers stay idle until they are started", async () => {
  const { createSimulation } = await simulationModulePromise;
  const simulation = createSimulation({
    headless: true,
    autoStart: false,
    config: { rows: GRID_ROWS, cols: GRID_COLS },
    rng: createRNG(SIMULATION_SEED),
  });

  try {
    const { engine } = simulation;

    assert.ok(
      !engine.isRunning,
      "auto-start controllers configured with autoStart=false should remain idle until started",
    );
    assert.is(
      engine.isPaused(),
      false,
      "auto-start controllers should inherit the default unpaused state when autoStart=false",
    );
  } finally {
    simulation.destroy();
  }
});

test("simulation relies on lineage reproduction after initial seeding", async () => {
  const outcome = await runSeededSimulation(SIMULATION_SEED, REPRODUCTION_WINDOW_TICKS);

  assert.ok(
    outcome.births > 0,
    "organisms should successfully reproduce during the stability window",
  );
  assert.ok(
    outcome.population > 0,
    "the reproducing population should survive the stability window",
  );

  assert.is(
    outcome.populationAfterCollapse,
    0,
    "empty worlds stay empty without reseeding",
  );
  assert.is(
    outcome.birthsAfterCollapse,
    outcome.birthsBeforeCollapse,
    "no new births should occur without living parents",
  );
});

test("seeded simulations replay identical outcomes", async () => {
  const first = await runSeededSimulation(SIMULATION_SEED, 120);
  const second = await runSeededSimulation(SIMULATION_SEED, 120);

  assert.equal(
    second,
    first,
    "replaying the same seed should reproduce identical simulation outcomes",
  );
});
