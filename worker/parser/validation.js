import { normalizeDesignState } from "./schema.js";
import { normalizePlacement } from "./design-contract.js";

// Technical budgets are independent of composition preferences and subject vocabulary.
export const DESIGN_LIMITS = Object.freeze({ groups: 6, images: 6, remixes: 3, layers: 64 });
export const DESIGN_CORNER_SLOTS = ["top_left", "top_right", "bottom_left", "bottom_right"];

export class DesignValidationError extends Error {
  constructor(report) {
    super(report.errors.map(item => item.message).join("；"));
    this.name = "DesignValidationError";
    this.code = "DESIGN_VALIDATION_FAILED";
    this.report = report;
  }
}

export function requiredPlacementSlots(placement) {
  const p = normalizePlacement(placement);
  return p.mode === "corners" ? DESIGN_CORNER_SLOTS : p.mode === "specific" ? p.slots : [];
}

/** Planning and validation use this same slot/count contract. */
export function resolveDecorationCount(plan, placement) {
  const needed = requiredPlacementSlots(placement).length;
  const count = plan || { min: needed || 3, max: needed || 3, target: needed || 3, explicit: !!needed };
  if (count.max < needed) throw new DesignValidationError({ errors: [{
    code: "CONSTRAINT_CONFLICT", groupId: null, layerIndex: null,
    message: `数量要求最多 ${count.max} 处，但指定位置需要覆盖 ${needed} 个角落，请调整数量或位置要求。`
  }], warnings: [] });
  return { ...count, target: Math.max(count.target, needed) };
}

function decorationRoot(group) {
  return group.distributionRoot || (/-part\d+$/.test(group.id || "") ? group.id.replace(/-part\d+$/, "") : null);
}

/** Compile requirements from the blueprint BEFORE checking rendered layers. */
export function compileDesignConstraints(blueprint, inherited = {}) {
  const groups = blueprint.groups || [];
  const roots=new Set(groups.map(decorationRoot).filter(Boolean));
  const sets = new Map();
  for (const group of groups) {
    const root = decorationRoot(group);
    if (!root) continue;
    if (!sets.has(root)) sets.set(root, {
      id: root, groupIds: [], count: group.decorationPlan || inherited.decorationSets?.find(set=>set.id===root)?.count || (roots.size===1 ? blueprint.decorationPlan : null) || null,
      placement: normalizePlacement(group.placement || blueprint.placement)
    });
    sets.get(root).groupIds.push(group.id);
  }
  if (!sets.size && blueprint.decorationPlan && groups.length) sets.set("requested-decorations", {
    id:"requested-decorations", groupIds:groups.map(g=>g.id), count:blueprint.decorationPlan,
    placement:normalizePlacement(blueprint.placement)
  });
  return { ...inherited,
    requiredGroupIds: groups.map(g => g.id),
    decorationSets: [...sets.values()],
    minimumLayersPerGroup: blueprint.minimumLayersPerGroup || inherited.minimumLayersPerGroup || 1,
    // Only a user-specified blank zone is a hard constraint. Model defaults are preferences.
    explicitWritingZone: blueprint.explicitWritingZone || inherited.explicitWritingZone || "none"
  };
}

/** Single persisted DesignState. Old snapshots are read at this migration boundary only. */
export function attachDesignState(spec, blueprint = null, instructionState = null) {
  const state = normalizeDesignState(spec);
  if (instructionState) spec.instructionState = structuredClone(instructionState);
  else if (spec.designState && !spec.designState.canvas) spec.instructionState = structuredClone(spec.designState);
  if (blueprint) state.constraints = compileDesignConstraints(blueprint, state.constraints);
  spec.designState = state;
  delete spec.designStateV2;
  return spec;
}

function designGroupBounds(layers) {
  if (!layers.length || layers.some(l => ![l.x,l.y,l.w,l.h].every(Number.isFinite))) return null;
  const x = Math.min(...layers.map(l=>l.x)), y = Math.min(...layers.map(l=>l.y));
  return { x, y, w: Math.max(...layers.map(l=>l.x+l.w))-x, h: Math.max(...layers.map(l=>l.y+l.h))-y };
}

function occupiedCorner(box, width, height) {
  const x = (box.x+box.w/2)/width, y = (box.y+box.h/2)/height;
  const horizontal = x <= .35 ? "left" : x >= .65 ? "right" : null;
  const vertical = y <= .35 ? "top" : y >= .65 ? "bottom" : null;
  return horizontal && vertical ? `${vertical}_${horizontal}` : null;
}

