import {digest} from './eda.mjs';
import {projectRecords} from './native-records.mjs';
import {makeDevice,makeFootprint,schematicPart,wire,sheetText,sheetBox,pcbPart,pcbFrame,pcbCopper,silk} from './native-parts.mjs';
import {layoutAdapter} from './layout.mjs';
import {padOffset,outlineOf,legendOffset,locatingHoles} from './connectors.mjs';
import {auditCopper} from './copper.mjs';
import {auditNative} from './audit-native.mjs';
import {processProfile,routingComparison} from './fabrication.mjs';

function schematic(sheet,layout,parts,code,simulation){
  const {order,routes,components}=layout,n=Math.max(...components.map(c=>c.pads.length)),dy=20*(n-1);
  const bottom=280,top=bottom+2*dy,h=top+245;
  const left=240,right=820;
  sheetBox(sheet,90,90,970,h);
  const text=(s,x,y,size,c)=>sheetText(sheet,s,x,y,size,c);
  text((simulation?'SIMULATION ONLY    /    PIN ADAPTER     ':'BOARDLINK    /    PIN ADAPTER     ')+code,126,h-43,21,'#0E6864');
  const [a,b]=layout.components.map(c=>c.spec);
  text('J51  '+a.model+'   /   '+a.pitchMm+' mm     TO     J52  '+b.model+'   /   '+b.pitchMm+' mm      |      '+layout.traceWidth+' mil   /   '+layout.vias.length+' VIAS',126,h-80,12);
  text('A    /    INPUT   '+a.count+'P',126,top+117,13,'#0E6864');
  text('B    /    OUTPUT   '+b.count+'P',728,top+117,13,'#0E6864');
  text('INPUT  1 - '+a.count+'       /       OUTPUT  '+order.map(v=>v??'NC').join('   '),126,166,n>12?12:15,'#0E6864');
  text('REVIEW PIN 1 AND MATING ORIENTATION BEFORE ASSEMBLY     /     PASSIVE SIGNAL MAP ONLY',126,118,10);
  // Half a row of offset and a distinct column per leg leave crossings without
  // intermediate shared endpoints. No implied connection from label geometry.
  schematicPart(sheet,parts[0],'J51',1,left-40,top-20*(a.count-1));
  schematicPart(sheet,parts[1],'J52',2,right+40,top-20*(b.count-1)-20);
  for(const [i,c] of components.entries())for(const p of c.pads)if(!p.net){
    text('NC',i?right-38:left+18,top-(p.number-1)*40-20*i,11,'#8C583F');
  }
  for(const [i,r] of routes.entries()){
    const a=top-(r.from-1)*40,b=top-(r.to-1)*40-20;
    const x=530+Math.round((i-(routes.length-1)/2)*Math.min(50,300/Math.max(1,routes.length-1))/5)*5;
    wire(sheet,r.net,[[left,a],[x,a],[x,b],[right,b]],right-64,b+5);
  }
}
function board(pcb,layout,parts,code,simulation){
  const {width:w,height:h,tracks,vias,routes,components}=layout;
  pcbFrame(pcb,w,h,routes.map(t=>t.net));
  components.forEach((p,i)=>pcbPart(pcb,parts[i],p,i+1,{x:p.x,y:h-139,fontSize:42}));
  pcbCopper(pcb,tracks,vias);
  silk(pcb,simulation?'DEMO ONLY':'BOARDLINK',w/2,h-76,48);
  silk(pcb,code,w/2,h-149,40);
  for(const [i,c] of components.entries()){
    silk(pcb,i?'OUT':'IN',c.x,111,42);
    const x=c.x+(i?1:-1)*legendOffset(c.spec);
    silk(pcb,'1',x,c.pads[0].y,40);
    silk(pcb,String(c.pads.length),x,c.pads.at(-1).y,40);
  }
  silk(pcb,components.map(c=>c.spec.short).join('/'),w/2,111,40);
}

/** The project contains no external project metadata or net names. The small
 * design code binds both connector choices, the signal map and the copper. */
export function generateAdapter(order,options){
  const layout=layoutAdapter(order,{traceWidth:options?.traceWidth,connectors:options?.connectors}),audit=auditCopper(layout,order);
  const comparison=routingComparison(layout,layoutAdapter(order,{traceWidth:layout.traceWidth,connectors:layout.connectors,reference:true}));
  const n=layout.order.length,simulation=options?.simulation===true;
  const code=digest(JSON.stringify([processProfile.id,layout.map??layout.order,layout.traceWidth,layout.connectors,layout.tracks,layout.vias,...(simulation?['DEMO']:[])])).slice(0,8).toUpperCase();
  const project=projectRecords((simulation?'BL-DEMO-ADP-':'BL-ADP-')+n+(layout.map?'X'+layout.map.outputs:'')+'P-'+code),libs=[];
  const footprints=new Map();
  const parts=layout.components.map(({spec,pads},i)=>{
    if(!footprints.has(spec.footprint)){
      const pattern=pads.map(p=>({number:p.number,x:0,y:padOffset(spec,p.number),diameter:p.diameter,drill:p.drill}));
      const fp=makeFootprint(project,spec.footprint,pattern,outlineOf(spec),'J',locatingHoles(spec,0,0,0));
      footprints.set(fp.name,fp);libs.push(fp.doc);
    }
    const footprint=footprints.get(spec.footprint);
    const pins=pads.map((p,j)=>({number:p.number,name:'P'+p.number,side:i?'left':'right',y:20*(pads.length-1)-40*j,noConnect:!p.net}));
    const d=makeDevice(project,footprint,spec.model,pins,[-30,-20*pads.length,30,20*pads.length]);
    libs.push(d.symbol,d.device);
    return d;
  });
  schematic(project.sheets[0],layout,parts,code,simulation);
  board(project.circuit,layout,parts,code,simulation);
  const bundle=project.finish(libs),written=auditNative(bundle,order,layout.traceWidth,layout.connectors);
  if(JSON.stringify(audit)!==JSON.stringify(written.copper))throw Error('写出前后的铜箔复查结果不同');
  return {...bundle,layout,audit,code,written,comparison};
}
