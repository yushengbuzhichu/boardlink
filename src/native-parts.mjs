import {uid} from './native-records.mjs';

const emptyNet={netType:null,specialColor:null,retLine:true,differentialName:null,isPositiveNet:false,equalLengthGroupName:null};
const nameRef=(name,uuid)=>JSON.stringify({name,uuid,source:''});
const base={locked:false,yAxisDirection:'up'};
const pcbBase={partitionId:'',groupId:0,locked:false,zIndex:-1};
const font={fontFamily:'default',fontSize:40,strokeWidth:6,bold:false,italic:false,origin:'CENTER_MIDDLE',
  angle:0,reverse:false,expansion:0,mirror:false};
const schFont={rotation:0,color:null,fillColor:null,fontFamily:null,fontSize:10,strikeout:false,
  underline:false,italic:false,fontWeight:false,align:'LEFT_BOTTOM'};
const stroke={strokeColor:null,strokeStyle:null,fillColor:null,strokeWidth:null,fillStyle:null};
const attr={x:null,y:null,rotation:null,color:null,fontFamily:null,fontSize:null,fontWeight:null,italic:null,underline:null,
  align:null,value:null,keyVisible:null,valueVisible:null,fillColor:null,yAxisDirection:'up'};

export function makeFootprint(project,name,pads,outline,prefix='J',mechanical=[]){
  const doc=project.document('FOOTPRINT',uid(),{title:name,description:'',tags:[],source:project.source()});
  const {add}=doc,[x0,y0,x1,y1]=outline;
  add('POLY',{groupId:0,netName:'',layerId:48,width:2,path:[x0,y0,'L',x1,y0,x1,y1,x0,y1,x0,y0],
    locked:false,zIndex:1,polyType:'NORMAL'},'e0');
  // In Pro 4.1 a round NPTH inside a footprint is an unnumbered, unplated
  // PAD with its outer diameter equal to its bore. It has no PAD_NET record.
  const all=[...pads,...mechanical.map(h=>({...h,diameter:h.drill,number:''}))];
  const contacts=all.map(({number,x,y,diameter,drill},i)=>{
    const id='e'+(i+1);
    add('PAD',{groupId:0,netName:'',layerId:12,num:String(number),centerX:x,centerY:y,padAngle:0,
      hole:{holeType:'ROUND',width:drill,height:drill},defaultPad:{padType:'ELLIPSE',width:diameter,height:diameter},
      specialPad:[],padOffsetX:0,padOffsetY:0,relativeAngle:90,plated:i<pads.length,padType:'NORMAL',
      topSolderExpansion:null,bottomSolderExpansion:null,topPasteExpansion:null,bottomPasteExpansion:null,
      locked:false,zIndex:i+2,connectMode:null,spokeSpace:null,spokeWidth:null,spokeAngle:null,padLen:0},id);
    return {id,number:String(number)};
  });
  const attrs={};
  for(const [key,value] of [['Footprint',name],['Designator',prefix]]){
    attrs[key]=add('ATTR',{groupId:0,parentId:'',layerId:3,x:null,y:null,key,value,keyVisible:false,valueVisible:false,
      ...font,fontSize:67.5,origin:'LEFT_BOTTOM',locked:false,zIndex:all.length+2+Object.keys(attrs).length});
  }
  add('NET',emptyNet,JSON.stringify(['NET','']));
  return {name,doc,attrs,contacts:contacts.slice(0,pads.length)};
}

export function makeDevice(project,footprint,name,pins,box,prefix='J'){
  const symbol=project.document('SYMBOL',uid(),{title:name,description:'',tags:[],docType:2,source:project.source()});
  const {add}=symbol,[x1,y1,x2,y2]=box;
  const partId=add('PART',{BBOX:box,title:''},'pid'+uid().slice(3));
  const common={partId,groupId:'',...base};
  let z=1;
  add('RECT',{...common,zIndex:z++,dotX1:x1,dotY1:y1,dotX2:x2,dotY2:y2,radiusX:0,radiusY:0,rotation:0,...stroke},'e0');
  const property=(parentId,key,value,extra={})=>add('ATTR',{...common,zIndex:z++,parentId,key,value,
    keyVisible:false,valueVisible:false,x:null,y:null,...schFont,fontSize:6.75,version:'2.0',...extra});
  for(const [i,p] of pins.entries()){
    const right=p.side==='right',x=right?x2+10:x1-10;
    const key=add('PIN',{...common,zIndex:z++,display:true,x,y:p.y,length:10,rotation:right?180:0,color:null,pinShape:'NONE'},'e'+(i+1));
    property(key,'Pin Name',p.name,{valueVisible:true,x:right?x2-3:x1+3,y:p.y-4.9,fontSize:9.72222,align:right?'RIGHT_BOTTOM':'LEFT_BOTTOM'});
    property(key,'Pin Number',String(p.number),{valueVisible:true,x:right?x-5:x+5,y:p.y-.9,fontSize:9.72222,align:right?'LEFT_BOTTOM':'RIGHT_BOTTOM'});
    property(key,'Pin Type',p.type??'Undefined');
    if(p.noConnect)property(key,'NO_CONNECT','yes');
  }
  property('','Name',name);property('','Designator',prefix);
  const device=project.document('DEVICE',uid(),{title:name,tags:[],source:project.source(),images:[],attributes:{
    Symbol:symbol.uuid,Designator:prefix,Name:name,Description:'',Footprint:footprint.doc.uuid,
    FootprintName:nameRef(footprint.name,footprint.doc.uuid),SymbolName:nameRef(name,symbol.uuid)}});
  return {name,symbol,partId,device,footprint,box};
}

