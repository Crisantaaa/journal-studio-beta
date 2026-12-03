import vm from "node:vm";
import { readFileSync } from "node:fs";
import * as parserRuntime from "../worker/parser/index.js";
const html=readFileSync(new URL("../worker/index.html",import.meta.url),"utf8");
const validationRuntime=html.slice(html.indexOf("function validateComposedSpec("),html.indexOf("function designRequirementChecklist("));
export function createRuntimeContext(overrides={}){
  const context=vm.createContext({...parserRuntime,structuredClone,PAGE_W:794,MOTIF_PATHS:{},...overrides});
  vm.runInContext(validationRuntime,context);
  return context;
}
