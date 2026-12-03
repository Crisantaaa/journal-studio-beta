/**
 * Lexical hints & head-noun attribution extractor.
 * Strips spatial placement phrases (e.g. "在画布四周") before attributing color/style/pattern
 * modifiers to their true target head noun (canvas vs. material).
 */

import { parseSpatialPlacement, parseWritingZone } from "./design-contract.js";

export const PARSER_LEXICON = {
  background: ["背景", "画布", "底色", "底纹", "底图", "纸张颜色", "页面颜色", "整体色调", "全页", "整页"],
  botanical: ["植物", "绿植", "枝叶", "叶片", "叶子", "花卉", "花草", "枝条", "藤蔓", "植被"],
  styles: [
    "梦核", "梦幻", "复古", "清爽", "极简", "水彩", "线稿", "线描", "手绘", "拼贴",
    "新中式", "奶油风", "胶片感", "蜡笔", "铅笔", "版画", "写实", "扁平插画",
    "简约线条", "线条感", "线条风", "素描", "扁平风", "工笔", "剪纸", "水墨"
  ],
  subjects: ["独角兽", "植物", "绿植", "枝叶", "花卉", "咖啡杯", "灯泡", "高脚杯", "小星星", "星星", "蝴蝶结", "猫", "狗", "人物"],
  colors: {
    红色: "#a83f37", 金色: "#c79a4d", 绿色: "#507b5b", 蓝色: "#527a9a",
    粉色: "#d9a6ad", 米色: "#eee3d2", 白色: "#ffffff", 黑色: "#343434",
    黄色: "#b99641", 紫色: "#745b91", 橙色: "#bd7048", 灰色: "#596a70"
  }
};