export function schematicPart(sheet,d,ref,index,x,y){
  const {add}=sheet,[x1,y1,,y2]=d.box;
  const id=add('COMPONENT',{partId:d.partId,x,y,rotation:0,isMirror:false,attrs:{Footprints:'[]',Devices:'[]',
    DeviceName:nameRef(d.name,d.device.uuid),FootprintName:null,pinClass:{},differentialPairClass:{},Symbols:'[]'},
    zIndex:sheet.rows.length,yAxisDirection:'up'});
  for(const [key,value,zIndex] of [['Symbol',d.symbol.uuid,12],['Device',d.device.uuid,-2],['Unique ID','gge'+index,-5],
    ['Footprint',d.footprint.doc.uuid,-1],['Relevance','[]',2],['Name',null,10],['Designator',ref,11],
    ['Reuse Block',null,32],['Group ID',null,33],['Channel ID',null,34]]){
    const visible=key==='Name'||key==='Designator';
    add('ATTR',{...attr,key,value,parentId:id,zIndex,...(visible?{x:x+x1,y:y+(key==='Name'?y1-20:y2+12),
      rotation:0,fontSize:11,fontWeight:false,italic:false,underline:false,align:'LEFT_BOTTOM',valueVisible:true,locked:false}:{})});
  }
}

export function wire(sheet,net,points,x,y){
  const {add}=sheet;
  const id=add('WIRE',{zIndex:sheet.rows.length,yAxisDirection:'up'});
  for(let i=1;i<points.length;i++){
    const [startX,startY]=points[i-1],[endX,endY]=points[i];
    if(startX!==endX||startY!==endY)add('LINE',{...stroke,startX,startY,endX,endY,lineGroup:id,yAxisDirection:'up'});
  }
  add('ATTR',{...attr,value:'[]',key:'Relevance',parentId:id,zIndex:6});
  add('ATTR',{...attr,x,y,rotation:0,color:'#14698D',fontSize:11,align:'CENTER_BOTTOM',value:net,
    keyVisible:false,valueVisible:true,key:'NET',parentId:id,zIndex:7});
}

export function sheetText(sheet,value,x,y,fontSize=11,color='#47647A'){
  sheet.add('TEXT',{...base,...schFont,x,y,value,fontSize,color,align:'LEFT_MIDDLE',zIndex:sheet.rows.length});
}
export function sheetBox(sheet,x1,y1,x2,y2,color='#66889A'){
  sheet.add('RECT',{...base,...stroke,zIndex:sheet.rows.length,dotX1:x1,dotY1:y1,dotX2:x2,dotY2:y2,
    radiusX:0,radiusY:0,rotation:0,strokeColor:color,strokeWidth:1});
}

export function pcbFrame(pcb,width,height,nets){
  for(const net of new Set(nets))pcb.add('NET',emptyNet,JSON.stringify(['NET',net]));
  pcb.add('POLY',{...pcbBase,netName:'',layerId:11,width:10,path:['R',0,height,width,height,0,0],polyType:'BOARD_OUTLINE'});
}
export function pcbPart(pcb,d,part,index,label){
  const {add}=pcb,id=uid(),pinSwapInfo={};
  for(const {id:pad,number} of d.footprint.contacts){
    const land=part.pads.find(p=>String(p.number)===number);
    if(!land)throw Error(part.ref+' 缺少焊盘 '+number);
    add('PAD_NET',{partitionId:'',padNet:land.net,padLen:null,propagationDelay:null,attrsMap:{}},
      JSON.stringify(['PAD_NET',id,number,pad]));
    pinSwapInfo[id+pad]={pinClass:'',differentialPairClass:''};
  }
  add('COMPONENT',{...pcbBase,layerId:1,x:part.x,y:part.y,angle:part.angle,attrs:{'Reuse Block':'','Group ID':'',
    'Channel ID':'$1I'+index,'Unique ID':'gge'+index,DeviceName:nameRef(d.name,d.device.uuid)},pinSwap:false,pinSwapInfo,footprintPrimitives:true},id);
  for(const [key,value] of [['Footprint',d.footprint.doc.uuid],['Designator',part.ref],['Device',d.device.uuid]]){
    const visible=key==='Designator';
    add('ATTR',{...pcbBase,parentId:id,layerId:3,x:null,y:null,key,value,keyVisible:false,valueVisible:visible,
      ...font,...(visible?label:{}),specialColor:null},id+(d.footprint.attrs[key]??'e0'));
  }
}
export function pcbCopper(pcb,tracks,vias){
  for(const t of tracks)pcb.add('LINE',{...pcbBase,netName:t.net,layerId:t.layer,
    startX:t.x1,startY:t.y1,endX:t.x2,endY:t.y2,width:t.width});
  for(const v of vias)pcb.add('VIA',{groupId:0,partitionId:'',locked:false,netName:v.net,ruleName:'',
    centerX:v.x,centerY:v.y,holeDiameter:v.drill,viaDiameter:v.diameter,viaType:'NORMAL',
    topSolderExpansion:null,bottomSolderExpansion:null,unusedInnerLayers:[],propagationDelay:0});
}
export function silk(pcb,text,x,y,fontSize=36){
  pcb.add('STRING',{...pcbBase,layerId:3,x,y,text,...font,fontSize});
}
