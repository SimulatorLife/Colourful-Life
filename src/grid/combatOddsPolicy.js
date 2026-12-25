import { clamp, clamp01 } from "../utils/math.js";
import {
  COMBAT_EDGE_SHARPNESS_DEFAULT,
  COMBAT_TERRITORY_EDGE_FACTOR,
} from "../config.js";

/**
 * Combat odds policy.
 *
 * The rules that decide *who wins a fight and how likely it is* live here,
 * away from the interaction mechanism that carries the fight out (energy
 * drain, cell removal, relocation, bookkeeping). Keeping the two apart lets
 * the policy be evaluated in isolation — no grid, no adapter, no side
 * effects — while {@link InteractionSystem} only has to apply the verdict.
 *
 * The policy reads three families of inputs:
 * - raw combat power derived from the combatants' energy and DNA traits,
 * - trait differences (risk tolerance, recovery rate) between the combatants,
 * - territorial context, i.e. the local densities around both fighters.
 *
 * Every value is a pure function of its arguments: the module never mutates
 * cells, never reads the grid, and never rolls randomness.
 */

function resolveCombatSharpness(cell) {
  const fn = cell?.dna?.combatEdgeSharpness;

  if (typeof fn !== "function") return 1;

  const value = Number(fn.call(cell?.dna));

  if (!Number.isFinite(value)) return 1;

  return clamp(value, 0.25, 4);
}

function resolveCombatTrait(cell, traitName, fallback = 0.5) {
  if (cell && typeof cell.resolveTrait === "function") {
    const dynamic = cell.resolveTrait(traitName);

    if (Number.isFinite(dynamic)) {
      return clamp01(dynamic);
    }
  }

  const trait = cell?.dna?.[traitName];

  if (typeof trait !== "function") return fallback;

  const value = Number(trait.call(cell.dna));

  if (!Number.isFinite(value)) return fallback;

  return clamp01(value);
}

/**
 * Computes the raw combat power of an organism from its remaining energy and
 * its DNA-derived combat power trait.
 *
 * @param {{energy?: number, dna?: {combatPower?: () => number}}} cell - Combatant.
 * @returns {number} Combat power before the odds policy weighs it.
 */
export function computeCombatPower(cell) {
  const modifier = cell?.dna?.combatPower?.() ?? 1;

  return cell?.energy * modifier;
}

/**
 * Converts the density context around both fighters into a signed territorial
 * advantage for the attacker. Positive values mean the attacker fights from a
 * denser neighbourhood than the defender.
 *
 * @param {{
 *   attackerDensity?: number,
 *   defenderDensity?: number,
 *   densityEffectMultiplier?: number,
 *   territoryEdgeFactor?: number,
 * }} [params] - Territorial context, already resolved by the caller.
 * @returns {number} Signed advantage in the `[-2, 2]` range favoring the
 *   attacker when positive.
 */
export function resolveTerritoryAdvantage({
  attackerDensity = 0,
  defenderDensity = 0,
  densityEffectMultiplier = 1,
  territoryEdgeFactor = COMBAT_TERRITORY_EDGE_FACTOR,
} = {}) {
  const densityDelta = clamp(
    clamp01(attackerDensity) - clamp01(defenderDensity),
    -1,
    1,
  );
  const effect = Number.isFinite(densityEffectMultiplier) ? densityEffectMultiplier : 1;
  const edgeFactor = Number.isFinite(territoryEdgeFactor)
    ? clamp(territoryEdgeFactor, 0, 1)
    : COMBAT_TERRITORY_EDGE_FACTOR;

  return densityDelta * clamp(effect, 0, 2) * edgeFactor;
}

/**
 * Evaluates the combat odds for a pair of fighters.
 *
 * The verdict blends raw power, trait differences, and territorial advantage
 * into a single edge, then maps that edge through a logistic curve scaled by
 * the combatants' DNA sharpness so decisive fights resolve with high
 * confidence. The logistic output keeps probabilities bounded while the `edge`
 * field reports the pre-logistic combined advantage for telemetry consumers.
 *
 * @param {{
 *   attacker?: object,
 *   defender?: object,
 *   attackerPower?: number,
 *   defenderPower?: number,
 *   attackerDensity?: number,
 *   defenderDensity?: number,
 *   densityEffectMultiplier?: number,
 *   combatEdgeSharpness?: number,
 *   combatTerritoryEdgeFactor?: number,
 * }} [params] - Combatants plus optional environmental context.
 * @returns {{attackerWinChance: number, edge: number}} Odds summary where
 *   `attackerWinChance` is normalized to `[0, 1]`.
 */
export function resolveCombatOdds({
  attacker,
  defender,
  attackerPower,
  defenderPower,
  attackerDensity = 0,
  defenderDensity = 0,
  densityEffectMultiplier,
  combatEdgeSharpness = COMBAT_EDGE_SHARPNESS_DEFAULT,
  combatTerritoryEdgeFactor = COMBAT_TERRITORY_EDGE_FACTOR,
} = {}) {
  const totalPower = Math.abs(attackerPower) + Math.abs(defenderPower);
  const baseEdge =
    totalPower > 0 ? clamp((attackerPower - defenderPower) / totalPower, -1, 1) : 0;
  const riskEdge =
    (resolveCombatTrait(attacker, "riskTolerance") -
      resolveCombatTrait(defender, "riskTolerance")) *
    0.2;
  const resilienceEdge =
    (resolveCombatTrait(attacker, "recoveryRate") -
      resolveCombatTrait(defender, "recoveryRate")) *
    0.15;
  const territoryFactor = Number.isFinite(combatTerritoryEdgeFactor)
    ? clamp(combatTerritoryEdgeFactor, 0, 1)
    : COMBAT_TERRITORY_EDGE_FACTOR;
  const territoryEdge = resolveTerritoryAdvantage({
    attackerDensity,
    defenderDensity,
    densityEffectMultiplier,
    territoryEdgeFactor: territoryFactor,
  });
  const combinedEdge = clamp(
    baseEdge + riskEdge + resilienceEdge + territoryEdge,
    -0.95,
    0.95,
  );
  const baseSharpness = Number.isFinite(combatEdgeSharpness)
    ? combatEdgeSharpness
    : COMBAT_EDGE_SHARPNESS_DEFAULT;
  const attackerSharpness = resolveCombatSharpness(attacker);
  const defenderSharpness = resolveCombatSharpness(defender);
  const dnaScale = clamp((attackerSharpness + defenderSharpness) / 2, 0.1, 5);
  const logisticInput = combinedEdge * baseSharpness * dnaScale;
  const attackerWinChance = clamp01(1 / (1 + Math.exp(-logisticInput)));

  return { attackerWinChance, edge: combinedEdge };
}

/**
 * Scores how hard a fight was, derived purely from the odds verdict. Callers
 * use the score for bookkeeping and telemetry, so it belongs with the policy
 * that produced the verdict rather than with the mechanism applying it.
 *
 * @param {{edge?: number, attackerWinChance?: number}} [odds] - Odds summary.
 * @returns {number} Intensity score in the `[0, 1.6]` range.
 */
export function resolveCombatIntensity({ edge = 0, attackerWinChance = 0.5 } = {}) {
  return clamp(0.5 + Math.abs(edge) * 0.9 + Math.abs(attackerWinChance - 0.5), 0, 1.6);
}
