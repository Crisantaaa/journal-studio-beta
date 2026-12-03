import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  parseIntentSynchronously,
  normalizeDesignState,
  resolveAndValidatePatch,
  extractLexicalHints,
  extractAttributedSpecs,
  applyIntentPatch,
  assertUnmentionedFrozen
} from "../worker/parser/index.js";

const priorDraft = {
  background: { type: "gradient", stops: ["#a6483d", "#c69a55"] },
  generator: { family: "wash", seed: 42, density: 4, color: "#a6483d" },
  texture: "paper",
  pattern: "none",
  writingZone: "左侧书写",
  groups: [
    { id: "g1", subject: "绿色植物", role: "主视觉", style: "清爽线条" },
    { id: "g2", subject: "咖啡杯", role: "辅助", style: "手绘" }
  ],
  layers: [
    { type: "image", groupId: "g1", assetId: "old-plant", x: 500, y: 100, w: 200, h: 240, frame: "kept" },
    { type: "image", groupId: "g2", assetId: "old-cup", x: 350, y: 640, w: 190, h: 200, frame: "none" }
  ]
};

// 1. 新建：制作浅绿色背景，做简约线条风的蓝色植物装饰三处
{
  const res = parseIntentSynchronously("制作浅绿色背景，做简约线条风的蓝色植物装饰三处");
  assert.equal(res.patch.mode, "create");
  assert.deepEqual(res.patch.constraints.countPlan, { min: 3, max: 3, target: 3, explicit: true });
  assert.ok(res.hints.explicitSubjects.includes("植物"));
  assert.ok(res.hints.styles.includes("简约线条"));
}

// 2. 只改植物颜色与画风，背景与咖啡杯保持冻结
{
  const modelPatch = {
    mode: "patch",
    operations: [
      { target: { scope: "group", groupId: "g1" }, op: "set", property: "style", value: "蓝色简约线条风", confidence: "high", sourceText: "修改植物素材，要求颜色为蓝色，画风为简约线条风" }
    ]
  };
  const res = parseIntentSynchronously("修改植物素材，要求颜色为蓝色，画风为简约线条风", priorDraft, modelPatch);
  assert.equal(res.errors.length, 0);
  assert.equal(res.freezeFailures.length, 0);
  assert.equal(res.touchedCanvas, false);
  assert.equal(res.nextState.groups.find(g => g.id === "g2").style, "手绘");
}

// 3. 形状多样性不改变数量
{
  const modelPatch = {
    mode: "patch",
    operations: [
      { target: { scope: "group", groupId: "g1" }, op: "set", property: "count", value: 5, confidence: "medium" }
    ]
  };
  const res = parseIntentSynchronously("增加植物素材形状的多样性", priorDraft, modelPatch);
  assert.ok(!res.patch.operations.some(o => o.property === "count"), "shapeDiversity must block count mutation");
  assert.ok(res.patch.operations.some(o => o.property === "shapeDiversity" && o.value === true));
}

// 4. 去掉植物素材的画框：仅移除 frame 属性，不删除植物主体；无植物时明确阻断
{
  const hallucinatedDelete = {
    mode: "patch",
    operations: [{ target: { scope: "group", groupId: "g1" }, op: "remove", property: "all", confidence: "high" }]
  };
  const res = parseIntentSynchronously("去掉植物素材的画框", priorDraft, hallucinatedDelete);
  assert.equal(res.errors.length, 0);
  assert.ok(res.nextState.groups.some(g => g.id === "g1"), "plant group must survive frame removal");
  assert.equal(res.nextState.groups.find(g => g.id === "g1").frame, "none");

  const emptyDraft = { ...priorDraft, groups: [], layers: [] };
  const missingRes = parseIntentSynchronously("去掉植物素材的画框", emptyDraft);
  assert.ok(missingRes.errors.length > 0, "missing target must produce explicit blocking error");
}

// 5. 背景保持不变，植物颜色浅一些 -> 拦截任何对 canvas 的误修改
{
  const rogueCanvasPatch = {
    mode: "patch",
    operations: [
      { target: { scope: "canvas" }, op: "set", property: "color", value: "#ffffff" },
      { target: { scope: "group", groupId: "g1" }, op: "adjust", property: "tone", value: "lighter" }
    ]
  };
  const res = parseIntentSynchronously("背景保持不变，植物颜色浅一些", priorDraft, rogueCanvasPatch);
  assert.ok(!res.patch.operations.some(o => o.target.scope === "canvas" && o.op !== "preserve"));
  assert.equal(res.touchedCanvas, false);
}

// 6. 背景改红金色，植物保持绿色 -> 拦截对植物的修改
{
  const roguePlantPatch = {
    mode: "patch",
    operations: [
      { target: { scope: "canvas" }, op: "set", property: "color", value: "红金色" },
      { target: { scope: "group", groupId: "g1" }, op: "set", property: "style", value: "红金色植物" }
    ]
  };
  const res = parseIntentSynchronously("背景改红金色，植物保持绿色", priorDraft, roguePlantPatch);
  assert.ok(res.hints.preserveSubjects.includes("g1"));
  assert.ok(!res.patch.operations.some(o => o.target.groupId === "g1" && o.op !== "preserve"));
}

