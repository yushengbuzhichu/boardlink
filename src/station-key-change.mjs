import {isDeepStrictEqual as same} from 'node:util';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {root} from './library.mjs';
import {generateStation} from './station-native.mjs';
import {writeNative} from './native-records.mjs';
import {verifyStationRead,stationViews} from './station-proof.mjs';
import {readProject,executable,invokeCLI} from './eda.mjs';
import {checkSeat} from './keying-sites.mjs';

const kinds={CTRL:'master',LINE:'relay',END:'end'};
export function unchangedCopper(before,after){
  const geometry=b=>({
    kind:b.kind,width:b.width,height:b.height,mounting:b.mounting,tracks:b.tracks,vias:b.vias,
    parts:b.parts.map(({ref,x,y,angle,box,pads,mechanical})=>({ref,x,y,angle,box,pads,mechanical}))
  });
  checkSeat(same(geometry(before),geometry(after)),'换键改变了器件布局、焊盘、孔位或铜箔，不能按等几何变更采用');
  const changed=[];
  for(const [i,p] of after.parts.entries()){
    const prev=before.parts[i];
    if(same(prev,p))continue;
    checkSeat(['J1','J2'].includes(p.ref)&&prev.family!==p.family&&p.family?.startsWith('bni-')&&
      prev.family?.startsWith('bni-')&&prev.name!==p.name&&prev.foot!==p.foot&&prev.mate!==p.mate,
      '存在未经授权的物料变更 '+p.ref);
    changed.push({ref:p.ref,from:prev.name,to:p.name,fromHousing:prev.mate,toHousing:p.mate});
  }
  return {changed,components:after.parts.length,pads:after.audit.pads,segments:after.tracks.length,
    vias:after.vias.length,networks:after.audit.nets,geometryUnchanged:true};
}

export async function designStationChange(station,changes){
  const kind=kinds[station];
  checkSeat(Object.hasOwn(kinds,station)&&Array.isArray(changes)&&changes.length,'采集站或变更明细无效');
  const before=JSON.parse(await readFile(join(root,'examples/stations/design',kind+'.json'),'utf8'));
  const keys=Object.create(null);
  for(const change of changes){
    const [unit,ref]=change.port.split('/');
    checkSeat(unit===station&&change.port===station+'/'+ref&&!Object.hasOwn(keys,ref)&&change.boardChange&&
      before.parts.some(p=>p.ref===ref&&p.name===change.oldModel),'板座变更明细与基准工程不同');
    keys[ref]=change.family;
  }
  const bundle=generateStation(kind,keys),proof=unchangedCopper(before,bundle.layout);
  checkSeat(proof.changed.length===changes.length&&proof.changed.every(row=>changes.some(c=>
    c.port===station+'/'+row.ref&&c.newModel===row.to&&c.newHousing===row.toHousing)),'设计与目标换型清单不一致');
  return {bundle,proof,kind};
}

// Generate only new files in a fresh destination. Re-open through the editor
// and require agreement of part numbers as well as both electrical netlists.
export async function readStationChange(folder,station,changes,work){
  const {bundle,proof,kind}=await designStationChange(station,changes);
  const index=await writeNative(folder,bundle),bin=await executable(),format={};
  for(const name of ['sch/Interface/Interface.ecfg','sch/Interface/P1.esch2','pcb/PCB1.epcb2']){
    const check=await invokeCLI(bin,['format','validate','--file',join(folder,name)]);
    checkSeat(check.ok&&check.summary.error===0&&check.summary.warning===0,'文件格式校验失败 '+name);
    format[name]=check.summary;
  }
  const raw=await readProject(index,{work,views:stationViews});
  const {sch,copper,geometry,evidence}=verifyStationRead(bundle.layout,raw,format);
  const images=Object.fromEntries(['schematic','pcb'].map(k=>{
    const uri=raw.views[k].image;
    checkSeat(uri.startsWith('data:image/png;base64,'),'未收到专业版画布');
    return [k,Buffer.from(uri.split(',')[1],'base64')];
  }));
  return {kind,index,bundle,proof,sch,copper,geometry,evidence,images};
}
