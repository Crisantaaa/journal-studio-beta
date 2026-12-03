import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {createRuntimeContext} from "./runtime-test-context.mjs";
import {attachDesignState,validateDesignSpec,normalizeDesignState,DesignValidationError} from "../worker/parser/index.js";

const html=readFileSync(new URL("../worker/index.html",import.meta.url),"utf8");
const slice=(from,to)=>{const a=html.indexOf(from),b=html.indexOf(to,a);assert.ok(a>=0&&b>a,from);return html.slice(a,b);};
const request="生成浅绿色手账背景，在画布四周加入三到四处线条感的红色的植物装饰，植物装饰放在画布的四个角上";
const chat={id:"chat",messages:[]},p={id:"page",elements:[],designLayerIds:[],height:1123};
const bubbles=[],calls=[],nodes=new Map();
let renders=0;
const ctx=createRuntimeContext({PAGE_W:794,SERVER:true,REMOTE:false,aiPending:false,aiPreview:null,previewComparing:false,libraryAssets:[],console,
  cfg:()=>({key:"",url:"",model:"test"}),aiAccount:()=>({}),currentChat:()=>chat,page:()=>p,pageHeight:()=>p.height,
  document:{getElementById:id=>{if(!nodes.has(id))nodes.set(id,{value:"",disabled:false});return nodes.get(id);},createElement:()=>({addEventListener(){}})},
  pushMsg:(role,text,spec)=>{bubbles.push({role,text,spec});return {remove(){},appendChild(){}};},
  persist(){},renderPage(){renders++;},toast(){},
  capturePageEditSnapshot:async()=>({signature:"test"}),pageMatchesEditSnapshot:async()=>true,
  // Only browser image capture and model transport are replaced; planning, validation,
  // send(), review parsing and beginBgPreview() all execute production code.
  designPreviewThumbnail:async()=>"data:image/png;base64,test",
  fetch:async(url,options)=>{
    assert.equal(url,"/api/ai","the deterministic vector path must not call image generation");
    const body=JSON.parse(options.body);calls.push(body.purpose);
    let answer;
    if(body.purpose==="design-requirements")answer=JSON.stringify({background:{scope:"full_page",colors:["绿色"]},subjects:[{name:"植物枝叶",colors:["红色"],renderStyle:"clean_line_art"}]});
    else if(body.purpose==="design-layout")answer="L|#e9f0e8,#f7f4ea,#507b5b|60,10,24,24";
    else if(body.purpose==="vision"){
      const prompt=body.messages[0].content.find(c=>c.type==="text").text;
      const blueprint=JSON.parse(prompt.split("设计蓝图：")[1].split("。用户需求：")[0]);
      answer=JSON.stringify({score:3,issue:"none",fixes:[],comment:"通过",requirementResults:blueprint.requirements.map(r=>({id:r.id,passed:true,comment:"通过"}))});
    }else throw new Error("Unexpected model call: "+body.purpose);
    return new Response(JSON.stringify({choices:[{message:{content:answer}}]}));
  }
});
const constants=html.split(/\r?\n/).filter(l=>/^const (DESIGN_REQUIREMENTS_PROMPT|DESIGN_LAYOUT_PROMPT)=/.test(l)).join("\n");
vm.runInContext([
  constants,
  slice("function designSubject(","/* === BEGIN_INTENT_PARSER_MODULE"),
  slice("function latestUnresolvedDesignReview(","function selectDesignVisuals("),
  slice("function selectDesignVisuals(","function addFoodDetailLayers("),
  slice("function designRequirementChecklist(","function parseDesignScene("),
  slice("function kolorsScenePlacement(","async function designPreviewThumbnail("),
  slice("async function reviewDesignPreview(","function addBotanicalStructure("),
  slice("async function requestDesignReply(","function setAiDraft("),
  html.match(/function beginBgPreview\([^\r\n]+/)[0]
].join("\n"),ctx);
await ctx.send(request);
assert.ok(!bubbles.some(b=>b.text.startsWith("请求未完成")),bubbles.map(b=>b.text).join("\n"));
assert.ok(ctx.aiPreview,"screenshot request must reach the actual preview entry point");
assert.equal(renders,1);
assert.deepEqual(calls,["design-requirements","design-layout","vision"]);
const spec=ctx.aiPreview.spec;
assert.equal(spec.layers.length,12);
assert.equal(new Set(spec.layers.map(l=>l.groupId)).size,4);
assert.ok(spec.layers.every(l=>["#a94743","#d47b70"].includes(l.stroke)));
assert.equal(spec.designState.version,"2.2.0");
assert.equal(spec.designStateV2,undefined);
assert.ok(spec.instructionState.subjects);
assert.equal(ctx.inspectComposedSpec(spec,new Set(),1123).ok,true);
assert.equal(spec.reviewFailed,false);
assert.equal(chat.designDraft.layers.length,12);

// Required groups and layout slots are frozen independently of mutable rendered output.
const negative=(code,mutate)=>{
  const broken=structuredClone(spec);mutate(broken);
  const report=ctx.inspectComposedSpec(broken,new Set(),1123);
  assert.equal(report.ok,false,code);
  const previousPreview=ctx.aiPreview;
  assert.throws(()=>ctx.beginBgPreview(broken),e=>e.code==="DESIGN_VALIDATION_FAILED");
  assert.equal(ctx.aiPreview,previousPreview,"invalid drafts must not replace the existing preview");
  assert.ok(report.errors.some(e=>e.code===code),JSON.stringify(report));
  assert.throws(()=>ctx.assertComposedSpec(broken,new Set(),1123),e=>e.code==="DESIGN_VALIDATION_FAILED"&&e.report.errors.some(i=>i.code===code));
};
negative("OUT_OF_BOUNDS",s=>s.layers[0].x=794);
negative("ASSET_MISSING",s=>{s.layers[0]={...s.layers[0],type:"image",assetId:"missing"};});
negative("VECTOR_PATH",s=>s.layers[0].pathData='M0 0" onload="bad');
negative("PLACEMENT_COVERAGE",s=>{for(const l of s.layers.filter(l=>l.groupId===s.groups[0].id)){l.x=350;l.y=450;}});
negative("DECORATION_COUNT",s=>{const ids=new Set(s.groups.slice(0,2).map(g=>g.id));s.layers=s.layers.filter(l=>!ids.has(l.groupId));});
negative("SUBJECT_MISSING",s=>{const id=s.groups[0].id;s.groups=s.groups.filter(g=>g.id!==id);s.layers=s.layers.filter(l=>l.groupId!==id);});
assert.throws(()=>ctx.expandDistributedDecorationGroups({groups:[{id:"g1",subject:"植物"}]},"三处线条植物放在画布四个角上",1123),e=>e.code==="DESIGN_VALIDATION_FAILED"&&e.report.errors[0].code==="CONSTRAINT_CONFLICT");

// Automatic composition is advisory; explicit slot validation is subject-neutral.
const auto=structuredClone(spec);auto.placement={mode:"auto",slots:[]};
for(const g of auto.groups){g.placement=auto.placement;delete g.slot;}
for(const l of auto.layers)l.y=60;
attachDesignState(auto,auto);
const autoReport=ctx.inspectComposedSpec(auto,new Set(),1123);
assert.equal(autoReport.ok,true);
assert.ok(Object.isFrozen(ctx.DESIGN_LIMITS));
assert.ok(autoReport.warnings.some(w=>w.code==="AUTO_DISTRIBUTION"));
for(const subject of ["小星星","咖啡杯","蝴蝶结"]){
  const copy=structuredClone(spec);for(const g of copy.groups)g.subject=subject;
  assert.equal(ctx.inspectComposedSpec(copy,new Set(),1123).ok,true);
}
for(const height of [600,1123,1600])for(const seed of [0,42,813]){
  const decision=ctx.expandDistributedDecorationGroups(ctx.separateDesignRoles({groups:[{id:"g1",subject:"植物枝叶"}],layoutSeed:seed},request,"page"),request,height);
  const rendered=await ctx.generateKolorsScene(decision,height,"",{textContent:""});
  ctx.assertComposedSpec(rendered,new Set(),height);
}

// Historical V2 and older instruction snapshots migrate to the same canonical shape.
const legacy=structuredClone(spec);legacy.designStateV2=legacy.designState;legacy.designState=legacy.instructionState;delete legacy.instructionState;
assert.deepEqual(JSON.parse(JSON.stringify(normalizeDesignState(legacy).constraints)),JSON.parse(JSON.stringify(spec.designState.constraints)));
attachDesignState(legacy);
assert.equal(legacy.designStateV2,undefined);
assert.ok(legacy.designState.canvas&&legacy.instructionState.subjects);
console.log("Real send-to-preview pipeline and typed validation regressions passed");

// Each decoration set owns its own count, even when unrelated subjects share a page.
const mixed=structuredClone(spec);
mixed.groups.push({id:"cup-part1",subject:"咖啡杯",distributionRoot:"cup",decorationPlan:{min:1,max:1,target:1},placement:{mode:"auto",slots:[]}});
mixed.layers.push({type:"image",assetId:"cup",groupId:"cup-part1",x:300,y:400,w:100,h:100});
attachDesignState(mixed,mixed);
assert.equal(ctx.inspectComposedSpec(mixed,new Set(["cup"]),1123).ok,true);
// The shared validator also guards review commit and preserves original geometry on failure.
const blank={groups:[{id:"g1",subject:"咖啡杯"}],layers:[{type:"image",assetId:"cup",groupId:"g1",x:20,y:80,w:250,h:280}],explicitWritingZone:"right"};
attachDesignState(blank,blank);
const candidate=structuredClone(blank);candidate.layers[0].w=500;
assert.equal(ctx.commitReviewedCandidate(blank,candidate,{allowedAssetIds:new Set(["cup"])}),false);
assert.equal(blank.layers[0].w,250);
assert.ok(blank.reviewValidationErrors.some(e=>e.code==="WRITING_ZONE"));