// 7. 数量上下限与区间语义区分
{
  assert.deepEqual(extractLexicalHints("至少三处植物装饰").countPlan, { min: 3, max: 6, target: 3, explicit: true });
  assert.deepEqual(extractLexicalHints("最多五处植物装饰").countPlan, { min: 1, max: 5, target: 5, explicit: true });
  assert.deepEqual(extractLexicalHints("三到五处植物装饰").countPlan, { min: 3, max: 5, target: 4, explicit: true });
}

// 8. 否定宾语区分：“不要植物” vs “不要植物的背景/画框”
{
  assert.ok(extractLexicalHints("不要植物").forbiddenSubjects.includes("植物"));
  assert.equal(extractLexicalHints("不要植物的背景").forbiddenSubjects.includes("植物"), false);
  assert.equal(extractLexicalHints("不要植物的画框").forbiddenSubjects.includes("植物"), false);
}

// 9. 序号指向：“只改第 2 处装饰，其他不变”
{
  const h = extractLexicalHints("只改第 2 处装饰，其他不变", priorDraft);
  assert.equal(h.selector.ordinal, 2);
  assert.equal(h.preserveUnmentioned, true);
}

// 10. Freeze Guard 断言：未点名组或画布被意外篡改时必须报错
{
  const priorState = normalizeDesignState(priorDraft);
  const { patch } = resolveAndValidatePatch(null, extractLexicalHints("背景保持不变", priorState), priorState, "背景保持不变");
  const { nextState } = applyIntentPatch(priorState, patch, "背景保持不变");
  nextState.groups[1].style = "被意外篡改";
  const failures = assertUnmentionedFrozen(priorState, nextState, patch);
  assert.ok(failures.some(msg => msg.includes("咖啡杯")), "Freeze Guard must catch unmentioned group mutation");
}

// 11. 空间位置短语“在画布四周”+“线条感的红色的植物装饰”不能污染背景色和背景图案
{
  const sentence = "生成浅绿色手账背景，在画布四周加入三到四处线条感的红色的植物装饰。";
  const attr = extractAttributedSpecs(sentence);
  assert.equal(attr.placement.mode, "edges");
  assert.equal(attr.canvas.edited, true);
  assert.equal(attr.canvas.color?.colorName, "绿色");
  assert.equal(attr.canvas.pattern, "", "plant '线条感' must not trigger canvas geometry lines");
  assert.equal(attr.material.color?.colorName, "红色");
  assert.equal(attr.material.cleanLines, true);

  const res = parseIntentSynchronously(sentence);
  assert.equal(res.patch.mode, "create");
  assert.deepEqual(res.patch.constraints.countPlan, { min: 3, max: 4, target: 4, explicit: true });

  // End-to-end verification against bundled worker/index.html runtime
  const html = readFileSync(new URL("../worker/index.html", import.meta.url), "utf8");
  const begin = "/* === BEGIN_INTENT_PARSER_MODULE (auto-synced from worker/parser/) === */";
  const end = "/* === END_INTENT_PARSER_MODULE === */";
  const parserBundle = html.slice(html.indexOf(begin), html.indexOf(end) + end.length);
  const fnSlice = (start, stop) => html.slice(html.indexOf(start), html.indexOf(stop, html.indexOf(start)));
  const ctx = vm.createContext({
    PAGE_W: 794,
    wantsSeparateDecorations: () => true,
    kolorsScenePlacement: () => ({ x: 40, y: 40, w: 180, h: 200 })
  });
  vm.runInContext(
    parserBundle + "\n" +
    fnSlice("const DESIGN_INSTRUCTION_WORDS=", "function parseDesignInstruction(") +
    fnSlice("function materialBackgroundRemovalRequested(", "function preserveUnmentionedCanvasBackground(") +
    fnSlice("function controlledLayerRequest(", "function controlledBotanicalLayers(") +
    fnSlice("function explicitBackgroundPlan(", "function materialPlanForRevision(") +
    fnSlice("function botanicalLineArtLayers(", "function expandDistributedBotanicalGroups("),
    ctx
  );
  assert.equal(ctx.controlledLayerRequest(sentence), false, "new background request must not be hijacked by controlledLayerRequest");
  const bgPlan = ctx.explicitBackgroundPlan(sentence, "page-1");
  assert.notEqual(bgPlan.background.stops[0], "#a94743", "canvas must be light green, not red");
  assert.equal(bgPlan.generator, null, "plant '线条感' must not trigger geometry lines background");
  const matPlan = ctx.materialPlanForRequest(sentence);
  assert.equal(matPlan.colorName, "红色");
  assert.equal(matPlan.style, "clean_line_art");
  assert.equal(matPlan.palette[0], "#a94743");
  const strokes = ctx.botanicalLineArtLayers({ id: "g1-part1" }, 0, 1123, matPlan);
  assert.ok(strokes.every(l => l.shape === "path" && (l.stroke === "#a94743" || l.stroke === "#d47b70")));
}

console.log("intent-parser-v2 golden regression checks passed");
