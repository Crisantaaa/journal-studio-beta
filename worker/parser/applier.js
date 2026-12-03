/**
 * Atomic IntentPatch applier and unmentioned-field freeze guard.
 */

import { decorationMaterialPlan } from "./design-contract.js";
import { createEmptyDesignState } from "./schema.js";

/**
 * Apply a validated IntentPatch onto a cloned DesignState without mutating priorState.
 */
export function applyIntentPatch(priorState, patch, request = "") {
  const base = priorState ? structuredClone(priorState) : createEmptyDesignState();
  const next = structuredClone(base);
  const touchedGroupIds = new Set();
  let touchedCanvas = false;

  for (const op of patch.operations || []) {
    if (op.op === "preserve") continue;
    if (op.target.scope === "canvas") {
      touchedCanvas = true;
      if (op.property === "tone" && op.value) {
        next.canvas.toneAdjustment = op.value;
      } else if (op.property === "color" || op.property === "pattern" || op.property === "density" || op.property === "blankZone" || op.property === "all") {
        next.canvas[op.property === "all" ? "background" : op.property] = op.value;
      }
      next.provenance[`canvas.${op.property}`] = { source: "user", request: String(request).slice(0, 120) };
      continue;
    }

    if (op.target.scope === "group") {
      const targetId = op.target.groupId;
      if (targetId) touchedGroupIds.add(targetId);
      if (op.op === "remove" && op.property === "all" && targetId) {
        next.groups = next.groups.filter(g => g.id !== targetId);
        continue;
      }
      const group = next.groups.find(g => g.id === targetId);
      if (!group) continue;
      if (op.op === "remove" && op.property === "frame") {
        group.frame = "none";
      } else if (op.op === "remove" && op.property === "materialBackground") {
        group.treatment = "cutout";
      } else if (op.property === "color") {
        const color = typeof op.value === "string" ? { colorName: op.value, hex: /^#/.test(op.value) ? [op.value] : [] } : op.value;
        group.palette = decorationMaterialPlan({ color }, { palette: group.palette, style: group.renderStyle }).palette;
      } else if (op.property === "position") {
        group.spatialPlacement = structuredClone(op.value);
      } else if (op.property === "style") {
        group.style = typeof op.value === "string" ? op.value : op.value?.style || group.style;
        group.renderStyle = group.style;
      } else if (op.property === "shapeDiversity") {
        group.shapeDiversity = true;
      }
      next.provenance[`group.${targetId}.${op.property}`] = { source: "user", request: String(request).slice(0, 120) };
    }
  }

  const c = patch.constraints || {};
  next.constraints = {
    ...next.constraints,
    preserveUnmentioned: !!priorState,
    forbiddenSubjects: [...new Set([...(next.constraints?.forbiddenSubjects || []), ...(c.forbiddenSubjects || [])])],
    forbidFrame: !!c.forbidFrame || !!next.constraints?.forbidFrame,
    removeMaterialBackground: !!c.removeMaterialBackground || !!next.constraints?.removeMaterialBackground,
    placement: c.placement || next.constraints?.placement || { mode: "auto", slots: [] },
    writingZone: c.writingZone || next.constraints?.writingZone || "none",
    decorationCount: c.countPlan || next.constraints?.decorationCount || null
  };

  return { nextState: next, touchedCanvas, touchedGroupIds };
}

/**
 * Freeze Guard: assert every unmentioned canvas field and unmentioned group matches priorState exactly.
 */
export function assertUnmentionedFrozen(priorState, nextState, patch) {
  if (!priorState) return [];
  const failures = [];
  const ops = patch?.operations || [];
  const canvasTouched = ops.some(o => o.target?.scope === "canvas" && o.op !== "preserve");
  if (!canvasTouched && JSON.stringify(priorState.canvas) !== JSON.stringify(nextState.canvas)) {
    failures.push("未点名的画布属性发生变化");
  }

  const touchedIds = new Set(ops.filter(o => o.target?.scope === "group" && o.op !== "preserve").map(o => o.target.groupId));
  for (const oldGroup of priorState.groups || []) {
    if (touchedIds.has(oldGroup.id)) continue;
    const afterGroup = (nextState.groups || []).find(g => g.id === oldGroup.id);
    if (!afterGroup || JSON.stringify(oldGroup) !== JSON.stringify(afterGroup)) {
      failures.push(`未点名的素材组发生变化：${oldGroup.subject}`);
    }
  }
  return failures;
}
