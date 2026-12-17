import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {parseArgs} from 'node:util';
import {stationKinds,layoutStation} from '../src/station-board.mjs';
import {writeNative} from '../src/native-records.mjs';
import {generateStation} from '../src/station-native.mjs';
import {auditStation} from '../src/station-audit.mjs';
import {stationViews,verifyStationRead} from '../src/station-proof.mjs';
import {readProject,invokeCLI,executable,snapshot} from '../src/eda.mjs';

async function main(){
  const {values:opt}=parseArgs({options:{native:{type:'boolean'},out:{type:'string'},read:{type:'string'},station:{type:'string'}}});
  if(!opt.out||opt.read&&!opt.native||opt.station&&!stationKinds.includes(opt.station))
    throw Error('用法 node scripts/build-stations.mjs --out 新目录 [--station master|relay|end] [--native [--read 已有案例目录]]');
  const root=resolve(opt.out),folder=resolve(opt.read??root);
  const exe=opt.native?await executable():null;
  await mkdir(dirname(root),{recursive:true});
  try{await mkdir(root);}catch(e){
    if(e.code==='EEXIST')throw Error('输出目录已存在，请另选新目录');
    throw e;
  }
  const put=async(path,v)=>{
    const dest=join(root,path);
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,Buffer.isBuffer(v)||typeof v==='string'?v:JSON.stringify(v,null,2)+'\n',{flag:'wx'});
  };
  const rows=[];
  for(const kind of opt.station?[opt.station]:stationKinds){
    const dir=join(folder,'eda',kind),entry='BL-field-'+kind+'.eprj3',file=join(dir,entry);
    let b,record;
    if(opt.read){
      const index=await snapshot(file);
      const files=Object.fromEntries(await Promise.all(Object.keys(index.files).map(async n=>[n,await readFile(join(dir,n),'utf8')])));
      b=layoutStation(kind);record=auditStation({entry,files},b);
    }else{
      const bundle=generateStation(kind);
      b=bundle.layout;record=bundle.written;
      await writeNative(dir,bundle);
    }
    const {audit}=record,stats={kind,components:audit.components,pads:audit.pads,segments:audit.segments,vias:audit.vias};
    await put('design/'+kind+'.json',b);
    const bom=[['位号','型号或参数','封装','中心X_mil','中心Y_mil','角度','针数','拟用线壳'],
      ...b.parts.map(p=>[p.ref,p.name,p.foot,p.x,p.y,p.angle,p.pads.length,p.mate??''])];
    await put('design/'+kind+'-bom.csv','\uFEFF'+bom.map(r=>r.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n');
    if(opt.native){
      const format={};
      for(const name of ['sch/Interface/Interface.ecfg','sch/Interface/P1.esch2','pcb/PCB1.epcb2']){
        const v=await invokeCLI(exe,['format','validate','--file',join(dir,name)]);
        if(!v.ok||v.summary.error||v.summary.warning)throw Error(kind+' 的文件格式未通过 '+name);
        format[name]=v.summary;
      }
      const r=await readProject(file,{work:join(root,'copies'),views:stationViews});
      const {sch,copper,geometry,evidence}=verifyStationRead(b,r,format);
      await put('netlists/'+kind+'.json',sch);
      await put('evidence/'+kind+'-pcb.json',copper);
      await put('evidence/'+kind+'-pads.json',geometry);
      await put('evidence/'+kind+'-checks.json',evidence);
      for(const k of ['schematic','pcb']){
        const uri=r.views[k].image;
        if(!uri.startsWith('data:image/png;base64,'))throw Error('专业版画布没有返回 PNG');
        await put('evidence/'+kind+'-'+k+'.png',Buffer.from(uri.split(',')[1],'base64'));
      }
      Object.assign(stats,{matching:true,drc:evidence.drc,sha256:evidence.proof.before.sha256});
    }
    rows.push(stats);
    console.log(kind,'器件',audit.components,'电气焊盘',audit.pads,'走线段',audit.segments,'过孔',audit.vias,
      opt.native?'专业版已核对双网表、孔位和双 DRC':'已复核文件与铜箔，尚未用专业版打开');
  }
  await put('summary.json',{schema:'boardlink-stations/1',mode:opt.read?'reread':opt.native?'generated-and-read':'generated',rows});
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
