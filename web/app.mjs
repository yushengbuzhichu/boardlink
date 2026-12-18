import {comparisonRig,rigSources} from '/src/rig.mjs';
import {E,btn,icon,section,busy,variants} from './ui.mjs';
import {overview,listIssues,impact,cableEditor,loadEditor,repairView} from './overview.mjs';
import {incomingPage} from './inspection-view.mjs';
import {inspectionActions} from './inspection.mjs';
import {connectPage,connectActions} from './connect.mjs';
import {pairView,boardEditor,readBoard,importBoardView,boardInfo,swapTarget} from './pair.mjs';
import {nativePage,boardIds,offline,sourceNames,focusIntro,nativeViews} from './native.mjs';
import {diagnosis,constraints,batchView,labDetail} from './lab.mjs';
import {editRig,help,projects,reportFiles,exportsView,saveFile} from './dialogs.mjs';
import {normalizeSystem,inspectSystem,cablesOf,applyPlan,SYSTEM_SCHEMA} from '/src/system.mjs';
import {inspectAdapter,insertAdapter} from '/src/adapter.mjs';
import {adapterView,matingView,pool,portConfirmation,confirmPorts,adapterConnections} from './adapter.mjs';
import {normalizeProject,makeWires,suggest,SCHEMA} from '/src/engine.mjs';
import {readNetlist,selectBoard,parseJSON} from '/src/netlist.mjs';
import {makeSample} from '/src/samples.mjs';
import {assembleRig} from '/src/rig.mjs';
import {reproduceMutation} from '/src/campaign.mjs';
import {RELEASE} from '/src/report.mjs';
import {fixedView,blank,simulateFixed,exportFixed} from './fixed.mjs';
import {readSheet} from '/src/schedule.mjs';
import {patchAssembly} from '/src/bindings.mjs';
import {verifyOrder,repinOrder,checkReturn} from '/src/repair.mjs';
import {orderView,orderFile} from './rework.mjs';
import {designActions} from './design.mjs';
import {resilienceActions} from './resilience.mjs';
import {powerPage,powerActions} from './power.mjs';
import {keyPage,keyActions} from './keying.mjs';
import {busPage,busActions} from './bus.mjs';
import {createDraft,draftView,addBoard,savePort,connectDraft} from './builder.mjs';

const $=q=>document.querySelector(q),all=q=>Array.from(document.querySelectorAll(q));
const app=$('#app'),modal=$('#modal'),notice=$('#notice'),file=$('#file');
const pages={overview:['整机检查',overview],wiring:['双板接线',pairView],bus:['RS-485',busPage],shield:['端子防呆',keyPage],bolt:['供电复核',powerPage],probe:['故障诊断',diagnosis],batch:['批量验证',batchView],chip:['EDA 联动',nativePage]};
const route={overview:'overview',wiring:'pair',bus:'rs485',shield:'keying',bolt:'power',probe:'probe',batch:'batch',chip:'eda'};
const activeKey=page=>page==='connect'||page==='incoming'?'wiring':Object.keys(route).find(k=>route[k]===page);
const s={page:'overview',pairId:'C04',variant:'v2',focus:0,cable:'H2',source:'motor-v2',
  sheets:{},records:{},adapterSources:{},adapterViews:{},edaBusy:false,doctor:null,labSource:'base',batchFilter:'all',readings:[],labToken:0};