const SPATIAL_PLACEMENT_RE = /(?:在|沿|于)?(?:画布|页面|画面|整页)(?:的)?(?:四周|周围|四(?:个)?角(?:落)?|边缘|四边|两侧|顶部|底部|左上角?|右上角?|左下角?|右下角?|上)/g;
const CANVAS_HEAD_RE = /(?:手帐)?(?:背景|画布|底色|底纹|底图|纸面|纸张颜色|页面颜色|整体色调|整页|全页)/;
const MATERIAL_HEAD_RE = /(?:植物|绿植|枝叶|叶片|叶子|花卉|花朵|花草|枝条|藤蔓|植被|咖啡杯|小星星|星星|蝴蝶结|灯泡|高脚杯|独角兽|猫|狗|人物|素材|插画|装饰)/;
const CLEAN_LINE_RE = /清爽线条|简笔画|线稿|线描|单线|极简线条|简约线条(?:风)?|线条感|线条风|细线条|勾线|轮廓线|线性插画|线条/;
const COLOR_NAMES_RE = /(红金|金红|红色|金色|绿色|蓝色|粉色|白色|黑色|黄色|紫色|橙色|灰色|米色|米白|#[0-9a-fA-F]{6})/;

export function splitClauses(text) {
  return String(text || "")
    .split(/[，,。；;\n]/)
    .map(c => c.trim())
    .filter(Boolean);
}

export function hasLexiconWord(text, area) {
  const value = String(text || "");
  return (PARSER_LEXICON[area] || []).some(word => value.includes(word));
}

export function detectMaterialBackgroundRemoval(text) {
  const request = String(text || "");
  return /(?:素材|图片|插画|植物|绿植|枝叶|花卉).{0,14}(?:去掉|去除|删除|不要|抠掉|移除).{0,8}(?:背景|底色|白底|底板)|(?:去掉|去除|删除|不要|抠掉|移除).{0,8}(?:素材|图片|插画|植物|绿植|枝叶|花卉).{0,14}(?:背景|底色|白底|底板)|(?:素材|图片|插画|植物|绿植|枝叶|花卉).{0,12}(?:白底|底板|底色|背景).{0,8}(?:去掉|去除|删除|抠掉|移除)|(?:素材|图片|插画|植物|绿植|枝叶|花卉).{0,12}(?:透明底|透明背景|抠图|无白底|不要白底)|(?:抠图|透明底|透明背景).{0,12}(?:素材|图片|插画|植物|绿植|枝叶|花卉)/.test(request);
}

export function detectMaterialFrameRemoval(text) {
  const request = String(text || "");
  return /(?:去掉|去除|移除|删除|不要|取消).{0,14}(?:植物|绿植|枝叶|花卉|素材|图片|插画).{0,10}(?:画框|相框|边框|外框|框线)|(?:植物|绿植|枝叶|花卉|素材|图片|插画).{0,12}(?:画框|相框|边框|外框|框线).{0,8}(?:去掉|去除|移除|删除|取消)|(?:植物|绿植|枝叶|花卉|素材|图片|插画).{0,8}(?:不要|不带|无)(?:画框|相框|边框|外框|框线)/.test(request);
}

export function detectBackgroundToneAdjustment(text) {
  const clauses = splitClauses(text).filter(clause =>
    hasLexiconWord(clause, "background") &&
    !/(?:背景|画布|底色|底纹|底图|纸面).{0,10}(?:保持|不变|不动|照旧|保留|别改|不要改)|(?:保持|保留|别改|不要改|不动|照旧).{0,10}(?:背景|画布|底色|底纹|底图|纸面)/.test(clause) &&
    !detectMaterialBackgroundRemoval(clause)
  );
  for (const clause of clauses) {
    if (/(?:降低|减少|减弱).{0,6}饱和|低饱和|柔和一些|柔和一点|更柔和|不那么鲜艳/.test(clause)) return "softer";
    if (/浅一些|浅一点|更浅|淡一些|淡一点|更淡|亮一些|亮一点|更亮|提亮|调浅|调淡/.test(clause)) return "lighter";
    if (/深一些|深一点|更深|暗一些|暗一点|更暗|浓一些|浓一点|加深|压暗|调深/.test(clause)) return "darker";
  }
  return null;
}

export function detectDecorationCountPlan(request) {
  const text = String(request || "")
    .replace(/[－—–~～]/g, "-")
    .replace(/([1-6一二两三四五六])[至到](?=[1-6一二两三四五六])/g, "$1-");
  const chinese = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const bound = text.match(/(?:至少|不少于|起码|不低于|最多|不超过|至多)\s*([1-6一二两三四五六])\s*(?:处|组)|([1-6一二两三四五六])\s*(?:处|组)\s*(?:以上|以内|以下)/);
  if (bound) {
    const raw = bound[1] || bound[2];
    const count = Number(raw) || chinese[raw];
    const upper = /最多|不超过|至多|以内|以下/.test(bound[0]);
    return upper ? { min: 1, max: count, target: count, explicit: true } : { min: count, max: 6, target: count, explicit: true };
  }
  const numeric = text.match(/(?:装饰组数[：:]?[^\n]{0,12})?([1-6])\s*-\s*([1-6])\s*(?:处|组)/);
  if (numeric) {
    const min = Math.min(Number(numeric[1]), Number(numeric[2]));
    const max = Math.max(Number(numeric[1]), Number(numeric[2]));
    return { min, max, target: Math.min(6, Math.round((min + max) / 2)), explicit: true };
  }
  const single = text.match(/(?:装饰组数[：:]?[^\n]{0,8})?([1-6])\s*(?:处|组)/);
  if (single) {
    const count = Number(single[1]);
    return { min: count, max: count, target: count, explicit: true };
  }
  const spoken = text.match(/([一二两三四五六])\s*(?:到|至|-)\s*([一二两三四五六])\s*(?:处|组)/);
  if (spoken) {
    const min = chinese[spoken[1]];
    const max = chinese[spoken[2]];
    return { min, max, target: Math.round((min + max) / 2), explicit: true };
  }
  const one = text.match(/([一二两三四五六])\s*(?:处|组)/);
  if (one) {
    const count = chinese[one[1]];
    return { min: count, max: count, target: count, explicit: true };
  }
  if (/多处|各处|分散|分开|不同(?:位置|角落)/.test(text)) return { min: 3, max: 6, target: 3, explicit: false };
  if (/四(?:个)?角(?:落)?/.test(text)) return { min: 4, max: 4, target: 4, explicit: true };
  return null;
}

export function detectTargetSelector(request) {
  const text = String(request || "");
  const ordinalRaw = text.match(/第\s*([1-6一二三四五六])\s*(?:处|组|个)/)?.[1];
  const chinese = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const ordinal = ordinalRaw ? (chinese[ordinalRaw] || Number(ordinalRaw) || null) : null;
  const corner = text.match(/左上|右上|左下|右下/)?.[0] || "";
  return { ordinal, corner };
}

function extractColorFromSegment(seg) {
  if (!seg) return null;
  if (/红金|金红|红色.{0,8}金色|金色.{0,8}红色/.test(seg)) return { colorName: "红金色", hex: [], redGold: true, tone: null };
  const hex = (seg.match(/#[0-9a-fA-F]{6}/g) || []).slice(0, 2);
  const colorList = ["红色", "金色", "绿色", "蓝色", "粉色", "白色", "黑色", "黄色", "紫色", "橙色", "灰色", "米白", "米色"];
  const colorName = colorList.find(c => seg.includes(c)) || null;
  let tone = null;
  if (colorName && new RegExp(`(?:浅|淡|柔|亮)${colorName.slice(0, 1)}|${colorName}.{0,6}(?:浅|淡|亮|柔和)`).test(seg)) tone = "lighter";
  else if (colorName && new RegExp(`(?:深|暗|浓)${colorName.slice(0, 1)}|${colorName}.{0,6}(?:深|暗|浓)`).test(seg)) tone = "darker";
  else if (/(?:颜色|色彩|配色).{0,6}(?:浅|淡|亮|柔和|提亮)/.test(seg)) tone = "lighter";
  else if (/(?:颜色|色彩|配色).{0,6}(?:深|暗|浓|压暗)/.test(seg)) tone = "darker";
  if (!hex.length && !colorName && !tone) return null;
  return { colorName, hex, redGold: false, tone };
}

/**
 * Head-noun modifier attribution:
 * 1. Strip spatial placement phrases (e.g. "在画布四周") so "画布" as a location doesn't pollute targets.
 * 2. Attribute each clause/phrase to "canvas", "material", or split mixed clauses at head-noun boundaries.
 */
export function extractAttributedSpecs(request) {
  const raw = String(request || "").split("请保留明确指定的主体、颜色和范围；修改当前方案时")[0];
  const placement = parseSpatialPlacement(raw);
  const writingZone = parseWritingZone(raw);
  const cleaned = raw.replace(SPATIAL_PLACEMENT_RE, " ");
  const clauses = splitClauses(cleaned);

  const canvasSegments = [];
  const materialSegments = [];
  let activeSubject = null;

  for (const clause of clauses) {
    if (detectMaterialBackgroundRemoval(clause) && !/画布|整页|全页|页面背景/.test(clause)) {
      materialSegments.push(clause);
      activeSubject = "material";
      continue;
    }
    const hasCanvas = CANVAS_HEAD_RE.test(clause);
    const hasMaterial = MATERIAL_HEAD_RE.test(clause);

    if (hasCanvas && !hasMaterial) {
      canvasSegments.push(clause);
      activeSubject = "canvas";
    } else if (hasMaterial && !hasCanvas) {
      materialSegments.push(clause);
      activeSubject = "material";
    } else if (hasCanvas && hasMaterial) {
      // Split a single clause containing both head nouns, respecting right-headed NP compounds (e.g. "红金色的植物手帐背景")
      const cIdx = clause.search(CANVAS_HEAD_RE);
      const mIdx = clause.search(MATERIAL_HEAD_RE);
      if (cIdx >= 0 && mIdx >= 0) {
        const cMatch = clause.match(CANVAS_HEAD_RE)[0];
        const mMatch = clause.match(MATERIAL_HEAD_RE)[0];
        if (mIdx < cIdx && cIdx - (mIdx + mMatch.length) <= 3 && !/[画加放配用带改换]/.test(clause.slice(mIdx + mMatch.length, cIdx))) {
          // Compound noun phrase headed by canvas (e.g. "红金色的植物手帐背景") -> attributes belong to canvas
          canvasSegments.push(clause);
          activeSubject = "canvas";
        } else if (cIdx < mIdx) {
          canvasSegments.push(clause.slice(0, cIdx + cMatch.length));
          materialSegments.push(clause.slice(cIdx + cMatch.length));
        } else {
          materialSegments.push(clause.slice(0, mIdx + mMatch.length));
          canvasSegments.push(clause.slice(mIdx + mMatch.length));
        }
      }
    } else if (activeSubject && /(?:颜色|色彩|配色|画风|风格|呈现方式|线条|线稿|图案|花纹|纹理|浅一些|深一些|淡一点|柔和)/.test(clause)) {
      // Follow-up attribute clause like "要求颜色为蓝色，画风为简约线条风"
      if (activeSubject === "material") materialSegments.push(clause);
      else canvasSegments.push(clause);
    }
  }

  const canvasText = canvasSegments.join("，");
  const materialText = materialSegments.join("，");

  const canvasPreserved = canvasSegments.some(c =>
    /(?:背景|画布|底色|底纹).{0,12}(?:不变|不动|照旧|保持|保留|原样|不要改|别改)|(?:保持|保留|不要改|别改|不动|照旧).{0,12}(?:背景|画布|底色|底纹)/.test(c)
  );
  const activeCanvasText = canvasSegments.filter(c =>
    !/(?:背景|画布|底色|底纹).{0,12}(?:不变|不动|照旧|保持|保留|原样|不要改|别改)|(?:保持|保留|不要改|别改|不动|照旧).{0,12}(?:背景|画布|底色|底纹)/.test(c)
  ).join("，");

  const canvasColor = extractColorFromSegment(activeCanvasText);
  const canvasTone = detectBackgroundToneAdjustment(activeCanvasText) || canvasColor?.tone || null;
  const canvasPattern = /格子|格纹|棋盘/.test(activeCanvasText) ? "gingham"
    : /网格|方格/.test(activeCanvasText) ? "grid"
    : /线条|条纹/.test(activeCanvasText) ? "lines"
    : /点阵|波点|圆点/.test(activeCanvasText) ? "dots"
    : /无花纹|去掉花纹|纯色/.test(activeCanvasText) ? "none" : "";
  const canvasTexture = /晕染|斑驳/.test(activeCanvasText) ? "mottled" : /纸张|纸质|纸纹/.test(activeCanvasText) ? "paper" : "";
  const canvasEdited = !!activeCanvasText && !canvasPreserved && (
    !!canvasTone || !!canvasColor || !!canvasPattern || !!canvasTexture ||
    /(?:生成|设计|制作|做|画|修改|更改|改成|换成|改为|换为|调整|设置|设为|变成|去掉|删除|取消|增加|添加|渐变|波浪|水彩)/.test(activeCanvasText)
  );

  const materialColor = extractColorFromSegment(materialText);
  const materialCleanLines = CLEAN_LINE_RE.test(materialText);

  return {
    placement,
    writingZone,
    canvas: {
      text: activeCanvasText,
      preserved: canvasPreserved,
      edited: canvasEdited,
      color: canvasColor,
      tone: canvasTone,
      pattern: canvasPattern,
      texture: canvasTexture
    },
    material: {
      text: materialText,
      color: materialColor,
      renderStyle: /写实/.test(materialText) ? "realistic" : /水彩/.test(materialText) ? "watercolor" : /扁平/.test(materialText) ? "flat_illustration" : null,
      cleanLines: materialCleanLines
    }
  };
}

/** Subject-owned modifiers, including several differently colored subjects in one clause. */
export function extractSubjectMaterial(request, subject) {
  const all = extractAttributedSpecs(request).material;
  const names = [...new Set([...PARSER_LEXICON.subjects, ...PARSER_LEXICON.botanical])].sort((a,b)=>b.length-a.length);
  const matcher = new RegExp(names.join("|"), "g");
  const segments = [];
  for (const clause of splitClauses(all.text)) {
    const mentions = [...clause.matchAll(matcher)];
    for (const [i, mention] of mentions.entries()) {
      if (!String(subject).includes(mention[0]) && !(isPlantName(subject) && isPlantName(mention[0]))) continue;
      segments.push(mentions.length === 1 ? clause : clause.slice(i ? mentions[i-1].index + mentions[i-1][0].length : 0, mention.index + mention[0].length));
    }
  }
  if (!segments.length) return all;
  const own = extractAttributedSpecs(segments.join("，")).material;
  return { ...own, cleanLines: own.cleanLines || all.cleanLines, renderStyle: own.renderStyle || all.renderStyle };
}

function isPlantName(value) { return /植物|绿植|枝叶|叶片|叶子|花卉|花草|枝条|藤蔓|植被/.test(value); }

export function extractLexicalHints(request, priorState = null) {
  const text = String(request || "");
  const attributed = extractAttributedSpecs(text);
  const clauses = splitClauses(text);
  const preserveBackground = attributed.canvas.preserved;
  const removeMaterialBackground = detectMaterialBackgroundRemoval(text);
  const removeMaterialFrame = detectMaterialFrameRemoval(text);
  const backgroundTone = attributed.canvas.tone;
  const countPlan = detectDecorationCountPlan(text);
  const diversityRequested = hasLexiconWord(text, "botanical") &&
    (/(?:形状|形态|造型|素材|叶形).{0,8}(?:多样|变化|丰富|不同)|(?:多样|变化|丰富|不同).{0,8}(?:形状|形态|造型|素材|叶形)/.test(text) ||
      /不要重复|别都一样|不要都一样|换几种叶形|每处.{0,8}不同/.test(text));

  const forbiddenSubjects = PARSER_LEXICON.subjects.filter(name =>
    clauses.some(clause =>
      !detectMaterialBackgroundRemoval(clause) &&
      !detectMaterialFrameRemoval(clause) &&
      !/不要改|别改|保持|保留/.test(clause) &&
      new RegExp(`(?:不要|不画|禁止|去掉|移除).{0,5}${name}`).test(clause)
    )
  );

  const namedLine = text.match(/画面主体或装饰[：:]([^\n]+)/)?.[1] || "";
  const named = namedLine.split(/[，,、；;]+/).map(v => v.trim()).filter(Boolean);
  const explicitSubjects = (named.length ? named : PARSER_LEXICON.subjects.filter(name => text.includes(name)))
    .filter(name => !forbiddenSubjects.some(f => name.includes(f)));

  const preserveSubjects = [];
  if (priorState?.groups?.length) {
    for (const group of priorState.groups) {
      const subject = group.subject;
      const aliases = /植物|绿植|枝叶|花卉|藤蔓/.test(subject) ? ["植物", "绿植", "枝叶", "花卉", "藤蔓"] : [subject];
      const kept = aliases.some(name => {
        const safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`${safe}(?:的?(?:颜色|色彩|配色|位置|大小|画风|样式))?(?:保持不变|不变|不要改|别改|保持原样|保持(?:红|绿|蓝|黄|黑|白|粉|紫|橙|金|灰|原)(?:色)?)|(?:保持|保留|不要改|别改).{0,3}${safe}`).test(text);
      });
      if (kept) preserveSubjects.push(group.id);
    }
  }

  return {
    attributed,
    preserveUnmentioned: !!priorState && (/其他.{0,8}(?:不变|保持)|未提到.{0,8}(?:不变|保持)|只改|仅改/.test(text) || true),
    preserveBackground,
    preserveSubjects,
    backgroundTone,
    removeMaterialBackground,
    removeMaterialFrame,
    forbidFrame: removeMaterialFrame || /不要.{0,8}(?:边框|相框|画框)|无.{0,4}(?:边框|相框|画框)/.test(text),
    diversityRequested,
    countPlan: diversityRequested ? null : countPlan,
    forbiddenSubjects,
    explicitSubjects,
    styles: PARSER_LEXICON.styles.filter(word => text.includes(word)),
    selector: detectTargetSelector(text),
    resetRequested: /另起一页|新建(?:一页|一个项目|新的背景)|开始(?:一个)?全新(?:设计|页面)|从零开始设计/.test(text)
  };
}
