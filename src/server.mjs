import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {library,rigLibrary,root} from './library.mjs';
import {interfaceNetlist} from './interfaces.mjs';
import {doctor,readProject,digest,snapshot} from './eda.mjs';
import {readNetlist} from './netlist.mjs';
import {serveKeying} from './keying-service.mjs';
import {serveDesign} from './design-service.mjs';
import {samplePath} from './system-io.mjs';
import {loadBus,netSignature} from './rs485-load.mjs';
import {busNetlist} from './rs485-source.mjs';
import {adapterLibrary,adapterPath,adapterNames,cleanAdapterNetlist,electricalPcbNetlist} from './adapter-io.mjs';

const modules=['bridge','continuity','inspection','incoming-sheet','incoming-report','connect','contact-matching','connect-report','interfaces','netlist','engine','report','samples','rig','system','system-report','campaign','diagnosis','fixed','schedule','bindings','adapter','tree','repair','transfer','synthesis','pin-map','layout','copper','channel','fabrication','connectors','resilience','resilience-report','dc','power-wire','contact-current','power','power-plan','power-review','power-html',
  'keying-plan','keying-sites','keying-field','keying-replay','keying','keying-report',
  'rs485-source','rs485','rs485-meter','rs485-joint','rs485-repair','rs485-kit','rs485-review','rs485-html','rs485-ticket','rs485-export','cable-stock'];
const webFiles=new Map([['/','web/index.html'],['/index.html','web/index.html'],
  ...['inspection-view.mjs','inspection.mjs','inspection.css','connect.css','connect.mjs','connect-forms.mjs','style.css','app.mjs','ui.mjs','diagrams.mjs','worker.mjs','logo.svg','overview.mjs','pair.mjs','lab.mjs','native.mjs','dialogs.mjs','fixed.mjs','builder.mjs','adapter.mjs','rework.mjs','design.mjs','resilience.mjs','power.mjs','power-forms.mjs','power.css','bus.mjs','bus-forms.mjs','bus.css','keying.mjs','keying-forms.mjs','keying.css'].map(n=>['/'+n,'web/'+n]),
  ...modules.map(n=>['/src/'+n+'.mjs','src/'+n+'.mjs'])]);
