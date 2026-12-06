/** Browser adapter for the pure background contract. */ const candidateBlobs=new Map();let candidateDbPromise; function candidateDb(){return candidateDbPromise??=new Promise((resolve,reject)=>{const request=indexedDB.open('journal-design-candidates',1);request.onupgradeneeded=()=>request.result.createObjectStore('images');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});} async function saveCandidateImage(blob){const key=crypto.randomUUID();candidateBlobs.set(key,blob);try{const db=await candidateDb();await new Promise((resolve,reject)=>{const tx=db.transaction('images','readwrite');tx.objectStore('images').put(blob,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}catch{}return key;} async function loadCandidateImage(key){if(candidateBlobs.has(key))return candidateBlobs.get(key);const db=await candidateDb();const blob=await new Promise((resolve,reject)=>{const request=db.transaction('images').objectStore('images').get(key);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});if(!blob)throw Error('候选原图已不可用，请重新生成');return blob;} async function discardCandidateImage(key){candidateBlobs.delete(key);try{const db=await candidateDb();db.transaction('images','readwrite').objectStore('images').delete(key);}catch{}}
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
async function understandBackground(c,text,prior,assets,visibleApplied=[],trace={}){
  const visual=layer=>({id:layer.id||null,type:layer.type,asset_id:layer.assetId||null,name:libraryAssets.find(a=>a.id===layer.assetId)?.name||null,group_id:layer.groupId||null,role:layer.role||null,x:layer.x,y:layer.y,w:layer.w,h:layer.h});
  const context={request:text,prior:prior?{background:prior.background,pattern:prior.pattern,texture:prior.texture,reservedRegions:prior.reservedRegions,typographyRules:prior.typographyRules,requirements:prior.requirementDocument?.requirements||[],unfulfilled:prior.unfulfilled||[],visible_layers:[...visibleApplied,...(prior.layers||[])].filter(layer=>layer.role!=='region_mask').map(visual)}:null,
    capabilities:{canvas:'794x1123 px',supports:['solid color','grid/dots/lines','paper/mottled/stylized wood grain','fog/glow','empty photo and writing regions','isolated concrete image subjects with count/color/corner or center position','editable line-art tent and campfire'],limits:['no print A5/bleed export','no month-indexed library retrieval','no arbitrary frame removal or solid border']},
    asset_catalog:assets.map(a=>({id:a.id,name:a.name,tags:a.tags||[],createdAt:a.createdAt||''}))};
  const messages=[{role:'system',content:BACKGROUND_CONTRACT_PROMPT},{role:'user',content:JSON.stringify(context)}];let raw=trace.contractRaw=await requestDesignReply(c,messages);trace.contractAttempts=[raw];
  let doc;for(let attempt=0;attempt<3;attempt++){
    try{doc=parseBackgroundContract(raw,text,prior);break;}catch(error){
      if(attempt===2)throw error;
      messages.push({role:'assistant',content:raw},{role:'user',content:`修复 JSON 契约错误：${error.message}。同一组主体的数量与位置必须合在一个 subject；只有原话要求另加一组才另列。保留原话所有约束。`});
      raw=trace.contractRaw=await requestDesignReply(c,messages);trace.contractAttempts.push(raw);
    }
  }
  let coverage=null;
  for(let attempt=0;attempt<3;attempt++){
    try{
      coverage=parseCoverageReview(trace.coverageRaw=await requestDesignReply(c,[{role:'system',content:BACKGROUND_COVERAGE_PROMPT},{role:'user',content:JSON.stringify({request:text,prior:context.prior,requirements:doc.requirements})}],'design-contract-review'),text,doc);(trace.coverageAttempts??=[]).push(trace.coverageRaw);
    }catch(error){return {doc,coverage:{ok:false,unverified:true,missing:[],conflicts:[],reason:'原话覆盖审查未完成：'+String(error.message||error)}};}
    if(coverage.ok)return {doc,coverage};if(attempt===2)break;
    const issues=[...coverage.missing,...coverage.conflicts,...coverage.extras];
    messages.push({role:'assistant',content:JSON.stringify(doc)},{role:'user',content:`独立审查发现遗漏或矛盾，请重建完整需求契约，保留其他正确条目，并修复：${JSON.stringify(issues)}`});
    try{trace.contractRaw=await requestDesignReply(c,messages);trace.contractAttempts.push(trace.contractRaw);doc=parseBackgroundContract(trace.contractRaw,text,prior);}catch(error){
      return {doc,coverage:{...coverage,reason:'契约修复失败：'+String(error.message||error)}};
    }
  }
  return {doc,coverage};
}
async function designImageThumbnail(blob){
  const image=new Image(),url=URL.createObjectURL(blob);try{image.src=url;await image.decode();const scale=Math.min(1,320/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/jpeg',.68);
  }finally{URL.revokeObjectURL(url);}
}
async function separableSubjectBackdrop(blob){
  const url=URL.createObjectURL(blob),image=new Image();try{image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=160;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,160,160);const data=ctx.getImageData(0,0,160,160).data;let light=0,total=0;for(let i=0;i<160;i+=4)for(const [x,y] of [[i,0],[i,159],[0,i],[159,i]]){const k=(y*160+x)*4,r=data[k],g=data[k+1],b=data[k+2];total++;if(data[k+3]<32||Math.min(r,g,b)>225&&Math.max(r,g,b)-Math.min(r,g,b)<35)light++;}return light/total>=.85;}finally{URL.revokeObjectURL(url);}
}
async function acceptSubjectImage(c,blob,op,thumbnail=null){thumbnail??=await designImageThumbnail(blob);
  const complete=op.completeRequired?'原话明确要求完整身体，头像、半身或裁切身体不合格。':'原话未要求全身时，独立可辨的头部或全身素材均可接受。';
  const prompt=`独立审查用于手帐拼贴的单张素材。目标物体：${op.name}；${op.styleRequired?'要求画风：'+(op.style==='pencil_sketch'?'铅笔线稿、以线条为主':'手绘插画')+'；':''}主体颜色：${op.colorName||op.color||'不限'}。${complete}主要物体不可辨、带相框/纸卡/树林花草等完整场景底板${op.styleRequired?'、画风不符':''}${op.color?'、主体颜色明显不符':''}时 ok=false。单色空白底和轻微地面阴影可接受；平台自带“AI生成”小角标不单独构成失败。只返回 JSON {"ok":true|false,"reason":"简短原因"}。`;
  const raw=await requestDesignReply(c,[{role:'user',content:[{type:'text',text:prompt},{type:'image_url',image_url:{url:thumbnail,detail:'low'}}]}],'design-vision');
  const verdict=JSON.parse(String(raw).match(/\{[\s\S]*\}/)?.[0]||'{}');
  return {ok:verdict.ok===true,reason:String(verdict.reason||'视觉检查未通过').slice(0,120),thumbnail};
}
async function captureComposedPage(spec,target,conversation){
  if(typeof html2canvas!=='function')throw Error('整页截图组件未加载');
  const previous=aiPreview,comparing=previewComparing;try{
    aiPreview={pageId:target.id,chatId:conversation.id,spec};previewComparing=false;
    renderPage();const deadline=Date.now()+8000;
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
    const thumbnail=document.createElement('canvas'),ratio=Math.min(1,520/rendered.width);thumbnail.width=Math.max(1,Math.round(rendered.width*ratio));thumbnail.height=Math.max(1,Math.round(rendered.height*ratio));
    thumbnail.getContext('2d').drawImage(rendered,0,0,thumbnail.width,thumbnail.height);
    for(const quality of [.68,.54,.42]){
      const data=thumbnail.toDataURL('image/jpeg',quality);
      if(data.length<300000)return data;
    }
    throw Error('整页截图超过视觉接口大小限制');
  }finally{aiPreview=previous;previewComparing=comparing;renderPage();}
}
async function reviewComposedPage(c,spec,target,conversation,text,trace={}){
  const image=trace.composedImage=await captureComposedPage(spec,target,conversation);
  const requirements=spec.requirementDocument.requirements.filter(r=>r.origin==='explicit').map(r=>({id:r.id,quote:r.quote,kind:r.kind,value:r.value,acceptance:r.kind==='asset'&&r.value.kind==='user_photo'||r.kind==='region'&&r.value.purpose==='photo'?'空白、可贴用户照片的区域；用户未提供照片，不能要求照片内容':undefined}));const prompt=JSON.stringify({request:text,requirements,known_unfulfilled:spec.unfulfilled});
  const raw=trace.visualRaw=await requestDesignReply(c,[{role:'system',content:BACKGROUND_PAGE_REVIEW_PROMPT},{role:'user',content:[{type:'text',text:prompt},{type:'image_url',image_url:{url:image,detail:'low'}}]}],'design-page-vision');
  return normalizePageReview(parsePageReview(raw,spec.requirementDocument),spec.requirementDocument);
}
async function materializeBackground(spec,plan,c,waiting,assets,trace={}){
  const allowed=new Set(assets.map(a=>a.id)),used=new Set();
  trace.materialAttempts=[];
  spec.sourceDecisions=plan.filter(op=>op.type==='KeepSubject').map(op=>({requirementId:op.requirementIds[0],source:'retained-preview',assetId:op.sourceLayer.assetId||null}));
  for(const layer of spec.layers||[])if(layer.type==='image'&&libraryAssets.some(a=>a.id===layer.assetId))allowed.add(layer.assetId);
  for(const op of plan.filter(x=>x.type==='PlaceSubject'&&!x.skipped)){
    const id=op.requirementIds[0];
    try{
      let assetId=op.assetId;
      if(!assetId){
        const native=nativeLineSubject(op);
        if(native&&!op.distinct){spec.layers.push(native);spec.sourceDecisions.push({requirementId:id,source:'editable-vector'});continue;}
      }
      if(!assetId&&op.source!=='generate'){
        for(const candidate of subjectAssetCandidates(op,assets)){
          if(op.distinct&&used.has(candidate.id))continue;
          waiting.textContent=`⏳ 正在核对已有${op.name}素材…`;
          try{
            const blob=await (await fetch(await assetUrl(candidate.id))).blob();
            const review=await acceptSubjectImage(c,blob,op);
            if(review.ok){assetId=candidate.id;spec.sourceDecisions.push({requirementId:id,source:'approved-library',assetId});break;}
          }catch(_error){/* An unusable candidate is not a verified source. */}
        }
      }
      if(!assetId){
        let lastReason='生图未得到合格主体';const maxAttempts=op.distinct?5:2;
        for(let attempt=0;attempt<maxAttempts;attempt++){
          waiting.textContent=`⏳ 正在生成并检查${op.name}（${attempt+1}/${maxAttempts}）…`;
          const angle=['three-quarter view','side view','front three-quarter view'][op.instanceIndex%3];
          const animal=/独角兽|马|鹿|猫|狗|兔|鸟|unicorn|horse|deer|cat|dog|rabbit|bird/i.test(op.name),complete=animal?'full body with head, torso, limbs and tail':'complete object with every edge visible';
          const prompt=attempt===0
            ?`Character concept sheet. ONE complete ${op.name}, ${complete}, ${angle}, entire figure inside image with wide empty margin. White seamless studio background. ${op.style==='pencil_sketch'?'delicate pencil line drawing':'flat storybook illustration with crisp outline'}, subject color ${op.colorName||op.color||'natural'}. This is an isolated scrapbook asset, not a scene.`
            :attempt===1?`Single isolated ${op.name} sticker, ${angle}. Show the ${complete}. Center with large clear margins on pure white. ${op.style==='pencil_sketch'?'Sparse monochrome pencil lines':'Pastel hand-painted illustration'}; color ${op.colorName||op.color||'natural'}. No other visual objects.`
            :`Single isolated full-body ${op.name} figurine sticker, standing in three-quarter view. Show horn, entire torso, four legs, feet and tail; every part inside image. Center with large clear margins on pure white. Delicate pastel hand-painted illustration. No other visual objects.`;
          const negativePrompt='forest, trees, flowers, leaves, grass, field, ground, landscape, sky, clouds, sunset, scenery, frame, border, card, poster, text, close-up, headshot, portrait, cropped body, other animals';
          const record={requirementId:id,instanceIndex:op.instanceIndex,attempt:attempt+1,prompt,reason:'请求未完成'};trace.materialAttempts.push(record);
          try{
            const response=await fetch('/api/kolors',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...aiAccount(),...(REMOTE?{key:c.key}:{}),prompt,negative_prompt:negativePrompt})});
            if(!response.ok)throw Error('生图接口：'+response.status);
            const blob=await response.blob();if(!/^image\/(png|jpeg|webp)$/.test(blob.type)||blob.size>8*1024*1024)throw Error('图片格式无效');record.candidateKey=await saveCandidateImage(blob);
            const thumbnail=record.image=await designImageThumbnail(blob);if(!(await separableSubjectBackdrop(blob)))throw Error('生成图背景不是可分离的浅色单底');const review=await acceptSubjectImage(c,blob,op,thumbnail);
            if(!review.ok)throw Error('视觉验收：'+review.reason);
            const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[blob.type];
            assetId=await remoteAddAsset(new File([blob],`design-${id}.${ext}`,{type:blob.type}),{origin:'ai_generated',approved:false,name:`${op.name} · AI 插画`,tags:[op.name,'AI生成'],description:'本次草稿生成；待人工审核后才可供未来设计复用。'});
            record.reason='已通过单图验收';record.assetId=assetId;await discardCandidateImage(record.candidateKey);delete record.candidateKey;spec.sourceDecisions.push({requirementId:id,source:'kolors-reviewed',assetId,attempt:attempt+1});break;
          }catch(error){lastReason=record.reason=String(error.message||error);}
        }
        if(!assetId)throw Error(`${maxAttempts} 次生成均未得到合格的${op.name}：${lastReason}`);
      }
      allowed.add(assetId);
      if(op.distinct&&used.has(assetId))throw Error('不同素材不能重复使用同一图片');used.add(assetId);
      if(op.assetId)spec.sourceDecisions.push({requirementId:id,source:'explicit-approved-asset',assetId});
      spec.layers.push({type:'image',assetId,groupId:id,requirementIds:[id],turnId:op.turnId,instanceIndex:op.instanceIndex,...op.box,fit:'contain',frame:'none',treatment:op.assetId?'none':'cutout',opacity:op.opacity});
    }catch(error){spec.unfulfilled.push({requirementId:id,reason:String(error.message||error)});}
  }
  return allowed;
}
async function reportBlockedBackground(conversation,waiting,reasons,spec,trace,target){
  const summary='本轮未生成可应用草稿，页面未修改。原因：'+[...new Set(reasons)].join('；')+'。请调整要求或提供合适素材后重试。';trace.failures=[...new Set(reasons)];let previewable=false;
  if(spec&&trace.stage!=='compiled'){spec.reviewBlocked=true;try{if(!(await pageMatchesEditSnapshot(target,spec.sourcePageSnapshot)))throw Error('页面已变化，无法复现该预览');assertComposedSpec(spec,new Set(libraryAssets.map(asset=>asset.id)),pageHeight(target),target.elements||[]);previewable=true;}catch(error){trace.previewError=String(error.message||error);}}
  if(previewable&&aiPreview?.chatId===conversation.id&&aiPreview.reviewFailed&&!spec.layers.some(l=>l.groupId)){previewable=false;trace.previewError='新候选没有可见主体，保留上一版失败草稿供继续修改';}
  if(spec&&!previewable)trace.candidateSpec=spec;if(trace.composedImage)for(const chat of target.aiChats||[])for(const message of chat.messages||[])if(message.reviewTrace?.composedImage)delete message.reviewTrace.composedImage;
  conversation.messages.push({role:'assistant',content:summary+(previewable?'\n```json\n'+JSON.stringify(spec)+'\n```':''),designBlocked:true,reviewTrace:trace});
  persist();waiting.remove();pushMsg('ai',summary,previewable?spec:null,null,true,trace);if(previewable&&spec.sourcePageId===page().id)await beginBgPreview(spec,true);
}
async function send(rawPrompt,fromWiz){
  if(aiPending)return;
  const text=typeof rawPrompt==='string'?rawPrompt.trim():document.getElementById('aiText').value.trim();if(!text)return;
  const c=cfg();if(!SERVER&&!REMOTE&&!c.key){openCfg();toast('先配置 AI Key');return;}
  aiPending=true;document.getElementById('btnSend').disabled=true;
  const conversation=currentChat(),target=page(),messageCount=conversation.messages.length,userBubble=pushMsg('user',text),waiting=pushMsg('ai','⏳ 正在理解设计要求…');
  if(typeof rawPrompt!=='string'){document.getElementById('aiText').value='';resizeAiInput();conversation.draft='';}
  conversation.messages.push({role:'user',content:text});
  const trace={request:text,at:new Date().toISOString(),model:'zai-org/GLM-5.3-Flash',turnId:newId(),pageId:target.id,chatId:conversation.id,stage:'understanding'};let spec=null;
  try{
    const snapshot=await capturePageEditSnapshot(target);
    const activePreview=aiPreview?.pageId===target.id&&aiPreview.chatId===conversation.id?aiPreview.spec:null;
    const selected=selectBackgroundBase(target,activePreview),{prior,visibleApplied,appliedIds}=conversation.designBaseline==='fresh'&&!activePreview?{prior:null,visibleApplied:[],appliedIds:[]}:selected;trace.prior=prior;trace.sourcePageSnapshot=snapshot;
    const assets=approvedLibraryAssets();trace.assetCatalog=assets.map(({id,name,tags,createdAt})=>({id,name,tags,createdAt}));const understanding=await understandBackground(c,text,prior,assets,visibleApplied,trace);
    const doc=resolveBackgroundMode(understanding.doc,text,prior);doc.turnId=trace.turnId;
    waiting.textContent='⏳ 正在编译版式和留白…';
    const manual=(target.elements||[]).filter(layer=>!(target.designLayerIds||[]).includes(layer.id));const compiled=compileBackground(doc,{width:PAGE_W,height:pageHeight(target),prior,manualAssets:assets,occupiedElements:doc.mode==='create'?manual:visibleApplied.concat(manual)});spec=compiled.spec;const {plan}=compiled;Object.assign(trace,{stage:'compiled',requirementDocument:doc,coverageReview:understanding.coverage,executionPlan:plan});
    spec.sourcePageId=target.id;spec.sourcePageSnapshot=snapshot;spec.contractPatch=doc.mode==='patch';spec.preserveElementIds=doc.mode==='patch'&&!doc.requirements.some(r=>r.origin==='explicit'&&r.kind==='negative'&&r.value.target==='decoration')?appliedIds:[];spec.baseAppliedIds=doc.mode==='patch'?appliedIds:[];
    if(doc.mode==='multi'||!plan.length){
      const summary=[...new Set(spec.unfulfilled.map(item=>item.reason))].join('；')||'没有可执行的设计要求';
      await reportBlockedBackground(conversation,waiting,[summary],spec,trace,target);return;
    }
    spec.coverageReview=understanding.coverage;const beforeProduction=blockingDesignIssues(doc,spec,understanding.coverage,null);
    if(beforeProduction.length){await reportBlockedBackground(conversation,waiting,beforeProduction,spec,trace,target);return;}
    trace.stage='materials';const allowed=await materializeBackground(spec,plan,c,waiting,assets,trace);trace.sourceDecisions=spec.sourceDecisions;
    const sourceFailures=blockingDesignIssues(doc,spec,understanding.coverage,null);
    if(sourceFailures.length){await reportBlockedBackground(conversation,waiting,sourceFailures,spec,trace,target);return;}
    for(const layer of target.elements||[])if(spec.preserveElementIds.includes(layer.id)&&layer.assetId)allowed.add(layer.assetId);
    const preserved=verifyPatchPreservation(doc,prior,spec,appliedIds);
    if(!preserved.ok)throw Error('增量设计验收失败：'+preserved.failures.join('；'));
    if(!(await pageMatchesEditSnapshot(page(),snapshot)))throw Error('页面在生成期间发生变化，请重新发送要求');
    assertComposedSpec(spec,allowed,pageHeight(target),target.elements||[]);
    waiting.textContent='⏳ 正在检查整页画面…';
    try{
      trace.stage='visual-review';const visual=await reviewComposedPage(c,spec,target,conversation,text,trace);
      spec.pageVisualReview=visual;trace.pageVisualReview=visual;
      for(const item of visual.findings)spec.unfulfilled.push({requirementId:item.requirement_id,reason:`整页视觉复核（${item.confidence}）：${item.reason}`});
    }catch(error){spec.pageVisualReview={ok:false,unverified:true,reason:String(error.message||error)};trace.pageVisualReview=spec.pageVisualReview;spec.unfulfilled.push({requirementId:'page-visual',reason:'整页视觉复核未完成：'+String(error.message||error)});}
    if(!(await pageMatchesEditSnapshot(page(),snapshot)))throw Error('页面在视觉复核期间发生变化，请重新发送要求');
    const finalFailures=blockingDesignIssues(doc,spec,understanding.coverage,spec.pageVisualReview);
    if(finalFailures.length){await reportBlockedBackground(conversation,waiting,finalFailures,spec,trace,target);return;}
    const issues=spec.unfulfilled.map(item=>item.reason),reviewFailed=issues.length>0;
    const summary=issues.length?`已生成可执行部分；未满足：${[...new Set(issues)].join('；')}。`:'已按需求生成背景，并通过原话覆盖、确定性约束和整页视觉检查。';
    if(!reviewFailed)delete trace.composedImage;conversation.designDraft=structuredClone(spec);
    trace.stage='accepted';conversation.messages.push({role:'assistant',content:summary+'\n```json\n'+JSON.stringify(spec)+'\n```',reviewFailed,reviewTrace:trace,reviewFindings:reviewFailed?{issue:'unfulfilled',comment:summary,unmetRequirements:spec.unfulfilled}:null});
    persist();waiting.remove();pushMsg('ai',summary,spec,null,reviewFailed,trace);if(target.id===page().id)await beginBgPreview(spec,reviewFailed);
  }catch(error){
    const message='请求未完成：'+String(error.message||error);
    trace.failures=[String(error.message||error)];if(spec)trace.candidateSpec=spec;conversation.messages.length=messageCount;conversation.messages.push({role:'user',content:text},{role:'assistant',content:message,reviewTrace:trace});persist();
    waiting.remove();const bubble=pushMsg('ai',message,null,null,false,trace);
    const retry=document.createElement('button');retry.className='chip';retry.textContent='重试这条消息';retry.onclick=()=>{conversation.messages.splice(messageCount,2);persist();userBubble.remove();bubble.remove();send(text);};bubble.appendChild(retry);
  }finally{aiPending=false;document.getElementById('btnSend').disabled=false;}
}
