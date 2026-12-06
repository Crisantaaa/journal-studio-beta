import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseBackgroundContract,parseCoverageReview,parsePageReview} from '../worker/background-design.js';

const request='秋天露营，帐篷、篝火、有点雾，角落能贴我拍的星空照片，别太干净';
const doc={requirements:[{id:'r1',quote:'帐篷',kind:'subject'},{id:'r2',quote:'有点雾',kind:'atmosphere'},{id:'r3',quote:'角落能贴我拍的星空照片',kind:'region'}]};
const uncovered=parseCoverageReview(JSON.stringify({ok:false,missing:[{quote:'有点雾',reason:'未建立低强度雾效'}],conflicts:[],extras:[]}),request,doc);
assert.equal(uncovered.missing[0].quote,'有点雾');
assert.throws(()=>parseCoverageReview(JSON.stringify({ok:true,missing:[{quote:'有点雾',reason:'遗漏'}],conflicts:[],extras:[]}),request,doc));
assert.throws(()=>parseCoverageReview(JSON.stringify({ok:false,missing:[{quote:'不存在的要求',reason:'遗漏'}],conflicts:[],extras:[]}),request,doc));
assert.equal(parseCoverageReview(JSON.stringify({ok:false,missing:[],conflicts:[],extras:[{id:'r1',reason:'用户未要求该主体'}]}),request,doc).extras[0].id,'r1');
const visual=parsePageReview(JSON.stringify({ok:false,findings:[{requirement_id:'r1',reason:'帐篷不可辨认',confidence:'high'}]}),doc);
assert.equal(visual.findings[0].requirement_id,'r1');
assert.throws(()=>parsePageReview(JSON.stringify({ok:false,findings:[{requirement_id:'invented',reason:'问题',confidence:'high'}]}),doc));
const app=readFileSync(new URL('../worker/background-design-app.js',import.meta.url),'utf8');
const captureSource=app.slice(app.indexOf('async function captureComposedPage'),app.indexOf('async function reviewComposedPage'));
const original={pageId:'old'},context=vm.createContext({
  aiPreview:original,previewComparing:true,renderPage(){},pageEl:{querySelectorAll:()=>[]},
  document:{fonts:{ready:Promise.resolve()},createElement:()=>({width:0,height:0,getContext:()=>({drawImage(){}}),toDataURL:()=>"data:image/jpeg;base64,AA=="})},
  html2canvas:async()=>({width:794,height:1123}),setTimeout,Date,Math
});
vm.runInContext(captureSource,context);
const image=await vm.runInContext("captureComposedPage({layers:[]},{id:'new'},{id:'chat'})",context);
assert(image.startsWith('data:image/jpeg;base64,'));
assert.equal(context.aiPreview,original);
assert.equal(context.previewComparing,true);
context.html2canvas=async()=>{throw Error('capture failed');};
await assert.rejects(vm.runInContext("captureComposedPage({layers:[]},{id:'new'},{id:'chat'})",context));
assert.equal(context.aiPreview,original,'failed screenshot must restore previous preview');
const understandSource=app.slice(app.indexOf('async function understandBackground'),app.indexOf('async function designImageThumbnail'));
const input='浅紫色背景';
const contract=JSON.stringify({mode:'create',requirements:[{id:'r1',quote:input,kind:'surface',value:{color:'#D8C8EC'},origin:'explicit',op:'set'}]});
const replies=[contract,JSON.stringify({ok:true,missing:[],conflicts:[],extras:[]})];
const audit=vm.createContext({libraryAssets:[],BACKGROUND_CONTRACT_PROMPT:'contract',BACKGROUND_COVERAGE_PROMPT:'coverage',requestDesignReply:async()=>replies.shift(),parseBackgroundContract,parseCoverageReview});
vm.runInContext(understandSource,audit);
const trace={};const understood=await vm.runInContext('understandBackground',audit)({},input,null,[],[],trace);
assert.equal(understood.doc.requirements[0].value.color,'#D8C8EC');
assert.equal(trace.contractRaw,contract);
assert.equal(trace.coverageAttempts.length,1);
console.log('independent review verdicts and page-capture cleanup passed');
