/**
 * Deterministic conflict resolver & patch validator.
 * Priority: current explicit user constraint > historical constraint > prior state fact > model suggestion > default.
 */

export function isBotanicalSubject(name) {
  return /植物|绿植|枝叶|花卉|藤蔓/.test(String(name || ""));
}

export function resolveOperationTarget(op, priorState, hints) {
  const target = op?.target || {};
  if (target.scope !== "group" || !priorState?.groups?.length) return op;
  if (target.groupId && priorState.groups.some(g => g.id === target.groupId)) return op;
  const hint = target.selector?.subjectHint || "";
  const matched = priorState.groups.find(g =>
    (hint && (g.subject.includes(hint) || hint.includes(g.subject))) ||
    (isBotanicalSubject(hint) && isBotanicalSubject(g.subject))
  );
  if (!matched) return op;
  return {
    ...op,
    target: {
      ...target,
      groupId: matched.id,
      selector: {
        ...(target.selector || {}),
        ordinal: target.selector?.ordinal ?? hints.selector?.ordinal ?? null,
        corner: target.selector?.corner || hints.selector?.corner || ""
      }
    }
  };
}

/**
 * Merge model-produced IntentPatch with deterministic lexical hints and enforce safety gates.
 * Returns { patch, errors, warnings }.
 */
