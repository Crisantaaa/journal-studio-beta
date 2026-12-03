import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {createRuntimeContext} from "./runtime-test-context.mjs";
import * as contract from "../worker/parser/index.js";

const html=readFileSync(new URL("../worker/index.html",import.meta.url),"utf8");
const slice=(from,to)=>{const a=html.indexOf(from),b=html.indexOf(to,a);assert.ok(a>=0&&b>a,from);return html.slice(a,b);};
const prompts=[];
let id=0;
const ctx=createRuntimeContext({PAGE_W:794,REMOTE:false,File,Blob,console,
  aiAccount:()=>({}),page:()=>({id:"test",elements:[]}),libraryAssets:[],
  fetch:async(_url,options)=>{prompts.push(JSON.parse(options.body).prompt);return new Response(new Blob([new Uint8Array([137,80,78,71])],{type:"image/png"}));},
  remoteAddAsset:async()=>`asset-${++id}`
});
vm.runInContext([
  slice("function latestChatDesignSpec(","function designBriefForTurn("),
  slice("function explicitBackgroundPlan(","function parseKolorsLayoutReply("),
  slice("function kolorsScenePlacement(","function limitedEditCandidates("),
  slice("async function addDesignedBotanicalAsset(","function selectDesignVisuals("),
  slice("function applyDesignReviewFix(","function designReviewProblem("),
  slice("function reviseDesignSpec(","function reviseFromDesignReview(")
].join("\n"),ctx);
const plain=x=>JSON.parse(JSON.stringify(x));
const request="生成浅绿色手账背景，在画布的四个角上加入红色线条植物装饰";
const attrs=contract.extractAttributedSpecs(request);
assert.equal(attrs.placement.mode,"corners");
assert.equal(attrs.canvas.color.colorName,"绿色");
assert.equal(attrs.material.color.colorName,"红色");
assert.equal(contract.detectDecorationCountPlan(request).target,4);
const build=(request,groups=[{id:"g1",subject:"植物枝叶"}])=>ctx.expandDistributedDecorationGroups(ctx.separateDesignRoles({groups,background:{kind:"full_page_color"},layoutSeed:72},request,"test"),request,1123);
const corners=build(request);
const cornerSpec=await ctx.generateKolorsScene(corners,1123,"",{textContent:""});
ctx.assertComposedSpec(cornerSpec,new Set(),1123);
assert.equal(new Set(cornerSpec.layers.map(l=>l.groupId)).size,4);
for(const [i,g] of corners.groups.entries()){
  const l=cornerSpec.layers.find(l=>l.groupId===g.id);
  assert.equal(l.x+l.w/2>397,i%2===1);
  assert.equal(l.y+l.h/2>561.5,i>=2);
  assert.ok(l.x>=0&&l.y>=0&&l.x+l.w<=794&&l.y+l.h<=1123);
}
assert.ok(cornerSpec.layers.every(l=>["#a94743","#d47b70"].includes(l.stroke)));
for(const zone of ["left","right"]){
  const decision=build(`${zone==="right"?"右":"左"}侧留白，三处红色线条植物装饰`);
  const spec=await ctx.generateKolorsScene(decision,1123,"",{textContent:""});
  assert.equal(decision.writingZone,zone);
  assert.ok(spec.layers.every(l=>zone==="right"?l.x+l.w<397:l.x>397));
}
const light=ctx.explicitBackgroundPlan("浅绿色手账背景，右侧书写","test");
const dark=ctx.explicitBackgroundPlan("深绿色手账背景，右侧书写","test");
assert.notDeepEqual(plain(light.background.stops),plain(dark.background.stops));
const canvas={};ctx.applyBackgroundPlan(canvas,light);
assert.equal(canvas.writingZone,"right");assert.equal(canvas.generator,null);
const specific=build("在左下角加入红色线条植物装饰");
assert.equal(specific.groups.length,1);
assert.equal(specific.groups[0].slot,"bottom_left");

// Non-botanical count, color and style use exactly the same contract.
for(const subject of ["小星星","咖啡杯","蝴蝶结"]){
  const decision=build(`在画布四周加入三处红色简笔画${subject}`,[{id:"g1",subject}]);
  assert.equal(decision.groups.length,3);
  const spec=await ctx.generateKolorsScene(decision,1123,"",{textContent:""});
  assert.equal(spec.layers.length,3);
  assert.ok(prompts.at(-1).includes("#a94743")&&prompts.at(-1).includes("Minimal clean line art"));
}
const prior={background:{type:"solid",color:"#e9f0e8"},writingZone:"left",layers:[
  {type:"image",groupId:"cup",assetId:"old-cup",x:450,y:80,w:170,h:190},
  {type:"image",groupId:"plant",assetId:"old-plant",x:440,y:700,w:170,h:190}
],groups:[{id:"cup",subject:"咖啡杯",palette:["#745b91"],renderStyle:"illustration"},{id:"plant",subject:"植物枝叶"}]};
const revised=await ctx.reviseChatDesign({},prior,"将咖啡杯改成红色简笔画，背景保持不变",1123,"",{textContent:""});
assert.deepEqual(plain(revised.spec.layers.find(l=>l.groupId==="plant")),prior.layers[1]);
assert.deepEqual(plain(revised.spec.background),prior.background);
assert.equal(revised.spec.layers[0].x,450);
assert.equal(revised.spec.groups.find(g=>g.id==="cup").palette[0],"#a94743");
const moved=await ctx.reviseChatDesign({},prior,"植物装饰放在画布四个角上",1123,"",{textContent:""});
assert.equal(moved.spec.groups.filter(g=>g.id.startsWith("plant-part")).length,4);
assert.equal(new Set(moved.spec.layers.filter(l=>l.groupId.startsWith("plant-part")).map(l=>l.groupId)).size,4);

// Incremental additions inherit line style/palette and do not make image requests.
const adding={...structuredClone(prior),groups:[],layers:[],materialPlan:{palette:["#a94743","#d47b70"],style:"clean_line_art",colorName:"红色",explicitColor:true,explicitStyle:true}};
const calls=prompts.length;
await ctx.addDesignedBotanicalAsset(adding,"再增加一些植物装饰",1123,"",{textContent:""});
assert.equal(prompts.length,calls);
assert.ok(adding.layers.every(l=>l.type==="shape"&&["#a94743","#d47b70"].includes(l.stroke)));

// Guard rejection is atomic, with a visible reason and original layers intact.
for(const corrupt of [
  s=>s.layers.pop(),
  s=>{s.layers[0].stroke="#00ff00";},
  s=>{s.layers[0].x=397;}
]){
  const spec=structuredClone(cornerSpec),before=plain(spec.layers),candidate=structuredClone(spec);
  corrupt(candidate);assert.equal(contract.commitReviewedCandidate(spec,candidate),false);
  assert.deepEqual(plain(spec.layers),before);assert.equal(spec.reviewFailed,true);
  assert.ok(spec.reviewConstraintFailures.length);
}
const before=plain(cornerSpec.layers);
assert.equal(ctx.applyDesignReviewFix(cornerSpec,corners,{issue:"cluttered",fixes:["reduce_clutter"]},1123),false);
assert.deepEqual(plain(cornerSpec.layers),before);
console.log("Design execution contract: placement, blank zones, palettes, revisions and atomic review passed");
