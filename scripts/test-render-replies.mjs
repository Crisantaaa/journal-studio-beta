import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html=readFileSync(new URL('../worker/index.html',import.meta.url),'utf8');
const source=html.match(/function parseAiReply\(raw\)[\s\S]*?\r?\nfunction pushMsg\(/)?.[0].replace(/\r?\nfunction pushMsg\($/,'');
assert(source,'persisted reply reader missing');
const context=vm.createContext({});vm.runInContext(source,context);
const parse=raw=>vm.runInContext(`parseAiReply(${JSON.stringify(raw)})`,context);
const spec={background:{type:'solid',color:'#F5F0E6'},layers:[],requirementDocument:{requirements:[]}};
const parsed=parse(`设计已完成。\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``);
assert.equal(parsed.body,'设计已完成。');
assert.equal(parsed.spec.background.color,'#F5F0E6');
assert.equal(parse('你想用蓝色还是紫色？').spec,null);
assert.equal(parse('```json\n{"background":{},"layers":"bad"}\n```').spec,null);
console.log('persisted design reply checks passed');