const mime={html:'text/html',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',json:'application/json'};
const secure={
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; connect-src 'self'; worker-src 'self'",
  'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store'
};

function browse(url){
  const [exe,args]=process.platform==='win32'?['rundll32.exe',['url.dll,FileProtocolHandler',url]]:
    process.platform==='darwin'?['open',[url]]:['xdg-open',[url]];
  const p=spawn(exe,args,{stdio:'ignore',windowsHide:true,detached:true});
  p.on('error',()=>console.log('请在浏览器中访问 '+url));p.unref();
}
async function payload(req,max=8192){
  const chunks=[];let n=0;
  for await(const part of req){n+=part.length;if(n>max)throw Error('参数过长');chunks.push(part);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function readableError(e){
  const m=e?.message??'未知错误';
  if(/^[A-Z]+:|[a-z]:[\\/]|\\\\|\/(?:home|tmp|Users|var)\//i.test(m))return '本地文件或客户端操作失败。请检查工程、桌面端连接与读取权限。';
  return m.slice(0,400);
}
// Files are granted one at a time by a person using a native file picker.
// The browser cannot supply a path or a shell fragment to this call.
async function pickLocal(){
  const script=[
    '$ErrorActionPreference="Stop"',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dlg=New-Object System.Windows.Forms.OpenFileDialog',
    '$dlg.Filter="JLCEDA Pro (*.eprj3)|*.eprj3"',
    '$dlg.Title="BoardLink - JLCEDA Pro"',
    '$dlg.RestoreDirectory=$true',
    'if($dlg.ShowDialog() -eq "OK"){[Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($dlg.FileName)))}',
    '$dlg.Dispose()'
  ].join('\n');
  let out;
  try{
    const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    out=await promisify(execFile)(exe,['-NoProfile','-STA','-NonInteractive','-Command',script],
      {windowsHide:true,timeout:180000,maxBuffer:16384});
  }catch{throw Error('未能使用本机文件选择器。也可从命令行用 --project 指定工程。');}
  const file=Buffer.from(out.stdout.trim(),'base64').toString('utf8');
  if(!file)return null;
  if(!/^[A-Za-z]:[\\/]/.test(file))throw Error('请选择本地磁盘上的 .eprj3 文件');
  await snapshot(file);
  return file;
}
// HTTP ports blocked by the Fetch standard (https://fetch.spec.whatwg.org/#port-blocking).
// Some Windows machines allocate ephemeral TCP ports from as low as 1024.
const blocked=new Set([1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,69,77,79,87,95,101,102,103,104,
  109,110,111,113,115,117,119,123,135,137,139,143,161,179,389,427,465,512,513,514,515,526,530,531,532,540,548,
  554,556,563,587,601,636,989,990,993,995,1719,1720,1723,2049,3659,4045,4190,5060,5061,6000,6566,
  6665,6666,6667,6668,6669,6679,6697,10080]);
export async function listenLocal(server,port){
  if(blocked.has(port))throw Error('浏览器不允许在端口 '+port+' 使用 HTTP，请选择其他端口或设为 0 自动分配');
  for(let attempt=0;attempt<12;attempt++){
    await new Promise((ok,fail)=>{
      server.once('error',fail);
      server.listen(port,'127.0.0.1',()=>{server.off('error',fail);ok();});
    });
    if(!blocked.has(server.address().port))return;
    await new Promise((ok,fail)=>server.close(e=>e?fail(e):ok()));
  }
  throw Error('系统未分配到浏览器可访问的端口，请通过 --port 指定本地端口');
}
export async function serve({port=0,open=false,work,projects=[]}={}){
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('端口范围应为 0 到 65535');
  const lib=library(),rig=rigLibrary();
  const field=JSON.parse(await readFile(join(root,'examples/field/sps30.json'),'utf8'));
  const panel={};
  for(const key of ['system','keys'])panel[key]=JSON.parse(await readFile(join(root,'examples/field/panel-'+key+'.json'),'utf8'));
  const power={pump:{}};
  for(const key of ['system','power','stock'])power.pump[key]=JSON.parse(await readFile(join(root,'examples/field/pump-'+key+'.json'),'utf8'));
  for(const key of ['rover','stock'])power[key]=JSON.parse(await readFile(join(root,'examples/system/power',key+'.json'),'utf8'));
  const connect={};
  for(const [key,ids] of Object.entries({field:['field-master','field-end'],drive:['control-9','motor-v2'],drive8:['control-8','motor-v2']})){
    const profile=JSON.parse(await readFile(join(root,'examples/connect',key+'.json'),'utf8'));
    for(const use of [profile.left,profile.right]){delete use.project;delete use.netlist;}
    connect[key]={profile,ids};
  }
  const sources=new Map(),{kit}=await loadBus('field');
  const stationIds={CTRL:'field-master',LINE:'field-relay',END:'field-end'};
  const bus={kit,stationIds};
  for(const id of Object.values(stationIds)){
    const key=id.slice(6);
    sources.set(id,join(root,'examples/stations/eda',key,'BL-'+id+'.eprj3'));
  }
  for(const id of Object.keys(rig.netlists))sources.set(id,samplePath(id));
  for(const id of Object.keys(lib.netlists))sources.set(id,join(root,'examples/eda',id,'BL-'+id+'.eprj3'));
  const adapters=adapterLibrary();
  for(const row of adapters){
    const path=adapterPath(row.id);
    sources.set(row.id,path);
    try{if((await snapshot(path)).sha256!==row.projectSha256)row.stale=true;}
    catch{row.stale=true;}
  }
  const local=projects.map((f,i)=>{
    if(!f.toLowerCase().endsWith('.eprj3'))throw Error('--project 只接受 .eprj3 文件');
    const id='local-'+(i+1);sources.set(id,resolve(f));return {id,label:'本地工程 '+(i+1)};
  });
  let busy=false,origin='',host='';
  const server=createServer(async(req,res)=>{
    function send(status,data,type='json'){
      res.writeHead(status,{...secure,'Content-Type':(mime[type]??mime.json)+(type==='png'?'':'; charset=utf-8')});
      res.end(type==='json'?JSON.stringify(data):data);
    }
    try {
      if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||
        req.headers['sec-fetch-site']==='cross-site')return send(403,{error:'仅允许本机同源访问'});
      const url=new URL(req.url,origin),path=url.pathname;
      if(req.method==='GET'){
        const staticPath=webFiles.get(path);
        if(staticPath)return send(200,await readFile(join(root,staticPath)),staticPath.split('.').at(-1));
        if(path==='/api/data')return send(200,{lib,rig,adapters,field,power,bus,panel,connect,local,canPick:process.platform==='win32'});
        const image=/^\/evidence\/([a-z0-9-]+)\/(schematic|pcb)\.png$/.exec(path);
        if(image&&sources.has(image[1])&&!image[1].startsWith('local-')){
          if(Object.values(stationIds).includes(image[1]))
            return send(200,await readFile(join(root,'examples/stations/evidence',image[1].slice(6)+'-'+image[2]+'.png')),'png');
          const dir=Object.hasOwn(rig.netlists,image[1])?'system/evidence':Object.hasOwn(adapterNames,image[1])?'adapters/evidence':'evidence/client';
          return send(200,await readFile(join(root,'examples',dir,image[1]+'-'+image[2]+'Screen.png')),'png');
        }
        return send(404,{error:'未找到该资源'});
      }
      if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-boardlink']!=='local'||
          !req.headers['content-type']?.startsWith('application/json'))return send(403,{error:'拒绝外部请求'});
      if(!['/api/doctor','/api/native','/api/pick','/api/design','/api/keying'].includes(path))return send(404,{error:'未找到该操作'});
      if(busy)return send(409,{error:'正在使用客户端，请等待当前任务完成'});
      const input=await payload(req,['/api/design','/api/keying'].includes(path)?2*1024*1024:8192);
      if(busy)return send(409,{error:'客户端忙'});
      busy=true;
      try {
        if(path==='/api/doctor')return send(200,await doctor());
        if(path==='/api/keying')return send(200,await serveKeying(input,{work,sources,local}));
        if(path==='/api/design')return send(200,await serveDesign(input,{work,sources,local}));
        if(path==='/api/pick'){
          if(process.platform!=='win32'||Object.keys(input).length)return send(400,{error:'选择器不接受外部参数'});
          const file=await pickLocal();
          if(!file)return send(200,{cancelled:true});
          const n=local.length+1,entry={id:'local-'+n,label:'本地工程 '+n};
          sources.set(entry.id,file);local.push(entry);
          return send(200,{entry});
        }
        if(typeof input?.id!=='string'||!sources.has(input.id))return send(400,{error:'未授权的工程标识'});
        if(Object.keys(input).some(k=>!['id','ref','number','expectedNet','schematic','view','adapter','station','interfaces'].includes(k))||
          [input.view,input.adapter,input.station,input.interfaces].some(k=>k!==undefined&&typeof k!=='boolean'))throw Error('无法识别的读取参数');
        const {id,ref,number,expectedNet,schematic}=input;
        if([ref,number,expectedNet,schematic].some(v=>v!==undefined&&(typeof v!=='string'||v.length>512)))throw Error('参数格式错误');
        if((ref&&!number)||(number&&!ref))throw Error('位号和针号需同时提供');
        const unit=Object.keys(stationIds).find(key=>stationIds[key]===id);
        if(input.station&&(input.adapter||!unit&&!id.startsWith('local-')))throw Error('请指定已授权的总线工程');
        if(input.adapter&&!Object.hasOwn(adapterNames,id)&&!id.startsWith('local-'))throw Error('请指定转接板工程');
        const views=input.view||input.adapter?{ref,number,expectedNet,drc:true,pcbNetlist:input.adapter===true,connectorPads:input.adapter===true}:undefined;
        const r=await readProject(sources.get(id),{work,schematic,views});
        const netlist=readNetlist(r.text);
        const filtered=input.interfaces?interfaceNetlist(JSON.parse(r.text.replace(/^\uFEFF/,''))):{version:netlist.version,components:netlist.components.map(c=>({designator:c.ref,pins:c.pins.map(p=>({number:p.number,net:p.net}))}))};
        const {version,editor,mode,sourceUnchanged,consistent,before,sessionClosed}=r.proof;
        let adapter,station;
        if(input.station){
          const data=busNetlist(r.text),actual=netSignature(data);
          if(unit&&actual!==netSignature(kit.netlists[unit]))throw Error(unit+' 网表、型号或器件值已变化，请先复核基线');
          station={netlist:data,proof:{version,editor,mode,sourceUnchanged,consistent,sessionClosed,pages:r.proof.pages,
            projectSha256:before.sha256,afterSha256:r.proof.after.sha256,netlistSha256:actual,offlineMatch:unit?true:null}};
        }
        if(input.adapter){
          if(!r.views?.pcb?.netlist)throw Error('此工程没有唯一可读的 PCB 网表');
          const pcb=electricalPcbNetlist(r.views.pcb.netlist,r.views.pcb.pads);
          // Keep native library metadata, file information and raw properties off the wire.
          delete r.views.pcb.netlist;delete r.views.pcb.pads;
          adapter={id,name:adapterNames[id]??local.find(x=>x.id===id).label,schematic:cleanAdapterNetlist(r.text),pcb,
            sha256:digest(r.text),projectSha256:before.sha256,live:true,
            checks:{schematic:r.views.schematic.check,pcb:r.views.pcb.check}};
        }
        return send(200,{id,netlist:filtered,views:r.views,adapter,station,warnings:netlist.warnings,
          source:{type:'eprj3',sha256:digest(r.text),projectSha256:before.sha256},
          proof:{version,editor,mode,sourceUnchanged,consistent,sessionClosed,files:Object.keys(before.files).length,...(input.interfaces?{before:before.sha256,after:r.proof.after.sha256}:{})}});
      } finally {busy=false;}
    }catch(e){if(!res.headersSent)send(400,{error:readableError(e)});}
  });
  await listenLocal(server,port);
  host='127.0.0.1:'+server.address().port;origin='http://'+host;
  console.log('板间通　'+origin+'　|　仅本机访问，按 Ctrl+C 退出');
  if(open)browse(origin);
  return {server,origin};
}
