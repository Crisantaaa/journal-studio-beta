import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {nativeLineSubject,subjectAssetCandidates} from '../worker/background-design.js';

const source=readFileSync(new URL('../worker/background-design-app.js',import.meta.url),'utf8');
const materialize=source.slice(source.indexOf('async function materializeBackground'),source.indexOf('async function reportBlockedBackground'));
let calls=0;const prompts=[],negatives=[];
const context=vm.createContext({
  nativeLineSubject,subjectAssetCandidates,libraryAssets:[],REMOTE:false,aiAccount:()=>({}),
  fetch:async(_url,init)=>{calls++;const body=JSON.parse(init.body);prompts.push(body.prompt);negatives.push(body.negative_prompt);return {ok:true,blob:async()=>new Blob(['image'],{type:'image/png'})};},
  designImageThumbnail:async()=> 'data:image/jpeg;base64,thumb',separableSubjectBackdrop:async()=>true,saveCandidateImage:async()=> 'candidate-original',discardCandidateImage:async()=>{},
  acceptSubjectImage:async()=>({ok:false,reason:'完整场景而非独立主体'}),
  remoteAddAsset:async()=>{throw Error('rejected image must never enter library');},Blob,File:class{}
});
vm.runInContext(materialize,context);
const waiting={textContent:''};
const lineSpec={layers:[],unfulfilled:[]};
const linePlan=[
  {type:'PlaceSubject',requirementIds:['tent'],name:'帐篷',style:'pencil_sketch',opacity:1,box:{x:20,y:20,w:200,h:200}},
  {type:'PlaceSubject',requirementIds:['fire'],name:'篝火',style:'pencil_sketch',opacity:1,box:{x:300,y:20,w:200,h:200}}
];
await vm.runInContext('materializeBackground',context)(lineSpec,linePlan,{},waiting,[]);
assert.equal(calls,0,'supported editable line art must not call image generation');
assert.equal(lineSpec.layers.filter(layer=>layer.shape==='path').length,2);
assert.equal(lineSpec.unfulfilled.length,0);

const failed={layers:[],unfulfilled:[]};
const trace={};await vm.runInContext('materializeBackground',context)(failed,[{type:'PlaceSubject',requirementIds:['unicorn'],name:'独角兽',style:'illustration',color:'#D2B36D',colorName:'金色',opacity:1,box:{x:20,y:20,w:200,h:200}}],{},waiting,[],trace);
assert.equal(calls,2,'unsupported subject may make only two bounded attempts');
assert(prompts.every(prompt=>prompt.includes('金色')),'subject color must reach both image prompts');
assert(negatives.every(value=>value.includes('forest')),'negative prompt must reach Kolors');
assert.equal(trace.materialAttempts.length,2);assert(trace.materialAttempts.every(x=>x.image&&x.reason.includes('视觉验收')),'rejected candidates must remain inspectable');
assert.equal(failed.layers.length,0);
assert.equal(failed.unfulfilled[0].requirementId,'unicorn');
let saved=0;context.acceptSubjectImage=async()=>({ok:true,reason:''});context.remoteAddAsset=async(_file,meta)=>{assert.equal(meta.approved,false);return `generated-${++saved}`;};
const distinct={layers:[],unfulfilled:[]},ops=[0,1,2].map(i=>({type:'PlaceSubject',requirementIds:['r3'],name:'独角兽',style:'illustration',source:'generate',distinct:true,instanceIndex:i,opacity:1,box:{x:20+i*210,y:20,w:200,h:200}}));
await vm.runInContext('materializeBackground',context)(distinct,ops,{},waiting,[],{});
assert.equal(distinct.layers.length,3);assert.equal(new Set(distinct.layers.map(x=>x.assetId)).size,3);assert.equal(distinct.unfulfilled.length,0);
console.log('editable subjects avoid Kolors; rejected generation stops after two attempts and does not enter library');
