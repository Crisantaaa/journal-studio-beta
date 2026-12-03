import assert from 'node:assert/strict';
import {parseBackgroundContract,resolveBackgroundMode,selectBackgroundBase,compileBackground,verifyBackground,verifyPatchPreservation,nativeLineSubject,subjectAssetCandidates,blockingDesignIssues,normalizePageReview} from '../worker/background-design.js';

const req=(id,quote,kind,value,op='set')=>({id,quote,kind,value,origin:'explicit',op});
const run=(text,requirements,prior=null)=>{
  const doc=parseBackgroundContract(JSON.stringify({mode:prior?'patch':'create',requirements}),text);
  const result=compileBackground(doc,{prior});
  return {doc,...result};
};

{
  const {doc,spec}=run('什么都不要。白纸。最多一条细线。就这样。',[
    req('r1','什么都不要','negative',{target:'decoration'}),req('r2','白纸','surface',{color:'#FFFFFF'}),req('r3','最多一条细线','layout',{border:{width_px:1,style:'solid',color:'#000000',alpha:1}})]);
  assert.equal(spec.background.color,'#FFFFFF');assert.equal(spec.layers.length,0);
  assert.equal(spec.unfulfilled.length,0);
  assert.equal(verifyBackground(doc,spec).ok,true);
}
{
  const text='暗色 journal bg，#1E1E1E 底，标题等宽字体，边框 1px 虚线 rgba(255,255,255,0.2)，左边留 40% 空白放代码截图，不要渐变';
  const {doc,spec}=run(text,[req('r1','#1E1E1E 底','surface',{color:'#1E1E1E'}),req('r2','标题等宽字体','typography',{role:'title',family:'monospace'}),req('r3','边框 1px 虚线 rgba(255,255,255,0.2)','layout',{border:{width_px:1,style:'dashed',color:'#FFFFFF',alpha:.2}}),req('r4','左边留 40% 空白放代码截图','region',{purpose:'screenshot',side:'left',width_percent:40},'reserve'),req('r5','不要渐变','negative',{target:'gradient'},'remove')]);
  assert.equal(spec.background.color,'#1E1E1E');assert.equal(spec.background.type,'solid');assert.equal(spec.typographyRules.title.fontPreset,'mono');
  assert.equal(spec.reservedRegions[0].w,318);assert(spec.layers.some(l=>l.w===9&&l.h===1&&l.opacity===.2));
  assert.equal(verifyBackground(doc,spec).ok,true);
}
{
  const text='V60 暖棕色，留地方画风味轮，grid 不要太密，手写标题，底部留 3cm 写豆子信息';
  const {spec}=run(text,[req('r1','暖棕色','surface',{color:'#B48A61',pattern:'grid',density:'sparse'}),req('r2','留地方画风味轮','region',{purpose:'flavor_wheel',side:'center'},'reserve'),req('r3','手写标题','typography',{role:'title',family:'handwritten'}),req('r4','底部留 3cm 写豆子信息','region',{purpose:'bean_info',side:'bottom',height_mm:30},'reserve')]);
  assert.equal(spec.patternSpacing,64);assert.equal(spec.reservedRegions[1].h,160);assert.equal(spec.layers.filter(l=>l.role==='region_mask').length,2);
}
{
  const text='秋天露营，帐篷、篝火、有点雾，木头纹理的纸，角落贴我的星空照片，越糙越好';
  const {doc,spec,plan,unfulfilled}=run(text,[req('r1','帐篷','subject',{name:'帐篷'},'add'),req('r2','篝火','subject',{name:'篝火'},'add'),req('r3','有点雾','atmosphere',{effect:'fog',intensity:'low'}),req('r4','木头纹理的纸','surface',{texture:'wood'}),req('r5','角落贴我的星空照片','asset',{kind:'user_photo'},'reserve'),req('r6','越糙越好','style',{roughness:'high'})]);
  assert.equal(plan.filter(o=>o.type==='PlaceSubject').length,2);assert.equal(plan.filter(o=>o.type==='ReserveUserPhoto').length,1);
  assert.equal(spec.texture,'wood');assert.equal(spec.roughness,'high');assert.equal(spec.reservedRegions[0].purpose,'photo');
  assert.equal(spec.layers.filter(l=>l.type==='image').length,0);
  assert.equal(blockingDesignIssues(doc,spec,{ok:true,missing:[],conflicts:[],extras:[]},null).length,0);
}
{
  const text='素材库里 12 月银盐纸纹，A5 竖版，出血 3mm，250g 哑粉，4 张竖图 2×2，间距 8mm';
  const {spec,unfulfilled}=run(text,[req('r1','素材库里 12 月银盐纸纹','asset',{kind:'library',query:'银盐纸纹',month:12}),req('r2','A5 竖版，出血 3mm','output',{paper:'A5',orientation:'portrait',bleed_mm:3,dpi:300}),req('r3','4 张竖图 2×2，间距 8mm','layout',{columns:2,rows:2,gap_mm:8})]);
  assert.equal(spec.layoutGrid.columns,2);assert.equal(spec.outputSpec.bleedMm,3);
  assert.equal(spec.reservedRegions.filter(b=>b.purpose==='photo').length,4);
  assert(unfulfilled.some(x=>x.requirementId==='r1'));assert(unfulfilled.some(x=>x.requirementId==='r2'));
}
{
  const prior={pageHeight:1123,background:{type:'solid',color:'#BBAA99'},pattern:'grid',texture:'paper',layers:[],reservedRegions:[],typographyRules:{}};
  const text='整体再浅一点，格线去掉，标题换手写体，其他别动';
  const {spec}=run(text,[req('r1','整体再浅一点','surface',{lighten:true}),req('r2','格线去掉','negative',{target:'grid'},'remove'),req('r3','标题换手写体','typography',{role:'title',family:'handwritten'}),req('r4','其他别动','preserve',{paths:['unmentioned']})],prior);
  assert.equal(spec.pattern,'none');assert.notEqual(spec.background.color,'#BBAA99');assert.equal(spec.typographyRules.title.fontPreset,'maShan');
}
{
  const text='两个：一个婚前清单；另一个婚礼流程表。两个都 A5';
  const doc=parseBackgroundContract(JSON.stringify({mode:'multi',requirements:[req('r1','两个','output',{paper:'A5'})]}),text);
  const {spec,plan}=compileBackground(doc);assert.equal(plan.length,0);assert.equal(spec.unfulfilled.length,1);
}
{
  const text='请用指定帐篷素材';
  const {plan,spec}=run(text,[req('r1','指定帐篷素材','subject',{name:'帐篷',asset_id:'missing'},'add')]);
  assert.equal(plan.filter(op=>op.type==='PlaceSubject').length,0);assert.equal(spec.unfulfilled.length,1);
}
{
  const text='右上角一枝梅，别太满';
  const {doc,spec,plan}=run(text,[req('r1','右上角一枝梅','subject',{name:'梅枝',position:'top_right'},'add'),req('r2','别太满','style',{density:'low'})]);
  const subject=plan.find(op=>op.type==='PlaceSubject');assert(subject.box.x>500&&subject.box.y<100);
  spec.layers.push({type:'image',assetId:'manual-1',requirementIds:['r1'],...subject.box});
  assert.equal(verifyBackground(doc,spec,{allowedIds:new Set(['manual-1'])}).ok,true);
  spec.layers[0].x=-1;assert.equal(verifyBackground(doc,spec,{allowedIds:new Set(['manual-1'])}).ok,false);
}
assert.throws(()=>parseBackgroundContract(JSON.stringify({mode:'create',requirements:[]}), '#1E1E1E 底'),/遗漏精确颜色/);
assert.throws(()=>parseBackgroundContract(JSON.stringify({mode:'create',requirements:[]}), '什么都不要'),/遗漏零装饰/);
assert.throws(()=>parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','别整太干净','negative',{target:'decoration'})]}), '别整太干净'),/误判为零装饰/);
{
  const fire={type:'image',assetId:'pending-fire',requirementIds:['old-fire'],x:25,y:25,w:200,h:220,opacity:1};
  const applied={id:'applied-star',type:'image',assetId:'approved-star',x:500,y:800,w:100,h:100};
  const page={bg:{background:{type:'solid',color:'#986A4C'},pattern:'none'},elements:[applied],designLayerIds:[applied.id]};
  const preview={background:{type:'solid',color:'#986A4C'},pattern:'none',texture:'mottled',layers:[fire],preserveElementIds:[applied.id],reservedRegions:[]};
  const base=selectBackgroundBase(page,preview);
  assert.equal(base.prior.layers[0].assetId,'pending-fire');assert.deepEqual(base.appliedIds,['applied-star']);
  const text='增加线条感的帐篷素材';
  const modelDoc=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1',text,'subject',{name:'帐篷',style:'pencil_sketch'},'add')]}),text);
  const doc=resolveBackgroundMode(modelDoc,text,base.prior);
  assert.equal(doc.mode,'patch');
  const {spec,plan}=compileBackground(doc,{prior:base.prior});
  spec.preserveElementIds=base.appliedIds;
  assert.equal(spec.layers.filter(x=>x.assetId==='pending-fire').length,1);
  assert.equal(plan.filter(x=>x.type==='PlaceSubject').length,1);
  spec.unfulfilled.push({requirementId:'r1',reason:'Kolors 主体审查未通过'});
  assert.equal(verifyPatchPreservation(doc,base.prior,spec,base.appliedIds).ok,true);
  assert.equal(verifyBackground(doc,{...spec,layers:[...spec.layers,applied]},{allowedIds:new Set(['pending-fire','approved-star'])}).ok,true);
  assert.equal(verifyPatchPreservation(doc,base.prior,{...spec,layers:[]},base.appliedIds).ok,false);
  assert.equal(verifyPatchPreservation(doc,base.prior,{...spec,preserveElementIds:[]},base.appliedIds).ok,false);
  const reset=resolveBackgroundMode(modelDoc,'清空原设计，重新生成整页',base.prior);
  assert.equal(reset.mode,'create');assert.equal(compileBackground(reset,{prior:base.prior}).spec.layers.length,0);
  assert.equal(resolveBackgroundMode(modelDoc,'增加全新的帐篷素材',base.prior).mode,'patch');
  assert.equal(resolveBackgroundMode(modelDoc,'清空标题旁边的线',base.prior).mode,'patch');
  const noPreview=selectBackgroundBase(page,null);assert.equal(noPreview.prior.layers.length,0);assert.deepEqual(noPreview.appliedIds,['applied-star']);
  const replacedPreview=selectBackgroundBase(page,{...preview,preserveElementIds:[]});
  assert.deepEqual(replacedPreview.appliedIds,[],'hidden old page layers must not reappear in a follow-up preview');
  const inferredDoc={mode:'patch',requirements:[req('r1',text,'subject',{name:'帐篷'},'add'),{...req('r2',text,'surface',{color:'#FFFFFF'}),origin:'inferred'}]};
  const inferred=compileBackground(inferredDoc,{prior:base.prior});inferred.spec.preserveElementIds=base.appliedIds;
  assert.equal(inferred.spec.background.color,'#986A4C','inferred color cannot overwrite an existing background');
  assert.equal(verifyPatchPreservation(inferredDoc,base.prior,inferred.spec,base.appliedIds).ok,true);
  const crowded={...base.prior,layers:[fire,{...fire,assetId:'second',x:300}]};
  const lowDensity={mode:'patch',requirements:[req('r1','增加帐篷','subject',{name:'帐篷'},'add'),req('r2','别太花','style',{density:'low'})]};
  const crowdedResult=compileBackground(lowDensity,{prior:crowded});
  assert(crowdedResult.spec.unfulfilled.some(item=>item.requirementId==='r2'),'low density conflict must be reported without removing old images');
  assert.equal(crowdedResult.spec.layers.filter(layer=>layer.type==='image').length,2);
}
console.log('background contract v2: regression cases and guards passed');

{
  const text='秋天露营，增加线条感的帐篷和篝火';
  const doc=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[
    {...req('r1','秋天露营','subject',{name:'秋日落叶'},'add'),origin:'inferred'},
    req('r2','增加线条感的帐篷','subject',{name:'帐篷',style:'pencil_sketch'},'add'),
    req('r3','篝火','subject',{name:'篝火',style:'pencil_sketch'},'add')]}),text);
  const {spec,plan}=compileBackground(doc);
  assert(plan.some(op=>op.type==='SkipUnrequestedVisualChange'&&op.requirementIds[0]==='r1'));
  assert.equal(plan.filter(op=>op.type==='PlaceSubject').length,2);
  for(const op of plan.filter(op=>op.type==='PlaceSubject'))spec.layers.push(nativeLineSubject(op));
  assert.equal(spec.layers.filter(layer=>layer.groupId).length,2);
  assert.equal(verifyBackground(doc,spec).ok,true);
  assert.equal(blockingDesignIssues(doc,spec,{ok:true,missing:[],conflicts:[],extras:[]},{ok:true,findings:[]}).length,0);
  const candidates=subjectAssetCandidates({name:'帐篷',style:'pencil_sketch'},[{id:'tent',name:'CampingTent1.jpg',tags:[]},{id:'leaf',name:'autumn leaf',tags:[]}]);
  assert.equal(candidates[0].id,'tent');
  const review=normalizePageReview({ok:false,findings:[{requirement_id:'r2',reason:'缺少星空照片内容',confidence:'medium'}]},{requirements:[{id:'r2',kind:'region',value:{purpose:'photo'}}]});
  assert.equal(review.ok,true,'empty photo slot must not be mistaken for missing user photo');
}
