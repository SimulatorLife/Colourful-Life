import {
  DEFAULT_FITNESS_WEIGHTS,
  FITNESS_WEIGHTS,
  MAX_TILE_ENERGY,
} from "../config.js";
import { clamp } from "../utils/math.js";

function resolveMaxTileEnergy(candidate) {
  if (Number.isFinite(candidate) && candidate > 0) {
    return candidate;
  }

  return MAX_TILE_ENERGY;
}

/**
 * Merges caller-supplied fitness weights over the shipped defaults so partial
 * overrides stay usable and invalid values never poison the score.
 *
 * @param {Record<string, unknown> | null | undefined} candidate - Weight
 *   overrides keyed by the names published in
 *   {@link DEFAULT_FITNESS_WEIGHTS}.
 * @returns {Readonly<Record<string, number>>} Effective fitness weights.
 */
function mergeFitnessWeights(candidate) {
  if (!candidate || typeof candidate !== "object") {
    return FITNESS_WEIGHTS;
  }

  const merged = { ...DEFAULT_FITNESS_WEIGHTS };

  for (const key of Object.keys(DEFAULT_FITNESS_WEIGHTS)) {
    const value = Number(candidate[key]);

    if (Number.isFinite(value) && value >= 0) {
      merged[key] = value;
    }
  }

  return merged;
}

/**
 * Calculates the leaderboard fitness score for a cell.
 *
 * Fitness blends combat results, offspring count, relative energy, and
 * age-based survival so the leaderboard highlights organisms that thrive across
 * multiple dimensions instead of a single metric.
 *
 * @param {import("../cell.js").default} cell - Cell being evaluated.
 * @param {number} [maxTileEnergy] - Optional override for the maximum tile
 *   energy. Falls back to {@link MAX_TILE_ENERGY} when omitted.
 * @param {Record<string, number>} [weights=FITNESS_WEIGHTS] - Optional
 *   override for the scoring weights. Missing or invalid entries fall back to
 *   the defaults resolved in `src/config.js`.
 * @returns {number} Fitness score used by the leaderboard.
 */
export function computeFitness(cell, maxTileEnergy, weights = FITNESS_WEIGHTS) {
  const maxEnergy = resolveMaxTileEnergy(maxTileEnergy);
  const scoring = weights === FITNESS_WEIGHTS ? weights : mergeFitnessWeights(weights);

  const fights = (cell.fightsWon - cell.fightsLost) * scoring.combat;
  const offspring = (cell.offspring || 0) * scoring.offspring;
  const energyShare = maxEnergy > 0 ? (cell.energy / maxEnergy) * scoring.energy : 0;
  const survival = cell.lifespan ? (cell.age / cell.lifespan) * scoring.survival : 0;

  const attempts = Number.isFinite(cell.matingAttempts)
    ? Math.max(0, cell.matingAttempts)
    : 0;
  const successes = Number.isFinite(cell.matingSuccesses)
    ? Math.max(0, cell.matingSuccesses)
    : 0;
  const diversitySum = Number.isFinite(cell.diverseMateScore)
    ? Math.max(0, cell.diverseMateScore)
    : 0;
  const complementSum = Number.isFinite(cell.complementaryMateScore)
    ? Math.max(0, cell.complementaryMateScore)
    : 0;
  const penaltySum = Number.isFinite(cell.similarityPenalty)
    ? Math.max(0, cell.similarityPenalty)
    : 0;
  const monotonySum = Number.isFinite(cell.strategyPenalty)
    ? Math.max(0, cell.strategyPenalty)
    : 0;

  const successRate = attempts > 0 ? successes / attempts : 0;
  const diversityRate = successes > 0 ? diversitySum / successes : 0;
  const complementRate = successes > 0 ? complementSum / successes : 0;
  const penaltyRate = attempts > 0 ? Math.min(1, penaltySum / attempts) : 0;
  const monotonyRate = attempts > 0 ? Math.min(1, monotonySum / attempts) : 0;
  const opportunitySamples = Number.isFinite(cell.diversityOpportunitySamples)
    ? Math.max(0, cell.diversityOpportunitySamples)
    : 0;
  const opportunityAlignmentSum = Number.isFinite(
    cell.diversityOpportunityAlignmentScore,
  )
    ? Math.max(0, cell.diversityOpportunityAlignmentScore)
    : 0;
  const opportunityNeglectSum = Number.isFinite(cell.diversityOpportunityNeglectScore)
    ? Math.max(0, cell.diversityOpportunityNeglectScore)
    : 0;

  const opportunityAlignmentRate =
    opportunitySamples > 0 ? opportunityAlignmentSum / opportunitySamples : 0;
  const opportunityNeglectRate =
    opportunitySamples > 0
      ? Math.min(1, opportunityNeglectSum / opportunitySamples)
      : 0;
  const opportunityPressure =
    attempts > 0 ? clamp(Math.min(1, opportunitySamples / attempts), 0, 1) : 0;

  const diversityBonus = diversityRate * scoring.diversity;
  const adaptabilityBonus = successRate * scoring.adaptability;
  const complementBonus =
    complementRate *
    (scoring.complementBase + diversityRate * scoring.complementDiversity);
  const similarityDrag = penaltyRate * scoring.similarityPenalty;
  const monotonyDrag = monotonyRate * scoring.monotonyPenalty;
  const complementDrag = (1 - complementRate) * penaltyRate * scoring.complementPenalty;
  const opportunityBonus =
    opportunityAlignmentRate *
    (scoring.opportunityAlignmentBase +
      diversityRate * scoring.opportunityAlignmentDiversity +
      opportunityPressure * scoring.opportunityAlignmentPressure);
  const opportunityDrag =
    opportunityNeglectRate *
    (scoring.opportunityNeglectBase +
      opportunityPressure * scoring.opportunityNeglectPressure);
  const explorationBonus =
    opportunityPressure *
    (scoring.explorationBase +
      diversityRate * scoring.explorationDiversity +
      complementRate * scoring.explorationComplement);

  return (
    fights +
    offspring +
    energyShare +
    survival +
    diversityBonus +
    adaptabilityBonus +
    complementBonus -
    similarityDrag -
    monotonyDrag -
    complementDrag +
    opportunityBonus -
    opportunityDrag +
    explorationBonus
  );
}
