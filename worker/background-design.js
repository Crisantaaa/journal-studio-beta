/** Background design contract, compiler, and verifier. No browser or model calls here. */
export const BACKGROUND_CONTRACT_PROMPT = `你负责把用户的手帐背景指令变成可执行需求，不画图、不计算坐标。只返回 JSON：{"mode":"create|patch|multi","requirements":[{"id":"r1","quote":"用户原文连续片段","kind":"surface|subject|atmosphere|region|typography|layout|output|style|negative|asset|preserve|interaction","value":{},"origin":"explicit|inferred","op":"set|add|remove|reserve"}]}。一次要求两个或更多独立页面，mode=multi，不要合并为一页。
value 按 kind 填字段：surface={color:"#六位色",pattern:"none|grid|dots|lines|gingham",density:"sparse|medium|dense",texture:"none|paper|mottled|wood",tone:"warm|cool|dark|light",lighten:true仅用于基于上一版调浅}；subject={name:"具体物体",position:"top_right|top_left|bottom_right|bottom_left|auto",style:"pencil_sketch|illustration",opacity:"very_low|low|normal",asset_id:"可选的素材ID"}；atmosphere={effect:"fog|glow",intensity:"low|medium|high"}；region={purpose:"writing|photo|flavor_wheel|screenshot|bean_info|other",side:"left|right|center|corner|bottom",width_percent:可选数字,height_mm:可选数字}；typography={role:"title|body",family:"handwritten|monospace|serif|sans",min_px:可选数字}；layout={border:{width_px,style:"dashed|solid",color:"#六位色",alpha:0到1},columns:可选数字,rows:可选数字,gap_mm:可选数字}；output={paper:"A5|other",orientation:"portrait|landscape",bleed_mm:可选数字,dpi:可选数字}；style={roughness:"low|medium|high",density:"low|medium|high"}；negative={target:"decoration|grid|gradient|frame|other"}；asset={query:"原始素材描述",month:可选数字,kind:"user_photo|library"}；preserve={paths:["属性路径"]}；interaction={direct:true|false}。
逐条保留显式要求，quote 必须是原文连续片段。有 prior 时，新增、调整或继续上一版属于 patch；只有用户明确要求重做整页或清空原设计才是 create。"给我画/贴/写的地方"是 region，不是 subject；"右上角一枝梅"是有位置的 subject，不另造 region。雾是 atmosphere、木纹是 surface、我的照片是 asset+region，不能生成替代照片。"什么都不要"是 negative decoration；"不要太多装饰"、"别太花"、"别太满"、"nothing too busy" 是低密度 style，仍允许明确要求的主体。"别整太干净"只是 roughness。具体小星星和蕾丝边要拆为 subject，不得仅变成 style。"最多一条细线"只是上限，零条合法。精确色值、百分比、mm/cm、否定和"其他别动"不得丢。没有具体物体时 subjects 为零，不补抽象主视觉，不擅加照片区。只有用户明说素材库、已有素材或存储时间时才新增 asset kind=library；普通物体可直接成为 subject。历史素材只能引用给出的 ID；不存在的素材要记录为 asset 需求，不得声称已找到。仅输出 JSON。`;

export const BACKGROUND_COVERAGE_PROMPT = `你是独立的需求忠实度审查者。逐项比较用户本轮原话和契约：检查遗漏、含义相反，以及模型擅自新增的可见物体、照片、区域或效果。场景联想可以帮助选色，但“秋天露营”不能擅自变成一张落叶素材；用户没说贴照片时不能补照片区。一个 quote 含两项要求时，必须分别检查 value。参考 prior 只用于理解增量指代。仅返回 JSON：{"ok":true|false,"missing":[{"quote":"原话连续片段","reason":"遗漏"}],"conflicts":[{"quote":"原话连续片段","reason":"矛盾"}],"extras":[{"id":"契约需求ID","reason":"没有原话授权的新增内容"}]}。所有问题数组均为空时 ok=true。`;

export const BACKGROUND_PAGE_REVIEW_PROMPT = `你是手帐整页画面验收员。请看实际合成页面截图，对照用户原话与需求 ID。检查主体是否出现且可辨、画风和氛围是否符合、功能留白是否可用、是否遮挡和明显失衡。photo region / “能贴我拍的照片”是给用户未来贴照片的空位；没有提供照片时，空位本身就是正确结果，绝不能报告“缺少照片内容”。已知未完成要求不要说成成功，也不要重复报告。精确颜色、尺寸、来源由程序检查。只有可观察的问题才报告，避免审美偏好。返回 JSON：{"ok":true|false,"findings":[{"requirement_id":"真实需求ID","reason":"具体视觉问题","confidence":"high|medium|low"}]}。没有问题时 findings 为空。`;

