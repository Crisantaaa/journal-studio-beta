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
{
  const text='天马行空梦幻感的背景渲染，并创作3处独角兽的素材';
  const doc=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','梦幻感','atmosphere',{effect:'glow',intensity:'low'}),req('r2','创作3处独角兽的素材','subject',{name:'独角兽的素材'},'add')]}),text);
  assert.equal(doc.requirements[1].value.name,'独角兽');
  assert.deepEqual({...doc.requirements[1].value.count},{min:3,max:3});
  const {spec,plan}=compileBackground(doc);assert.equal(plan.filter(op=>op.type==='PlaceSubject').length,3);
  assert(spec.layers.some(layer=>layer.effect==='glow'));
  for(const op of plan.filter(op=>op.type==='PlaceSubject'))spec.layers.push({type:'image',assetId:'unicorn',requirementIds:op.requirementIds,instanceIndex:op.instanceIndex,...op.box});
  assert.equal(verifyBackground(doc,spec,{allowedIds:new Set(['unicorn'])}).ok,true);
  spec.layers.pop();assert(verifyBackground(doc,spec,{allowedIds:new Set(['unicorn'])}).failures.some(f=>f.reason.includes('主体数量不符')));
}
{
  const text='淡红色背景，金色植物线条花纹装饰，三处装饰';
  const doc=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','淡红色背景','surface',{color:'#F3C9C9'}),req('r2','金色植物线条花纹装饰','subject',{name:'植物线条花纹装饰',style:'illustration'},'add')]}),text);
  const subject=doc.requirements[1];assert.equal(subject.value.name,'植物');assert.equal(subject.value.colorName,'金色');assert.equal(subject.value.style,'pencil_sketch');assert.equal(subject.value.count.min,3);
  const {plan}=compileBackground(doc);assert.equal(plan.filter(op=>op.type==='PlaceSubject').length,3);assert(plan.filter(op=>op.type==='PlaceSubject').every(op=>op.color==='#D2B36D'));
  assert.throws(()=>parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','金色植物线条花纹装饰','subject',{name:'植物',count:2},'add')]}),text),/主体数量与原话不符/);
  const range=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','三四处金色植物装饰','subject',{name:'植物'},'add')]}),'三四处金色植物装饰');
  assert.deepEqual({...range.requirements[0].value.count},{min:3,max:4});
}
{
  const text='金色背景里有独角兽';
  const doc=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','金色背景','surface',{color:'#D2B36D'}),req('r2','独角兽','subject',{name:'独角兽'},'add')]}),text);
  assert.equal(doc.requirements[1].value.color,undefined,'背景色不能误传给主体');
  const placed=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','左上角留照片，右上角放独角兽','subject',{name:'独角兽'},'add')]}),'左上角留照片，右上角放独角兽');
  assert.equal(placed.requirements[0].value.position,'top_right','主体位置应来自主体所在分句');
  const invented=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','独角兽','subject',{name:'独角兽',color:'#FFFFFF',colorName:'白色'},'add')]}),'独角兽');assert.equal(invented.requirements[0].value.color,undefined);
}
{
  const text='浅紫色背景，左上角放一只独角兽插画，右上角放一只独角兽插画，左下角放一只独角兽插画';
  const doc=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1',text,'subject',{name:'独角兽插画'},'add')]}),text);
  assert.deepEqual([...doc.requirements[0].value.positions],['top_left','top_right','bottom_left']);
  const {plan}=compileBackground(doc);assert.deepEqual(plan.filter(op=>op.type==='PlaceSubject').map(op=>op.position),['top_left','top_right','bottom_left']);
  const centered=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[req('r1','正中间放独角兽','subject',{name:'独角兽'},'add')]}),'正中间放独角兽');
  assert.equal(compileBackground(centered).plan.find(op=>op.type==='PlaceSubject').position,'center');
}
{
  const text='放三处金色帐篷线稿';
  const doc=parseBackgroundContract(JSON.stringify({mode:'patch',requirements:[req('r1',text,'subject',{name:'帐篷线稿',style:'pencil_sketch'},'add')]}),text);doc.turnId='new-turn';
  const old={type:'shape',x:10,y:10,w:100,h:100,requirementIds:['r1'],turnId:'old-turn'};
  const {spec,plan}=compileBackground(doc,{prior:{background:{type:'solid',color:'#FFFFFF'},layers:[old]}});
  for(const op of plan.filter(op=>op.type==='PlaceSubject'))spec.layers.push(nativeLineSubject(op));
  assert.equal(spec.layers.length,4);assert.equal(verifyBackground(doc,spec).ok,true,'old r1 must not count toward new turn');
  assert(spec.layers.slice(1).every(layer=>layer.stroke==='#D2B36D'));
}
console.log('background contract v2: regression cases and guards passed');
{
  const text='天马行空梦幻感的背景渲染，并创作3处不一样的独角兽的素材，素材分布在页面四周';for(const extra of [{positions:['top_left','top_right','bottom_left']},{count:{min:3,max:3},positions:['top_left','top_right','bottom_left','bottom_right']},{count:{min:3,max:3},positions:['top_left','top_right','bottom_left']}]){const requirements=[{...req('r1','天马行空梦幻感的背景渲染','atmosphere',{effect:'glow',intensity:'low'}),origin:'inferred'},req('r2','创作3处不一样的独角兽的素材','subject',{name:'独角兽',count:{min:3,max:3},style:'illustration',source:'generate',distinct:true},'add'),req('r3','素材分布在页面四周','subject',{name:'独角兽',distinct:true,source:'generate',...extra},'add')];const doc=parseBackgroundContract(JSON.stringify({mode:'create',requirements}),text),subjects=doc.requirements.filter(r=>r.kind==='subject'),plan=compileBackground(doc).plan;assert.equal(subjects.length,1);assert.deepEqual({...subjects[0].value.count},{min:3,max:3});assert.equal(subjects[0].quote,'创作3处不一样的独角兽的素材，素材分布在页面四周');assert.equal(plan.filter(op=>op.type==='PlaceSubject').length,3);}
  const separate='创作3处独角兽，右下角另加2处独角兽',requirements=[req('r1','创作3处独角兽','subject',{name:'独角兽',count:3},'add'),req('r2','右下角另加2处独角兽','subject',{name:'独角兽',count:2,position:'bottom_right'},'add')];assert.equal(compileBackground(parseBackgroundContract(JSON.stringify({mode:'create',requirements}),separate)).plan.filter(op=>op.type==='PlaceSubject').length,5);}
{
  const firstText='天马行空梦幻感的背景渲染，并创作3处独角兽的素材';
  const first=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[
    req('r1','天马行空梦幻感的背景渲染','atmosphere',{effect:'glow',intensity:'low'},'add'),
    {...req('r2','天马行空梦幻感的背景渲染','surface',{color:'E6E0F8',texture:'paper'}),origin:'inferred'},
    req('r3','创作3处独角兽的素材','subject',{name:'独角兽',count:{min:3,max:3},positions:['top_left','center','bottom_right'],asset_id:'old-unicorn'},'add')]}),firstText);
  first.turnId='first';assert.equal(first.requirements[2].value.source,'generate');assert.equal(first.requirements[2].value.asset_id,undefined);
  const hallucinated=JSON.parse(JSON.stringify(first));hallucinated.requirements[2].value.color='#C9B6E4';hallucinated.requirements[2].value.colorName='梦幻';const corrected=parseBackgroundContract(JSON.stringify(hallucinated),firstText);assert.equal(corrected.requirements[2].value.color,undefined,'background mood must not become invented subject color');
  const initial=compileBackground(first);assert.equal(initial.spec.background.color,'#E6E0F8');assert.equal(initial.plan.filter(op=>op.type==='PlaceSubject'&&op.assetId).length,0);
  assert(initial.spec.layers.filter(l=>l.effect==='glow').every(l=>l.shape==='ellipse'));
  for(const op of initial.plan.filter(op=>op.type==='PlaceSubject'))initial.spec.layers.push({type:'image',assetId:'old-unicorn',groupId:'r3',requirementIds:['r3'],turnId:'first',instanceIndex:op.instanceIndex,...op.box});
  const prior=initial.spec;
  const secondText='要三处不一样的素材，随机分布';
  const second=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[
    req('r1','要三处不一样的素材','asset',{query:'素材库中三种不同的素材',kind:'library'},'add'),
    req('r2','三处不一样的素材，随机分布','subject',{name:'',count:{min:3,max:3}},'add'),
    req('r3','随机分布','layout',{})]}),secondText,prior);
  assert.equal(second.requirements.some(r=>r.kind==='asset'),false);assert.equal(second.requirements[0].value.name,'独角兽');assert.equal(second.requirements[0].value.distinct,true);
  assert.equal(second.requirements[0].value.source,'generate');assert.equal(second.requirements[0].op,'set');assert.equal(second.requirements[1].value.distribution,'scattered');
  const revised=resolveBackgroundMode(second,secondText,prior);revised.turnId='second';const secondResult=compileBackground(revised,{prior});
  assert.equal(revised.mode,'patch');assert.equal(secondResult.plan.filter(op=>op.type==='PlaceSubject').length,3);
  assert.equal(secondResult.spec.layers.filter(l=>l.assetId==='old-unicorn').length,0,'old repeated asset must be replaced');
  assert.equal(verifyPatchPreservation(revised,prior,secondResult.spec).ok,true);
  const thirdText='素材只保留一个独角兽，另外两个采用云朵/流星等线条装饰，并且背景为梦幻的浅紫粉色晕染';
  const third=parseBackgroundContract(JSON.stringify({mode:'create',requirements:[
    req('r1','素材只保留一个独角兽','subject',{name:'独角兽',count:{min:1,max:1},position:'center',asset_id:'old-unicorn'},'set'),
    req('r2','另外两个采用云朵/流星等线条装饰','subject',{name:'云朵',style:'pencil_sketch'},'add'),
    req('r3','另外两个采用云朵/流星等线条装饰','subject',{name:'流星',style:'pencil_sketch'},'add'),
    req('r4','背景为梦幻的浅紫粉色晕染','surface',{color:'#E8D5EE'}),
    req('r5','浅紫粉色晕染','atmosphere',{effect:'fog',intensity:'medium'})]}),thirdText,prior);
  const finalDoc=resolveBackgroundMode(third,thirdText,prior);finalDoc.turnId='third';const final=compileBackground(finalDoc,{prior});
  assert.equal(final.spec.background.type,'wash');assert.equal(final.plan.filter(op=>op.type==='KeepSubject').length,1);
  assert.equal(final.spec.layers.filter(l=>l.assetId==='old-unicorn').length,1);
  for(const op of final.plan.filter(op=>op.type==='PlaceSubject')){const layer=nativeLineSubject(op);assert(layer,op.name+' must have a native line executor');final.spec.layers.push(layer);}
  assert.equal(verifyPatchPreservation(finalDoc,prior,final.spec).ok,true);assert.equal(verifyBackground(finalDoc,final.spec,{allowedIds:new Set(['old-unicorn'])}).ok,true);
}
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