/** Pure validation: hard safety, explicit constraints, advisory composition. Never moves layers. */
export function validateDesignSpec(spec, { width = 794, height = 1123, allowedAssetIds = new Set(), motifPaths = {} } = {}) {
  const errors = [], warnings = [];
  const error = (code, message, groupId = null, layerIndex = null) => errors.push({ code, message, groupId, layerIndex });
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) error("PAGE_DIMENSIONS", "页面尺寸无效");
  if (!Array.isArray(spec?.layers)) {
    error("LAYER_LIST", "页面缺少有效的图层列表");
    return { ok: false, errors, warnings };
  }
  const layers = spec.layers;
  if((spec.groups||[]).length>DESIGN_LIMITS.groups)error("RESOURCE_LIMIT",`主体组数量超过技术容量 ${DESIGN_LIMITS.groups}`);
  for (const [kind, actual, limit] of [
    ["总图层", layers.length, DESIGN_LIMITS.layers],
    ["图片", layers.filter(l=>l?.type==="image").length, DESIGN_LIMITS.images],
    ["重绘", layers.filter(l=>l?.remix).length, DESIGN_LIMITS.remixes]
  ]) if (actual > limit) error("RESOURCE_LIMIT", `${kind}数量 ${actual} 超过技术容量 ${limit}`);
  const byGroup = new Map();
  for (const [index, layer] of layers.entries()) {
    if (!layer || typeof layer !== "object") { error("LAYER_FORMAT", `第 ${index+1} 个图层格式无效`, null, index); continue; }
    const id = layer.groupId || null;
    if (id) { if (!byGroup.has(id)) byGroup.set(id, []); byGroup.get(id).push(layer); }
    if (![layer.x,layer.y,layer.w,layer.h].every(Number.isFinite) || layer.w <= 0 || layer.h <= 0) error("LAYER_GEOMETRY", `第 ${index+1} 个图层的坐标或尺寸无效`, id, index);
    else if (layer.x < 0 || layer.y < 0 || layer.x+layer.w > width+1e-6 || layer.y+layer.h > height+1e-6) error("OUT_OF_BOUNDS", `第 ${index+1} 个图层超出页面边界`, id, index);
    if (layer.type === "image") {
      if (!allowedAssetIds.has(layer.assetId)) error("ASSET_MISSING", `第 ${index+1} 个图层引用的素材不可用：${layer.assetId || "未指定"}`, id, index);
    } else if (layer.type === "shape") {
      if (layer.shape === "path") {
        const path = layer.pathData;
        if (typeof path !== "string" || path.length < 8 || path.length > 1200 || !/^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/.test(path) || !/[Mm]/.test(path) ||
          !/^#[\da-f]{6}$/i.test(layer.stroke || "") || !Number.isFinite(Number(layer.strokeWidth)) || Number(layer.strokeWidth)<1 || Number(layer.strokeWidth)>12) error("VECTOR_PATH", `第 ${index+1} 个图层的矢量路径或描边无效`, id, index);
      } else if (!["rect","ellipse"].includes(layer.shape) && !(layer.shape === "motif" && Object.hasOwn(motifPaths, layer.motif))) error("SHAPE_UNSUPPORTED", `第 ${index+1} 个图层的形状不受支持`, id, index);
    } else error("LAYER_TYPE", `第 ${index+1} 个图层的类型不受支持`, id, index);
  }
  const canonical = normalizeDesignState(spec);
  const constraints = canonical.constraints;
  const compiled = Array.isArray(constraints.decorationSets) ? constraints : compileDesignConstraints(spec, constraints);
  for (const id of compiled.requiredGroupIds || []) if (!byGroup.has(id)) error("SUBJECT_MISSING", `指定主体缺少可见图层：${id}`, id);
  if (compiled.requiredGroupIds?.length) for (const id of byGroup.keys()) {
    if (!compiled.requiredGroupIds.includes(id)) error("GROUP_UNEXPECTED", `出现设计蓝图之外的主体组：${id}`, id);
    else if (byGroup.get(id).length<compiled.minimumLayersPerGroup) error("GROUP_DETAIL", `主体 ${id} 每组至少需要 ${compiled.minimumLayersPerGroup} 层细节`, id);
  }
  for (const set of compiled.decorationSets || []) {
    const active = set.groupIds.filter(id=>byGroup.has(id));
    const count = set.count;
    if (count && (active.length<count.min || active.length>count.max)) error("DECORATION_COUNT", `装饰组 ${set.id} 要求 ${count.min}–${count.max} 处，实际 ${active.length} 处`, set.id);
    const slots = requiredPlacementSlots(set.placement), occupied = new Set();
    if (count && count.max < slots.length) error("CONSTRAINT_CONFLICT", `装饰组 ${set.id} 的数量上限无法覆盖指定角落`, set.id);
    for (const id of active) {
      const box = designGroupBounds(byGroup.get(id));
      if (!box) continue;
      if (slots.length) {
        const actualSlot = occupiedCorner(box,width,height);
        if (!slots.includes(actualSlot)) error("PLACEMENT_SLOT", `装饰 ${id} 没有位于指定角落`, id);
        else occupied.add(actualSlot);
        const group = (spec.groups || []).find(g=>g.id===id);
        if (group?.slot && actualSlot!==group.slot) error("PLACEMENT_SLOT", `装饰 ${id} 的实际位置与指定槽位 ${group.slot} 不一致`, id);
      }
    }
    for (const slot of slots) if (!occupied.has(slot)) error("PLACEMENT_COVERAGE", `装饰组 ${set.id} 缺少指定角落：${slot}`, set.id);
    // The former three-band rule is advisory and applies only to automatic layouts.
    if (normalizePlacement(set.placement).mode === "auto" && active.length>=3) {
      const boxes=active.map(id=>designGroupBounds(byGroup.get(id))).filter(Boolean);
      const bands=new Set(boxes.map(b=>Math.floor((b.y+b.h/2)/height*5)));
      if (bands.size<3) warnings.push({ code:"AUTO_DISTRIBUTION", groupId:set.id, message:"自动布局较集中，可考虑增加纵向变化" });
    }
  }
  const zone = compiled.explicitWritingZone;
  for (const [id, items] of byGroup) {
    const group = (spec.groups || []).find(g=>g.id===id);
    // Explicit corner positions take priority over default/blank-zone avoidance.
    if (requiredPlacementSlots(group?.placement || spec.placement).length) continue;
    const b=designGroupBounds(items); if(!b)continue;
    if (zone==="right" && b.x+b.w>width*.5 || zone==="left" && b.x<width*.5 || zone==="center" && b.x<width*.65 && b.x+b.w>width*.35) error("WRITING_ZONE", `装饰 ${id} 侵入明确指定的书写留白区`, id);
  }
  return { ok: errors.length===0, errors, warnings };
}

