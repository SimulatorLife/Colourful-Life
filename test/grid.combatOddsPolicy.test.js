import { assert, test } from "#tests/harness";
import {
  computeCombatPower,
  resolveCombatIntensity,
  resolveCombatOdds,
  resolveTerritoryAdvantage,
} from "../src/grid/combatOddsPolicy.js";
import { approxEqual } from "./helpers/assertions.js";

function buildFighter({
  energy = 10,
  combatPower = 1,
  combatEdgeSharpness = 1,
  riskTolerance,
  recoveryRate,
} = {}) {
  const fighter = {
    energy,
    dna: {
      combatPower: () => combatPower,
      combatEdgeSharpness: () => combatEdgeSharpness,
    },
  };

  if (riskTolerance !== undefined) {
    fighter.dna.riskTolerance = () => riskTolerance;
  }

  if (recoveryRate !== undefined) {
    fighter.dna.recoveryRate = () => recoveryRate;
  }

  return fighter;
}

test("territory advantage rewards the denser combatant", () => {
  const advantage = resolveTerritoryAdvantage({
    attackerDensity: 0.8,
    defenderDensity: 0.2,
    densityEffectMultiplier: 1,
    territoryEdgeFactor: 0.4,
  });

  approxEqual(advantage, 0.6 * 0.4, 1e-9, "density delta scales by the edge factor");

  const reversed = resolveTerritoryAdvantage({
    attackerDensity: 0.2,
    defenderDensity: 0.8,
    densityEffectMultiplier: 1,
    territoryEdgeFactor: 0.4,
  });

  approxEqual(reversed, -advantage, 1e-9, "the advantage flips with the density delta");
});

test("territory advantage clamps density, effect, and factor inputs", () => {
  const clamped = resolveTerritoryAdvantage({
    attackerDensity: 5,
    defenderDensity: -3,
    densityEffectMultiplier: 1,
    territoryEdgeFactor: 0.5,
  });

  approxEqual(clamped, 1 * 0.5, 1e-9, "out-of-range densities clamp into 0..1");

  const cappedEffect = resolveTerritoryAdvantage({
    attackerDensity: 1,
    defenderDensity: 0,
    densityEffectMultiplier: 9,
    territoryEdgeFactor: 0.5,
  });

  approxEqual(
    cappedEffect,
    1 * 2 * 0.5,
    1e-9,
    "the density effect multiplier caps at 2",
  );

  const cappedFactor = resolveTerritoryAdvantage({
    attackerDensity: 1,
    defenderDensity: 0,
    densityEffectMultiplier: 1,
    territoryEdgeFactor: 4,
  });

  approxEqual(cappedFactor, 1, 1e-9, "the territory edge factor caps at 1");
});

test("combat power derives from energy and the DNA combat power trait", () => {
  approxEqual(computeCombatPower(buildFighter({ energy: 10 })), 10, 1e-9);
  approxEqual(
    computeCombatPower(buildFighter({ energy: 10, combatPower: 1.1 })),
    11,
    1e-9,
    "the DNA trait scales raw energy",
  );
});

test("even combatants resolve to an even fight", () => {
  const attacker = buildFighter();
  const defender = buildFighter();
  const odds = resolveCombatOdds({
    attacker,
    defender,
    attackerPower: computeCombatPower(attacker),
    defenderPower: computeCombatPower(defender),
  });

  approxEqual(odds.edge, 0, 1e-9, "even combatants produce no edge");
  approxEqual(odds.attackerWinChance, 0.5, 1e-9, "even combatants split the odds");
});

test("combat odds follow raw power", () => {
  const stronger = buildFighter({ energy: 12 });
  const weaker = buildFighter({ energy: 8 });
  const odds = resolveCombatOdds({
    attacker: stronger,
    defender: weaker,
    attackerPower: computeCombatPower(stronger),
    defenderPower: computeCombatPower(weaker),
  });

  assert.ok(odds.edge > 0, `the stronger attacker should gain edge (${odds.edge})`);
  assert.ok(
    odds.attackerWinChance > 0.5,
    `the stronger attacker should be favoured (${odds.attackerWinChance})`,
  );

  const reversed = resolveCombatOdds({
    attacker: weaker,
    defender: stronger,
    attackerPower: computeCombatPower(weaker),
    defenderPower: computeCombatPower(stronger),
  });

  approxEqual(reversed.edge, -odds.edge, 1e-9, "the edge mirrors when roles swap");
});

test("combat odds weigh trait differences", () => {
  const attacker = buildFighter({ riskTolerance: 0.9, recoveryRate: 0.7 });
  const defender = buildFighter({ riskTolerance: 0.1, recoveryRate: 0.3 });
  const odds = resolveCombatOdds({
    attacker,
    defender,
    attackerPower: 10,
    defenderPower: 10,
  });

  const expectedEdge = (0.9 - 0.1) * 0.2 + (0.7 - 0.3) * 0.15;

  approxEqual(
    odds.edge,
    expectedEdge,
    1e-9,
    "risk and resilience differences shift the edge",
  );
});

test("territorial context shifts the odds independently of traits", () => {
  const attacker = buildFighter();
  const defender = buildFighter();
  const base = resolveCombatOdds({
    attacker,
    defender,
    attackerPower: 10,
    defenderPower: 10,
  });
  const crowded = resolveCombatOdds({
    attacker,
    defender,
    attackerPower: 10,
    defenderPower: 10,
    attackerDensity: 0.9,
    defenderDensity: 0.1,
    densityEffectMultiplier: 1,
    combatTerritoryEdgeFactor: 0.5,
  });

  approxEqual(
    crowded.edge,
    base.edge + (0.9 - 0.1) * 0.5,
    1e-9,
    "the territory advantage adds to the edge",
  );
  assert.ok(
    crowded.attackerWinChance > base.attackerWinChance,
    "a territorial advantage favours the attacker",
  );
});

test("combat odds stay bounded and scale with DNA sharpness", () => {
  const attacker = buildFighter({ energy: 20 });
  const defender = buildFighter({ energy: 5 });
  const blunt = resolveCombatOdds({
    attacker,
    defender,
    attackerPower: computeCombatPower(attacker),
    defenderPower: computeCombatPower(defender),
    combatEdgeSharpness: 0.1,
  });
  const sharp = resolveCombatOdds({
    attacker,
    defender,
    attackerPower: computeCombatPower(attacker),
    defenderPower: computeCombatPower(defender),
    combatEdgeSharpness: 4,
  });

  assert.ok(
    sharp.attackerWinChance > blunt.attackerWinChance,
    `sharper DNA resolves more decisively (sharp=${sharp.attackerWinChance}, blunt=${blunt.attackerWinChance})`,
  );
  assert.ok(
    sharp.attackerWinChance <= 1 && blunt.attackerWinChance >= 0,
    "win chance stays within 0..1",
  );
  assert.ok(
    sharp.edge <= 0.95 && sharp.edge >= -0.95,
    `the edge stays within the allowed band (${sharp.edge})`,
  );
});

test("combat intensity derives from the odds verdict", () => {
  approxEqual(
    resolveCombatIntensity({ edge: 0, attackerWinChance: 0.5 }),
    0.5,
    1e-9,
    "an even fight reports the baseline intensity",
  );
  assert.ok(
    resolveCombatIntensity({ edge: 0.9, attackerWinChance: 0.95 }) > 1.2,
    "decisive fights report a higher intensity",
  );
  assert.is(
    resolveCombatIntensity({ edge: 5, attackerWinChance: 1 }),
    1.6,
    "intensity caps at the documented maximum",
  );
});
