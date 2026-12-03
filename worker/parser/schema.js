/**
 * Canonical DesignState & IntentPatch data contracts.
 * Single source of truth shared between parser modules, tests, and browser runtime.
 */

export const PARSER_SCHEMA_VERSION = "2.2.0";

export const INTENT_PATCH_PROMPT = [
  "你是手帐设计指令解析器，只负责把用户本轮消息解析为结构化 IntentPatch JSON，不生成图片或整页方案。",
  "输入包含 compactState（上一版草稿摘要，首轮为 null）、hints（词法提取的显式颜色/数量/否定提示）与 userRequest。",
  "输出严格 JSON：{\"mode\":\"create|patch|reset\",\"operations\":[{\"target\":{\"scope\":\"canvas|group|constraints\",\"groupId\":\"\",\"selector\":{\"ordinal\":null,\"corner\":\"\",\"subjectHint\":\"\"}},\"op\":\"set|adjust|add|remove|preserve\",\"property\":\"all|color|tone|style|shapeDiversity|count|frame|materialBackground|position|pattern|density\",\"value\":null,\"confidence\":\"high|medium|low\",\"sourceText\":\"\"}]}。",
  "硬性规则：",
  "1) 未点名的画布与主体严禁写入修改操作；背景保持不变时不得生成 canvas 修改。",
  "2) 区分否定宾语：'不要植物'是 op=remove, property=all；'去掉植物画框'是 op=remove, property=frame；'去掉白底'是 op=remove, property=materialBackground，绝不能删除植物主体。",
  "3) 形状多样性（shapeDiversity）不等于增加数量（count）。",
  "4) 背景颜色与素材颜色分开归属，不得把背景色套用到素材上。"
].join("\n");

export function createEmptyDesignState() {
  return {
    version: PARSER_SCHEMA_VERSION,
    canvas: {
      background: null,
      generator: null,
      texture: "none",
      pattern: "none",
      blankZone: "none"
    },
    groups: [],
    constraints: {
      preserveUnmentioned: false,
      forbiddenSubjects: [],
      forbidFrame: false,
      removeMaterialBackground: false,
      placement: { mode: "auto", slots: [] },
      writingZone: "none",
      decorationCount: null
    },
    provenance: {}
  };
}

/**
 * Normalize legacy spec or existing designState into canonical DesignState.
 */
export function normalizeDesignState(priorSpec = null) {
  if (!priorSpec || typeof priorSpec !== "object") return null;
  const base = createEmptyDesignState();
  const prevState = priorSpec.designState?.canvas ? priorSpec.designState : priorSpec.designStateV2?.canvas ? priorSpec.designStateV2 : priorSpec.designState || {};
  base.canvas = {
    background: structuredClone(priorSpec.background ?? prevState.canvas?.background ?? null),
    generator: structuredClone(Object.hasOwn(priorSpec,"generator") ? priorSpec.generator : prevState.canvas?.generator ?? null),
    texture: priorSpec.texture ?? prevState.canvas?.texture ?? "none",
    pattern: priorSpec.pattern ?? prevState.canvas?.pattern ?? "none",
    blankZone: priorSpec.writingZone ?? prevState.canvas?.blankZone ?? "none"
  };
  const layers = Array.isArray(priorSpec.layers) ? priorSpec.layers : [];
  base.groups = (Array.isArray(priorSpec.groups) ? priorSpec.groups : []).map(group => {
    const groupLayers = layers.filter(layer => layer.groupId === group.id);
    const first = groupLayers[0] || {};
    return {
      id: String(group.id || ""),
      subject: String(group.subject || ""),
      role: group.role || "辅助",
      renderType: groupLayers.some(l => l.type === "shape" && l.shape === "path") ? "vector" : "bitmap",
      style: group.renderStyle || group.style || "",
      renderStyle: group.renderStyle || group.materialPlan?.style || "",
      palette: structuredClone(group.palette || group.materialPlan?.palette || []),
      spatialPlacement: structuredClone(group.placement || null),
      treatment: first.treatment || "raw",
      frame: first.frame || "none",
      placement: first.w ? { x: first.x, y: first.y, w: first.w, h: first.h } : null
    };
  });
  const oldConstraints = prevState.constraints || {};
  base.constraints = {
    ...structuredClone(oldConstraints),
    preserveUnmentioned: true,
    forbiddenSubjects: [...new Set(oldConstraints.forbiddenSubjects || [])],
    forbidFrame: !!oldConstraints.forbidFrame,
    removeMaterialBackground: !!oldConstraints.removeMaterialBackground,
    placement: structuredClone(priorSpec.placement || oldConstraints.placement || { mode: "auto", slots: [] }),
    writingZone: priorSpec.writingZone || oldConstraints.writingZone || "none",
    decorationCount: structuredClone(priorSpec.decorationPlan ?? prevState.layout?.decorationCount ?? oldConstraints.decorationCount ?? null)
  };
  base.provenance = structuredClone(prevState.provenance || {});
  return base;
}

/**
 * Produce a compact summary of DesignState for LLM context (no heavy pathData).
 */
export function compactDesignState(state) {
  if (!state) return null;
  return {
    canvas: {
      hasBackground: !!state.canvas?.background,
      backgroundType: state.canvas?.background?.type || null,
      pattern: state.canvas?.pattern || "none",
      hasGenerator: !!state.canvas?.generator
    },
    groups: (state.groups || []).map(g => ({
      id: g.id,
      subject: g.subject,
      renderType: g.renderType,
      style: g.style
    })),
    constraints: state.constraints
  };
}