function jsonObject(raw){const body=String(raw||'').match(/\{[\s\S]*\}/)?.[0];if(!body)throw Error('审查模型未返回 JSON');return JSON.parse(body);}

export function parseCoverageReview(raw,request,doc={requirements:[]}){
  const verdict=jsonObject(raw);
  if(typeof verdict.ok!=='boolean'||!Array.isArray(verdict.missing)||!Array.isArray(verdict.conflicts)||!Array.isArray(verdict.extras))throw Error('需求覆盖审查结构无效');
  const issues=[...verdict.missing,...verdict.conflicts];
  if(issues.length>24||issues.some(item=>!item||typeof item.quote!=='string'||!item.quote.trim()||!request.includes(item.quote)||typeof item.reason!=='string'||!item.reason.trim()))throw Error('需求覆盖审查引用无效');
  const ids=new Set(doc.requirements.map(r=>r.id));
  if(verdict.extras.length>24||verdict.extras.some(item=>!item||!ids.has(item.id)||typeof item.reason!=='string'||!item.reason.trim()))throw Error('需求覆盖审查新增项引用无效');
  if(verdict.ok!==!(issues.length+verdict.extras.length))throw Error('需求覆盖审查结论矛盾');
  return {ok:verdict.ok,missing:verdict.missing,conflicts:verdict.conflicts,extras:verdict.extras};
}

export function parsePageReview(raw,doc){
  const verdict=jsonObject(raw),ids=new Set(doc.requirements.map(r=>r.id));
  if(typeof verdict.ok!=='boolean'||!Array.isArray(verdict.findings)||verdict.findings.length>24)throw Error('整页视觉审查结构无效');
  if(verdict.findings.some(item=>!item||!ids.has(item.requirement_id)||typeof item.reason!=='string'||!item.reason.trim()||!['high','medium','low'].includes(item.confidence)))throw Error('整页视觉审查需求引用无效');
  if(verdict.ok!==!verdict.findings.length)throw Error('整页视觉审查结论矛盾');
  return {ok:verdict.ok,findings:verdict.findings};
}

const KINDS=new Set(['surface','subject','atmosphere','region','typography','layout','output','style','negative','asset','preserve','interaction']);
const HEX=/^#[0-9a-f]{6}$/i;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const mm=(n,axis,size)=>Math.round(Number(n)*size/(axis==='x'?148:210));
const solid=color=>({type:'solid',color});
const lighten=(color,amount=.16)=>'#'+[1,3,5].map(i=>Math.round(parseInt(color.slice(i,i+2),16)*(1-amount)+255*amount).toString(16).padStart(2,'0')).join('').toUpperCase();
const darken=(color,amount=.16)=>'#'+[1,3,5].map(i=>Math.round(parseInt(color.slice(i,i+2),16)*(1-amount)).toString(16).padStart(2,'0')).join('').toUpperCase();
const rect=(x,y,w,h,fill,opacity=1,extra={})=>({type:'shape',shape:'rect',x:Math.round(x),y:Math.round(y),w:Math.round(w),h:Math.round(h),fill,opacity,...extra});

const LINE_SUBJECTS={
  tent:{names:/帐篷|天幕|\btent\b/i,path:'M8 82 L50 14 L92 82 M8 82 L92 82 M50 14 L50 82 M32 82 L50 48 L68 82 M8 82 L3 88 M92 82 L97 88 M50 14 L50 7'},
  campfire:{names:/篝火|营火|\bcampfire\b|\bbonfire\b/i,path:'M19 83 L75 70 M25 71 L81 83 M47 70 C31 61 32 47 43 34 C45 44 52 45 52 29 C69 45 68 60 53 70 M49 64 C43 57 47 51 51 47 C57 55 56 61 49 64 M17 88 L83 88'}
};

export function nativeLineSubject(op){
  if(op.style!=='pencil_sketch')return null;
  const match=Object.values(LINE_SUBJECTS).find(item=>item.names.test(op.name));
  if(!match)return null;
  return {type:'shape',shape:'path',pathSpace:'local',pathViewW:100,pathViewH:100,pathData:match.path,fill:'none',stroke:'#4B3427',strokeWidth:1.5,sketch:true,groupId:op.requirementIds[0],requirementIds:op.requirementIds,...op.box,opacity:op.opacity*.9};
}