export function assertDesignSpec(spec, options) {
  const report = validateDesignSpec(spec, options);
  if (!report.ok) throw new DesignValidationError(report);
  return report;
}

/** Review fixes are transactions: reject deletion/recoloring of existing subjects and protected canvas fields. */
export function reviewConstraintFailures(before, after) {
  const failures = [];
  const canvasLocked = before.limitedEdit || before.backgroundPlan || before.explicitCanvas;
  if (canvasLocked) for (const key of ["background", "generator", "texture", "pattern", "writingZone"]) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) failures.push("复核修改了已指定的画布属性：" + key);
  }
  const afterLayers = after.layers || [];
  for (const layer of before.layers || []) {
    const matches = afterLayers.filter(l => layer.groupId ? l.groupId === layer.groupId && l.type === layer.type && l.shape === layer.shape && (layer.shape !== "path" || l.pathData === layer.pathData) : JSON.stringify(l) === JSON.stringify(layer));
    if (!matches.length) { failures.push("复核删除了已有主体或图层：" + (layer.groupId || layer.assetId || layer.shape)); continue; }
    if (layer.groupId && !matches.some(l => ["stroke", "fill", "frame", "treatment", "pathData"].every(k => l[k] === layer[k]))) failures.push("复核覆盖了主体属性：" + layer.groupId);
    if (layer.groupId && before.placement?.mode !== "auto" && before.placement?.mode && !matches.some(l => ["x","y","w","h"].every(k => l[k] === layer[k]))) failures.push("复核改变了指定位置：" + layer.groupId);
  }
  if(JSON.stringify(before.groups||[])!==JSON.stringify(after.groups||[]))failures.push("复核修改了已有主体组定义");
  return failures;
}

export function commitReviewedCandidate(spec, candidate, options = {}) {
  const failures = reviewConstraintFailures(spec, candidate);
  const protectedState=normalizeDesignState(spec);
  if(!Array.isArray(protectedState.constraints.decorationSets))protectedState.constraints=compileDesignConstraints(spec,protectedState.constraints);
  const report=validateDesignSpec({...candidate,designState:protectedState},{
    width:794,height:spec.pageHeight||1123,
    allowedAssetIds:new Set((candidate.layers||[]).filter(l=>l.type==="image").map(l=>l.assetId)),
    motifPaths:Object.fromEntries((spec.layers||[]).filter(l=>l.shape==="motif").map(l=>[l.motif,true])),...options
  });
  failures.push(...report.errors.map(item=>item.message));
  if (failures.length) {
    spec.reviewFailed = true; spec.reviewConstraintFailures = [...new Set(failures)];
    spec.reviewValidationErrors = report.errors;
    return false;
  }
  for (const key of Object.keys(spec)) delete spec[key];
  Object.assign(spec, candidate);
  return true;
}
