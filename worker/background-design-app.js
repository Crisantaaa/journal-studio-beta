/** Browser adapter for the pure background contract. */
function assertComposedSpec(spec,allowedIds,height,existing=[]){
  const doc=spec.requirementDocument||{requirements:[]};
  const preserved=new Set(spec.preserveElementIds||[]);
  const composed={...spec,layers:[...(spec.layers||[]),...existing.filter(layer=>preserved.has(layer.id))]};
  const result=verifyBackground(doc,composed,{width:PAGE_W,height,allowedIds});
  if(!result.ok)throw Error('设计验收失败：'+result.failures.map(x=>x.reason).join('；'));
  return spec;
}
async function requestDesignReply(c,messages,purpose='design-contract'){
  const response=await fetch(REMOTE||SERVER?'/api/ai':c.url.replace(/\/$/,'')+'/chat/completions',{
    method:'POST',headers:REMOTE||SERVER?{'Content-Type':'application/json'}:{'Content-Type':'application/json','Authorization':'Bearer '+c.key},
    body:JSON.stringify({...aiAccount(),...(REMOTE?{key:c.key}:{}),...(REMOTE||SERVER?{purpose}:{}),model:'zai-org/GLM-5.3-Flash',messages,stream:false,response_format:{type:'json_object'},temperature:0})
  });
  if(!response.ok){const body=await response.text();throw Error(`语义模型 HTTP ${response.status}：${body.slice(0,160)}`);}
  const result=await response.json();return result.choices?.[0]?.message?.content||'';
}
async function understandBackground(c,text,prior,assets,visibleApplied=[]){
  const visual=layer=>({id:layer.id||null,type:layer.type,asset_id:layer.assetId||null,name:libraryAssets.find(a=>a.id===layer.assetId)?.name||null,group_id:layer.groupId||null,role:layer.role||null,x:layer.x,y:layer.y,w:layer.w,h:layer.h});
  const context={request:text,prior:prior?{background:prior.background,pattern:prior.pattern,texture:prior.texture,reservedRegions:prior.reservedRegions,typographyRules:prior.typographyRules,visible_layers:[...visibleApplied,...(prior.layers||[])].filter(layer=>layer.role!=='region_mask').map(visual)}:null,
    capabilities:{canvas:'794x1123 px',supports:['solid color','grid/dots/lines','paper/mottled/stylized wood grain','empty photo and writing regions','isolated concrete image subjects','editable line-art tent and campfire'],limits:['no print A5/bleed export','no month-indexed library retrieval']},
    asset_catalog:assets.map(a=>({id:a.id,name:a.name,tags:a.tags||[],createdAt:a.createdAt||''}))};
  const messages=[{role:'system',content:BACKGROUND_CONTRACT_PROMPT},{role:'user',content:JSON.stringify(context)}];
  let raw=await requestDesignReply(c,messages);
  let doc;
  for(let attempt=0;attempt<3;attempt++){
    try{doc=parseBackgroundContract(raw,text);break;}catch(error){
      if(attempt===2)throw error;
      messages.push({role:'assistant',content:raw},{role:'user',content:`修复 JSON 契约错误：${error.message}。重新逐条覆盖原指令。`});
      raw=await requestDesignReply(c,messages);
    }
  }
  let coverage=null;
  for(let attempt=0;attempt<3;attempt++){
    try{
      coverage=parseCoverageReview(await requestDesignReply(c,[{role:'system',content:BACKGROUND_COVERAGE_PROMPT},{role:'user',content:JSON.stringify({request:text,prior:context.prior,requirements:doc.requirements})}],'design-contract-review'),text,doc);
    }catch(error){return {doc,coverage:{ok:false,unverified:true,missing:[],conflicts:[],reason:'原话覆盖审查未完成：'+String(error.message||error)}};}
    if(coverage.ok)return {doc,coverage};
    if(attempt===2)break;
    const issues=[...coverage.missing,...coverage.conflicts,...coverage.extras];
    messages.push({role:'assistant',content:JSON.stringify(doc)},{role:'user',content:`独立审查发现遗漏或矛盾，请重建完整需求契约，保留其他正确条目，并修复：${JSON.stringify(issues)}`});
    try{doc=parseBackgroundContract(await requestDesignReply(c,messages),text);}catch(error){
      return {doc,coverage:{...coverage,reason:'契约修复失败：'+String(error.message||error)}};
    }
  }
  return {doc,coverage};
}
async function designImageThumbnail(blob){
  const image=new Image(),url=URL.createObjectURL(blob);
  try{image.src=url;await image.decode();const scale=Math.min(1,320/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/jpeg',.68);
  }finally{URL.revokeObjectURL(url);}
}
async function acceptSubjectImage(c,blob,op){
  const thumbnail=await designImageThumbnail(blob);
  const prompt=`独立审查用于手帐拼贴的单张素材。目标物体：${op.name}；要求画风：${op.style==='pencil_sketch'?'铅笔线稿、以线条为主':'手绘插画'}。主要物体不可辨、带相框/纸卡/完整场景底板、有大面积无关装饰、画风与要求明显不符时 ok=false。只返回 JSON {"ok":true|false,"reason":"简短原因"}。`;
  const raw=await requestDesignReply(c,[{role:'user',content:[{type:'text',text:prompt},{type:'image_url',image_url:{url:thumbnail,detail:'low'}}]}],'design-vision');
  const verdict=JSON.parse(String(raw).match(/\{[\s\S]*\}/)?.[0]||'{}');
  return {ok:verdict.ok===true,reason:String(verdict.reason||'视觉检查未通过').slice(0,120)};
}
async function captureComposedPage(spec,target,conversation){
  if(typeof html2canvas!=='function')throw Error('整页截图组件未加载');
  const previous=aiPreview,comparing=previewComparing;
  try{
    aiPreview={pageId:target.id,chatId:conversation.id,spec};previewComparing=false;
    renderPage();
    const deadline=Date.now()+8000;
    for(;;){
      const images=[...pageEl.querySelectorAll('.el img')];
      if(images.every(img=>img.src&&img.complete&&img.naturalWidth>0))break;
      if(Date.now()>deadline)throw Error('整页素材尚未全部加载');
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    await Promise.race([document.fonts?.ready||Promise.resolve(),new Promise(resolve=>setTimeout(resolve,2500))]);
    const rendered=await html2canvas(pageEl,{scale:1,useCORS:true,backgroundColor:'#ffffff',logging:false,onclone:clone=>{
      clone.querySelectorAll('#page .handle').forEach(node=>node.remove());
      clone.querySelectorAll('#page .el.selected').forEach(node=>node.classList.remove('selected'));
    }});
    const thumbnail=document.createElement('canvas'),ratio=Math.min(1,520/rendered.width);
    thumbnail.width=Math.max(1,Math.round(rendered.width*ratio));thumbnail.height=Math.max(1,Math.round(rendered.height*ratio));
    thumbnail.getContext('2d').drawImage(rendered,0,0,thumbnail.width,thumbnail.height);
    for(const quality of [.68,.54,.42]){
      const data=thumbnail.toDataURL('image/jpeg',quality);
      if(data.length<300000)return data;
    }
    throw Error('整页截图超过视觉接口大小限制');
  }finally{aiPreview=previous;previewComparing=comparing;renderPage();}
}
async function reviewComposedPage(c,spec,target,conversation,text){
  const image=await captureComposedPage(spec,target,conversation);
  const requirements=spec.requirementDocument.requirements.filter(r=>r.origin==='explicit').map(r=>({id:r.id,quote:r.quote,kind:r.kind,value:r.value,acceptance:r.kind==='asset'&&r.value.kind==='user_photo'||r.kind==='region'&&r.value.purpose==='photo'?'空白、可贴用户照片的区域；用户未提供照片，不能要求照片内容':undefined}));
  const prompt=JSON.stringify({request:text,requirements,known_unfulfilled:spec.unfulfilled});
  const raw=await requestDesignReply(c,[{role:'system',content:BACKGROUND_PAGE_REVIEW_PROMPT},{role:'user',content:[{type:'text',text:prompt},{type:'image_url',image_url:{url:image,detail:'low'}}]}],'design-page-vision');
  return normalizePageReview(parsePageReview(raw,spec.requirementDocument),spec.requirementDocument);
}
async function materializeBackground(spec,plan,c,waiting,assets){
  const allowed=new Set(assets.map(a=>a.id));
  spec.sourceDecisions=[];
  for(const layer of spec.layers||[])if(layer.type==='image'&&libraryAssets.some(a=>a.id===layer.assetId))allowed.add(layer.assetId);
  for(const op of plan.filter(x=>x.type==='PlaceSubject'&&!x.skipped)){
    const id=op.requirementIds[0];
    try{
      let assetId=op.assetId;
      if(!assetId){
        const native=nativeLineSubject(op);
        if(native){spec.layers.push(native);spec.sourceDecisions.push({requirementId:id,source:'editable-vector'});continue;}
      }
      if(!assetId){
        for(const candidate of subjectAssetCandidates(op,assets)){
          waiting.textContent=`⏳ 正在核对已有${op.name}素材…`;
          try{
            const blob=await (await fetch(await assetUrl(candidate.id))).blob();
            const review=await acceptSubjectImage(c,blob,op);
            if(review.ok){assetId=candidate.id;spec.sourceDecisions.push({requirementId:id,source:'approved-library',assetId});break;}
          }catch(_error){/* An unusable candidate is not a verified source. */}
        }
      }
      if(!assetId){
        let lastReason='生图未得到合格主体';
        for(let attempt=0;attempt<2;attempt++){
          waiting.textContent=`⏳ 正在生成并检查${op.name}（${attempt+1}/2）…`;
          const prompt=attempt===0
            ?`手帐用单独的${op.name}素材。${op.style==='pencil_sketch'?'稀疏铅笔线稿，只用线条描绘':'手绘插画'}。纯白背景，单一主体居中，完整可见。禁止树林、地面、天空、相框、文字和完整场景。`
            :`Isolated single ${op.name} object, ${op.style==='pencil_sketch'?'monochrome pencil line drawing':'journal illustration'}, centered on pure white. No landscape, floor, trees, sky, card, border, text or extra objects.`;
          try{
            const response=await fetch('/api/kolors',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...aiAccount(),...(REMOTE?{key:c.key}:{}),prompt})});
            if(!response.ok)throw Error('生图接口：'+response.status);
            const blob=await response.blob();if(!/^image\/(png|jpeg|webp)$/.test(blob.type)||blob.size>8*1024*1024)throw Error('图片格式无效');
            const review=await acceptSubjectImage(c,blob,op);
            if(!review.ok)throw Error('视觉验收：'+review.reason);
            const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[blob.type];
            assetId=await remoteAddAsset(new File([blob],`design-${id}.${ext}`,{type:blob.type}),{origin:'ai_generated',approved:false,name:`${op.name} · AI 插画`,tags:[op.name,'AI生成'],description:'本次草稿生成；待人工审核后才可供未来设计复用。'});
            spec.sourceDecisions.push({requirementId:id,source:'kolors-reviewed',assetId,attempt:attempt+1});break;
          }catch(error){lastReason=String(error.message||error);}
        }
        if(!assetId)throw Error(`两次生成均未得到合格的${op.name}：${lastReason}`);
      }
      allowed.add(assetId);
      if(op.assetId)spec.sourceDecisions.push({requirementId:id,source:'explicit-approved-asset',assetId});
      spec.layers.push({type:'image',assetId,groupId:id,requirementIds:[id],...op.box,fit:'contain',frame:'none',treatment:op.assetId?'none':'cutout',opacity:op.opacity});
    }catch(error){spec.unfulfilled.push({requirementId:id,reason:String(error.message||error)});}
  }
  return allowed;
}
function reportBlockedBackground(conversation,waiting,reasons){
  const summary='本轮未生成可应用草稿，页面未修改。原因：'+[...new Set(reasons)].join('；')+'。请调整要求或提供合适素材后重试。';
  conversation.messages.push({role:'assistant',content:summary,designBlocked:true});
  persist();waiting.remove();pushMsg('ai',summary);
}
async function send(rawPrompt,fromWiz){
  if(aiPending)return;
  const text=typeof rawPrompt==='string'?rawPrompt.trim():document.getElementById('aiText').value.trim();if(!text)return;
  const c=cfg();if(!SERVER&&!REMOTE&&!c.key){openCfg();toast('先配置 AI Key');return;}
  aiPending=true;document.getElementById('btnSend').disabled=true;
  const conversation=currentChat(),target=page(),messageCount=conversation.messages.length,userBubble=pushMsg('user',text),waiting=pushMsg('ai','⏳ 正在理解设计要求…');
  if(typeof rawPrompt!=='string'){document.getElementById('aiText').value='';resizeAiInput();conversation.draft='';}
  conversation.messages.push({role:'user',content:text});
  try{
    const snapshot=await capturePageEditSnapshot(target);
    const failedPreview=aiPreview?.pageId===target.id&&aiPreview.chatId===conversation.id&&aiPreview.reviewFailed;
    if(failedPreview){aiPreview=null;conversation.designDraft=null;previewComparing=false;renderPage();}
    const activePreview=aiPreview?.pageId===target.id&&aiPreview.chatId===conversation.id?aiPreview.spec:null;
    const {prior,visibleApplied,appliedIds}=selectBackgroundBase(target,activePreview);
    const assets=approvedLibraryAssets(),understanding=await understandBackground(c,text,prior,assets,visibleApplied);
    const doc=resolveBackgroundMode(understanding.doc,text,prior);
    waiting.textContent='⏳ 正在编译版式和留白…';
    const {spec,plan}=compileBackground(doc,{width:PAGE_W,height:pageHeight(target),prior,manualAssets:assets,occupiedElements:visibleApplied});
    if(doc.mode==='multi'||!plan.length){
      const summary=[...new Set(spec.unfulfilled.map(item=>item.reason))].join('；')||'没有可执行的设计要求';
      conversation.messages.push({role:'assistant',content:summary});persist();waiting.remove();pushMsg('ai',summary);return;
    }
    spec.coverageReview=understanding.coverage;
    const beforeProduction=blockingDesignIssues(doc,spec,understanding.coverage,null);
    if(beforeProduction.length){reportBlockedBackground(conversation,waiting,beforeProduction);return;}
    spec.sourcePageId=target.id;spec.sourcePageSnapshot=snapshot;spec.contractPatch=doc.mode==='patch';
    const baseAppliedIds=appliedIds;
    spec.preserveElementIds=doc.mode==='patch'&&!doc.requirements.some(r=>r.origin==='explicit'&&r.kind==='negative'&&r.value.target==='decoration')?baseAppliedIds:[];
    spec.baseAppliedIds=doc.mode==='patch'?baseAppliedIds:[];
    const allowed=await materializeBackground(spec,plan,c,waiting,assets);
    const sourceFailures=blockingDesignIssues(doc,spec,understanding.coverage,null);
    if(sourceFailures.length){reportBlockedBackground(conversation,waiting,sourceFailures);return;}
    for(const layer of target.elements||[])if(spec.preserveElementIds.includes(layer.id)&&layer.assetId)allowed.add(layer.assetId);
    const preserved=verifyPatchPreservation(doc,prior,spec,baseAppliedIds);
    if(!preserved.ok)throw Error('增量设计验收失败：'+preserved.failures.join('；'));
    if(!(await pageMatchesEditSnapshot(page(),snapshot)))throw Error('页面在生成期间发生变化，请重新发送要求');
    assertComposedSpec(spec,allowed,pageHeight(target),target.elements||[]);
    waiting.textContent='⏳ 正在检查整页画面…';
    try{
      const visual=await reviewComposedPage(c,spec,target,conversation,text);
      spec.pageVisualReview=visual;
      for(const item of visual.findings)spec.unfulfilled.push({requirementId:item.requirement_id,reason:`整页视觉复核（${item.confidence}）：${item.reason}`});
    }catch(error){spec.pageVisualReview={ok:false,unverified:true,reason:String(error.message||error)};spec.unfulfilled.push({requirementId:'page-visual',reason:'整页视觉复核未完成：'+String(error.message||error)});}
    if(!(await pageMatchesEditSnapshot(page(),snapshot)))throw Error('页面在视觉复核期间发生变化，请重新发送要求');
    const finalFailures=blockingDesignIssues(doc,spec,understanding.coverage,spec.pageVisualReview);
    if(finalFailures.length){reportBlockedBackground(conversation,waiting,finalFailures);return;}
    const issues=spec.unfulfilled.map(item=>item.reason),reviewFailed=issues.length>0;
    const summary=issues.length?`已生成可执行部分；未满足：${[...new Set(issues)].join('；')}。`:'已按需求生成背景，并通过原话覆盖、确定性约束和整页视觉检查。';
    conversation.designDraft=structuredClone(spec);
    conversation.messages.push({role:'assistant',content:summary+'\n```json\n'+JSON.stringify(spec)+'\n```',reviewFailed,reviewFindings:reviewFailed?{issue:'unfulfilled',comment:summary,unmetRequirements:spec.unfulfilled}:null});
    persist();waiting.remove();pushMsg('ai',summary,spec,null,reviewFailed);if(target.id===page().id)beginBgPreview(spec,reviewFailed);
  }catch(error){
    const message='请求未完成：'+String(error.message||error);
    conversation.messages.length=messageCount;conversation.messages.push({role:'user',content:text},{role:'assistant',content:message});persist();
    waiting.remove();const bubble=pushMsg('ai',message);
    const retry=document.createElement('button');retry.className='chip';retry.textContent='重试这条消息';retry.onclick=()=>{conversation.messages.splice(messageCount,2);persist();userBubble.remove();bubble.remove();send(text);};bubble.appendChild(retry);
  }finally{aiPending=false;document.getElementById('btnSend').disabled=false;}
}