export function resolveAndValidatePatch(rawPatch, hints, priorState, request) {
  const errors = [];
  const warnings = [];
  const mode = hints.resetRequested || !priorState ? "create" : "patch";
  const rawOps = Array.isArray(rawPatch?.operations) ? rawPatch.operations : [];

  const operations = [];
  for (const rawOp of rawOps) {
    if (!rawOp || !rawOp.target || !rawOp.op) continue;
    const op = resolveOperationTarget(rawOp, priorState, hints);
    const scope = op.target.scope;

    // 1. Guard canvas preservation
    if (scope === "canvas" && hints.preserveBackground && op.op !== "preserve") {
      warnings.push("已拦截模型对已声明保留背景的修改");
      continue;
    }

    // 2. Guard unmentioned / preserved group removal
    if (scope === "group" && op.op === "remove" && op.property === "all") {
      if (hints.removeMaterialFrame || hints.removeMaterialBackground) {
        // Reinterpret as attribute removal instead of deleting subject
        operations.push({
          ...op,
          property: hints.removeMaterialFrame ? "frame" : "materialBackground",
          value: false,
          sourceText: op.sourceText || request.slice(0, 80)
        });
        continue;
      }
      const group = priorState?.groups?.find(g => g.id === op.target.groupId);
      const explicitlyForbidden = group && hints.forbiddenSubjects.some(f =>
        group.subject.includes(f) || (isBotanicalSubject(f) && isBotanicalSubject(group.subject))
      );
      if (!explicitlyForbidden) {
        warnings.push(`已拦截未明确要求删除的主体：${group?.subject || op.target.groupId}`);
        continue;
      }
    }

    // 3. Guard explicitly preserved groups
    if (scope === "group" && op.target.groupId && hints.preserveSubjects.includes(op.target.groupId) && op.op !== "preserve") {
      warnings.push(`已拦截对声明保持不变主体的修改：${op.target.groupId}`);
      continue;
    }

    // 4. Guard diversity vs count confusion
    if (hints.diversityRequested && op.property === "count") {
      warnings.push("形态多样性不改变素材数量，已忽略 count 修改");
      continue;
    }

    operations.push(op);
  }

  // Inject deterministic operations from hard lexical hints if missing
  if (hints.removeMaterialFrame) {
    const plantGroups = (priorState?.groups || []).filter(g => isBotanicalSubject(g.subject));
    if (priorState && !plantGroups.length && !priorState.groups.length) {
      errors.push("当前草稿没有可修改的植物素材；已保留原预览，请先生成或选中素材后重试。");
    } else if (!operations.some(o => o.op === "remove" && o.property === "frame")) {
      const targetGroup = plantGroups[0];
      operations.push({
        target: { scope: "group", groupId: targetGroup?.id || "", selector: { ...hints.selector, subjectHint: "植物" } },
        op: "remove",
        property: "frame",
        value: false,
        confidence: "high",
        sourceText: request.slice(0, 80)
      });
    }
  }

  if (hints.removeMaterialBackground && !operations.some(o => o.op === "remove" && o.property === "materialBackground")) {
    const plantGroup = (priorState?.groups || []).find(g => isBotanicalSubject(g.subject));
    operations.push({
      target: { scope: "group", groupId: plantGroup?.id || "", selector: { ...hints.selector, subjectHint: "植物" } },
      op: "remove",
      property: "materialBackground",
      value: false,
      confidence: "high",
      sourceText: request.slice(0, 80)
    });
  }

  if (hints.diversityRequested && priorState && !operations.some(o => o.property === "shapeDiversity")) {
    const plantGroup = (priorState.groups || []).find(g => isBotanicalSubject(g.subject));
    if (plantGroup) {
      operations.push({
        target: { scope: "group", groupId: plantGroup.id, selector: { ...hints.selector, subjectHint: plantGroup.subject } },
        op: "set",
        property: "shapeDiversity",
        value: true,
        confidence: "high",
        sourceText: request.slice(0, 80)
      });
    }
  }

  if (hints.backgroundTone && !hints.preserveBackground && !operations.some(o => o.target.scope === "canvas" && o.property === "tone")) {
    operations.push({
      target: { scope: "canvas" },
      op: "adjust",
      property: "tone",
      value: hints.backgroundTone,
      confidence: "high",
      sourceText: request.slice(0, 80)
    });
  }

  // Inject attributed canvas color/pattern if not already emitted by model
  const attr = hints.attributed;
  if (attr?.canvas?.edited && attr.canvas.color && !hints.preserveBackground) {
    for(let i=operations.length-1;i>=0;i--)if(operations[i].target.scope==="canvas"&&operations[i].property==="color")operations.splice(i,1);
    operations.push({
      target: { scope: "canvas" },
      op: "set",
      property: "color",
      value: attr.canvas.color.colorName || attr.canvas.color.hex?.[0] || null,
      confidence: "high",
      sourceText: attr.canvas.text.slice(0, 80)
    });
  }
  const subjects = hints.explicitSubjects || [];
  const targets = (priorState?.groups || []).filter(g => subjects.some(name => g.subject.includes(name) || isBotanicalSubject(name) && isBotanicalSubject(g.subject)));
  const material = attr?.material;
  if (material && (material.color || material.cleanLines || material.renderStyle)) {
    for (const group of targets.length ? targets : [null]) {
      if (group && hints.preserveSubjects.includes(group.id)) continue;
      for (const [property, value] of [["color", material.color], ["style", material.cleanLines ? "clean_line_art" : material.renderStyle]]) {
        if (!value) continue;
        // Explicit attributed values supersede model suggestions for that property.
        for (let i=operations.length-1;i>=0;i--) if (operations[i].target.scope === "group" && operations[i].target.groupId === (group?.id || "") && operations[i].property === property) operations.splice(i,1);
        operations.push({ target: { scope: "group", groupId: group?.id || "", selector: { ...hints.selector, subjectHint: group?.subject || subjects[0] || "装饰" } },
          op: mode === "create" ? "add" : "set", property, value, confidence: "high", sourceText: material.text.slice(0,80) });
      }
    }
  }
  if (attr?.writingZone && attr.writingZone !== "none") operations.push({ target: { scope: "canvas" }, op: "set", property: "blankZone", value: attr.writingZone });
  if (attr?.placement?.mode !== "auto") for (const group of targets) operations.push({ target: { scope: "group", groupId: group.id }, op: "set", property: "position", value: attr.placement });


  return {
    patch: {
      mode,
      operations,
      constraints: {
        forbiddenSubjects: hints.forbiddenSubjects,
        forbidFrame: hints.forbidFrame,
        removeMaterialBackground: hints.removeMaterialBackground,
        placement: attr?.placement?.mode !== "auto" ? attr.placement : null,
        writingZone: attr?.writingZone !== "none" ? attr?.writingZone : null,
        countPlan: hints.countPlan
      }
    },
    errors,
    warnings
  };
}
