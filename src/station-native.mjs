import {auditStation} from './station-audit.mjs';
import {assemblyInk,addMountingHoles,stationLegend} from './station-legend.mjs';
import {layoutStation} from './station-board.mjs';
import {projectRecords} from './native-records.mjs';
import {makeDevice,makeFootprint,schematicPart,wire,sheetText,sheetBox,pcbPart,pcbFrame,pcbCopper,silk} from './native-parts.mjs';

const labels={master:'01    /    CONTROLLER',relay:'02    /    IN-LINE SENSOR',end:'03    /    END SENSOR'};
function arrange(part){
  const {ref,pads}=part,n=pads.length;
  const passive=/^(R|D|C|F|Y)/.test(ref);
  const both=['U1','U2','U3','U4'].includes(ref)||passive;
  const split=both?Math.ceil(n/2):n;
  const half=passive?20:ref==='U1'?100:ref==='U2'?65:ref.startsWith('U')?60:35;
  const delta=ref==='U1'?30:ref==='U2'||ref==='U3'||ref==='U4'?30:20;
  const height=passive?6:Math.ceil(split*delta/2)+4;
  const pins=pads.map(({name,number},i)=>{
    const k=ref==='D1'?1-i:i;
    const left=k<split;
    const j=left?k:n-1-k;
    const count=left?split:n-split;
    return {number,name,side:left?'left':'right',y:Math.round(((count-1)/2-j)*delta)};
  });
  return {passive,pins,box:[-half,-height,half,height]};
}
function drawPassive(device,ref){
  const symbol=device.symbol;
  for(const r of symbol.rows)if(r.type==='ATTR'&&r.data.key.startsWith('Pin '))r.data.valueVisible=false;
  const box=symbol.rows.find(r=>r.type==='RECT'),base={partId:device.partId,groupId:'',locked:false,yAxisDirection:'up',
    strokeColor:null,strokeStyle:null,fillColor:null,strokeWidth:1.5,fillStyle:null,closed:false};
  let lines;
  if(ref.startsWith('C'))lines=[[[-20,0],[-4,0]],[[-4,-10],[-4,10]],[[4,-10],[4,10]],[[4,0],[20,0]]];
  else if(ref.startsWith('D')){
    lines=[[[-20,0],[-8,0]],[[-8,10],[8,0],[-8,-10],[-8,10]],[[8,-10],[8,10]],[[8,0],[20,0]]];
    if(ref==='D1')lines.push([[5,-10],[8,-10]],[[8,10],[11,10]]);
    else lines.push([[-2,10],[4,16],[1,16]],[[6,10],[12,16],[9,16]]);
  }else if(ref==='Y1')lines=[[[-20,0],[-10,0]],[[-10,-8],[-10,8]],[[-5,-10],[5,-10],[5,10],[-5,10],[-5,-10]],[[10,8],[10,-8]],[[10,0],[20,0]]];
  else if(ref==='F1'||ref==='FB1')lines=[[[-20,-6],[20,-6],[20,6],[-20,6],[-20,-6]],[[-20,0],[20,0]]];
  else return;
  for(const [i,d] of lines.entries()){
    const data={...base,zIndex:100+i,points:d.map(([x,y])=>({x,y}))};
    if(!i)Object.assign(box,{type:'POLY',data});
    else symbol.add('POLY',data);
  }
}
const coords={
  F1:[205,947],D1:[453,947],U3:[335,795],C1:[147,721],C2:[500,721],
  J1:[220,460],J2:[505,460],J0:[215,465],U2:[238,218],R2:[498,276],C3:[498,168],
  U1:[945,810],R1:[818,545],C4:[1085,545],R4:[818,449],D2:[1085,449],
  Y1:[818,347],FB1:[1085,347],C6:[818,245],C7:[818,149],C5:[1085,245],C9:[1085,149],
  U4:[1450,943],C8:[1710,943],J4:[1480,731],J5:[1755,731],R5:[1428,553],R6:[1703,553],
  J6:[1473,297],J3:[1752,297]
};
function drawSheet(sheet,layout,devices){
  const {kind,parts}=layout,teal='#087368',ink='#163953',grey='#668291';
  const text=(v,x,y,size=12,color=grey)=>sheetText(sheet,v,x,y,size,color);
  function panel(x1,y1,x2,y2,heading){
    sheetBox(sheet,x1,y1,x2,y2,'#7C9CA6');text(heading,x1+21,y2-27,17,teal);
  }
  sheetBox(sheet,10,10,1890,1230,ink);
  text('BOARDLINK     /     FIELD 485',45,1180,27,teal);
  text('THREE-STATION TEMPERATURE ACQUISITION      •      12 V TRUNK     /     5 V LOGIC',45,1136,14,ink);
  text(labels[kind],1420,1178,22,ink);
  const keyTag=parts.filter(p=>['J1','J2'].includes(p.ref)).map(p=>p.ref+'  KEY  '+p.family.at(-1).toUpperCase()).join('    /    ');
  text(layout.keyCode?'KEY CHANGE    /    '+keyTag:'REV  A      /      01 OF 01      /      DESIGN STUDY',1420,1136,13);
  panel(40,660,620,1100,'01    LOCAL POWER     /     REVERSE BLOCKING');
  panel(40,75,620,640,'02    TWO-WIRE RS-485     /     HALF DUPLEX');
  panel(645,75,1245,1100,'03    MCU     /     CLOCK, RESET & REFERENCE');
  panel(1270,75,1860,1100,'04    SENSING     /     EXPANSION & ISP');
  text('12 V     >     LOCAL PTC     >     SCHOTTKY     >     5 V',70,1023);
  text(kind==='relay'?'PASS-THROUGH     /     NO TERMINATOR':'END OF TRUNK     /     FIT R3 ONLY AT THE END',70,571);
  text('DIR = 0     /     RECEIVE',70,108);
  text('DIR = 1     /     TRANSMIT',329,108);
  text('A = D1 (+)     /     B = D0 (-)     /     LABELS FOLLOW U2 FUNCTION TABLE',45,42,12,ink);
  text('CONNECTIONS VERIFIED BY NET NAME     /     REVIEW REAL PARTS AND LIMITS BEFORE BUILD',1090,42,11,ink);
  text('ANALOG INPUTS',1303,848);text('TWO-WIRE IO',1570,848);
  text('DIGITAL BREAKOUT',1303,462);text('PROGRAMMING',1570,462);
  const positions={...coords,R3:[kind==='master'?165:475,390]};
  for(const [i,part] of parts.entries()){
    const {ref,pads}=part,[x,y]=positions[ref].map(u=>Math.round(u/5)*5),{device,pins,box,passive}=devices[i];
    const count=sheet.rows.length;
    schematicPart(sheet,device,ref,i+1,x,y);
    if(passive)for(const r of sheet.rows.slice(count))if(r.type==='ATTR'&&r.data.valueVisible){
      Object.assign(r.data,{x,y:y+(r.data.key==='Name'?-29:19),align:'CENTER_BOTTOM',fontSize:12});
    }
    for(const [j,p] of pins.entries()){
      const right=p.side==='right',dir=right?1:-1,px=x+(right?box[2]:box[0])+10*dir,py=y+p.y;
      const net=pads[j].net;
      if(net==='FUSED'&&ref==='D1'||net==='LED'&&ref==='D2')continue;
      let to=px+dir*(passive?65:ref==='U1'?100:75);
      if(net==='FUSED')to=Math.round(positions.D1[0]/5)*5-30;
      if(net==='LED')to=Math.round(positions.D2[0]/5)*5-30;
      wire(sheet,net,[[px,py],[to,py]],Math.round((px+to)/2)+dir*(passive?0:4),py+2);
    }
  }
}
function drawPcb(pcb,b,devices){
  const {width,height,parts,tracks,vias}=b;
  pcbFrame(pcb,width,height,parts.flatMap(p=>p.pads.map(a=>a.net)));
  addMountingHoles(pcb,b);
  const legend=stationLegend(b);
  for(const [i,p] of parts.entries()){
    const d=devices[i].device;
    pcbPart(pcb,d,p,i+1,legend.placement[p.ref]);
  }
  pcbCopper(pcb,tracks,vias);
  for(const p of legend.marks)silk(pcb,p.text,p.x,p.y,p.size);
}
export function generateStation(kind,keys){
  const layout=layoutStation(kind,keys);
  const project=projectRecords('BL-field-'+kind+(layout.keyCode?'-keys-'+layout.keyCode:'')),libs=[],devices=[],feet=new Map();
  for(const p of layout.parts){
    const prefix=p.ref.replace(/\d+/g,'');
    const pads=p.pads.map(a=>({...a,x:a.x-p.x,y:a.y-p.y}));
    const holes=p.mechanical.map(a=>({...a,x:a.x-p.x,y:a.y-p.y}));
    const key=[p.foot,prefix].join('/');
    if(!feet.has(key)){
      const fp=makeFootprint(project,p.foot,pads,p.box,prefix,holes);
      assemblyInk(fp,p);libs.push(fp.doc);feet.set(key,fp);
    }
    const def=arrange(p);
    const device=makeDevice(project,feet.get(key),p.name,def.pins,def.box,prefix);
    if(def.passive)drawPassive(device,p.ref);
    libs.push(device.symbol,device.device);devices.push({...def,device});
  }
  drawSheet(project.sheets[0],layout,devices);
  drawPcb(project.circuit,layout,devices);
  const bundle=project.finish(libs);
  return {...bundle,layout,written:auditStation(bundle,layout)};
}
