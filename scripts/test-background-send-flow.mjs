import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {resolveBackgroundMode,selectBackgroundBase,compileBackground,verifyPatchPreservation,blockingDesignIssues,nativeLineSubject} from '../worker/background-design.js';

const source=readFileSync(new URL('../worker/background-design-app.js',import.meta.url),'utf8');
const send=source.slice(source.indexOf('function reportBlockedBackground'));
const request='增加线条感的帐篷素材';
const saved={id:'applied-star',type:'image',assetId:'approved-star',x:550,y:850,w:100,h:100};
const target={id:'page-1',height:1123,bg:{background:{type:'solid',color:'#996644'}},elements:[saved],designLayerIds:[saved.id]};
const conversation={id:'chat-1',messages:[],draft:'',designDraft:{old:true}};
const failedPreview={pageId:target.id,chatId:conversation.id,reviewFailed:true,spec:{background:target.bg.background,layers:[{type:'image',assetId:'bad-leaf'}]}};
const controls={aiText:{value:request},btnSend:{disabled:false}};
let rendered=0,previewed=0;
const context=vm.createContext({
  structuredClone,resolveBackgroundMode,selectBackgroundBase,compileBackground,verifyPatchPreservation,blockingDesignIssues,
  aiPending:false,SERVER:true,REMOTE:false,PAGE_W:794,aiPreview:failedPreview,previewComparing:false,
  document:{getElementById:id=>controls[id]},cfg:()=>({key:'configured'}),currentChat:()=>conversation,page:()=>target,pageHeight:p=>p.height,
  pushMsg:(role,text)=>({role,text,textContent:text,remove(){},appendChild(){}}),renderPage(){rendered++;},
  resizeAiInput(){},capturePageEditSnapshot:async()=>({pageId:target.id,signature:'snapshot'}),pageMatchesEditSnapshot:async()=>true,
  approvedLibraryAssets:()=>[],understandBackground:async()=>({doc:{mode:'create',requirements:[{id:'r1',quote:request,kind:'subject',value:{name:'帐篷',style:'pencil_sketch'},origin:'explicit',op:'add'}]},coverage:{ok:true,missing:[],conflicts:[],extras:[]}}),
  materializeBackground:async spec=>{spec.unfulfilled.push({requirementId:'r1',reason:'帐篷两次生成均未通过验收'});return new Set(['approved-star']);},
  assertComposedSpec:spec=>spec,reviewComposedPage:async()=>({ok:true,findings:[]}),
  persist(){},beginBgPreview(){previewed++;},File:class{},toast(){},openCfg(){}
});
vm.runInContext(send,context);
await vm.runInContext(`send(${JSON.stringify(request)})`,context);
assert.equal(context.aiPreview,null,'failed draft must not become the base of a follow-up');
assert.equal(conversation.designDraft,null,'failed preview must be discarded');
assert.equal(previewed,0,'missing core subject must not produce a preview');
assert.equal(conversation.messages.at(-1).designBlocked,true);
assert.equal(target.elements.length,1,'applied page must stay intact');
assert(rendered>0);

context.materializeBackground=async(spec,plan)=>{
  const op=plan.find(item=>item.type==='PlaceSubject');
  spec.layers.push(nativeLineSubject(op));
  return new Set(['approved-star']);
};
context.reviewComposedPage=async()=>({ok:false,findings:[{requirement_id:'r1',reason:'帐篷无法辨认',confidence:'high'}]});
await vm.runInContext(`send(${JSON.stringify(request)})`,context);
assert.equal(previewed,0,'failed whole-page review must not produce a preview');
assert.equal(conversation.messages.at(-1).designBlocked,true);

context.reviewComposedPage=async()=>({ok:true,findings:[]});
context.beginBgPreview=spec=>{previewed++;context.aiPreview={pageId:target.id,chatId:conversation.id,spec,reviewFailed:false};};
await vm.runInContext(`send(${JSON.stringify(request)})`,context);
assert.equal(previewed,1);
assert.equal(context.aiPreview.spec.contractPatch,true,'existing applied design still requires patch mode');
assert.deepEqual([...context.aiPreview.spec.preserveElementIds],[saved.id]);
assert.equal(context.aiPreview.spec.layers.filter(layer=>layer.groupId==='r1').length,1);
console.log('failed subject and visual review block draft; successful line art preserves applied layers');
