/** Executed only inside a dedicated JLCEDA editor, never on a pre-existing tab.
 * Return native views and pin coordinates. Markers are temporary editor overlays.
 */
export async function editorViews(sheets,tab,request) {
  const {ref,number,expectedNet}=request;
  const result={};
  async function image(active) {
    // Some headless builds return the preceding frame on the first read.
    await new Promise(done=>setTimeout(done,1150));
    await eda.dmt_EditorControl.getCurrentRenderedAreaImage(active);
    await new Promise(done=>setTimeout(done,900));
    const blob=await eda.dmt_EditorControl.getCurrentRenderedAreaImage(active);
    if(!blob?.size||blob.size>10*1024*1024||!/^image\/(png|jpeg|webp)$/.test(blob.type))throw Error('编辑器未返回有效画布');
    let encoded='';
    const bytes=new Uint8Array(await blob.arrayBuffer());
    for(let i=0;i<bytes.length;i+=8192)encoded+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return 'data:'+blob.type+';base64,'+btoa(encoded);
  }
  async function render(id,point,radius,frame,componentId) {
    const bounds=await eda.dmt_EditorControl.zoomToAllPrimitives(id);
    if(!bounds)throw Error('画布定位失败');
    if(!point){
      if(frame){
        const {x1,x2,y1,y2}=frame;
        if(![x1,x2,y1,y2].every(Number.isFinite)||x1>=x2||y1>=y2)throw Error('指定画布区域无效');
        // On first open the editor can still restore its own fit after reporting
        // document-ready. Wait for a rendered frame before the final region fit.
        await image(id);
        if(!await eda.dmt_EditorControl.zoomToRegion(x1,x2,y2,y1,id))throw Error('指定画布区域定位失败');
        await new Promise(done=>setTimeout(done,550));
        if(!await eda.dmt_EditorControl.zoomToRegion(x1,x2,y2,y1,id))throw Error('画布区域重新定位失败');
      }
      return {image:await image(id)};
    }
    await image(id);
    const {x,y}=point;
    if(![x,y].every(Number.isFinite))throw Error('针脚坐标缺失');
    const half=radius<20?250:560;
    let focus;
    if(componentId){
      // In 4.1.128 headless PCB mode zoomToRegion can return true while
      // leaving the original board frame unchanged. Fit the real component
      // and require the API's returned viewport to contain the requested pad.
      if(!await eda.pcb_SelectControl.doSelectPrimitives([componentId]))throw Error('无法选中 PCB 器件');
      try{
        const box=await eda.dmt_EditorControl.zoomToSelectedPrimitives(id);
        if(!box||![box.left,box.right,box.top,box.bottom].every(Number.isFinite)||
           x<Math.min(box.left,box.right)||x>Math.max(box.left,box.right)||
           y<Math.min(box.top,box.bottom)||y>Math.max(box.top,box.bottom))throw Error('焊盘不在所选器件视口内');
        focus={method:'component',bounds:{left:box.left,right:box.right,top:box.top,bottom:box.bottom}};
        await image(id);
      }finally{await eda.pcb_SelectControl.clearSelected();}
    }else if(!await eda.dmt_EditorControl.zoomToRegion(x-half,x+half,y+half*0.6,y-half*0.6,id))
      throw Error('无法缩放到所选图元');
    const generated=await eda.dmt_EditorControl.generateIndicatorMarkers(
      [{type:'circle',x,y,r:radius*1.18}],
      {r:255,g:75,b:25,alpha:1},3,false,id);
    if(!generated)throw Error('客户端未能标记针脚');
    try {return {point,image:await image(id),...(focus?{focus}:{})};}
    finally {if(!await eda.dmt_EditorControl.removeIndicatorMarkers(id))throw Error('标记未能清理');}
  }
  let point=null;
  if(ref){
    let found=false;
    for(const page of sheets.page){
      const t=await eda.dmt_EditorControl.openDocument(page.uuid);
      if(!t||!await eda.dmt_EditorControl.waitForDocumentReady(t,45000))throw Error('原理图页没有就绪');
      if(!await eda.dmt_EditorControl.activateDocument(t))throw Error('无法切换到原理图页');
      const parts=await eda.sch_PrimitiveComponent.getAll('part',false);
      for(const part of parts.filter(p=>p.getState_Designator()===ref)){
        const pins=await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(part.getState_PrimitiveId());
        const pin=pins?.find(p=>String(p.getState_PinNumber?.()??p.pinNumber)===String(number));
        if(!pin)continue;
        const x=pin.getState_X?.()??pin.x,y=pin.getState_Y?.()??pin.y;
        point={x,y,ref,number,net:expectedNet,page:page.name};tab=t;found=true;break;
      }
      if(found)break;
    }
    if(!found)throw Error('在原理图画布找不到 '+ref+'.'+number);
  }
  result.schematic=await render(tab,point,10,request.schematicFrame);
  if(request.drc){
    const violations=await eda.sch_Drc.check(true,false,true);
    if(!Array.isArray(violations))throw Error('原理图详细检查未返回列表');
    result.schematic.check={count:violations.length,passed:violations.length===0};
  }
  if(request.pcb===false)return result;
  const list=await eda.dmt_Pcb.getAllPcbsInfo();
  const choices=request.pcbName?list.filter(p=>p.name===request.pcbName):list;
  if(choices.length!==1){
    result.pcbNote=choices.length?'有多个 PCB，请指定要查看的 PCB 名称':'没有对应的 PCB 文档';
    return result;
  }
  const pcbTab=await eda.dmt_EditorControl.openDocument(choices[0].uuid);
  if(!pcbTab||!await eda.dmt_EditorControl.waitForDocumentReady(pcbTab,60000))throw Error('PCB 未就绪');
  if(!await eda.dmt_EditorControl.activateDocument(pcbTab))throw Error('无法切换到 PCB');
  let pad=null,componentId;
  if(ref){
    const comps=await eda.pcb_PrimitiveComponent.getAll();
    const parts=comps.filter(c=>c.getState_Designator()===ref);
    if(parts.length!==1){result.pcbNote='PCB 上无法唯一定位 '+ref;return result;}
    componentId=parts[0].getState_PrimitiveId();
    const pads=await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(componentId);
    const matches=pads.filter(p=>String(p.getState_PadNumber())===String(number));
    if(matches.length!==1){result.pcbNote='焊盘号不存在或不唯一';return result;}
    const p=matches[0],net=p.getState_Net()??'';
    pad={x:p.getState_X(),y:p.getState_Y(),ref,number,net,netMatches:net===expectedNet};
  }
  result.pcb=await render(pcbTab,pad,42,request.pcbFrame,componentId);
  if(request.connectorPads){
    const parts=await eda.pcb_PrimitiveComponent.getAll();
    const pads=[];
    for(const part of parts){
      const ref=part.getState_Designator();
      const pins=await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(part.getState_PrimitiveId());
      for(const p of pins)pads.push({ref,number:String(p.getState_PadNumber()),net:p.getState_Net(),
        x:p.getState_X(),y:p.getState_Y(),shape:p.getState_Pad(),hole:p.getState_Hole(),
        plated:p.getState_Metallization(),layer:p.getState_Layer()});
    }
    result.pcb.pads=pads;
    if(request.boardPads){
      const all=await eda.pcb_PrimitivePad.getAll();
      result.pcb.boardPads=all.map(p=>({number:String(p.getState_PadNumber()),net:p.getState_Net(),x:p.getState_X(),y:p.getState_Y(),
        shape:p.getState_Pad(),hole:p.getState_Hole(),plated:p.getState_Metallization(),layer:p.getState_Layer()}));
    }
  }
  if(request.pcbNetlist){
    const raw=await eda.pcb_Net.getNetlist('JLCEDA');
    if(!raw||!JSON.parse(raw)?.components)throw Error('PCB 未返回有效的 JLCEDA 网表');
    result.pcb.netlist=raw;
  }
  if(request.drc){
    const check=await eda.pcb_Drc.checkDetailed({includeGroups:true});
    if (!check || !Number.isInteger(check.totalCount) || check.failedItems!==0)throw Error('PCB 检查结果不完整');
    result.pcb.check={count:check.totalCount,passed:check.state==='passed'&&check.totalCount===0};
  }
  return result;
}