export function subjectAssetCandidates(op,assets=[]){
  const name=String(op.name||'').toLowerCase().trim();
  const aliases=[name];
  if(LINE_SUBJECTS.tent.names.test(name))aliases.push('tent','帐篷');
  if(LINE_SUBJECTS.campfire.names.test(name))aliases.push('campfire','bonfire','篝火','营火');
  return assets.map(asset=>{
    const hay=[asset.name,...(asset.tags||[]),...(asset.aiTags||[])].join(' ').toLowerCase();
    const hit=aliases.filter(term=>term.length>1&&hay.includes(term)).length;
    const line=/线稿|线条|手绘|素描|sketch|line.?art|drawing/i.test(hay);
    return {asset,score:hit*10+(op.style==='pencil_sketch'&&line?5:0)};
  }).filter(item=>item.score>=10).sort((a,b)=>b.score-a.score).slice(0,4).map(item=>item.asset);
}

const VISUAL_KINDS=new Set(['surface','subject','atmosphere','region','style','negative','asset','layout']);
export function blockingDesignIssues(doc,spec,coverage=spec.coverageReview,visual=spec.pageVisualReview){
  const explicit=new Set(doc.requirements.filter(r=>r.origin==='explicit'&&VISUAL_KINDS.has(r.kind)).map(r=>r.id));
  const reasons=[];
  if(!coverage?.ok){
    for(const item of [...(coverage?.missing||[]),...(coverage?.conflicts||[])])reasons.push(`原话「${item.quote}」：${item.reason}`);
    for(const item of coverage?.extras||[])reasons.push(`模型擅加 ${item.id}：${item.reason}`);
    if(!reasons.length)reasons.push(coverage?.reason||'原话忠实度审查未通过');
  }
  for(const item of spec.unfulfilled||[])if(explicit.has(item.requirementId))reasons.push(item.reason);
  if(visual&&!visual.ok){
    if(visual.unverified)reasons.push('整页画面未能完成验收');
    else for(const item of visual.findings||[])if(explicit.has(item.requirement_id))reasons.push(item.reason);
  }
  return [...new Set(reasons)];
}

export function normalizePageReview(review,doc){
  const byId=new Map(doc.requirements.map(r=>[r.id,r]));
  const findings=(review.findings||[]).filter(item=>{
    const r=byId.get(item.requirement_id);
    const slot=r&&(r.kind==='asset'&&r.value.kind==='user_photo'||r.kind==='region'&&r.value.purpose==='photo');
    return !(slot&&/(没有|缺少|未见|看不到).{0,12}(照片|相片|星空|图片)/.test(item.reason));
  });
  return {...review,ok:findings.length===0,findings};
}

