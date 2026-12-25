import { clamp, clamp01 } from "../utils/math.js";
import { resolveCellColor } from "../utils/cell.js";
import { createInteractionAdapter } from "./interactionAdapterRegistry.js";
import {
  computeCombatPower,
  resolveCombatIntensity,
  resolveCombatOdds,
} from "./combatOddsPolicy.js";
import { COMBAT_TERRITORY_EDGE_FACTOR } from "../config.js";

function asFiniteCoordinate(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Picks the first available row/column pair, preferring the `preferred`
 * location and only falling back when coordinates are missing or non-finite.
 * The helper keeps intent explicit at call sites so complex movement flows
 * highlight where we gracefully degrade to historical coordinates.
 */
function pickCoordinatesWithFallback(preferred, fallback = null) {
  const primaryRow = asFiniteCoordinate(preferred?.row);
  const primaryCol = asFiniteCoordinate(preferred?.col);
  const fallbackRow = asFiniteCoordinate(fallback?.row);
  const fallbackCol = asFiniteCoordinate(fallback?.col);

  return {
    row: primaryRow ?? fallbackRow,
    col: primaryCol ?? fallbackCol,
  };
}

function getAdapterCell(adapter, row, col) {
  return adapter?.getCell?.(row, col) ?? null;
}

function clearAdapterCell(adapter, row, col) {
  if (!adapter) return null;

  if (typeof adapter.removeCell === "function") {
    return adapter.removeCell(row, col);
  }

  const existing = adapter?.getCell?.(row, col) ?? null;

  if (typeof adapter.setCell === "function") {
    adapter.setCell(row, col, null);
  }

  return existing;
}

function placeAdapterCell(adapter, row, col, cell) {
  adapter?.setCell?.(row, col, cell);
}

function resolveAdapterOccupant(adapter, location, fallback = location?.cell ?? null) {
  if (!adapter) return null;

  const { row, col } = pickCoordinatesWithFallback(location, fallback);

  if (row == null || col == null) {
    return null;
  }

  const cell = getAdapterCell(adapter, row, col);

  return cell ? { cell, row, col } : null;
}

function computeAgeEnergyScale(cell) {
  return typeof cell?.ageEnergyMultiplier === "function"
    ? cell.ageEnergyMultiplier(1)
    : 1;
}

function computeFightCost(cell) {
  const baseCost =
    typeof cell?.dna?.fightCost === "function" ? cell.dna.fightCost() : 0;

  return baseCost * computeAgeEnergyScale(cell);
}

function resolveCombatDensity(adapter, row, col, densityGrid) {
  if (!adapter) return 0;

  return clamp01(adapter.densityAt?.(row, col, { densityGrid }) ?? 0);
}

function subtractEnergy(cell, amount) {
  if (!cell) return;

  const current = typeof cell.energy === "number" ? cell.energy : Number.NaN;

  cell.energy = Math.max(0, current - amount);
}

function applyFightCost(cell) {
  if (!cell) return 0;

  const cost = computeFightCost(cell);

  subtractEnergy(cell, cost);

  return cost;
}

function recordFight(stats, winner, loser, context = {}) {
  stats?.onFight?.();

  const deathHandled = Boolean(context.deathHandled);

  if (!deathHandled && stats?.onDeath && loser) {
    stats.onDeath({
      cell: loser,
      row: Number.isFinite(context.loserRow) ? context.loserRow : loser.row,
      col: Number.isFinite(context.loserCol) ? context.loserCol : loser.col,
      cause: "combat",
      intensity: context.intensity,
      opponentColor: context.opponentColor,
      winChance: context.winChance,
    });
  }

  if (winner) {
    winner.fightsWon = (winner.fightsWon || 0) + 1;
    winner.experienceInteraction?.({
      type: "fight",
      outcome: "win",
      partner: loser,
      kinship: clamp(context.kinship ?? 0, 0, 1),
      energyDelta: Number.isFinite(context.winnerCost) ? -context.winnerCost : 0,
      intensity: clamp(context.intensity ?? 1, 0, 2),
    });
    winner.recordCombatOutcome?.({
      success: true,
      kinship: context.kinship,
      intensity: context.intensity,
      winChance: context.winChance,
      energyCost: Number.isFinite(context.winnerCost) ? context.winnerCost : 0,
    });
  }

  if (loser) {
    loser.fightsLost = (loser.fightsLost || 0) + 1;
    loser.experienceInteraction?.({
      type: "fight",
      outcome: "loss",
      partner: winner,
      kinship: clamp(context.kinship ?? 0, 0, 1),
      energyDelta: Number.isFinite(context.loserCost) ? -context.loserCost : 0,
      intensity: clamp(context.intensity ?? 1, 0, 2),
    });
    loser.recordCombatOutcome?.({
      success: false,
      kinship: context.kinship,
      intensity: context.intensity,
      winChance: context.winChance,
      energyCost: Number.isFinite(context.loserCost) ? context.loserCost : 0,
    });
  }
}

function moveVictoriousAttacker({
  adapter,
  attacker,
  attackerRow,
  attackerCol,
  targetRow,
  targetCol,
  attackerTile,
  densityGrid,
  densityEffectMultiplier,
}) {
  const distance = Math.max(
    Math.abs(targetRow - attackerRow),
    Math.abs(targetCol - attackerCol),
  );

  if (distance > 1) {
    return;
  }

  let relocated = false;

  if (typeof adapter?.relocateCell === "function") {
    relocated = adapter.relocateCell(attackerRow, attackerCol, targetRow, targetCol);
  }

  if (!relocated) {
    if (attackerTile === attacker) {
      clearAdapterCell(adapter, attackerRow, attackerCol);
    }

    placeAdapterCell(adapter, targetRow, targetCol, attacker);

    if ("row" in attacker) attacker.row = targetRow;
    if ("col" in attacker) attacker.col = targetCol;
  }

  if (typeof adapter?.consumeTileEnergy === "function") {
    adapter.consumeTileEnergy({
      cell: attacker,
      row: targetRow,
      col: targetCol,
      densityGrid,
      densityEffectMultiplier,
    });
  }
}

function prepareFightParticipants({ adapter, initiator, target }) {
  if (!adapter || !initiator?.cell || !target) return null;

  const attacker = initiator.cell;
  const { row: attackerRow, col: attackerCol } = pickCoordinatesWithFallback(
    initiator,
    attacker,
  );

  if (attackerRow == null || attackerCol == null) return null;

  const defenderInfo = resolveAdapterOccupant(adapter, target);

  if (!defenderInfo) return null;

  const { cell: defender, row: targetRow, col: targetCol } = defenderInfo;

  return { attacker, defender, attackerRow, attackerCol, targetRow, targetCol };
}

/**
 * Resolves social interactions between organisms by interpreting neural
 * intents alongside environmental context. The system handles combat odds,
 * cooperation transfers, reproduction gating, and the bookkeeping required to
 * keep stats and DNA-driven memories up to date.
 */
export default class InteractionSystem {
  constructor({
    adapter,
    gridManager,
    combatTerritoryEdgeFactor = COMBAT_TERRITORY_EDGE_FACTOR,
    interactionAdapterFactory,
  } = {}) {
    if (adapter) {
      this.adapter = adapter;
    } else if (typeof interactionAdapterFactory === "function") {
      this.adapter =
        interactionAdapterFactory({ gridManager: gridManager ?? null }) ?? null;
    } else if (gridManager) {
      this.adapter = createInteractionAdapter({ gridManager });
    } else {
      this.adapter = null;
    }
    this.pendingIntents = [];
    const numericFactor = Number(combatTerritoryEdgeFactor);

    this.combatTerritoryEdgeFactor = Number.isFinite(numericFactor)
      ? clamp(numericFactor, 0, 1)
      : COMBAT_TERRITORY_EDGE_FACTOR;
  }

  submitIntent(intent) {
    if (!intent || typeof intent !== "object") return false;

    this.pendingIntents.push(intent);

    return true;
  }

  process({
    stats,
    densityGrid,
    densityEffectMultiplier,
    combatEdgeSharpness,
    combatTerritoryEdgeFactor,
  } = {}) {
    const intents = this.pendingIntents;
    const originalLength = intents.length;

    if (originalLength === 0) {
      return false;
    }

    const options = {
      stats,
      densityGrid,
      densityEffectMultiplier,
      combatEdgeSharpness,
      combatTerritoryEdgeFactor,
    };

    let processedAny = false;

    for (let i = 0; i < originalLength; i += 1) {
      const intent = intents[i];

      if (this.resolveIntent(intent, options)) {
        processedAny = true;
      }

      intents[i] = null;
    }

    if (intents.length > originalLength) {
      intents.copyWithin(0, originalLength);
      intents.length -= originalLength;
    } else {
      intents.length = 0;
    }

    return processedAny;
  }

  resolveIntent(
    intent,
    {
      stats,
      densityGrid,
      densityEffectMultiplier,
      combatEdgeSharpness,
      combatTerritoryEdgeFactor,
    } = {},
  ) {
    if (!intent || typeof intent !== "object") return false;

    switch (intent.type) {
      case "fight":
        return this.#resolveFight(intent, {
          stats,
          densityGrid,
          densityEffectMultiplier,
          combatEdgeSharpness,
          combatTerritoryEdgeFactor,
        });
      case "cooperate":
        return this.#resolveCooperation(intent, { stats });
      default:
        return false;
    }
  }

  #resolveFight(
    intent,
    {
      stats,
      densityGrid,
      densityEffectMultiplier,
      combatEdgeSharpness,
      combatTerritoryEdgeFactor,
    } = {},
  ) {
    const adapter = this.adapter;

    if (!adapter) return false;

    const initiator = intent.initiator || intent.attacker || null;
    const target = intent.target || null;

    const participants = prepareFightParticipants({ adapter, initiator, target });

    if (!participants) return false;

    const { attacker, defender, attackerRow, attackerCol, targetRow, targetCol } =
      participants;

    const attackerCost = applyFightCost(attacker);
    const defenderCost = applyFightCost(defender);
    const attackerColor = resolveCellColor(attacker);
    const defenderColor = resolveCellColor(defender);

    const attackerPower = computeCombatPower(attacker);
    const defenderPower = computeCombatPower(defender);
    const kinship =
      typeof attacker?.similarityTo === "function" && defender
        ? clamp(attacker.similarityTo(defender), 0, 1)
        : 0;
    const odds = resolveCombatOdds({
      attacker,
      defender,
      attackerPower,
      defenderPower,
      attackerDensity: resolveCombatDensity(
        adapter,
        attackerRow,
        attackerCol,
        densityGrid,
      ),
      defenderDensity: resolveCombatDensity(adapter, targetRow, targetCol, densityGrid),
      densityEffectMultiplier,
      combatEdgeSharpness,
      combatTerritoryEdgeFactor: Number.isFinite(combatTerritoryEdgeFactor)
        ? combatTerritoryEdgeFactor
        : this.combatTerritoryEdgeFactor,
    });
    const fightRng =
      typeof attacker?.resolveSharedRng === "function"
        ? attacker.resolveSharedRng(defender, "fightOutcome")
        : Math.random;
    const attackerWins = fightRng() < odds.attackerWinChance;
    const intensity = resolveCombatIntensity(odds);

    const attackerTile = getAdapterCell(adapter, attackerRow, attackerCol);

    if (attackerWins) {
      const defeated = clearAdapterCell(adapter, targetRow, targetCol) ?? defender;
      const defeatDetails = {
        row: targetRow,
        col: targetCol,
        cause: "combat",
        intensity,
        opponentColor: attackerColor,
        winChance: odds.attackerWinChance,
      };
      let deathHandled = false;

      if (defeated && typeof adapter.registerDeath === "function") {
        adapter.registerDeath(defeated, defeatDetails);
        deathHandled = true;
      }
      moveVictoriousAttacker({
        adapter,
        attacker,
        attackerRow,
        attackerCol,
        targetRow,
        targetCol,
        attackerTile,
        densityGrid,
        densityEffectMultiplier,
      });

      recordFight(stats, attacker, defender, {
        kinship,
        winnerCost: attackerCost,
        loserCost: defenderCost,
        intensity,
        winChance: odds.attackerWinChance,
        loserRow: targetRow,
        loserCol: targetCol,
        opponentColor: attackerColor,
        deathHandled,
      });

      return true;
    }

    const defeatedAttacker =
      attackerTile === attacker
        ? (clearAdapterCell(adapter, attackerRow, attackerCol) ?? attacker)
        : attacker;

    const attackerDefeatDetails = {
      row: attackerRow,
      col: attackerCol,
      cause: "combat",
      intensity,
      opponentColor: defenderColor,
      winChance: 1 - odds.attackerWinChance,
    };
    let attackerDeathHandled = false;

    if (defeatedAttacker && typeof adapter.registerDeath === "function") {
      adapter.registerDeath(defeatedAttacker, attackerDefeatDetails);
      attackerDeathHandled = true;
    }

    recordFight(stats, defender, attacker, {
      kinship,
      winnerCost: defenderCost,
      loserCost: attackerCost,
      intensity,
      winChance: 1 - odds.attackerWinChance,
      loserRow: attackerRow,
      loserCol: attackerCol,
      opponentColor: defenderColor,
      deathHandled: attackerDeathHandled,
    });

    return true;
  }

  #resolveCooperation(intent, { stats } = {}) {
    const adapter = this.adapter;

    if (!adapter) return false;

    const initiator = intent.initiator || null;
    const target = intent.target || null;

    if (!initiator?.cell || !target) return false;

    const actor = initiator.cell;
    const partnerInfo = resolveAdapterOccupant(adapter, target);

    if (!partnerInfo) return false;

    const { cell: partner } = partnerInfo;

    const shareFraction = clamp01(intent.metadata?.shareFraction);
    const maxTileEnergy =
      typeof adapter.maxTileEnergy === "function" ? adapter.maxTileEnergy() : 0;
    const available = Math.max(0, actor.energy * shareFraction);
    const shareAmount = Math.min(maxTileEnergy, available);

    if (shareAmount <= 0) return false;

    const transferred =
      typeof adapter.transferEnergy === "function"
        ? adapter.transferEnergy({ from: actor, to: partner, amount: shareAmount })
        : 0;

    if (transferred <= 0) return false;

    stats?.onCooperate?.();

    const kinship =
      typeof actor?.similarityTo === "function" && partner
        ? clamp(actor.similarityTo(partner), 0, 1)
        : 0;

    actor.experienceInteraction?.({
      type: "cooperate",
      outcome: "give",
      partner,
      kinship,
      energyDelta: -transferred,
      intensity: 0.6 + kinship * 0.4,
    });

    partner.experienceInteraction?.({
      type: "cooperate",
      outcome: "receive",
      partner: actor,
      kinship,
      energyDelta: transferred,
      intensity: 0.6 + kinship * 0.4,
    });

    return true;
  }
}
