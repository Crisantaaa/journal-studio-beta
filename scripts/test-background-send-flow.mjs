import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {resolveBackgroundMode,selectBackgroundBase,compileBackground,verifyPatchPreservation,blockingDesignIssues,nativeLineSubject} from '../worker/background-design.js';

const source=readFileSync(new URL('../worker/background-design-app.js',import.meta.url),'utf8');
const send=source.slice(source.indexOf('async function reportBlockedBackground'));
const request='增加线条感的帐篷素材';
const saved={id:'applied-star',type:'image',assetId:'approved-star',x:550,y:850,w:100,h:100};
const target={id:'page-1',height:1123,bg:{background:{type:'solid',color:'#996644'}},elements:[saved],designLayerIds:[saved.id]};
const conversation={id:'chat-1',messages:[],draft:'',designDraft:{old:true}};
const failedPreview={pageId:target.id,chatId:conversation.id,reviewFailed:true,spec:{background:target.bg.background,layers:[{type:'image',assetId:'bad-leaf',groupId:'old',requirementIds:['old'],x:30,y:30,w:90,h:90}],preserveElementIds:[saved.id]}};
const controls={aiText:{value:request},btnSend:{disabled:false}};
let rendered=0,previewed=0,inheritedPrior=null;
const context=vm.createContext({
  structuredClone,resolveBackgroundMode,selectBackgroundBase,compileBackground,verifyPatchPreservation,blockingDesignIssues,
  aiPending:false,SERVER:true,REMOTE:false,PAGE_W:794,aiPreview:failedPreview,previewComparing:false,
  libraryAssets:[{id:'approved-star'}],
  document:{getElementById:id=>controls[id]},cfg:()=>({key:'configured'}),newId:()=>`turn-${conversation.messages.length}`,currentChat:()=>conversation,page:()=>target,pageHeight:p=>p.height,
  pushMsg:(role,text)=>({role,text,textContent:text,remove(){},appendChild(){}}),renderPage(){rendered++;},
  resizeAiInput(){},capturePageEditSnapshot:async()=>({pageId:target.id,signature:'snapshot'}),pageMatchesEditSnapshot:async()=>true,
  approvedLibraryAssets:()=>[],understandBackground:async(_c,_text,prior)=>{inheritedPrior=prior;return {doc:{mode:'create',requirements:[{id:'r1',quote:request,kind:'subject',value:{name:'帐篷',style:'pencil_sketch'},origin:'explicit',op:'add'}]},coverage:{ok:true,missing:[],conflicts:[],extras:[]}};},
  materializeBackground:async spec=>{spec.unfulfilled.push({requirementId:'r1',reason:'帐篷两次生成均未通过验收'});return new Set(['approved-star']);},
  assertComposedSpec:spec=>spec,reviewComposedPage:async()=>({ok:true,findings:[]}),
  persist(){},beginBgPreview(spec,failed){previewed++;conversation.designDraft=spec;context.aiPreview={pageId:target.id,chatId:conversation.id,spec,reviewFailed:failed};},File:class{},toast(){},openCfg(){}
});
vm.runInContext(send,context);
await vm.runInContext(`send(${JSON.stringify(request)})`,context);
assert.equal(context.aiPreview.spec.reviewBlocked,true,'failed candidate is viewable but blocked from application');
assert.equal(conversation.designDraft.reviewBlocked,true);
assert.equal(previewed,1,'missing core subject should retain a partial preview');
assert.equal(conversation.messages.at(-1).designBlocked,true);
assert.equal(conversation.messages.at(-1).reviewTrace.stage,'materials');
assert.equal(conversation.messages.at(-1).reviewTrace.failures[0],'帐篷两次生成均未通过验收');
assert.equal(target.elements.length,1,'applied page must stay intact');
assert.equal(inheritedPrior.layers[0].assetId,'bad-leaf','same chat must inherit its failed preview');
assert.equal(rendered,0,'failed draft must stay visible while the next request runs');

const understand=context.understandBackground;
context.understandBackground=async()=>({doc:{mode:'create',requirements:[{id:'r1',quote:request,kind:'atmosphere',value:{effect:'rainbow'},origin:'explicit',op:'add'}]},coverage:{ok:true,missing:[],conflicts:[],extras:[]}});
await vm.runInContext(`send(${JSON.stringify(request)})`,context);
assert.equal(previewed,1,'unsupported effect has no completed candidate to preview');
assert.equal(conversation.messages.at(-1).reviewTrace.stage,'compiled');
assert(conversation.messages.at(-1).reviewTrace.candidateSpec);
context.understandBackground=understand;

context.materializeBackground=async(spec,plan)=>{
  const op=plan.find(item=>item.type==='PlaceSubject');
  spec.layers.push(nativeLineSubject(op));
  return new Set(['approved-star']);
};
context.reviewComposedPage=async(_c,_spec,_target,_chat,_text,trace)=>{trace.composedImage='data:image/jpeg;base64,AA==';trace.visualRaw='{"ok":false}';return {ok:false,findings:[{requirement_id:'r1',reason:'帐篷无法辨认',confidence:'high'}]};};
await vm.runInContext(`send(${JSON.stringify(request)})`,context);
assert.equal(previewed,2,'failed whole-page review should retain its candidate');
assert.equal(conversation.messages.at(-1).designBlocked,true);
assert.equal(conversation.messages.at(-1).reviewTrace.composedImage,'data:image/jpeg;base64,AA==');
assert.equal(conversation.messages.at(-1).reviewTrace.failures.length,1,'duplicate visual findings must be collapsed');

context.reviewComposedPage=async()=>({ok:true,findings:[]});
context.beginBgPreview=spec=>{previewed++;context.aiPreview={pageId:target.id,chatId:conversation.id,spec,reviewFailed:false};};
await vm.runInContext(`send(${JSON.stringify(request)})`,context);
assert.equal(previewed,3);
assert.equal(context.aiPreview.spec.contractPatch,true,'existing applied design still requires patch mode');
assert.deepEqual([...context.aiPreview.spec.preserveElementIds],[saved.id]);
assert.equal(context.aiPreview.spec.layers.filter(layer=>layer.groupId==='r1').length,2,'repeating an add instruction on a retained draft adds another subject');
conversation.designBaseline='fresh';context.aiPreview=null;
let priorSeen='unset';context.understandBackground=async(_c,_text,prior)=>{priorSeen=prior;return understand();};
await vm.runInContext(`send(${JSON.stringify(request)})`,context);
assert.equal(priorSeen,null,'new chat must not send the old page design to the model');
assert.equal(context.aiPreview.spec.contractPatch,false,'new chat starts a fresh design plan');
assert.deepEqual([...context.aiPreview.spec.preserveElementIds],[]);
console.log('failed subject and visual review retain blocked previews; successful line art preserves applied layers');
