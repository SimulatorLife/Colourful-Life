# Developer Guide

This guide captures the everyday practices for maintaining Colourful Life. It
complements the [architecture overview](architecture-overview.md) by focusing on
workflow, tooling, and documentation expectations. Treat it as the handbook for
day-to-day contributions—whether you are building new simulation features,
extending tests, or polishing docs. Start with the
[README quick start](../README.md#quick-start) to clone the project and launch
the dev server, then return here for the deeper workflow.

## Environment setup

1. Install Node.js 18.18.0 or newer. The included `.nvmrc` pins to 25.0.0—the version used in CI and profiling. Run `nvm use` (or `nvm install`) after cloning, or make sure your preferred Node 18+ runtime reports ≥ 18.18.0 via `node --version`.
2. Install dependencies with `pnpm install --frozen-lockfile`, then run `pnpm run prepare` once so Husky reinstalls Git hooks after a fresh clone or `.husky/` update.
3. Launch the Parcel dev server with `pnpm run dev` and open `http://localhost:1234`.
4. Keep a second terminal for feedback loops while you iterate. Reach for `pnpm run lint`, `pnpm run format:check`, `pnpm run test:watch`, or `pnpm test -- path/to/file.test.js` as needed, then finish with `pnpm run check` before committing. The command chains linting, formatting verification, the energy benchmark, and the Node.js test suites—mirroring the loop described in the [README quick start](../README.md#quick-start).
5. If Parcel stalls, inspect the cleanup plan with `pnpm run clean -- --dry-run`, then rerun `pnpm run clean` to clear `dist/` and `.parcel-cache/` before restarting the dev server.

### Quality-of-life tips

- The in-app "Pause When Hidden" toggle starts disabled so long-running
  simulations continue evolving even when the browser tab loses focus. Re-enable
  it from the Simulation Controls panel beneath the playback controls; the pause
  overlay now simply reminds you where to find the toggle when autopause kicks
  in.
- Adjust the "Dashboard Refresh Interval" slider under Simulation Controls →
  **Dashboard Refresh** to tune how often the leaderboard and analytics
  dashboard request fresh data without digging through individual metric panes.
- The Evolution Insights dashboard surfaces a Simulation Clock at the top of
  the metrics feed, reporting both simulated time and the aggregate tick count
  for easy pacing comparisons.
- Parcel performs hot module replacement during development. Use
  `pnpm run build` when you need a fresh production bundle in `dist/` for manual
  verification or publishing. Refer back to the
  [README quick start](../README.md#quick-start) whenever you onboard a new environment, and skim the [Key scripts and commands table](../README.md#key-scripts-and-commands) for a refresher on profiling and publishing helpers.

## Coding standards

- Follow the existing module structure. Simulation logic belongs in `src/`,
  documentation in `docs/`, tests in `test/`, and profiling scripts in
  `scripts/`.
- Uphold the simulation laws, including energy exclusivity—tiles with residents must never track stored energy, so new behaviour
  should drain or reroute reserves when a cell occupies a coordinate.
- Rely on the root `package.json` for module settings; nested manifests inside
  `src/` or other subdirectories are unnecessary and should be removed when
  discovered.
- Prefer pure functions for deterministic systems. Stateful helpers (e.g.
  `Stats`) should surface clear methods for mutation.
- Avoid adding new dependencies unless they are lightweight and Parcel
  compatible. When introducing one, update `package.json` and justify it in the
  PR description.
- Keep functions focused. If a helper exceeds ~80 lines or multiple
  responsibilities, consider splitting it into composable units.
- Use descriptive naming. Reflect the intent of behaviours—e.g.
  `accumulateEventModifiers` instead of `applyEvents`. When profiling identifies
  energy updates as a hotspot, reuse the helper's `result` buffer (and, when it
  is safe to do so, disable applied-event collection via
  `collectAppliedEvents: false`) to avoid unnecessary allocations inside tight
  simulation loops.

## Tooling

- **Format** — Run `pnpm run format`, `pnpm run format:check`, or `pnpm run format:workflows` to apply Prettier across source, documentation, configuration files, and GitHub workflows.
- **Lint** — Use `pnpm run lint` / `pnpm run lint:fix` to enforce the ESLint ruleset and apply safe autofixes.
- **Check** — Use `pnpm run check` before committing to chain linting, formatting verification, and tests.
- **Tests** — Execute `pnpm test` to run the Node.js test suites without profiling overhead. Run `pnpm run benchmark` when performance measurements are needed. Focused suites live beside their target modules under `test/`, and the runner accepts paths, directories, and flags such as `-- --watch`, `--watch`, `--watchAll`, or `--runTestsByPath` (append them after `--` when calling through pnpm scripts).
- **Profiling** — Run `pnpm run benchmark` (alias for `node scripts/profile-energy.mjs`) with `PERF_ROWS`, `PERF_COLS`, `PERF_WARMUP`, `PERF_ITERATIONS`, and `PERF_CELL_SIZE` to benchmark the energy preparation loop. The script also seeds a high-density `SimulationEngine` and reports a `simulationBenchmark` block you can tune via `PERF_SIM_ROWS`, `PERF_SIM_COLS`, `PERF_SIM_WARMUP`, `PERF_SIM_ITERATIONS`, `PERF_SIM_UPS`, `PERF_SIM_CELL_SIZE`, `PERF_SIM_DENSITY`, and `PERF_SIM_SEED` to reproduce CI runs or stress-test new optimizations. For subsystem-specific profiling, `node scripts/profile-density-cache.mjs` measures the cached density grid lookups in `GridManager`, and `node scripts/profile-trait-aggregation.mjs` reports average timings for the stats trait aggregation pipeline so telemetry changes stay lightweight. Set `PERF_SIM_DECISION_TELEMETRY=1` to include diagnostic traces; the default `0` benchmarks the compact-learning production path.
- **Cache reset** — Use `pnpm run clean` to clear `dist/` and `.parcel-cache/` when Parcel hot reloads become inconsistent.
- **Hooks** — Run `pnpm run prepare` to reinstall Husky hooks after cloning or whenever `.husky/` contents change.

Always run the formatter and linter before committing. Execute `pnpm test` when
changing simulation logic, utilities, UI behaviour, or configuration that can
affect runtime outcomes, and finish with `pnpm run check` to ensure nothing was
missed.

## Publishing builds

When you want to share a playable build without exposing the private source, follow the [`docs/public-hosting.md`](public-hosting.md) workflow. It walks through creating a public repository, wiring a publishing remote, and invoking `pnpm run deploy:public`/`./scripts/publish-public-build.sh` so GitHub Pages (or any static host) receives the latest compiled assets.

### Performance budgets

- `pnpm test` exercises `test/performance.profile-energy.test.js`, which parses
  `scripts/profile-energy.mjs` output. The suite fails if energy preparation
  exceeds roughly **5 ms per tick** or if the seeded `SimulationEngine`
  surpasses **140 ms per tick** under the standard CI configuration
  (24×24 grid, 70 % density). When a regression trips the threshold, re-run the
  script locally with the same environment variables to compare `msPerTick`
  values, dig into the `simulationBenchmark` payload, and capture before/after
  numbers for the pull request discussion.
- A worst-case stress pass that fills a 96×96 grid to 98 % occupancy
  (`PERF_ROWS=96 PERF_COLS=96 PERF_SIM_DENSITY=0.98 PERF_INCLUDE_SIM=1`)
  currently reports ~**0.66 ms** per energy tick and ~**945 ms** per simulated
  frame (20 tick sample). Use the JSON payload emitted by
  `scripts/profile-energy.mjs` as the source of truth when comparing future
  pooling or streaming experiments.

## Configuration overrides

`src/config.js` centralises the environment knobs surfaced to players and
automation. Set them before launching the dev server or headless scripts to
change behaviour without touching source:

**Energy and density**

- `COLOURFUL_LIFE_MAX_TILE_ENERGY` adjusts the per-tile energy ceiling. Use it to
  explore more generous or harsher energy caps in both browser and headless
  runs.
- `COLOURFUL_LIFE_ENERGY_REGEN_RATE` overrides the baseline regeneration rate
  applied to each tile before density penalties and events apply.
- `COLOURFUL_LIFE_ENERGY_DIFFUSION_RATE` controls how much energy diffuses to
  neighbouring tiles every tick. Non-finite or out-of-range values fall back to
  the default resolved in `src/config.js` so browser and headless runs stay in
  sync.
- `COLOURFUL_LIFE_ENERGY_SPARSE_SCAN_RATIO` flips the energy preparation loop to
  the sparse dirty-tile path once the fraction of dirty tiles drops below the
  configured ratio, letting you bias runs toward lighter or fuller scans without
  editing source.
- `COLOURFUL_LIFE_DENSITY_RADIUS` widens or narrows the neighbourhood sampled
  when computing local crowding. Larger radii make density feedback smoother at
  the cost of extra per-tick work.
- `COLOURFUL_LIFE_REGEN_DENSITY_PENALTY` tunes how strongly crowding suppresses
  regeneration. Set it to `0` to disable the penalty entirely, keep the default
  `0.39` to preserve the shipped balance, or push it toward `1` for the
  harshest crowding impact the engine allows.
- `COLOURFUL_LIFE_CONSUMPTION_DENSITY_PENALTY` controls the harvesting tax
  organisms pay on packed tiles so you can reward cooperation or sharpen
  competition.

**Lifecycle and territory**

- `COLOURFUL_LIFE_DECAY_RETURN_FRACTION` determines how much energy corpses
  return to nearby tiles as they decompose.
- `COLOURFUL_LIFE_DECAY_IMMEDIATE_SHARE` sets the fraction of that recycled
  energy that splashes into neighbouring tiles on the same tick instead of
  smouldering in the decay reservoir.
- `COLOURFUL_LIFE_DECAY_RELEASE_BASE` establishes the minimum amount of energy a
  decay reservoir releases whenever it yields resources back to the grid.
- `COLOURFUL_LIFE_DECAY_RELEASE_RATE` scales how aggressively decay reservoirs
  release stored energy each tick.
- `COLOURFUL_LIFE_DECAY_MAX_AGE` caps how long the decay reservoir persists
  before fully dissipating.
- `COLOURFUL_LIFE_COMBAT_TERRITORY_EDGE_FACTOR` tempers or emphasises territorial
  advantage in combat. Values outside 0–1 are clamped back to the default.

**Telemetry and dashboards**

- `config.leaderboardSize` (or
  `resolveSimulationDefaults({ leaderboardSize })`) controls how many organisms
  the telemetry stream surfaces to the Evolution Insights leaderboard. Values
  below zero clamp to zero so headless runs can disable the leaderboard entirely
  without rewriting the engine wiring.

**Neural activity and evolution**

- `COLOURFUL_LIFE_ACTIVITY_BASE_RATE` globally adjusts the baseline neural
  activity genomes inherit before DNA modifiers apply.
- `COLOURFUL_LIFE_MUTATION_CHANCE` raises or lowers the default mutation
  probability applied when genomes reproduce without an explicit DNA override.
- `COLOURFUL_LIFE_TRAIT_ACTIVATION_THRESHOLD` shifts the normalized cutoff the
  stats system uses when counting organisms as "active" for a trait.
- `COLOURFUL_LIFE_OFFSPRING_VIABILITY_BUFFER` scales how much surplus energy
  parents must stockpile beyond the strictest genome's demand before gestation
  begins.
- `COLOURFUL_LIFE_OFFSPRING_ENERGY_DEMAND_FRACTION` sets the fallback minimum
  energy fraction parents expect to invest when their DNA omits a dedicated
  accessor, keeping gestation pressure tunable without rewriting genome logic.
- `COLOURFUL_LIFE_REPRODUCTION_COOLDOWN_BASE` establishes the global floor on
  how many ticks parents must rest between births. The simulation now stretches
  or relaxes the actual cooldown based on parental energy investment,
  resilience genes, and environmental pressure, so this override bounds the
  minimum while the emergent system still honours genome-preferred delays.

**Fitness scoring**

The leaderboard score in [`src/stats/fitness.js`](../src/stats/fitness.js) blends
combat record, offspring, energy, survival, mating quality, and exploration
pressure. Each term is scaled by a named weight so deployments can decide what
"fitness" rewards without rewriting the formula:

- `COLOURFUL_LIFE_FITNESS_COMBAT_WEIGHT` scales the won-minus-lost fight
  record.
- `COLOURFUL_LIFE_FITNESS_OFFSPRING_WEIGHT` scales the offspring count.
- `COLOURFUL_LIFE_FITNESS_ENERGY_WEIGHT` scales stored energy relative to the
  tile cap.
- `COLOURFUL_LIFE_FITNESS_SURVIVAL_WEIGHT` scales age relative to the encoded
  lifespan.
- `COLOURFUL_LIFE_FITNESS_DIVERSITY_WEIGHT` scales the reward for diverse
  mating.
- `COLOURFUL_LIFE_FITNESS_ADAPTABILITY_WEIGHT` scales the reward for
  successful mating attempts.
- `COLOURFUL_LIFE_FITNESS_COMPLEMENT_BASE_WEIGHT` and
  `COLOURFUL_LIFE_FITNESS_COMPLEMENT_DIVERSITY_WEIGHT` set the baseline and
  diversity-scaled credit for complementary mating.
- `COLOURFUL_LIFE_FITNESS_SIMILARITY_PENALTY_WEIGHT`,
  `COLOURFUL_LIFE_FITNESS_MONOTONY_PENALTY_WEIGHT`, and
  `COLOURFUL_LIFE_FITNESS_COMPLEMENT_PENALTY_WEIGHT` scale the mating
  penalties.
- `COLOURFUL_LIFE_FITNESS_OPPORTUNITY_ALIGNMENT_BASE_WEIGHT`,
  `COLOURFUL_LIFE_FITNESS_OPPORTUNITY_ALIGNMENT_DIVERSITY_WEIGHT`, and
  `COLOURFUL_LIFE_FITNESS_OPPORTUNITY_ALIGNMENT_PRESSURE_WEIGHT` scale the
  reward for acting on diversity opportunities.
- `COLOURFUL_LIFE_FITNESS_OPPORTUNITY_NEGLECT_BASE_WEIGHT` and
  `COLOURFUL_LIFE_FITNESS_OPPORTUNITY_NEGLECT_PRESSURE_WEIGHT` scale the
  penalty for neglecting those opportunities.
- `COLOURFUL_LIFE_FITNESS_EXPLORATION_BASE_WEIGHT`,
  `COLOURFUL_LIFE_FITNESS_EXPLORATION_DIVERSITY_WEIGHT`, and
  `COLOURFUL_LIFE_FITNESS_EXPLORATION_COMPLEMENT_WEIGHT` scale the exploration
  reward applied under opportunity pressure.

Negative or non-finite overrides fall back to the defaults published in
`DEFAULT_FITNESS_WEIGHTS`. Programmatic consumers can resolve the same weights
with `resolveFitnessWeights(env)` and pass them straight into
`computeFitness(cell, maxTileEnergy, weights)`; omitted or invalid entries in
that object fall back to the defaults.

Non-finite or out-of-range values are ignored and fall back to the defaults
resolved in [`src/config.js`](../src/config.js). Overlays pull the sanitised
values so UI telemetry reflects whichever configuration is active. The README's
[configuration overview](../README.md#configuration-overrides) lists the same
variables for quick reference during onboarding.

## UI layout options

- `ui.layout.deathBreakdownMaxEntries` controls how many individual death causes
  the life event dashboard lists before folding the remainder into an "Other"
  bucket. Non-positive or non-numeric values fall back to the default of 4.
- `ui.layout.deathCauseColors` overrides the life event dashboard palette. Keys
  map to death cause identifiers (case-insensitive) and values accept any CSS
  color string. Unrecognized or empty values fall back to the default theme.

## Documentation conventions

- Keep the README and architecture documents aligned with the current module
  layout. Update them when adding or removing systems.
- Refresh the README's headless usage section and architecture notes when
  `createSimulation`, environment adapters, or UI mounting behaviour change so
  embedding guidance stays accurate.
- Prefer short, focused sections. Link to source files (e.g.
  ``[`src/grid/gridManager.js`](../src/grid/gridManager.js)``) when detailing
  behaviour so readers can dive deeper.
- Use JSDoc for exported functions and classes. Include parameter types,
  default values, return shapes, and noteworthy side effects. Internal helper
  functions should still carry brief comments when behaviour is non-obvious.
- When adding a new module or exported helper, mirror the existing JSDoc style
  and ensure every export (function, class, constant map) carries a concise
  description so contributors can consume it without scanning implementation
  details.
- Overlay utilities in [`src/ui/overlays.js`](../src/ui/overlays.js) describe
  their canvas options via JSDoc; follow the same pattern when extending the
  overlay pipeline so rendering hooks remain self-documenting.
- Periodically audit for missing docstrings by searching for `export function`
  / `export default` declarations. Add coverage before shipping changes so the
  codebase remains self-explanatory.
- When deprecating behaviour, call it out explicitly in the relevant docs and
  add TODOs that reference follow-up issues where appropriate.
- Inline comments should explain **why** code exists, not rephrase what it
  already does.
- Keep [`CHANGELOG.md`](../CHANGELOG.md) updated whenever behaviour changes,
  tooling is added, or migration steps are required.

## Testing expectations

- Unit tests live under `test/` and run with the built-in
  [Node.js test runner](https://nodejs.org/api/test.html). Create new suites
  when broad systems are introduced and extend existing ones for regressions.
- Simulation changes should document the manual and automated checks performed.
  Include a summary in the PR body and ensure the final commit message captures
  the intent.
- Avoid deleting tests unless the covered behaviour has been removed from the
  product. When refactoring, keep or update the assertions.
- Prefer deterministic randomness in tests using `createRNG` from
  [`src/utils/math.js`](../src/utils/math.js) to keep outcomes reproducible.

## Helpful scripts

- `pnpm run clean` — Clear Parcel caches when dev servers behave strangely.
- `pnpm run benchmark` — Profile the energy preparation loop with configurable
  grid sizes and SimulationEngine samples; combine with `PERF_*` variables to
  reproduce CI runs.
- `node scripts/profile-density-cache.mjs` — Sample cached density lookups across
  tens of thousands of grid queries to validate the density grid optimisation.
- `node scripts/profile-trait-aggregation.mjs` — Benchmark the Stats trait
  aggregation helpers so dashboard updates remain lightweight after changes.
- `node scripts/profile-zone-filter.mjs` — Measure the optimised reproduction zone candidate filter used by `ReproductionZonePolicy.filterSpawnCandidates`.
- `pnpm run deploy:public` — Publish the latest production build to a public
  repository. See [`docs/public-hosting.md`](public-hosting.md) for setup
  details.

## Support

If you are blocked or discover ambiguous behaviour, document the uncertainty in
your PR description. Reviewers can then help resolve the gap while preserving a
clear historical record.
