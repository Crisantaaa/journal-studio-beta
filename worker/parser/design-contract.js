/** Shared execution contract. Renderers consume these values; reviews never invent intent. */
export function normalizePlacement(value) {
  if (typeof value === "string") return { mode: value === "edges" ? "edges" : "auto", slots: [] };
  return { mode: value?.mode || "auto", slots: [...(value?.slots || [])] };
}

export function parseSpatialPlacement(text) {
  const slots = [];
  for (const [word, slot] of [["左上", "top_left"], ["右上", "top_right"], ["左下", "bottom_left"], ["右下", "bottom_right"]]) {
    if (String(text).includes(word)) slots.push(slot);
  }
  if (slots.length) return { mode: "specific", slots };
  if (/四(?:个)?角(?:落)?/.test(text)) return { mode: "corners", slots: ["top_left", "top_right", "bottom_left", "bottom_right"] };
  if (/四周|周围|边缘|四边|两侧/.test(text)) return { mode: "edges", slots: [] };
  return { mode: "auto", slots: [] };
}

export function parseWritingZone(text) {
  return /右侧.{0,8}(?:留白|书写)/.test(text) ? "right"
    : /左侧.{0,8}(?:留白|书写)/.test(text) ? "left"
    : /中(?:央|间).{0,8}(?:留白|书写)/.test(text) ? "center" : "none";
}

export function adjustPaletteTone(palette, tone) {
  if (!tone) return [...palette];
  return palette.map(color => /^#[\da-f]{6}$/i.test(color) ? "#" + [1, 3, 5].map(i => {
    const c = parseInt(color.slice(i, i + 2), 16);
    return Math.round(tone === "lighter" ? c * .76 + 255 * .24 : tone === "softer" ? c * .75 + 225 * .25 : c * .62).toString(16).padStart(2, "0");
  }).join("") : color);
}

export function decorationMaterialPlan(material, prior = null, botanical = false) {
  const palettes = {
    绿色: ["#3f7653", "#779b72", "#b9cbb2"], 红色: ["#a94743", "#d47b70", "#e8b4a4"],
    金色: ["#a98342", "#d2b36d", "#eee0b8"], 蓝色: ["#416e91", "#88a8bc", "#c8d8dd"],
    粉色: ["#b96e85", "#dfa9b7", "#f0d8dc"], 白色: ["#f3f0e8", "#d9d7ca", "#8d978a"],
    黑色: ["#343b39", "#646d67", "#a6aca3"], 黄色: ["#b99641", "#dfc681", "#f1e5bc"],
    紫色: ["#745b91", "#a58ab8", "#d8c9e2"], 橙色: ["#bd7048", "#dba075", "#efd2b4"],
    灰色: ["#596a70", "#91a0a2", "#cbd2d0"], 红金色: ["#a94743", "#d2b36d", "#eee0b8"]
  };
  const color = material?.color, named = color?.colorName;
  const palette = color?.hex?.length ? color.hex : palettes[named] || prior?.palette || (botanical ? palettes.绿色 : palettes.黑色);
  const tone = color?.tone || null;
  const style = material?.cleanLines ? "clean_line_art" : material?.renderStyle || prior?.style || "illustration";
  return { palette: adjustPaletteTone(palette, tone), colorName: named || prior?.colorName || (botanical ? "绿色" : "黑色"), style,
    explicitColor: !!color || !!prior?.explicitColor, explicitStyle: !!material?.cleanLines || !!material?.renderStyle || !!prior?.explicitStyle };
}

/** Return pixel bounds. Explicit slots take precedence over blank-zone defaults. */
export function decorationPlacement(index, height, seed, placement, writingZone = "none", width = 794) {
  const p = normalizePlacement(placement), zone = /右|right/.test(writingZone) ? "right" : /左|left/.test(writingZone) ? "left" : /中|center/.test(writingZone) ? "center" : "none";
  let state = (Number(seed) || 1) >>> 0;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const w = Math.min(184, width * .24), h = Math.min(205, height * .24), margin = 28;
  const anchors = { top_left: [margin, 60], top_right: [width-w-margin, 60], bottom_left: [margin, height-h-margin], bottom_right: [width-w-margin, height-h-margin] };
  let slots = p.slots;
  if (!slots.length && p.mode === "corners") slots = Object.keys(anchors);
  if (slots.length) {
    const slot = slots[index % slots.length], anchor = anchors[slot];
    if (!anchor) throw new Error("未知装饰位置：" + slot);
    for (let i=0;i<index*2;i++) random();
    return { x: anchor[0]+Math.round(random()*8), y: Math.min(height-h-margin,anchor[1]+Math.round(random()*8)), w, h, slot };
  }
  const bands = [0, 1, 2];
  for (let i=2;i>0;i--) { const j=Math.floor(random()*(i+1)); [bands[i],bands[j]]=[bands[j],bands[i]]; }
  const initialRight = random() > .5;
  const band = bands[index % 3], right = zone === "left" ? true : zone === "right" ? false : (index % 2 === 0 ? initialRight : !initialRight);
  for(let i=0;i<index*2;i++) random();
  return { x: right ? width-w-margin-Math.round(random()*12) : margin+Math.round(random()*12), y: [60, (height-h)*.48, height-h-margin][band]+Math.round(random()*8), w, h };
}

export function respectWritingZone(box, writingZone, width, height) {
  const zone = /右|right/.test(writingZone) ? "right" : /左|left/.test(writingZone) ? "left" : /中|center/.test(writingZone) ? "center" : "none";
  let {x,y,w,h} = box;
  w = Math.min(w,width-32); h = Math.min(h,height-32);
  if (zone === "left") { w=Math.min(w,width*.46); x=Math.max(width*.52,Math.min(width-w-16,x)); }
  if (zone === "right") { w=Math.min(w,width*.46); x=Math.max(16,Math.min(width*.48-w,x)); }
  if (zone === "center") { w=Math.min(w,width*.24); x=x+w/2>width/2?width-w-16:16; }
  return {x:Math.max(0,Math.min(width-w,x)),y:Math.max(0,Math.min(height-h,y)),w,h};
}

