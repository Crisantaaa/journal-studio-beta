import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {nativeLineSubject,subjectAssetCandidates} from '../worker/background-design.js';

const source=readFileSync(new URL('../worker/background-design-app.js',import.meta.url),'utf8');
const materialize=source.slice(source.indexOf('async function materializeBackground'),source.indexOf('function reportBlockedBackground'));
let calls=0;
const context=vm.createContext({
  nativeLineSubject,subjectAssetCandidates,libraryAssets:[],REMOTE:false,aiAccount:()=>({}),
  fetch:async()=>{calls++;return {ok:true,blob:async()=>new Blob(['image'],{type:'image/png'})};},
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
await vm.runInContext('materializeBackground',context)(failed,[{type:'PlaceSubject',requirementIds:['unicorn'],name:'独角兽',style:'illustration',opacity:1,box:{x:20,y:20,w:200,h:200}}],{},waiting,[]);
assert.equal(calls,2,'unsupported subject may make only two bounded attempts');
assert.equal(failed.layers.length,0);
assert.equal(failed.unfulfilled[0].requirementId,'unicorn');
console.log('editable subjects avoid Kolors; rejected generation stops after two attempts and does not enter library');
