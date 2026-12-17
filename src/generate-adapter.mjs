import {digest} from './eda.mjs';
import {projectRecords} from './native-records.mjs';
import {makeDevice,makeFootprint,schematicPart,wire,sheetText,sheetBox,pcbPart,pcbFrame,pcbCopper,silk} from './native-parts.mjs';
import {layoutAdapter} from './layout.mjs';
import {padOffset,outlineOf,legendOffset,locatingHoles} from './connectors.mjs';
import {auditCopper} from './copper.mjs';
import {auditNative} from './audit-native.mjs';
import {processProfile,routingComparison} from './fabrication.mjs';

function schematic(sheet,layout,parts,code){
  const {order,routes}=layout,n=order.length,dy=20*(n-1);
  const bottom=280,top=bottom+2*dy,h=top+245,mid=bottom+dy;
  const left=240,right=820;
  sheetBox(sheet,90,90,970,h);
  const text=(s,x,y,size,c)=>sheetText(sheet,s,x,y,size,c);
  text('BOARDLINK    /    PIN ADAPTER     '+code,126,h-43,21,'#0E6864');
  const [a,b]=layout.components.map(c=>c.spec);
  text('J51  '+a.model+'   /   '+a.pitchMm+' mm     TO     J52  '+b.model+'   /   '+b.pitchMm+' mm      |      '+layout.traceWidth+' mil   /   '+layout.vias.length+' VIAS',126,h-80,12);
  text('A    /    LEGACY CABLE',126,top+117,13,'#0E6864');
  text('B    /    REVISED BOARD',728,top+117,13,'#0E6864');
  text('INPUT  1 - '+n+'       /       OUTPUT  '+order.join('   '),126,166,n>12?12:15,'#0E6864');
  text('REVIEW PIN 1 AND MATING ORIENTATION BEFORE ASSEMBLY     /     PASSIVE SIGNAL MAP ONLY',126,118,10);
  // Half a row of offset and a distinct column per leg leave crossings without
  // intermediate shared endpoints. No implied connection from label geometry.
  schematicPart(sheet,parts[0],'J51',1,left-40,mid);
  schematicPart(sheet,parts[1],'J52',2,right+40,mid-20);
  for(const [i,r] of routes.entries()){
    const a=top-i*40,b=top-(r.to-1)*40-20;
    const x=530+Math.round((i-(n-1)/2)*Math.min(50,300/(n-1))/5)*5;
    wire(sheet,r.net,[[left,a],[x,a],[x,b],[right,b]],right-64,b+5);
  }
}
function board(pcb,layout,parts,code){
  const {width:w,height:h,tracks,vias,routes,components}=layout;
  pcbFrame(pcb,w,h,routes.map(t=>t.net));
  components.forEach((p,i)=>pcbPart(pcb,parts[i],p,i+1,{x:p.x,y:h-139,fontSize:42}));
  pcbCopper(pcb,tracks,vias);
  silk(pcb,'BOARDLINK',w/2,h-76,48);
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
  const n=layout.order.length;
  const code=digest(JSON.stringify([processProfile.id,layout.order,layout.traceWidth,layout.connectors,layout.tracks,layout.vias])).slice(0,8).toUpperCase();
  const project=projectRecords('BL-ADP-'+n+'P-'+code),libs=[];
  const footprints=new Map();
  const parts=layout.components.map(({spec,pads},i)=>{
    if(!footprints.has(spec.footprint)){
      const pattern=pads.map(p=>({number:p.number,x:0,y:padOffset(spec,p.number),diameter:p.diameter,drill:p.drill}));
      const fp=makeFootprint(project,spec.footprint,pattern,outlineOf(spec),'J',locatingHoles(spec,0,0,0));
      footprints.set(fp.name,fp);libs.push(fp.doc);
    }
    const footprint=footprints.get(spec.footprint);
    const pins=pads.map((p,j)=>({number:p.number,name:'P'+p.number,side:i?'left':'right',y:20*(n-1)-40*j}));
    const d=makeDevice(project,footprint,spec.model,pins,[-30,-20*n,30,20*n]);
    libs.push(d.symbol,d.device);
    return d;
  });
  schematic(project.sheets[0],layout,parts,code);
  board(project.circuit,layout,parts,code);
  const bundle=project.finish(libs),written=auditNative(bundle,order,layout.traceWidth,layout.connectors);
  if(JSON.stringify(audit)!==JSON.stringify(written.copper))throw Error('写出前后的铜箔复查结果不同');
  return {...bundle,layout,audit,code,written,comparison};
}