export function parseBackgroundContract(raw,request){
  const body=String(raw||'').match(/\{[\s\S]*\}/)?.[0];
  if(!body)throw Error('模型没有返回需求 JSON');
  const doc=JSON.parse(body);
  if(!['create','patch','multi'].includes(doc.mode)||!Array.isArray(doc.requirements)||doc.requirements.length>32)throw Error('需求契约结构无效');
  const ids=new Set();
  for(const r of doc.requirements){
    if(!r||typeof r.id!=='string'||ids.has(r.id)||!KINDS.has(r.kind)||!['explicit','inferred'].includes(r.origin)||!['set','add','remove','reserve'].includes(r.op)||typeof r.quote!=='string'||!r.value||typeof r.value!=='object'||Array.isArray(r.value))throw Error('需求契约字段无效');
    if(!r.quote||!request.includes(r.quote))throw Error('需求引用不在用户原文中：'+r.id);
    if(r.kind==='negative'&&r.value.target==='decoration'&&!/什么都不要|什么也不要|零装饰|不要(?:任何|一切|所有|全部)?装饰|都别加|全不要|别加装饰/i.test(r.quote))throw Error('把风格限制误判为零装饰：'+r.id);
    if(r.kind==='region'&&r.value.purpose==='photo'&&r.origin==='inferred'&&!/照片|相片|贴图|图片|小卡|票根|photo|picture/i.test(request))throw Error('无依据新增照片区：'+r.id);
    if(r.kind==='region'&&r.value.purpose==='other'&&/^(?:左|右)?(?:上|下)?角/.test(r.quote)&&!/[留空贴放写画]/.test(r.quote))throw Error('把主体位置误判为留白：'+r.id);
    if(r.kind==='subject'&&/右上角|左上角|右下角|左下角/.test(r.quote)&&!r.value.position)throw Error('主体位置丢失：'+r.id);
    if(r.kind==='subject'&&/[\u0400-\u04ff]/.test(r.value.name||'')&&!/[\u0400-\u04ff]/.test(request))throw Error('主体名称变成了无关语言：'+r.id);
    if(r.kind==='asset'&&r.value.kind==='library'&&r.origin==='explicit'&&!/素材|存的|那批|库里|已有|之前/i.test(r.quote))throw Error('无依据要求从素材库取图：'+r.id);
    ids.add(r.id);
  }
  const exact=(request.match(/#[0-9a-f]{6}/ig)||[]).map(x=>x.toUpperCase());
  const values=JSON.stringify(doc.requirements).toUpperCase();
  if(exact.some(x=>!values.includes(x)))throw Error('模型遗漏精确颜色');
  if(/什么都不要|零装饰|不要(?:任何)?装饰/.test(request)&&!doc.requirements.some(r=>r.kind==='negative'&&r.value.target==='decoration'))throw Error('模型遗漏零装饰约束');
  return doc;
}

export function resolveBackgroundMode(doc,request,prior){
  if(doc.mode==='multi')return doc;
  const reset=/(?:从头(?:做|设计|来)|全新(?:的)?(?:页面|设计)|全部重做|整页重做|重新设计(?:整页|这页|整个页面)|清空(?:整页|页面|全部设计|所有设计|原设计)|不要之前的设计|重置(?:整页|页面)|重新生成整页)/.test(request);
  const mode=reset?'create':prior?'patch':'create';
  return {...doc,mode,modeSource:mode===doc.mode?'model':'page-state'};
}

export function selectBackgroundBase(page,preview=null){
  const bg=page.bg,designIds=new Set(page.designLayerIds||[]);
  const visibleIds=preview?new Set(preview.preserveElementIds||[]):designIds;
  const visibleApplied=(page.elements||[]).filter(layer=>visibleIds.has(layer.id)&&layer.role!=='region_mask');
  const designed=designIds.size||page.bgMeta||bg?.generator||bg?.decorations?.length||bg?.pattern&&bg.pattern!=='none'||bg?.background?.type==='gradient'||bg?.background?.color&&!/^#f{6}$/i.test(bg.background.color);
  const prior=preview?structuredClone(preview):designed&&bg?.background?{...structuredClone(bg),reservedRegions:structuredClone(bg.reservedRegions||[]),typographyRules:structuredClone(bg.typographyRules||{}),layers:[]}:null;
  return {prior,visibleApplied,appliedIds:visibleApplied.map(layer=>layer.id)};
}

export function compileBackground(doc,{width=794,height=1123,prior=null,manualAssets=[],occupiedElements=[]}={}){
  const old=doc.mode==='patch'&&prior?structuredClone(prior):null;
  const existingElements=doc.mode==='patch'?occupiedElements:[];
  const spec=old||{pageHeight:height,background:solid('#f7f4ed'),texture:'none',roughness:'low',pattern:'none',decorations:[],layers:[]};
  spec.pageHeight=height;
  spec.layers=old?.layers?.filter(layer=>layer.role!=='region_mask').map(layer=>structuredClone(layer))||[];
  spec.background=old?.background||solid('#f7f4ed');
  spec.pattern=old?.pattern||'none';spec.patternSpacing=old?.patternSpacing||32;spec.texture=old?.texture||'none';spec.roughness=old?.roughness||'low';
  spec.reservedRegions=old?.reservedRegions?structuredClone(old.reservedRegions):[];
  spec.typographyRules=old?.typographyRules?structuredClone(old.typographyRules):{};
  const plan=[],unfulfilled=[],exact={},negative=new Set();
  const add=(r,type,data={})=>plan.push({type,requirementIds:[r.id],...data});
  const miss=(r,reason)=>unfulfilled.push({requirementId:r.id,reason});
  if(doc.mode==='multi'){
    for(const r of doc.requirements)miss(r,'一次生成多个独立页面暂不支持；请分别发送每页要求');
    spec.requirementDocument=structuredClone(doc);spec.executionPlan=plan;spec.unfulfilled=unfulfilled;spec.exact=exact;
    return {spec,plan,unfulfilled};
  }
  for(const r of doc.requirements)if(r.kind==='negative'&&(doc.mode!=='patch'||r.origin==='explicit'))negative.add(r.value.target);
  for(const r of doc.requirements){
    const v=r.value;
    if(r.origin==='inferred'&&(doc.mode==='patch'||r.kind==='subject'||r.kind==='region'||r.kind==='asset')){add(r,'SkipUnrequestedVisualChange');continue;}
    if(r.kind==='negative'){
      if(v.target==='decoration'){spec.layers=[];spec.decorations=[];spec.generator=null;add(r,'ClearDecorations');}
      else if(v.target==='grid'){spec.pattern='none';spec.generator=null;add(r,'SetPattern',{pattern:'none'});}
      else if(v.target==='gradient'){spec.background=solid(spec.background.color||spec.background.stops?.[0]||'#f7f4ed');add(r,'ForbidGradient');}
      else miss(r,'该删除或禁用目标尚不能精确定位，原有图层保持不变');
    }else if(r.kind==='surface'){
      if(v.lighten&&old&&HEX.test(spec.background?.color||'')){spec.background=solid(lighten(spec.background.color));add(r,'LightenSurface',{color:spec.background.color});}
      if(HEX.test(v.color||'')){
        const woodPaper=v.texture==='wood'&&/纸|paper/i.test(r.quote)&&!r.quote.toUpperCase().includes(v.color.toUpperCase())&&!/深色|暗色|深棕|dark/i.test(r.quote);
        spec.background=solid(woodPaper?lighten(v.color,.38):v.color.toUpperCase());
        if(r.quote.toUpperCase().includes(v.color.toUpperCase()))exact.backgroundColor=v.color.toUpperCase();
        add(r,'SetSurface',{color:spec.background.color});
      }
      if(v.pattern&&!negative.has('grid')){spec.pattern=['grid','dots','lines','gingham'].includes(v.pattern)?v.pattern:'none';spec.patternSpacing=v.density==='sparse'?64:v.density==='dense'?20:32;add(r,'SetPattern',{pattern:spec.pattern,spacing:spec.patternSpacing});}
      if(v.texture){
        spec.texture=['wood','none','paper','mottled'].includes(v.texture)?v.texture:'none';add(r,'SetTexture',{texture:spec.texture});
        if(v.texture!=='wood'&&/牛皮纸|宣纸|羊皮纸|银盐颗粒|250g/.test(r.quote))miss(r,'指定纸材只能近似为纸纹或颗粒，无法还原真实材质');
      }
      if(v.tone&&!v.color){
        const colors={warm:'#d8c0a1',cool:'#dce5e8',dark:'#2e3033',light:'#f4f2ed'};
        if(doc.mode==='create'||!HEX.test(spec.background?.color||''))spec.background=solid(colors[v.tone]||'#f7f4ed');
        else if(v.tone==='dark')spec.background=solid(darken(spec.background.color));
        else if(v.tone==='light')spec.background=solid(lighten(spec.background.color));
        else {miss(r,'色温偏移需明确新颜色，当前保持原底色');continue;}
        add(r,'SetSurface',{color:spec.background.color,inferred:true});
      }
    }else if(r.kind==='subject'){
      if(negative.has('decoration')){miss(r,'零装饰约束禁止增加主体');continue;}
      const name=String(v.name||'').trim();
      if(!name||/主题|主视觉|环境|点缀|装饰|区域|空白|背景/.test(name)){miss(r,'主体名称不具体，禁止生成占位装饰');continue;}
      if(/蕾丝边|花边|边饰/.test(name)){miss(r,'页边装饰需要边框执行器，不能生成孤立图片替代');continue;}
      const asset=manualAssets.find(a=>a.id===v.asset_id&&a.approved!==false&&!(a.approved==null&&/AI\s*插画\s*$/i.test(a.name||'')));
      if(v.asset_id&&!asset){miss(r,'指定素材不存在或未经人工审核，不能自动换成 AI 图片');continue;}
      add(r,'PlaceSubject',{name,position:v.position||'auto',style:String(v.style||''),opacity:v.opacity==='very_low'?.25:v.opacity==='low'?.5:1,assetId:asset?.id||null});
    }else if(r.kind==='atmosphere'){
      if(v.effect==='fog'){const strength={low:.28,medium:.38,high:.5}[v.intensity]||.28;add(r,'AddAtmosphere',{effect:'fog',opacity:strength});}
      else if(r.origin==='inferred')add(r,'SkipInferredAtmosphere',{effect:v.effect||'unknown'});
      else miss(r,'该氛围效果暂无确定性执行器');
    }else if(r.kind==='region'||r.kind==='asset'){
      if(r.kind==='asset'&&v.kind==='library'){
        if(r.origin==='explicit')miss(r,'指定素材须按来源及时间精确检索，当前目录未证实命中');
        else add(r,'SkipOptionalAssetSearch',{reason:'未指定素材库，可按主体生成新图'});
        continue;
      }
      if(r.kind==='asset'&&v.kind==='user_photo'){
        const w=Math.round(width*.27),h=Math.round(height*.22),box={id:r.id,requirementIds:[r.id],purpose:'photo',x:width-w-35,y:35,w,h};
        if(!spec.reservedRegions.some(b=>b.purpose==='photo'))spec.reservedRegions.push(box);
        add(r,'ReserveUserPhoto',{box});continue;
      }
      const purpose=String(v.purpose||'writing'),side=String(v.side||'center');
      const ratio=Number.isFinite(v.width_percent)?clamp(v.width_percent/100,.15,.8):purpose==='writing'?.55:.31;
      const h=Math.min(height-40,v.height_mm?mm(v.height_mm,'y',height):purpose==='bean_info'?mm(30,'y',height):Math.round(height*(purpose==='photo'?.23:purpose==='writing'?.7:.32)));
      const w=Math.round(width*ratio),x=side==='right'||side==='corner'?width-w-35:side==='center'?Math.round((width-w)/2):35;
      const proposedY=side==='bottom'?height-h-30:side==='corner'?35:purpose==='writing'?Math.round(height*.2):Math.round(height*.28);
      const y=clamp(proposedY,20,Math.max(20,height-h-20));
      const existing=purpose==='photo'?spec.reservedRegions.find(b=>b.purpose==='photo'):null;
      const box=existing||{id:r.id,requirementIds:[r.id],purpose,x,y,w,h};
      if(existing){Object.assign(existing,{x,y,w,h});existing.requirementIds=[...new Set([...(existing.requirementIds||[existing.id]),r.id])];}
      else spec.reservedRegions.push(box);
      add(r,'ReserveRegion',{box});
    }else if(r.kind==='typography'){
      const family={handwritten:'maShan',monospace:'mono',serif:'notoSerif',sans:'notoSans'}[v.family]||'default';
      spec.typographyRules[v.role||'title']={fontPreset:family,minPx:Number(v.min_px)||null};add(r,'SetTypography',{role:v.role||'title',family,minPx:Number(v.min_px)||null});
    }else if(r.kind==='layout'){
      if(negative.has('decoration')&&/最多/.test(r.quote)){add(r,'LimitDecorations',{max:1});continue;}
      if(v.border){const b=v.border;if(b.style==='dashed'&&Number(b.width_px)===1&&HEX.test(b.color||'')){add(r,'DrawDashedBorder',{width:1,color:b.color.toUpperCase(),alpha:clamp(Number(b.alpha??1),0,1)});}else miss(r,'边框参数超出可确定执行范围');}
      if(v.columns||v.rows||v.gap_mm){
        const columns=clamp(Math.floor(Number(v.columns)||1),1,4),rows=clamp(Math.floor(Number(v.rows)||1),1,4),gapMm=clamp(Number(v.gap_mm)||0,0,20);
        spec.layoutGrid={columns,rows,gapMm};add(r,'SetLayoutGrid',{...spec.layoutGrid});
        const photoRequirements=doc.requirements.filter(item=>item.kind==='region'&&item.value.purpose==='photo');
        if(/[图照张]/.test(r.quote)||columns*rows>1&&photoRequirements.length){
          if(doc.mode==='create')spec.reservedRegions=spec.reservedRegions.filter(b=>b.purpose!=='photo');
          const gap=mm(gapMm,'x',width),boxW=Math.floor(Math.min(width*.38,(width-70-gap*(columns-1))/columns));
          const boxH=Math.floor(Math.min(height*.35,(height*.78-gap*(rows-1))/rows));
          const left=Math.round((width-columns*boxW-(columns-1)*gap)/2),top=Math.round((height-rows*boxH-(rows-1)*gap)/2);
          const requirementIds=[r.id,...photoRequirements.map(item=>item.id)];
          for(let y=0;y<rows;y++)for(let x=0;x<columns;x++)spec.reservedRegions.push({id:`${r.id}-${y}-${x}`,requirementIds,purpose:'photo',x:left+x*(boxW+gap),y:top+y*(boxH+gap),w:boxW,h:boxH});
        }else if(columns*rows>1)miss(r,'布局栅格仅记录参数，尚未生成可见分区');
      }
    }else if(r.kind==='output'){
      spec.outputSpec={paper:v.paper||null,orientation:v.orientation||'portrait',bleedMm:Number(v.bleed_mm)||0,dpi:Number(v.dpi)||300};
      add(r,'RecordOutputSpec',{...spec.outputSpec});
      if(v.paper==='A5'||v.bleed_mm)miss(r,'当前画布与导出未执行 A5/出血尺寸，不能宣称印前完成');
    }else if(r.kind==='style'){
      if(v.roughness){spec.roughness=v.roughness;add(r,'SetRoughness',{roughness:spec.roughness});}
      if(v.density==='low')add(r,'LimitDensity',{level:'low'});
      if(/毛边/.test(r.quote))miss(r,'纸张毛边尚无确定性边缘渲染');
    }else if(r.kind==='preserve'){add(r,'Preserve',{paths:Array.isArray(v.paths)?v.paths:[]});}
    else if(r.kind==='interaction'){add(r,'SetInteraction',{direct:!!v.direct});}
  }
  if(negative.has('decoration'))spec.layers=[];
  const regions=spec.reservedRegions;
  for(const op of plan){
    if(op.type==='AddAtmosphere'){
      for(const [top,alpha] of [[.32,op.opacity*.65],[.66,op.opacity]])spec.layers.push(rect(12,Math.round(height*top),width-24,Math.round(height*.16),'#eee8dd',alpha,{blur:56,requirementIds:op.requirementIds}));
    }
    if(op.type==='DrawDashedBorder'){
      for(let x=20;x<width-20;x+=18)for(const y of [20,height-21])spec.layers.push(rect(x,y,9,1,op.color,op.alpha,{requirementIds:op.requirementIds}));
      for(let y=20;y<height-20;y+=18)for(const x of [20,width-21])spec.layers.push(rect(x,y,1,9,op.color,op.alpha,{requirementIds:op.requirementIds}));
    }
  }
  const base=spec.background?.color||'#f7f4ed',channel=parseInt(base.slice(1,3),16);
  for(const b of regions)spec.layers.push(rect(b.x,b.y,b.w,b.h,channel<90?'#292b2d':'#f7f1e7',.96,{role:'region_mask',roughEdges:spec.roughness==='high',requirementIds:b.requirementIds||[b.id]}));
  const subjects=plan.filter(op=>op.type==='PlaceSubject');const occupied=[...spec.layers,...existingElements].filter(layer=>layer.type==='image'||layer.groupId&&layer.role!=='region_mask').map(({x,y,w,h})=>({x,y,w,h}));
  subjects.forEach(op=>{
    let chosen=null;
    for(const scale of [.28,.22,.16]){
      const w=Math.round(width*scale),h=Math.round(height*scale*.9);
      const slots=[[width-w-25,25],[width-w-25,height-h-25],[25,25],[25,height-h-25]];
      const wanted={top_right:0,bottom_right:1,top_left:2,bottom_left:3}[op.position];
      if(wanted!==undefined)slots.splice(0,slots.length,slots[wanted]);
      const free=slots.find(([x,y])=>[...regions,...occupied].every(b=>x+w<=b.x||b.x+b.w<=x||y+h<=b.y||b.y+b.h<=y));
      if(free){chosen={x:free[0],y:free[1],w,h};break;}
    }
    if(!chosen){unfulfilled.push({requirementId:op.requirementIds[0],reason:'预留区域占满可用位置，未放入主体'});op.skipped=true;return;}
    op.box=chosen;occupied.push(op.box);
  });
  const visibleSubjects=[...spec.layers,...existingElements].filter(layer=>layer.type==='image'||layer.groupId&&layer.role!=='region_mask').length+subjects.filter(op=>!op.skipped).length;
  for(const r of doc.requirements)if(r.kind==='style'&&r.value.density==='low'&&visibleSubjects>2)miss(r,'现有及新增主体超过低密度上限，不能暗中删除用户素材');
  for(const r of doc.requirements)if(!plan.some(op=>op.requirementIds.includes(r.id))&&!unfulfilled.some(u=>u.requirementId===r.id))miss(r,'该要求尚无可执行操作');
  spec.requirementDocument=structuredClone(doc);spec.executionPlan=plan;spec.unfulfilled=unfulfilled;spec.exact=exact;
  spec.suggestion=unfulfilled.length?`已保留 ${unfulfilled.length} 项未完成要求，请查看详情。`:'按本轮指令生成的背景草稿。';
  return {spec,plan,unfulfilled};
}

export function verifyPatchPreservation(doc,prior,next,appliedIds=[]){
  if(doc.mode!=='patch'||doc.requirements.some(r=>r.origin==='explicit'&&r.kind==='negative'&&r.value.target==='decoration'))return {ok:true,failures:[]};
  const failures=[];
  for(const id of appliedIds)if(!next.preserveElementIds?.includes(id))failures.push(`已有页面图层未保留：${id}`);
  const existing=(prior?.layers||[]).filter(layer=>layer.role!=='region_mask');
  const remaining=(next.layers||[]).map(layer=>JSON.stringify(layer));
  for(const layer of existing){const key=JSON.stringify(layer),index=remaining.indexOf(key);if(index<0)failures.push('已有预览图层未保留');else remaining.splice(index,1);}
  const explicit=kind=>doc.requirements.some(r=>r.origin==='explicit'&&r.kind===kind);
  const negative=target=>doc.requirements.some(r=>r.origin==='explicit'&&r.kind==='negative'&&r.value.target===target);
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if(!explicit('surface')&&!negative('gradient')&&!same(prior?.background,next.background))failures.push('未要求修改底色却改变了底色');
  if(!explicit('surface')&&!negative('grid')&&(!same(prior?.pattern||'none',next.pattern)||!same(prior?.patternSpacing||32,next.patternSpacing)))failures.push('未要求修改底纹却改变了底纹');
  if(!explicit('surface')&&!explicit('style')&&!same(prior?.texture||'none',next.texture))failures.push('未要求修改纸纹却改变了纸纹');
  if(!explicit('style')&&!same(prior?.roughness||'low',next.roughness||'low'))failures.push('未要求修改粗糙度却改变了粗糙度');
  if(!explicit('region')&&!explicit('asset')&&!explicit('layout')&&!same(prior?.reservedRegions||[],next.reservedRegions||[]))failures.push('未要求修改留白却改变了留白');
  if(!explicit('typography')&&!same(prior?.typographyRules||{},next.typographyRules||{}))failures.push('未要求修改字体却改变了字体');
  return {ok:failures.length===0,failures};
}

/** Independent acceptance reads the original contract and final spec, not compiler coverage labels. */
export function verifyBackground(doc,spec,{width=794,height=1123,allowedIds=new Set()}={}){
  const failures=[];const all=spec.layers||[];
  for(const r of doc.requirements){
    const v=r.value||{};
    if(doc.mode==='multi')continue;
    const unmet=spec.unfulfilled?.some(x=>x.requirementId===r.id);
    if(r.kind==='negative'&&v.target==='decoration'&&(spec.decorations?.length||spec.generator||all.some(l=>l.role!=='region_mask'&&(l.type==='image'||l.type==='shape'&&l.requirementIds?.[0]!==r.id))))failures.push({id:r.id,reason:'零装饰要求下仍有装饰图层'});
    if(r.kind==='negative'&&v.target==='grid'&&spec.pattern==='grid')failures.push({id:r.id,reason:'禁用网格未执行'});
    if(r.kind==='negative'&&v.target==='gradient'&&spec.background?.type==='gradient')failures.push({id:r.id,reason:'禁用渐变未执行'});
    if(r.kind==='surface'&&HEX.test(v.color||'')&&r.quote.toUpperCase().includes(v.color.toUpperCase())&&spec.background?.color?.toUpperCase()!==v.color.toUpperCase())failures.push({id:r.id,reason:'精确底色不一致'});
    if(r.kind==='surface'&&v.texture==='wood'&&!unmet&&spec.texture!=='wood')failures.push({id:r.id,reason:'木纹纸材没有执行'});
    if(r.kind==='style'&&v.roughness==='high'&&!unmet&&spec.roughness!=='high')failures.push({id:r.id,reason:'粗糙做旧效果没有执行'});
    if(r.kind==='region'&&!unmet&&!spec.reservedRegions?.some(b=>(b.id===r.id||b.requirementIds?.includes(r.id))&&b.w>0&&b.h>0))failures.push({id:r.id,reason:'缺少功能预留区域'});
    if(r.kind==='layout'&&v.columns&&v.rows&&(/[图照张]/.test(r.quote)||doc.requirements.some(item=>item.kind==='region'&&item.value.purpose==='photo'))&&spec.reservedRegions?.filter(b=>b.requirementIds?.includes(r.id)&&b.purpose==='photo').length!==Number(v.columns)*Number(v.rows))failures.push({id:r.id,reason:'照片分区数量不符'});
    if(r.kind==='subject'&&r.origin==='explicit'&&!unmet&&!all.some(l=>l.requirementIds?.includes(r.id)))failures.push({id:r.id,reason:'主体没有对应画面图层'});
    if(r.kind==='subject'&&v.opacity==='very_low'&&all.some(l=>l.requirementIds?.includes(r.id)&&Number(l.opacity)>0.3))failures.push({id:r.id,reason:'主体过浓，未执行极淡约束'});
    if(r.kind==='style'&&v.density==='low'&&!unmet&&all.filter(l=>l.type==='image').length>2)failures.push({id:r.id,reason:'低密度要求下仍有过多主体'});
  }
  for(const l of all){
    if(![l.x,l.y,l.w,l.h].every(Number.isFinite)||l.x<0||l.y<0||l.w<=0||l.h<=0||l.x+l.w>width||l.y+l.h>height)failures.push({id:l.requirementIds?.[0]||'layout',reason:'图层越界'});
    if(l.type==='image'&&!allowedIds.has(l.assetId))failures.push({id:l.requirementIds?.[0]||'asset',reason:'图层引用不可用素材'});
    if(l.type==='image'&&spec.reservedRegions?.some(b=>!(l.x+l.w<=b.x||b.x+b.w<=l.x||l.y+l.h<=b.y||b.y+b.h<=l.y)))failures.push({id:l.requirementIds?.[0]||'region',reason:'图片侵入受保护留白'});
  }
  return {ok:failures.length===0,failures};
}
