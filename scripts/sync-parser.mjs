import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BEGIN_MARK = "/* === BEGIN_INTENT_PARSER_MODULE (auto-synced from worker/parser/) === */";
const END_MARK = "/* === END_INTENT_PARSER_MODULE === */";
const BG_BEGIN = "/* === BEGIN_BACKGROUND_DESIGN_MODULE === */";
const BG_END = "/* === END_BACKGROUND_DESIGN_MODULE === */";

export function syncParserToWorkerHtml() {
  const htmlPath = resolve(root, "worker/index.html");
  const html = readFileSync(htmlPath, "utf8");
  const beginIdx = html.indexOf(BEGIN_MARK);
  const endIdx = html.indexOf(END_MARK);
  let updated = beginIdx >= 0 && endIdx > beginIdx
    ? html.slice(0, beginIdx) + html.slice(endIdx + END_MARK.length)
    : html;
  const bgStart=updated.indexOf(BG_BEGIN),bgEnd=updated.indexOf(BG_END,bgStart);
  if(bgStart<0||bgEnd<0)throw new Error("Missing background design module markers");
  const core=readFileSync(resolve(root,"worker/background-design.js"),"utf8").replace(/^export\s+/gm,"");
  const app=readFileSync(resolve(root,"worker/background-design-app.js"),"utf8");
  updated=updated.slice(0,bgStart)+`${BG_BEGIN}\r\n${core}\r\n${app}\r\n${BG_END}`+updated.slice(bgEnd+BG_END.length);
  if (updated !== html) {
    writeFileSync(htmlPath, updated, "utf8");
  }
  return updated;
}

export function syncLocalTestHtml(_onlineHtml) {
  const localPath = process.env.JOURNAL_STUDIO_LOCAL_HTML || join(homedir(), "Documents", "Codex", "2026-11-16", "ni", "journal-studio-server", "index.html");
  if (!existsSync(localPath)) return null;
  // Generate the entire local frontend from canonical source; keep only explicit environment adapters.
  let local = _onlineHtml;
const swaps=[
  ['<small title="本地测试版本" style="font-size:10px;color:#356448;white-space:nowrap">本地测试 · 11月26日 局部保留与表达扩展版</small>',""],
  ["电脑文件 · data/journal.json","坚果云 · JournalStudio/journal.json"],
  ["手动保存到电脑文件","手动保存到坚果云"],
  ["保存到电脑","保存到坚果云"],
  ['<script src="/asset-local.js"></script>\r\n',""],
  ['const REMOTE = false;\r\nconst SERVER = location.protocol === "http:" || location.protocol === "https:";',"const REMOTE = true;\r\nconst SERVER = false;"],
  ['remoteLoadAssets().catch(e=>toast("素材库读取失败："+e.message));\r\n    ',""],
  ["if(REMOTE||SERVER){const assetId=await remoteAddAsset(f);","if(REMOTE){const assetId=await remoteAddAsset(f);"],
  ['if(!REMOTE&&!SERVER){toast("请通过本地服务打开素材库");','if(!REMOTE){toast("素材库目前用于坚果云版");']
];
  local=local.replace('<script src="/remote.js"></script>\r\n', '');
  for(const [localValue, onlineValue] of swaps){
    if(!onlineValue)continue;
    if(!local.includes(onlineValue))throw new Error("Ambiguous frontend adaptation: "+onlineValue);
    local=onlineValue==="保存到坚果云"?local.replace('>保存到坚果云</span>','>保存到电脑</span>'):local.replace(onlineValue,localValue);
  }
  const oldLocal=readFileSync(localPath,"utf8");
  local=local.replace("<script>",'<script src="/asset-local.js"></script>\r\n<script>');
  local=local.replace('<span class="brand">Journal Studio</span>','<span class="brand">Journal Studio</span>'+swaps[0][0]);
  local=local.replace('    toast("✅ 已加载数据文件（"', '    remoteLoadAssets().catch(e=>toast("素材库读取失败："+e.message));\r\n    toast("✅ 已加载数据文件（"');
  if(local!==oldLocal)writeFileSync(localPath,local,"utf8");
  return localPath;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const online = syncParserToWorkerHtml();
  const localPath = syncLocalTestHtml(online);
  console.log(`Synced parser module into worker/index.html${localPath ? ` and ${localPath}` : ""}`);
}
