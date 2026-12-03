/**
 * Unified IntentParser entry point.
 * Orchestrates schema normalization, lexical hints, conflict resolution, and atomic patch application.
 */

export * from "./schema.js";
export * from "./design-contract.js";
export * from "./hints.js";
export * from "./resolver.js";
export * from "./applier.js";
export * from "./validation.js";

import { normalizeDesignState, compactDesignState } from "./schema.js";
import { extractLexicalHints } from "./hints.js";
import { resolveAndValidatePatch } from "./resolver.js";
import { applyIntentPatch, assertUnmentionedFrozen } from "./applier.js";

export function parseIntentSynchronously(request, priorSpec = null, modelPatch = null) {
  const priorState = normalizeDesignState(priorSpec);
  const hints = extractLexicalHints(request, priorState);
  const { patch, errors, warnings } = resolveAndValidatePatch(modelPatch, hints, priorState, request);
  if (errors.length) {
    return { priorState, compactPrior: compactDesignState(priorState), hints, patch, nextState: priorState, errors, warnings, freezeFailures: [] };
  }
  const { nextState, touchedCanvas, touchedGroupIds } = applyIntentPatch(priorState, patch, request);
  const freezeFailures = assertUnmentionedFrozen(priorState, nextState, patch);
  return {
    priorState,
    compactPrior: compactDesignState(priorState),
    hints,
    patch,
    nextState,
    touchedCanvas,
    touchedGroupIds,
    errors,
    warnings,
    freezeFailures
  };
}
