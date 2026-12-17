// Keep a placement outline in the footprint and add a visible assembly
// outline on top. Pin 1 / cathode marks are part of the footprint.
export function assemblyInk(fp,part){
  const [x0,y0,x1,y1]=part.box;
  let z=200;
  function draw(path){
    fp.doc.add('POLY',{groupId:0,netName:'',layerId:3,width:5,path,locked:false,zIndex:z++,polyType:'NORMAL'});
  }
  const p=part.pads[0],x=p.x-part.x,y=p.y-part.y;
  const pin1=part.ref.startsWith('J')||part.ref.startsWith('U')||part.ref.startsWith('D');
  const dx=x<=0?1:-1,dy=y<=0?1:-1;
  const start=x<=0?x0:x1,bottom=y<=0?y0:y1;
  const farX=x<=0?x1:x0,farY=y<=0?y1:y0;
  const chamfer=pin1?22:0;
  const path=[start+dx*chamfer,bottom,'L',farX,bottom,farX,farY,start,farY];
  if(chamfer)path.push(start,bottom+dy*chamfer);
  path.push(start+dx*chamfer,bottom);
  draw(path);
  if(part.ref==='D1')draw([x1-115,y0,'L',x1-115,y1]);
  if(part.ref==='D2')draw([0,y0,'L',0,y1]);
  if(part.ref==='U1')draw([-50,y1,'L',-50,y1-24,50,y1-24,50,y1]);
  if(part.ref==='U2')draw([x0,-42,'L',x0+26,-42,x0+26,42,x0,42]);
}
export function addMountingHoles(pcb,board){
  for(const {x,y,drill} of board.mounting){
    pcb.add('PAD',{partitionId:'',groupId:0,netName:'',layerId:12,num:'',centerX:x,centerY:y,padAngle:0,
      hole:{holeType:'ROUND',width:drill,height:drill},defaultPad:{padType:'ELLIPSE',width:drill,height:drill},
      specialPad:[],padOffsetX:0,padOffsetY:0,relativeAngle:90,plated:false,padType:'NORMAL',
      topSolderExpansion:null,bottomSolderExpansion:null,topPasteExpansion:null,bottomPasteExpansion:null,
      locked:false,zIndex:-1,connectMode:null,spokeSpace:null,spokeWidth:null,spokeAngle:null,padLen:0});
  }
}
function distance(a,b){
  return Math.max(a[0]-b[2],b[0]-a[2],a[1]-b[3],b[1]-a[3]);
}
export function stationLegend(b){
  const boxes=b.parts.map(({x,y,box:[a,c,d,e]})=>[x+a,y+c,x+d,y+e]);
  const avoid=[...b.parts.flatMap(p=>[...p.pads,...p.mechanical]),...b.mounting,...b.vias].map(h=>{
    const r=h.keepout??(h.diameter??h.drill)/2;
    return [h.x-r,h.y-r,h.x+r,h.y+r];
  });
  const marks=[],blocked=[];
  const bounds=(text,x,y,size)=>[x-(text.length*.4+.14)*size,y-.64*size,x+(text.length*.4+.14)*size,y+.64*size];
  function stamp(text,x,y,size=40,tag=null){
    const a=bounds(text,x,y,size);
    if(Math.min(a[0],b.width-a[2],a[1],b.height-a[3])<25)return false;
    if(avoid.some(r=>distance(r,a)<9)||blocked.some(r=>distance(r,a)<9))return false;
    if(boxes.some(r=>distance(r,a)<10))return false;
    blocked.push(a);marks.push({text,x,y,size,tag});return true;
  }
  const title=b.kind==='master'?'01  MASTER':b.kind==='relay'?'02  IN LINE':'03  END NODE';
  for(const [text,x,y,size] of [['BOARDLINK  /  FIELD 485',1390,2970,61],[title,2980,2970,51],[b.keyCode?'KEY '+b.keyCode:'REV A',3550,160,40]]){
    if(!stamp(text,x,y,size))throw Error('没有为板名预留足够的安全丝印空间 '+text);
  }
  if(b.kind==='master'){
    if(!stamp('12V',690,1450,43)||!stamp('0V',690,1650,43))throw Error('主电源极性丝印缺少空间');
  }
  for(const p of b.parts.filter(p=>['J1','J2'].includes(p.ref))){
    const dir=p.ref==='J1'?-1:1;
    if(b.keyCode&&!stamp('KEY '+p.family.at(-1).toUpperCase(),p.x-dir*65,2820,42))
      throw Error('键位丝印与器件重叠 '+p.ref);
    for(const [i,code] of ['12','12','+','-','0V','0V'].entries()){
      if(!stamp(code,p.x+dir*267,p.pads[i].y,40))throw Error('总线座标注与器件重叠 '+p.ref+' '+code);
    }
  }
  // Keep labels in the immediate vicinity of their component. Never move one so
  // far that it can be mistaken for another component.
  const placement={};
  for(const [i,p] of b.parts.entries()){
    const [x0,y0,x1,y1]=boxes[i];
    const h=40,w=(p.ref.length*.4+.14)*h;
    const candidates=[[p.x,y1+44],[p.x,y0-44],[x1+w+18,p.y],[x0-w-18,p.y]];
    for(const ds of [35,-35,70,-70,105,-105])candidates.push([p.x+ds,y1+44],[p.x+ds,y0-44],[x1+w+18,p.y+ds],[x0-w-18,p.y+ds]);
    if(!candidates.some(([x,y])=>stamp(p.ref,x,y,h,p.ref)))throw Error('无法安放位号 '+p.ref);
    const {x,y}=marks.at(-1);
    placement[p.ref]={x,y,fontSize:h,strokeWidth:5};
  }
  return {placement,marks:marks.filter(p=>p.tag===null)};
}