let toastTimer,seq=0,worker,exportFiles=[],fileAction,boardInput,focusTarget,zoomRecord;
const requests=new Map();
function task(op,fields={}){
  if(!worker){
    worker=new Worker('/worker.mjs',{type:'module'});
    worker.onmessage=({data:{key,value,error}})=>{
      const p=requests.get(key);requests.delete(key);if(p)error?p.reject(Error(error)):p.resolve(value);
    };
    worker.onerror=()=>{
      for(const p of requests.values())p.reject(Error('本地计算线程启动失败，请刷新后重试'));
      requests.clear();worker.terminate();worker=null;
    };
  }
  const key=++seq;
  return new Promise((resolve,reject)=>{requests.set(key,{resolve,reject});worker.postMessage({key,op,...fields});});
}
function toast(message,error=false){
  notice.textContent=message;notice.className='show'+(error?' error':'');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{notice.className='';},error?7200:3500);
}
function problem(e){
  const msg=e.message||String(e);
  if(modal.open){
    let n=modal.querySelector('.toast-error');
    if(!n){n=document.createElement('div');n.className='toast-error';n.setAttribute('role','alert');modal.querySelector('.dialog-body').append(n);}
    n.textContent=msg;n.scrollIntoView({block:'nearest'});
  }else toast(msg,true);
}
function dialog(title,body,wide=false){
  modal.className=wide?'wide':'';
  modal.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">${E(title)}</h2>${btn('close','','close','icon-only ghost','aria-label="关闭"')}</div><div class="dialog-body">${body}</div>`;
  modal.setAttribute('aria-labelledby','dialog-title');
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
function close(){if(modal.open)modal.close();}
function scrollToSection(selector){requestAnimationFrame(()=>$(selector)?.scrollIntoView({block:'start',behavior:'instant'}));}
function render(){
  const nav=Object.entries(pages).map(([k,[label]])=>`<button data-act="goto:${route[k]}" class="nav-item ${activeKey(s.page)===k?'on':''}" ${activeKey(s.page)===k?'aria-current="page"':''}>${icon(k,18)}${E(label)}</button>`).join('');
  const content=s.page==='connect'?connectPage(s):s.page==='incoming'?incomingPage(s):pages[activeKey(s.page)][1](s);
  app.innerHTML=`<header class="top"><div class="wrap top-inner">
    <button class="brand" data-act="goto:overview" aria-label="板间通首页"><img src="/logo.svg" width="38" height="38" alt=""><div><b>板间通</b><span>BOARDLINK</span></div></button>
    <nav class="nav" aria-label="工作区">${nav}</nav><div class="tools">
      <button data-act="goto:eda" class="tool-link"><span class="dot-label ${s.edaBusy?'working':s.doctor?'online':''}">${s.edaBusy?'CLI 读取中':s.doctor?'EDA 已连接':'本地工作台'}</span></button>
      <button data-act="help" class="tool-link" aria-label="帮助">${icon('book',18)}<span class="help-txt">帮助</span></button></div></div></header>
    <main class="wrap">${content}</main>
    <footer class="wrap"><span>${icon('shield',15)} 本机处理　·　通过仅表示符合已声明规则，请另行核对实物与额定值。</span><span>BOARDLINK　v${E(RELEASE)}　/　JLCEDA PRO</span></footer>`;
}
function rigFrom(data,key){
  const sys=assembleRig(data,key),baseline=comparisonRig(data,key);
  s.bindings={};s.draft=null;s.adapterReview=null;s.restore=null;
  Object.assign(s,{sys,baseline,variant:key,rigVariant:key,scene:variants[key],cable:'H2',focus:0,prior:null,plan:null,importRig:false,liveRig:null,changeNote:''});
}
function pairFrom(lib,id){
  s.pairUndo=null;
  const field=id==='R01',p=field?normalizeProject(s.data.field):makeSample(lib,id);
  Object.assign(s,{pair:p,pairId:id,pairBefore:null,row:null,pairLive:false,
    pairSources:field?{}:{left:'controller',right:lib.cases[id].right}});
}
function setPair(p,note='已重新检查接线'){
  const changed=normalizeProject(p);
  for(const old of s.pair.wires.filter(w=>w.locked)){
    const next=changed.wires.find(w=>w.id===old.id);
    if(!next?.locked||next.a!==old.a||next.b!==old.b)throw Error('第 '+old.id+' 芯已锁定，当前操作会修改原装线束');
  }
  s.pairUndo=null;s.pairBefore=s.pair;s.pair=changed;s.row=null;close();render();toast(note);
}
function changeRig(sys,note,keepPlan=false){
  const checked=normalizeSystem(sys);
  s.restore={adapterReview:s.adapterReview};s.adapterReview=null;
  s.prior=s.sys;s.sys=checked;s.changeNote=note;s.focus=0;
  if(!keepPlan)s.plan=null;
  close();render();toast(note);
}
function resetLab(){
  s.labSource=s.labSource==='current'?'current':'base';
  s.lab=s.labSource==='current'?structuredClone(s.sys):assembleRig(s.activeRig??s.data.rig,'v1');
  const hidden=s.lab.boards.some(b=>b.id==='HUB')?['HUB']:[];
  s.config={hidden,forbidden:[],kinds:['open','swap','short'],intactOnly:false};
  s.diag=null;s.batch=null;s.labError='';s.readings=[];s.labToken++;s.batchFilter='all';
}
async function labRun(page=s.page){
  const token=++s.labToken;s.labError='';
  const diag=page==='probe';
  if(diag){s.diag=null;s.readings=[];s.fixed=null;}else s.batch=null;
  render();
  try{
    const value=await task(diag?'isolate':'batch',{system:s.lab,config:s.config});
    if(token!==s.labToken)return;
    if(diag){
      s.diag=value;
      const first=value.plan.hypotheses.find(h=>h.id==='open/H2:6')??value.plan.hypotheses[1];
      s.hypothesis=first?.id??'OK';
    }else s.batch=value;
  }catch(e){if(token===s.labToken)s.labError=e.message;}
  if(token===s.labToken)render();
}
async function go(page){
  if(!activeKey(page))throw Error('未知工作区');
  close();notice.className='';s.page=page;
  if(page==='connect'&&!s.connect)return linker.act('link-start','scan');
  if(location.hash!=='#'+page)history.replaceState(null,'','#'+page);
  if(page==='power'){window.scrollTo(0,0);return power.enter();}
  if(page==='keying'){window.scrollTo(0,0);return keying.enter();}
  if(page==='rs485'){window.scrollTo(0,0);return bus.enter();}
  if(['probe','batch'].includes(page)){
    if(s.labSource==='current'&&JSON.stringify(s.lab)!==JSON.stringify(s.sys))resetLab();
    if((page==='probe'&&!s.diag)||(page==='batch'&&!s.batch)){window.scrollTo(0,0);return labRun(page);}
  }
  render();window.scrollTo(0,0);
}
async function setReadings(readings){
  const diag=s.diag;
  const step=await task('read',{readings});
  if(diag!==s.diag)return;
  s.readings=readings;diag.step=step;render();
}
async function replay(id){
  const r=await task('replay',{hypothesis:id});
  s.hypothesis=id;close();await setReadings(r.readings.map(x=>({...x,simulated:true})));
  scrollToSection('#measure');
}
async function takeReading(value){
  const r=s.diag.step.next;if(!r)return;
  const connected=value==='sim'?await task('simulate',{id:r.id,hypothesis:s.hypothesis}):value==='yes';
  await setReadings([...s.readings,{id:r.id,a:r.a,b:r.b,phase:r.phase,connected,simulated:value==='sim'}]);
}
function selectFile(kind){
  file.accept=kind==='iq-input'?'.csv,text/csv':kind==='bus-readings'?'.csv,.json,text/csv,application/json':['fixed','work-return'].includes(kind)?'.txt,.csv,text/csv':'.json,.net,.enet,.txt,application/json';
  fileAction=kind;file.value='';file.click();
}
async function importFile(f){
  if(!f)return;
  if(f.size>32*1024*1024)throw Error('网页单文件上限 32 MiB，请按子系统拆分');
  const bytes=await f.arrayBuffer(),raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if(fileAction?.startsWith('iq-'))return inspector.load(fileAction,raw);
  if(fileAction==='work-return'){
    if(!job)throw Error('请先载入改线工单');
    job.result=checkReturn(job.order,raw);
    paintOrder(true);
    return;
  }
  if(fileAction==='fixed'){
    s.fixed.observations=readSheet(raw,s.fixed.plan);
    s.fixed.sim=f.name.includes('simulated-');return paintFixed();
  }
  if(fileAction==='bus-readings'&&/\.csv$/i.test(f.name))return bus.importData('bus-sheet',raw);
  const data=parseJSON(raw);
  if(fileAction?.startsWith('link-'))return linker.load(fileAction,data,bytes);
  if(fileAction==='key-data')return keying.importData(data);
  if(fileAction==='bus-kit'||fileAction==='bus-readings')return bus.importData(fileAction,data);
  if(fileAction==='work-load'||fileAction==='project'&&['boardlink-repin/1','boardlink-repin/2'].includes(data.format)){
    job={order:await verifyOrder(data),imported:true};return paintOrder();
  }
  if(fileAction==='draft'){
    const d=s.draft;
    if(!d)throw Error('装配草稿已关闭');
    const parsed=readNetlist(data);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
    const count=Object.keys(d.uploads).length+1,id='upload-'+count;
    d.uploads[id]={label:'网表 '+count,netlist:data,source:{type:'JLCEDA',sha256:hash}};
    d.source=id;d.formName=null;d.selection=[];paintDraft();return;
  }
  if(fileAction==='project'){
    if(data?.format==='boardlink-inspection/1')return inspector.load('iq-archive',raw);
    if(data?.format==='boardlink-link-kit/1')return linker.load('link-open',data,bytes);
    const p=data.project??data;
    if(p.schema===SYSTEM_SCHEMA){
      const sys=normalizeSystem(p);
      Object.assign(s,{sys,variant:'custom',scene:'导入的装配',cable:cablesOf(sys)[0].id,focus:0,baseline:s.comparison??null,prior:null,plan:null,liveRig:null,importRig:true,bindings:{},draft:null,adapterReview:null,restore:null});
      await go('overview');toast('已从配置重新计算整机');return;
    }
    if(p.schema===SCHEMA){
      Object.assign(s,{pair:normalizeProject(p),pairUndo:null,pairId:'custom',pairBefore:null,pairSources:{},pairLive:false});await go('pair');toast('已从配置重新计算双板接线');return;
    }
    throw Error('请选择板间通整机或双板 JSON。JLCEDA 网表请在双板页按 A / B 端导入。');
  }
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  chooseBoard(data,{type:'JLCEDA',sha256:hash},fileAction);
}
function chooseBoard(netlist,source,side,projectId){
  boardInput={parsed:readNetlist(netlist),source,projectId,name:projectId?sourceNames(s.data)[projectId]:'本地接口板'};
  dialog('导入连接器',importBoardView(boardInput,side));
}
async function installBoard(){
  const side=$('[data-control="import-side"]').value,k=side==='a'?'left':'right';
  const b=selectBoard(boardInput.parsed,{ref:$('[data-control="import-ref"]').value,name:$('#importName').value,source:boardInput.source});
  const project={...s.pair,[k]:b,title:'自定义双板接线'};
  if(side==='a'&&!s.pair.wires.some(w=>w.locked))project.wires=makeWires(project.left,project.right);
  const checked=normalizeProject(project);s.pairUndo=null;s.pairBefore=s.pair;s.pair=checked;s.pairId='custom';
  s.pairSources[k]=boardInput.projectId;s.pairLive=false;
  await go('pair');dialog('确认接口声明',boardEditor(b,side),true);
}
async function post(path,body={}){
  const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Boardlink':'local'},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok||data.error)throw Error(data.error??'专业版调用失败');
  return data;
}
let edaTitle='';
function cliProgress(label,detail='等待工程、图页及原理图一致。此操作可能需要几十秒。'){
  s.edaMessage=label;
  dialog(edaTitle,`<div class="loading"><span class="spinner"></span><div><h3>${E(label)}</h3><p class="mt8">${E(detail)}</p></div></div><p class="footnote">只读独立副本。关闭此对话框不会终止正在进行的读取。</p>`);
}
async function edaAction(title,runner){
  if(s.edaBusy)throw Error('正在与专业版通信，请稍候');
  s.edaBusy=true;edaTitle=title;render();
  try{
    await runner();
  }catch(e){
    s.edaMessage=e.message;s.doctor=null;
    dialog('未能完成此次联动',`<div class="message conflict">${E(e.message)}</div><p class="mt">请确认专业版正在运行、工程已保存，且 CLI 与客户端版本匹配。保留上一次有效数据，本次未作为新结果。</p><div class="dialog-actions">${btn('close','返回')}${btn('goto:eda','查看 EDA 联动','chip','primary')}</div>`);
  }finally{s.edaBusy=false;render();}
}
async function readNative(id,extra={}){
  const record=await post('native',{id,schematic:s.sheets[id]||undefined,...extra});
  record.readAt=new Date().toLocaleTimeString('zh-CN',{hour12:false});
  s.doctor={version:record.proof.version,mode:record.proof.mode};
  if(record.adapter)record.adapter.proof=record.proof;
  const previous=pool(s).find(a=>a.id===id);
  if(previous&&previous.projectSha256!==record.source.projectSha256)s.adapterSources[id]={...previous,stale:true};
  s.records[id]=record;
  return record;
}
async function refreshRig(){
  if(s.importRig)return refreshBindings();
  const key=s.importRig?'v2':s.rigVariant;
  const kit=structuredClone(s.data.rig),ids=rigSources(key),proofs={};
  const held=s.sys;
  await edaAction('从专业版读取整机',async()=>{
    for(const [i,id] of ids.entries()){
      cliProgress((i+1)+' / '+ids.length+'　'+sourceNames(s.data)[id],'CLI 打开工程副本 → 提取网表 → 核对摘要 → 重建跨板连接图');
      const r=await readNative(id);
      kit.netlists[id]=r.netlist;kit.sources[id]=r.source.sha256;
      proofs[id]={...r.proof,...r.source};
    }
    if(s.sys!==held)throw Error('读取期间装配已切换，请重新读取当前工况');
    const fresh=assembleRig(kit,key),base=comparisonRig(kit,key);
    if(!s.importRig){
      fresh.harnesses=structuredClone(held.harnesses);
      for(const b of fresh.boards)for(const port of b.ports)for(const p of port.pins){
        const old=held.boards.find(x=>x.id===b.id)?.ports.find(x=>x.ref===port.ref)?.pins.find(x=>x.number===p.number);
        if(old&&old.net===p.net&&old.role===p.role){p.maxMa=old.maxMa;p.drawMa=old.drawMa;}
      }
    }
    const sys=normalizeSystem(fresh),v=inspectSystem(sys);
    Object.assign(s,{sys,baseline:base,focus:0,liveRig:proofs,activeRig:kit,prior:null,plan:null,changeNote:'',importRig:false,adapterReview:null,restore:null,variant:key,rigVariant:key,cable:cablesOf(sys).some(h=>h.id===s.cable)?s.cable:'H2'});
    resetLab();s.edaMessage='本次实读 '+ids.length+' 份工程（含比较版本），重算 '+v.counts.wires+' 芯，发现 '+v.counts.conflict+' 项冲突。';
    await go('overview');toast(s.edaMessage);
  });
}
async function refreshOwnPair(){
  const prior=s.pair,sources={...s.pairSources};
  const keys=['left','right'];
  if(!keys.every(k=>sources[k]&&!sources[k].startsWith('upload-')))
    throw Error('当前双板没有绑定两份专业版工程。请用「两板互联」选择工程，或分别更新 A、B 端网表。');
  await edaAction('重读当前双板',async()=>{
    const changed=structuredClone(prior);
    for(const [i,k] of keys.entries()){
      const b=prior[k],id=sources[k];
      cliProgress((i+1)+' / 2　'+b.name+' · '+b.ref,'仅在所有针号和网络均未变化时保留原声明。');
      const r=await readNative(id),part=readNetlist(r.netlist).components.find(c=>c.ref===b.ref);
      if(!part||part.pins.length!==b.pins.length||!part.pins.every(p=>b.pins.some(t=>t.number===p.number&&t.net===p.net)))
        throw Error(b.ref+' 接口已变化，请重新确认声明。原接线未被替换。');
      changed[k].source=r.source;
    }
    if(s.pair!==prior)throw Error('双板输入已切换，请重试');
    s.pair=normalizeProject(changed);s.pairLive=true;
    await go('pair');toast('已核对两份专业版网表，原有选针和功能声明保持不变');
  });
}
async function refreshPair(){
  if(!Object.hasOwn(s.data.lib.cases,s.pairId))return refreshOwnPair();
  const id=s.pairId;
  const lib=structuredClone(s.data.lib),spec=lib.cases[id],prior=s.pair;
  const ids=[...new Set(['controller',spec.right,spec.baseline].filter(Boolean))];
  await edaAction('从专业版读取双板',async()=>{
    for(const [i,key] of ids.entries()){
      cliProgress((i+1)+' / '+ids.length+'　'+lib.boards[key].name);
      const r=await readNative(key);
      lib.netlists[key]=r.netlist;lib.sources[key]=r.source;
    }
    if(s.pair!==prior)throw Error('读取期间双板输入发生变化，请重试');
    const direct=makeSample(lib,id);
    if(s.pairId===id){
      direct.wires=prior.wires;
      for(const key of ['left','right'])direct[key].pins=direct[key].pins.map(pin=>{
        const old=prior[key].pins.find(x=>x.number===pin.number);
        return old?.net===pin.net?{...old,net:pin.net,number:pin.number}:pin;
      });
    }
    pairFrom(lib,id);s.pair=normalizeProject(direct);s.pairLive=true;
    s.edaMessage='专业版已重读 '+ids.length+' 份工程并按实际网表复查。';
    await go('pair');toast(s.edaMessage);
  });
}
function showFocus(id,ref,number,net){
  if(!id||id.startsWith('upload-'))throw Error('此配置未关联原生工程，可在 EDA 联动页选择本地工程。');
  focusTarget={id,ref,number,net};
  zoomRecord=s.records[id]??offline(id,s);
  dialog('嘉立创 EDA 专业版 · 交叉定位',focusIntro(s,id,ref,number,net),true);
}
async function focusLive(){
  const {id,ref,number,net}=focusTarget;
  await edaAction('专业版原生定位',async()=>{
    cliProgress(sourceNames(s.data)[id]+(ref?'　/　'+ref+'.'+number:''),'校验网络 → 定位图元 → 读取原理图和 PCB 画布 → 详细 DRC');
    const r=await readNative(id,{view:true,ref,number,expectedNet:net});
    s.edaMessage='已从专业版读取 '+sourceNames(s.data)[id]+' 的画布与详细检查。';
    zoomRecord=r;
    dialog('本次 CLI 实读 · '+(ref?ref+'.'+number:'整板画布'),nativeViews(r)+'<div class="dialog-actions">'+btn('open-source:'+id,'查看网表','chip')+btn('close','返回','back','primary')+'</div>',true);
  });
}

async function solve(){
  if(s.solving)return;
  s.solving=true;
  const h=s.cable,sys=s.sys;
  dialog('线束求解 · '+h,busy('按锁定条件遍历 B 端线序，并逐一复查整机…'));
  try{
    const plan=await task('solve',{system:sys,id:h});
    if(s.sys!==sys||h!==s.cable)return;
    s.plan=plan;
    if(modal.open)dialog('最少改线 · '+h,repairView(plan));
  }finally{s.solving=false;}
}
let job;
function paintOrder(bottom=false){
  dialog('改线工单 · '+job.order.harness,orderView(job.order,job),true);
  if(bottom)modal.scrollTop=modal.scrollHeight;
}
async function createOrder(mode){
  const pair=s.page==='pair',current=pair?s.pair:s.sys;
  const before=mode==='after'?(pair?s.pairBefore:s.prior):current;
  if(!before)throw Error('没有可供比对的原装配置');
  let after=current;
  if(mode!=='after'){
    if(pair){
      const fix=suggest(current);
      if(!fix)throw Error('请先核对接口声明，当前没有唯一候选');
      after={...current,wires:fix.wires};
    }else after=applyPlan(current,s.plan);
  }
  const harness=pair?undefined:s.plan?.harness??s.cable;
  const order=await repinOrder(before,after,harness);
  if(current!==(pair?s.pair:s.sys))throw Error('装配已变化，请重新生成');
  job={order,canApply:mode!=='after',pair,source:current};
  paintOrder();
}
let selection,localCandidate,adapterToken=0;
async function chooseAdapter(){
  const token=++adapterToken,sys=s.sys,id=s.cable,records=pool(s);
  selection=null;
  dialog('保留线束 · '+id,busy('反求目标针序，并将各样板接入整机复查…'),true);
  const review=await task('adapters',{system:sys,id,config:{records}});
  if(token!==adapterToken||sys!==s.sys||s.cable!==id||!modal.open)return;
  selection={sys,id,records,review};
  dialog('保留线束 · 选转接板',adapterView(s,review,records),true);
}
function selectedAdapter(){
  if(!selection||selection.sys!==s.sys||selection.id!==s.cable)throw Error('装配已变更，请重新进行选型');
  return selection;
}
async function readAdapter(id){
  const original=s.sys,cable=s.cable,all=id==='all';
  const ids=all?s.data.adapters.map(a=>a.id):[id];
  let done=false;
  await edaAction('转接板 · 原理图与 PCB 一致性核对',async()=>{
    for(const [i,k] of ids.entries()){
      cliProgress((i+1)+' / '+ids.length+'　'+sourceNames(s.data)[k],'独立读取原理图和 PCB 网表，逐针比对网络并获取两项详细检查结果。');
      const r=await readNative(k,{adapter:true});
      if(original!==s.sys||cable!==s.cable)throw Error('读取期间装配已变化，请重新选型');
      s.adapterViews[k]=r;
      if(k.startsWith('local-')){
        localCandidate={...r.adapter,input:s.adapterSources[k]?.input};
        const ports=portConfirmation(localCandidate);
        dialog('核对转接板接入方向',ports);return;
      }
      s.adapterSources[k]=r.adapter;
    }
    s.edaMessage='已实读 '+ids.length+' 份转接板，按新网表复查。';
    done=true;
  });
  if(done)await chooseAdapter();
}
async function chooseLocalAdapter(){
  let id;
  await edaAction('载入本地转接板',async()=>{
    cliProgress('选择本地 .eprj3 工程','仅在本机读取独立副本，随后核对两个端口的方向。');
    const r=await post('pick');
    if(!r.cancelled){s.data.local.push(r.entry);s.localAdapter=id=r.entry.id;}
    else id=null;
  });
  if(id)await readAdapter(id);
  else if(id===null)await chooseAdapter();
}
function applyAdapter(index){
  const {sys,id,records,review}=selectedAdapter(),record=records[index];
  if(!record||!review.accepted.includes(record.id)||pool(s).find(a=>a.id===record.id)!==record){
    throw Error('所选转接板没有最新的通过记录，请重新核对');
  }
  const m=insertAdapter(sys,id,record);
  if(m.current.status!=='pass'||!m.lockedPreserved)throw Error('插入复查未通过，原装配保持不变');
  const keys=['variant','scene','importRig','bindings','baseline','liveRig','adapterReview','cable','rigVariant','prior','changeNote'];
  const restore=Object.fromEntries(keys.map(k=>[k,s[k]]));
  const bindings={...(s.importRig?s.bindings:boardIds(s.rigVariant)),[m.board]:record.id};
  const applied={adapter:m.adapter,board:m.board,mating:m.mating,oldTarget:m.oldTarget,order:m.order,paths:m.paths,lockedPreserved:true};
  const proof=record.live?{...record.proof,sha256:record.sha256,projectSha256:record.projectSha256}:null;
  const liveRig=s.liveRig&&proof?{...s.liveRig,[m.board]:proof}:null;
  const adapterReview={...review,applied,assemblyProofs:s.liveRig??{},original:sys};
  Object.assign(s,{restore,sys:m.project,prior:sys,bindings,adapterReview,variant:'custom',importRig:true,
    liveRig,scene:'保留 '+id+' · '+record.name,plan:null,draft:null,focus:0,
    changeNote:'已插入 '+record.name+'，原线束及端子锁定均未改变'});
  close();render();toast('已复查整机，未写回原工程');window.scrollTo(0,0);
}
function handleLock(cmd,i,node){
  const select=$('[data-control="hwire:'+i+'"]');
  if(cmd==='lock'){select.disabled=node.checked;return;}
  const other=all('select[data-control^="hwire:"]').find(x=>x!==select&&select.value&&x.value===select.value);
  if(other?.disabled){select.value=select.dataset.last;throw Error('所选针号已被锁定，请先解锁对应线芯');}
  if(other){other.value=select.dataset.last;other.dataset.last=other.value;}
  select.dataset.last=select.value;
}
async function saveCable(run){
  const sys=structuredClone(s.sys),h=sys.harnesses.find(x=>x.id===s.cable);
  h.wires.forEach((w,i)=>{
    w.b=$('[data-control="hwire:'+i+'"]').value||null;
    w.locked=$('[data-control="lock:'+i+'"]').checked;
  });
  changeRig(sys,'已更新 '+h.id+' 的接线与锁定条件');
  if(run)await solve();
}
function saveBudget(){
  const sys=structuredClone(s.sys);
  const inputs=new Map(all('[data-current]').map(n=>[n.dataset.current,n]));
  for(const b of sys.boards)for(const port of b.ports)for(const p of port.pins){
    const n=inputs.get(b.id+'/'+port.ref+'.'+p.number);
    if(!n)continue;
    if(!n.validity.valid)throw Error('电流必须为非负数');
    p[p.role==='supply'?'maxMa':'drawMa']=n.value===''?null:n.valueAsNumber;
  }
  changeRig(sys,'已按新负载重新检查供电预算');
}
function paintFixed(keepPosition=false){
  const top=modal.scrollTop,sheet=$('#sheet-stack')?.scrollTop;
  dialog('固定测点表 · 检错与纠错',fixedView(s.fixed),true);
  if(keepPosition){modal.scrollTop=top;$('#sheet-stack').scrollTop=sheet??0;}
}
async function prepareFixed(distance=3){
  dialog('固定测点表',busy('缩减假设对，逐组求解多重覆盖…'),true);
  const token=s.labToken;
  const plan=await task('fixed',{system:s.lab,config:{...s.config,distance}});
  if(token!==s.labToken||!modal.open)return;
  s.fixed={plan,hypothesis:plan.hypotheses.includes(s.hypothesis)?s.hypothesis:plan.hypotheses[0],
    observations:blank(plan),sim:false,flipAt:plan.total?String(Math.min(17,plan.total)):''};
  paintFixed();
}
async function refreshBindings(){
  const bound=Object.entries(s.bindings??{}).filter(([,k])=>k&&!k.startsWith('upload-'));
  if(!bound.length)throw Error('当前配置没有绑定可重读工程');
  const original=s.sys,proofs=Object.create(null),updates=Object.create(null);
  await edaAction('从专业版重读已绑定工程',async()=>{
    const cache=new Map();
    for(const [i,[unit,id]] of bound.entries()){
      cliProgress((i+1)+' / '+bound.length+'　'+unit,'核对实际位号、针号和网名是否仍与当前声明对应。');
      const adapter=pool(s).find(a=>a.id===id);
      if(!cache.has(id))cache.set(id,await readNative(id,{adapter:!!adapter}));
      const r=cache.get(id);
      if(adapter){
        const recheck={...r.adapter,input:adapter.input,output:adapter.output};
        inspectAdapter(recheck);
        s.adapterSources[id]=recheck;s.adapterViews[id]=r;
      }
      updates[unit]={netlist:r.netlist,sha256:r.source.sha256};
      proofs[unit]={...r.proof,...r.source};
    }
    if(s.sys!==original)throw Error('读取过程中系统输入已变更，请重试');
    const {project}=patchAssembly(original,updates);
    Object.assign(s,{sys:project,liveRig:proofs,focus:0,plan:null,draft:null});
    if(s.adapterReview){
      const applied=s.adapterReview.applied;
      const a=pool(s).find(a=>a.id===applied.adapter);
      if(!a||a.stale||!a.live)s.adapterReview=null;
      else{
        const original=s.adapterReview.original;
        const newCheck=await task('adapters',{system:original,id:s.adapterReview.harness,config:{records:pool(s)}});
        s.adapterReview={...newCheck,original,applied,assemblyProofs:proofs};
      }
    }
    s.edaMessage='已核验 '+bound.length+' / '+project.boards.length+' 块板，保留未绑定板的配置。';
    close();toast(s.edaMessage);
  });
}
function paintDraft(keep=false){
  const top=modal.scrollTop;
  dialog('组建整机 · 工作草稿',draftView(s,s.draft),true);
  if(keep)modal.scrollTop=top;
}
function rememberDraft(){
  const d=s.draft;
  if(d.step==='boards'&&$('#draft-title')){
    d.system.title=$('#draft-title').value.trim();
    d.formName=$('#draft-name').value;d.formId=$('#draft-id').value;
  }
  if(d.step==='pins')savePort(d,modal);
}
function editDraft(op,v){
  if(op==='builder'){
    s.draft=createDraft(s);s.draft.uploads={...s.uploads};paintDraft();return;
  }
  const d=s.draft;
  if(!d)throw Error('请重新打开整机工作草稿');
  const info=d.system;
  rememberDraft();
  if(op==='draft-tab')d.step=v;
  else if(op==='draft-empty'){const fresh=createDraft(s,true);fresh.uploads=d.uploads;s.draft=fresh;}
  else if(op==='draft-upload')return selectFile('draft');
  else if(op==='draft-add')addBoard(s,d,modal);
  else if(op==='draft-save-pins'){toast('本端口已保存到装配草稿');}
  else if(op==='draft-rebind'){
    const b=info.boards[Number(v)];d.editing=b.id;d.source=d.bindings[b.id]??d.source;d.selection=b.ports.map(p=>p.ref);
  }else if(op==='draft-cancel-edit'){
    d.editing=null;d.formName=null;d.formId=null;d.selection=[];
  }else if(op==='draft-exclude'){
    const b=info.boards[Number(v)];
    if(info.harnesses.some(h=>[h.from,h.to].some(k=>k.startsWith(b.id+'/'))))throw Error('请先在连接线束页将该板占用的线束移出草稿');
    info.boards.splice(Number(v),1);delete d.bindings[b.id];d.editing=null;d.formId=null;d.formName=null;d.selection=[];
  }else if(op==='draft-connect')connectDraft(d,modal);
  else if(op==='draft-disconnect')info.harnesses.splice(Number(v),1);
  else if(op==='draft-apply'){
    const sys=normalizeSystem(info);
    Object.assign(s,{sys,cable:cablesOf(sys)[0].id,focus:0,bindings:d.bindings,uploads:d.uploads,variant:'custom',scene:'自定义装配',
      importRig:true,prior:null,plan:null,baseline:s.comparison??null,liveRig:null,draft:null,adapterReview:null,restore:null});
    close();render();toast('已载入装配。导出整机配置可保存本次修改。');return;
  }
  paintDraft();
}
const inspector=inspectionActions({s,render,go,dialog,modal,close,toast,selectFile,getOrder:()=>job,setOrder:o=>{job=o;paintOrder();},problem});
const linker=connectActions({s,go,task,modal,dialog,close,render,toast,edaAction,cliProgress,readNative,post,selectFile,showFocus});
const resilience=resilienceActions({s,dialog,task,modal});
const power=powerActions({s,dialog,task,modal,go,render,toast,close,edaAction,cliProgress,readNative,showFocus});
const keying=keyActions({s,dialog,task,modal,go,render,toast,close,edaAction,cliProgress,post,selectFile,showFocus,toPower:power.fromKeys});
const bus=busActions({s,dialog,task,modal,go,render,toast,close,edaAction,cliProgress,readNative,showFocus,
  selectFile,toPower:power.fromBus});
const design=designActions({s,dialog,task,post,modal,render,toast,zoom:r=>zoomRecord=r,
  apply:chosen=>{selection=chosen;return applyAdapter(0);}});
async function action(key){
  const [op,v,k]=key.split(':'),rest=key.slice(op.length+1);
  if(op.startsWith('iq-'))return inspector.act(op,v,k);
  if(op.startsWith('link-'))return linker.act(op,v,k);
  if(op.startsWith('design-'))return design(op,v);
  if(op.startsWith('res-'))return resilience(op,v);
  if(op.startsWith('pwr-'))return power.act(op,v,k);
  if(op.startsWith('key-'))return keying.act(op,v,k);
  if(op.startsWith('bus-'))return bus.act(op,v,k);
  if(op==='builder'||op.startsWith('draft-'))return editDraft(op,v);
  switch(op){
    case 'work-order':return createOrder(v);
    case 'work-load':return selectFile('work-load');
    case 'work-return':return selectFile('work-return');
    case 'work-file':return saveFile(orderFile(job.order,v,job.result));
    case 'work-apply':{
      if(!job?.canApply||job.source!==(job.pair?s.pair:s.sys))throw Error('工单已失效，请重新生成');
      const o=await verifyOrder(job.order);
      job.canApply=false;
      if(job.pair)return setPair(o.project,'已按改线工单复查配置，实物待测');
      return changeRig(o.project,o.harness+' 已按工单调整 '+o.moved+' 个端子，实物待测',true);
    }
    case 'adapters':return chooseAdapter();
    case 'adapter-details':return dialog('转接前后逐针核对',adapterConnections(s.adapterReview),true);
    case 'adapter-apply':return applyAdapter(Number(v));
    case 'adapter-pick':return chooseLocalAdapter();
    case 'adapter-local':return readAdapter($('[data-control="adapter-source"]').value);
    case 'adapter-read':return readAdapter(v);
    case 'adapter-export':{
      const {review}=selectedAdapter();
      return saveFile({id:'adapters.json',text:()=>JSON.stringify(review,null,2)+'\n'});
    }
    case 'adapter-ports':{
      localCandidate=s.adapterSources[v];return dialog('核对转接板接入方向',portConfirmation(localCandidate));
    }
    case 'adapter-confirm':{
      if(localCandidate?.id!==v)throw Error('请重新选择转接板');
      s.adapterSources[v]=confirmPorts(localCandidate,modal);return chooseAdapter();
    }
    case 'adapter-canvas':{
      const r=selectedAdapter().records[Number(v)];
      zoomRecord=s.adapterViews[r.id]??offline(r.id,s);
      return dialog(r.name+' · 专业版画布',nativeViews(zoomRecord)+'<div class="dialog-actions">'+btn('adapters','返回选型','back','primary')+'</div>',true);
    }
    case 'fixed':return s.fixed?paintFixed():prepareFixed();
    case 'fixed-sim':simulateFixed(s.fixed);return paintFixed();
    case 'fixed-csv':return exportFixed(s.fixed,true);
    case 'fixed-export':return exportFixed(s.fixed,false);
    case 'fixed-import':return selectFile('fixed');
    case 'fixed-clear':s.fixed.observations=blank(s.fixed.plan);s.fixed.sim=false;return paintFixed();
    case 'fixed-paste':s.fixed.observations=readSheet($('#bits').value,s.fixed.plan);s.fixed.sim=false;return paintFixed();
    case 'goto':return go(v);
    case 'close':return close();
    case 'help':return dialog('板间通 · 使用帮助',help);
    case 'import':return selectFile('project');
    case 'exports':exportFiles=reportFiles(s);return dialog('导出到本机',exportsView(exportFiles));
    case 'download':saveFile(exportFiles[Number(v)]);return;
    case 'issue':s.focus=Number(v);close();render();return;
    case 'findings':return dialog('整机检查明细',listIssues(s));
    case 'affected':return dialog('整个受影响的网络',impact(s));
    case 'edit-rig':return dialog('装配参数',editRig(s));
    case 'cable':{
      const h=s.sys.harnesses.find(x=>x.id===v);
      if(h?.kind==='mating')return dialog('固定插合 · '+v,matingView(s,h));
      if(!h)throw Error('线束不存在');
      if(s.cable!==v)s.plan=null;
      s.cable=v;render();return dialog('编辑线束 · '+v,cableEditor(s));
    }
    case 'save-cable':return saveCable(false);
    case 'save-solve':return saveCable(true);
    case 'budget':return dialog('共享供电预算',loadEditor(s));
    case 'save-budget':return saveBudget();
    case 'solve':return solve();
    case 'apply-repair':return changeRig(applyPlan(s.sys,s.plan),s.plan.harness+' 已移动 '+s.plan.minMoves+' 个端子，整机已复查',true);
    case 'undo-rig':if(s.prior){
      Object.assign(s,{sys:s.prior,prior:null,plan:null,focus:0,adapterReview:null},s.restore??{});
      s.restore=null;render();toast('已恢复调整前的装配');
    }return;
    case 'save-rig-base':s.comparison=structuredClone(s.sys);s.baseline=s.comparison;render();toast('已保存本次页面内的比较基准，导入同线束配置后可比较');return;
    case 'view-board':{
      const id=s.importRig?s.bindings?.[v]:boardIds(s.rigVariant)[v];
      return showFocus(id);
    }
    case 'pin':{
      const p=inspectSystem(s.sys).pins[rest];
      if(!p)throw Error('针脚不在当前装配中');
      const id=s.importRig?s.bindings?.[p.unit]:boardIds(s.rigVariant)[p.unit];
      if(!id||id.startsWith('upload-')){
        return dialog('针脚声明','<h3>'+E(p.id)+'</h3><p>'+E(p.board+' · '+p.net+' · '+p.role)+'</p><div class="message mt">导入的配置未绑定工程。可在 EDA 联动页选择相应工程再定位。</div>');
      }
      return showFocus(id,p.ref,p.number,p.net);
    }
    case 'straight':case 'reverse':case 'empty':{
      const wires=makeWires(s.pair.left,s.pair.right,op);
      for(const w of wires){
        const prior=s.pair.wires.find(row=>row.a===w.a);
        if(prior?.locked){w.id=prior.id;w.locked=true;}
      }
      return setPair({...s.pair,wires});
    }
    case 'pair-fix':{
      const recommendation=suggest(s.pair);if(!recommendation)throw Error('当前条件没有唯一可用的建议');
      return setPair({...s.pair,wires:recommendation.wires},'已应用唯一候选并重新检查');
    }
    case 'save-board':{
      const side=v==='a'?'left':'right';
      const board=readBoard(modal,s.pair[side]);
      return setPair({...s.pair,[side]:board},'接口声明已更新');
    }
    case 'edit-a':case 'edit-b':return dialog('编辑 '+op.at(-1).toUpperCase()+' 端声明',boardEditor(s.pair[op==='edit-a'?'left':'right'],op.at(-1)),true);
    case 'net-a':case 'net-b':return selectFile(op.at(-1));
    case 'choose-connector':return installBoard();
    case 'sensor-range':{
      dialog('核对传感器输入电压',boardEditor(s.pair.right,'b'),true);
      const tr=$('[data-decl="0"]');
      tr.querySelector('[data-field="low"]').value='4.75';
      tr.querySelector('[data-field="high"]').value='5.25';
      tr.querySelector('[data-field="low"]').focus();return;
    }
    case 'sel-open':{
      const wires=structuredClone(s.pair.wires);
      for(const w of wires)if(w.b==='4')w.b=null;
      return setPair({...s.pair,wires},'已取消 SEL 接线。请核对剩余输入额定值。');
    }
    case 'all-pins':return dialog('接口声明与来源',boardInfo(s),true);
    case 'pair-pin':{
      const b=s.pair[v],pin=b.pins[Number(k)];
      return showFocus(s.pairSources[v],b.ref,pin.number,pin.net);
    }
    case 'pair-base':return setPair({...s.pair,baseline:{left:s.pair.left,right:s.pair.right}},'已保存当前版本的两块板，继续更换网表即可比较');
    case 'undo-pair':if(s.pairUndo){Object.assign(s,s.pairUndo,{pairUndo:null});render();toast('已恢复载入前的双板与来源');return;}if(s.pairBefore){s.pair=s.pairBefore;s.pairBefore=null;s.pairSources={};s.pairLive=false;render();toast('已撤回上一次调整');}return;
    case 'row':s.row=rest;render();all('[data-row]').find(n=>n.dataset.row===rest)?.scrollIntoView({block:'center'});return;
    case 'constraints':return dialog('设置可接触条件',constraints(s));
    case 'save-constraints':{
      const checked=kind=>all('[data-constraint="'+kind+'"]:checked').map(n=>n.value);
      const kinds=checked('kinds');if(!kinds.length)throw Error('请至少选择一类故障');
      s.config={hidden:checked('hidden'),forbidden:checked('forbidden'),kinds,intactOnly:checked('intactOnly').length>0};
      close();return labRun();
    }
    case 'reset-lab':resetLab();return labRun();
    case 'replays':case 'enumeration':case 'ambiguity':case 'candidates':return dialog(({replays:'逐项回放',enumeration:'拆接配置穷举表',ambiguity:'原装不可区分组',candidates:'当前候选'})[op],labDetail(s,op),true);
    case 'reading':return takeReading(v);
    case 'simulate':return takeReading('sim');
    case 'replay':return replay(s.hypothesis);
    case 'replay-case':return replay(s.diag.verify.details[Number(v)].id);
    case 'restart-read':return setReadings([]);
    case 'undo-read':return setReadings(s.readings.slice(0,-1));
    case 'flip':{
      const reads=structuredClone(s.readings),r=reads[Number(v)];r.connected=!r.connected;r.simulated=false;return setReadings(reads);
    }
    case 'show-topology':s.batchFilter='same';render();return scrollToSection('#mutations');
    case 'mutation':{
      const item=s.batch.cases[Number(v)],sys=reproduceMutation(s.lab,item);
      const fromCurrent=s.labSource==='current';
      Object.assign(s,{sys,baseline:s.lab,prior:s.lab,focus:0,variant:'custom',scene:item.id,cable:item.harness,plan:null,changeNote:'重放 '+item.id,
        liveRig:fromCurrent?s.liveRig:null,importRig:fromCurrent&&s.importRig,rigVariant:fromCurrent?s.rigVariant:'v1',adapterReview:null,restore:null});
      return go('overview');
    }
    case 'add-project':return dialog('使用自己的工程',projects(s.data.canPick));
    case 'picker':return edaAction('授权本地工程',async()=>{
      cliProgress('请在系统窗口中选择 .eprj3 索引','选择后，工程仅在当前本机服务中可用。');
      const r=await post('pick');close();
      if(r.cancelled){s.edaMessage='未选择工程';return;}
      s.data.local.push(r.entry);s.source=r.entry.id;s.edaMessage='已添加 '+r.entry.label+'。选择「读取工程与画布」开始。';
    });
    case 'doctor':return edaAction('检测 CLI',async()=>{
      cliProgress('正在检查专业版客户端','核对桥接连接、版本与运行模式，不更改客户端设置。');
      s.doctor=await post('doctor');s.edaMessage='已连接嘉立创 EDA 专业版 '+s.doctor.version+'，当前模式 '+s.doctor.mode+'。';
      close();toast(s.edaMessage);
    });
    case 'refresh-rig':return refreshRig();
    case 'refresh-pair':return refreshPair();
    case 'open-source':s.source=v;return go('eda');
    case 'source':s.source=v;render();return;
    case 'read-single':{
      const id=s.source;
      if($('#sheet'))s.sheets[id]=$('#sheet').value.trim();
      return edaAction('读取工程与画布',async()=>{
        cliProgress(sourceNames(s.data)[id],'正在等待专业版导出实际网表、原生画布和详细检查结果。');
        const r=await readNative(id,{view:true});
        s.edaMessage='本次从专业版读取 '+readNetlist(r.netlist).components.length+' 个器件。源工程摘要一致，专用会话已关闭。';
        close();toast(s.edaMessage);
      });
    }
    case 'use-net':{
      const id=s.source,r=s.records[id]??offline(id,s),source=r.source??s.data.lib.sources[id]??{type:'JLCEDA',sha256:s.data.rig.sources[id]};
      return chooseBoard(r.netlist,source,'a',id);
    }
    case 'native-pin':{
      const id=s.source,r=s.records[id]??offline(id,s),comp=readNetlist(r.netlist).components[Number(v)],pin=comp.pins[Number(k)];
      focusTarget={id,ref:comp.ref,number:pin.number,net:pin.net};return focusLive();
    }
    case 'focus-live':return focusLive();
    case 'zoom':{
      const r=modal.open?zoomRecord:s.records[s.source]??offline(s.source,s);
      const img=r?.views?.[v];if(!img)return;
      const overlay=document.createElement('dialog');overlay.className='wide';
      overlay.innerHTML='<div class="dialog-head"><h2>'+E(v==='pcb'?'PCB 画布':'原理图画布')+'</h2><button aria-label="关闭大图" class="btn icon-only">'+icon('close')+'</button></div><div class="dialog-body"><img class="zoom-img" src="'+E(img.image)+'" alt="专业版原生画布放大"></div>';
      document.body.append(overlay);overlay.addEventListener('close',()=>overlay.remove(),{once:true});
      overlay.querySelector('button').onclick=()=>overlay.close();overlay.showModal();return;
    }
    default:throw Error('未实现的操作 '+op);
  }
}

async function changed(node){
  const [op,index,sub]=node.dataset.control.split(':'),v=node.value;
  if(op.startsWith('iq-'))return inspector.change(op,v,node);
  if(op.startsWith('link-'))return linker.change(op,index,sub,v,node);
  switch(op){
    case 'pwr-source':return power.select(v);
    case 'key-source':return keying.select(v);
    case 'key-plan':return keying.choose(v);
    case 'key-family':return keying.family(index);
    case 'bus-source':return bus.select(v);
    case 'design-width':return design(op,v);
    case 'design-connector':return design(op,{ref:index,key:sub,value:v});
    case 'draft-source':rememberDraft();s.draft.source=v;s.draft.formName=null;s.draft.selection=[];return paintDraft();
    case 'draft-port':{
      try{savePort(s.draft,modal);}catch(e){node.value=s.draft.currentPort;throw e;}
      s.draft.currentPort=v;return paintDraft();
    }
    case 'draft-role':if(v==='nc')$('[data-control="draft-required:'+index+'"]').value='no';return;
    case 'draft-wire':case 'draft-lock':{
      const h=s.draft.system.harnesses[Number(index)];
      if(op==='draft-lock')h.wires[Number(sub)].locked=node.checked;
      else try{h.wires=swapTarget(h.wires,Number(sub),v);}catch(e){node.value=h.wires[Number(sub)].b??'';throw e;}
      const open=all('#modal details').map(x=>x.open);paintDraft(true);
      all('#modal details').forEach((x,i)=>x.open=open[i]);return;
    }
    case 'distance':return prepareFixed(Number(v));
    case 'fixed-hyp':s.fixed.hypothesis=v;return;
    case 'fixed-val':{
      const f=s.fixed,bits=[...f.observations];bits[Number(index)]=v;f.observations=bits.join('');return paintFixed(true);
    }
    case 'scene':
      if(v==='custom')return;
      rigFrom(s.data.rig,v);
      if(s.comparison)s.baseline=s.comparison;
      render();return;
    case 'pair-sample':if(v!=='custom'){pairFrom(s.data.lib,v);render();}return;
    case 'cable':s.cable=v;s.plan=null;render();return;
    case 'hwire':case 'lock':return handleLock(op,index,node);
    case 'wire':return setPair({...s.pair,wires:swapTarget(s.pair.wires,Number(index),v)});
    case 'hypothesis':s.hypothesis=v;return setReadings([]);
    case 'batch-filter':s.batchFilter=v;render();return;
    case 'lab-source':s.labSource=v;resetLab();return labRun();
    case 'role':{
      if(v==='nc')$('[data-control="required:'+index+'"]').value='no';
      return;
    }
  }
}
document.addEventListener('click',e=>{
  const control=e.target.closest('[data-act]');
  if(!control||control.disabled)return;
  action(control.dataset.act).catch(problem);
});
document.addEventListener('keydown',e=>{
  if((e.key==='Enter'||e.key===' ')&&e.target.matches('svg [data-act]')){
    e.preventDefault();action(e.target.dataset.act).catch(problem);
  }
});
document.addEventListener('change',e=>{
  if(e.target.matches('[data-control]'))changed(e.target).catch(problem);
  if(e.target===file)importFile(file.files[0]).catch(problem);
});
document.addEventListener('input',e=>{
  if(e.target.id==='iq-unit'&&s.inspection)s.inspection.inputUnit=e.target.value;
  if(e.target.dataset.lcSheet&&s.connect)s.sheets[s.connect.ids[e.target.dataset.lcSheet]]=e.target.value.trim();
  if(e.target.id==='sheet')s.sheets[s.source]=e.target.value.trim();
  if(e.target.id==='flipAt'&&s.fixed)s.fixed.flipAt=e.target.value;
});
modal.addEventListener('click',e=>{if(e.target===modal){
  const r=modal.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
}});
try{
  const res=await fetch('/api/data');if(!res.ok)throw Error('本地数据加载失败，请检查服务');
  s.data=await res.json();
  rigFrom(s.data.rig,'v2');pairFrom(s.data.lib,'C04');resetLab();
  const page=location.hash.slice(1);await go(activeKey(page)?page:'overview');
}catch(e){app.innerHTML='<main class="panel fatal"><h1>工作台未能启动</h1><p class="message conflict mt">'+E(e.message)+'</p></main>';console.error(e);}
