import {terminal,padOffset,locatingHoles,outlineOf} from './connectors.mjs';
import {routeThroughBoard} from './through-route.mjs';

const G='GND',V='V5',B='BUS12',P='D1_POS',N='D0_NEG';
const taps=[B,B,P,N,G,G];
const row=(n,pitch=100)=>Array.from({length:n},(_,i)=>[(i-(n-1)/2)*pitch,0]);
function dip(n,horizontal=false){
  return Array.from({length:n},(_,i)=>{
    const x=i<n/2?-150:150,y=((n/2-1)/2-(i<n/2?i:n-1-i))*100;
    return horizontal?[-y,x]:[x,y];
  });
}
function body(coords,extra=55){
  const x=coords.map(p=>p[0]),y=coords.map(p=>p[1]);
  return [Math.min(...x)-extra,Math.min(...y)-extra,Math.max(...x)+extra,Math.max(...y)+extra];
}
export const stationKinds=['master','relay','end'];
export function stationBoard(kind,keys={}){
  if(!stationKinds.includes(kind))throw Error('请选择主站、中间采集站或末端采集站');
  const master=kind==='master',mid=kind==='relay',end=kind==='end';
  const refs=[...(!master?['J1']:[]),...(!end?['J2']:[])];
  if(!keys||typeof keys!=='object'||Array.isArray(keys)||Object.keys(keys).some(k=>!refs.includes(k)||!['bni-a','bni-b','bni-c'].includes(keys[k])))
    throw Error('采集站换键仅允许已有六针干线座及 BNI A、B、C 同系列型号');
  const parts=[];
  function part(ref,name,foot,at,nets,pinNames,pattern,box,drill=32,diameter=56,hole=[]){
    const [x,y]=at;
    if(nets.length!==pinNames.length||nets.length!==pattern.length)throw Error('封装、针脚及网络数不符 '+ref);
    const pads=pattern.map(([dx,dy],i)=>({x:x+dx,y:y+dy,number:i+1,net:nets[i],name:pinNames[i],drill,diameter}));
    const mechanical=hole.map(h=>({...h,x:x+h.x,y:y+h.y}));
    const result={ref,name,foot,x,y,box:box??body(pattern),pads,mechanical,angle:0};
    parts.push(result);
    return result;
  }
  function conn(ref,family,x,y,nets,names){
    const spec=terminal('J51',nets.length,family);
    const pattern=nets.map((_,i)=>[0,padOffset(spec,i+1)]);
    const p=part(ref,spec.model,spec.footprint,[x,y],nets,names,pattern,outlineOf(spec),spec.drill,spec.diameter,locatingHoles(spec,0,0,0));
    p.family=family;p.mate=spec.mate;
    return p;
  }
  function axial(ref,name,x,y,n1,n2,span=300,vertical=false,labels=['1','2']){
    const pattern=vertical?[[0,-span/2],[0,span/2]]:row(2,span);
    return part(ref,name,'AX-'+span+(vertical?'V':'H'),[x,y],[n1,n2],labels,pattern,body(pattern,50));
  }
  function cap(ref,value,x,y,net,vertical=false){
    const pattern=vertical?[[0,50],[0,-50]]:row(2);
    return part(ref,value,'C-P100-'+(vertical?'V':'H'),[x,y],[net,G],['1','2'],pattern,body(pattern,48));
  }
  const named=['12V','12V','D1(+)','D0(-)','COM','COM'];
  if(master)conn('J0','mkds',350,1550,[B,G],['12V','0V']);
  if(!master)conn('J1',keys.J1??'bni-a',400,2250,taps,named);
  if(!end)conn('J2',keys.J2??'bni-b',3800,2250,taps,named);
  const mcu=['RESET','RXD','TXD','DIR','RUN','PD4',V,G,'XTAL1','XTAL2','PD5','PD6','PD7','PB0','PB1','PB2','MOSI','MISO','SCK','AVCC','AREF',G,'TEMP','AIN1','AIN2','AIN3','SDA','SCL'];
  const funcs=['PC6 / RESET','PD0 / RXD','PD1 / TXD','PD2 / DE','PD3 / RUN','PD4','VCC','GND','PB6 / XTAL1','PB7 / XTAL2','PD5','PD6','PD7','PB0','PB1','PB2','PB3 / MOSI','PB4 / MISO','PB5 / SCK','AVCC','AREF','GND','PC0 / ADC0','PC1 / ADC1','PC2 / ADC2','PC3 / ADC3','PC4 / SDA','PC5 / SCL'];
  part('U1','ATmega328P-PU','PDIP-28-W300',[2310,1230],mcu,funcs,dip(28),[-200,-700,200,700],36,60);
  part('U2','SN65HVD3082EP','PDIP-8-W300-R90',[1320,1750],
    ['RXD','DIR','DIR','TXD',G,P,N,V],['R','/RE','DE','D','GND','A (+)','B (-)','VCC'],dip(8,true),[-200,-200,200,200],36,60);
  part('U3','R-78E5.0-0.5','SIP-3-P100-REG',[800,480],['VIN',G,V],['IN','GND','OUT'],row(3),[-235,-255,235,110],40,66);
  part('U4','TMP36GT9Z','TO92-FORMED-P100',[3550,1360],[V,'TEMP',G],['+VS','OUT','GND'],row(3),[-150,-100,150,100],32,56);
  part('F1','PTC 0.50A','F-P200',[440,1160],[B,'FUSED'],['1','2'],row(2,200),[-175,-80,175,80],40,68);
  part('D1','1N5819','DO41-P500',[600,850],['VIN','FUSED'],['K','A'],[[250,0],[-250,0]],[-305,-65,305,65],44,66);
  cap('C1','4.7u 35V',370,450,'VIN');
  cap('C2','10u 10V',1210,450,V);
  cap('C3','100n',925,1770,V,true);
  cap('C4','100n',2010,1230,V,true);
  cap('C5','100n',2660,1070,'AVCC',true);
  cap('C6','18p',1580,1130,'XTAL1',true);
  cap('C7','18p',1580,880,'XTAL2',true);
  cap('C8','100n',3560,1100,V);
  cap('C9','100n',2780,1270,'AREF');
  part('Y1','16 MHz','HC49-U-P200-V',[1820,1030],['XTAL1','XTAL2'],['1','2'],[[0,100],[0,-100]],[-100,-225,100,225],34,58);
  axial('R1','10k',1900,1880,'RESET',V,300,true);
  axial('R2','10k',1080,1350,'DIR',G);
  if(!mid)axial('R3','120R 0.5W',master?900:1760,2250,P,N,400,true);
  axial('R4','1k',1620,1440,'RUN','LED',200);
  part('D2','RUN GREEN','LED-3MM',[1890,1450],['LED',G],['A','K'],row(2),[-90,-75,90,75],36,60);
  axial('R5','4k7',2930,1900,'SCL',V);
  axial('R6','4k7',2930,1750,'SDA',V);
  axial('FB1','600R @ 100M',3010,970,'AVCC',V);
  const prog=[[-50,100],[50,100],[-50,0],[50,0],[-50,-100],[50,-100]];
  part('J3','AVR ISP','HDR-2X3-P100',[2970,570],['MISO',V,'SCK','MOSI','RESET',G],['MISO','VCC','SCK','MOSI','RESET','GND'],prog,[-100,-150,100,150],40,65);
  conn('J4','xh',3890,780,[G,'AIN1','AIN2','AIN3',V],['GND','A1','A2','A3','5V']);
  conn('J5','xh',3420,1750,[G,'SDA','SCL',V],['GND','SDA','SCL','5V']);
  part('J6','GPIO','HDR-1X8-P100',[2030,290],['PD4','PD5','PD6','PD7','PB0','PB1','PB2',G],
    ['PD4','PD5','PD6','PD7','PB0','PB1','PB2','GND'],row(8),[-400,-50,400,50],40,65);
  const lockedTracks=[],lockedVias=[];
  function track(net,layer,points){
    for(let i=1;i<points.length;i++){
      const [x1,y1]=points[i-1],[x2,y2]=points[i];
      lockedTracks.push({net,layer,width:14,x1,y1,x2,y2});
    }
  }
  // Keep the two trunk runs parallel between their symmetric breakouts.
  // One stub changes layer at the trunk so the other rail remains continuous.
  for(const [net,sign,x] of [[P,-1,1370],[N,1,1270]]){
    const y=2250+30*sign,py=2250+65*sign;
    const west=master?[[900,2250+200*sign],[900,y+70*sign],[970,y]]:[[400,py],[530,py],[565,y]];
    const east=end?[[1690,y],[1760,y+70*sign],[1760,2250+200*sign]]:[[3635,y],[3670,py],[3800,py]];
    track(net,1,[...west,[x,y],...east]);
    track(net,net===N?2:1,[[x,1900],[x,y]]);
    if(net===N)lockedVias.push({x,y,net,diameter:34,drill:16});
  }
  const widths={D1_POS:14,D0_NEG:14,BUS12:28,GND:20,V5:18,AVCC:16,VIN:24,FUSED:24};
  const sequence=['XTAL1','XTAL2','AVCC','AREF','TEMP','DIR','TXD','RXD','VIN','FUSED','BUS12','SCK','MISO','MOSI','RESET','GND','V5'];
  const mounting=[160,4040].flatMap(x=>[160,2990].map(y=>({x,y,drill:126,keepout:145,plated:false})));
  const changed=refs.some(ref=>keys[ref]&&keys[ref]!==({J1:'bni-a',J2:'bni-b'})[ref]);
  const keyCode=refs.map(ref=>parts.find(p=>p.ref===ref).family.at(-1).toUpperCase()).join('');
  return {kind,...(changed?{keyCode}:{}),width:4200,height:3150,step:10,clearance:12,parts,widths,sequence,lockedTracks,lockedVias,mounting};
}
const portions={
  clock:['XTAL1','XTAL2'],power:['VIN','FUSED','BUS12'],analog:['AVCC','AREF','TEMP'],
  uart:['DIR','TXD','RXD'],isp:['SCK','MISO','MOSI','RESET'],common:['GND','V5'],
  io:['PD4','PD5','PD6','PD7','PB0','PB1','PB2'],exp:['AIN1','AIN2','AIN3','SCL','SDA']
};
const alternatives=[
  ['clock','power','isp','common','io','analog','uart','exp'],
  ['clock','power','analog','isp','io','uart','common','exp'],
  ['clock','power','analog','isp','io','exp','uart','common']
];
function metric(route,sequence){
  const {audit:a,tracks,vias}=route;
  const feed=new Set(['BUS12','GND','V5']);
  const critical=new Set([...feed,'AVCC','TEMP','XTAL1','XTAL2']);
  const supplyMil=Math.round(tracks.filter(t=>feed.has(t.net)).reduce((s,t)=>s+Math.hypot(t.x2-t.x1,t.y2-t.y1),0));
  const sensitiveVias=vias.filter(t=>critical.has(t.net)).length;
  // Engineering preference for this fixture only. This is not an SI or
  // manufacturing score, and the four orderings do not prove optimality.
  const penalty=Math.round(a.copperLengthMil+1.4*supplyMil+520*a.vias+1200*sensitiveVias+7*a.segments);
  return {sequence,penalty,supplyMil,sensitiveVias,vias:a.vias,lengthMil:a.copperLengthMil,segments:a.segments};
}
export function layoutStation(kind,keys){
  const board=stationBoard(kind,keys),trials=[];
  let best;
  for(const sequence of [board.sequence,...alternatives.map(groups=>groups.flatMap(g=>portions[g]))]){
    const route=routeThroughBoard({...board,sequence});
    const result=metric(route,sequence);
    trials.push(result);
    if(!best||best.penalty>result.penalty)best={penalty:result.penalty,sequence,route,selected:trials.length-1};
  }
  return {...board,sequence:best.sequence,...best.route,comparison:{selected:best.selected,trials}};
}
