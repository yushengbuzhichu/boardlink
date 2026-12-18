import {E,btn,badge,busy,pick,section,stat,icon,compact} from './ui.mjs';
import {saveFile} from './dialogs.mjs';
import {keyText,keySkin,keyTable,keyingFiles,matrixHTML,changeHTML,eventLabel,keyScopeMessage,replayKeyEvent,priorSeats} from '/src/keying-report.mjs';
import {keyScenarios,fieldSeats,fieldModels,powerForSeats} from '/src/keying-field.mjs';
import {keyingSchema} from '/src/keying-sites.mjs';
import {normalizeSystem,SYSTEM_SCHEMA} from '/src/system.mjs';
import {assessBus} from '/src/rs485-review.mjs';
import {parseJSON} from '/src/netlist.mjs';
import {reachForm,readReach,seatForm,readSeat,changeFamily,importForm,portForm,readPorts} from './keying-forms.mjs';

const scenarios={panel:'三路电源 · 共地面板',...keyScenarios};
const labels={'assembly.json':'防错座组合包','system.json':'整机接线','keying.json':'当前选型','report.json':'计算依据','index.html':'打印报告',
  'matrix.csv':'当前矩阵','original-matrix.csv':'原装矩阵','original-keying.json':'原装选型','seats.csv':'端子明细','events.csv':'原装误插重放','changes.csv':'换件工单'};
const tabs={matrix:'插合矩阵',events:'误插后果',parts:'选型与锁定',plan:'换型方案'};
const disabled=x=>x?'disabled':'';
const json=x=>JSON.stringify(x,null,2)+'\n';
const planOf=j=>j.report.search.choices.find(x=>x.id===j.choice);
function summary(j){
  const r=j.report,q=r.search,now=r.current,c=now.counts,old=priorSeats(r).counts;
  return `<div class="stats key-stats">
   ${stat('装配范围',c.seats+' 座',c.reachable+' 个可达错误方向 · '+c.excluded+' 端未纳入')}
   ${stat('可误插的座对',r.applied?old.riskPairs+' → '+c.riskPairs:c.riskPairs+' 对',c.risks+' 个方向可误插 · '+c.blocked+' 个异键阻挡',c.risks?'conflict':c.unknown?'pending':'pass')}
   ${stat('原装误插重放',old.replayed+' / '+old.events+' 项','单只误插和双向互换分别复核',old.replayed<old.events?'pending':'')}
   ${stat(q.exact?'最少仍需隔离':'求解状态',q.minimumPairs===undefined?keyText[q.state]:q.minimumPairs+' 对',
      q.parts===undefined?'请复核约束与计算预算':'换 '+q.parts+' 件 · 成本 '+q.cost+' · 最优 '+q.count+' 种',q.minimumPairs===0?'pass':q.exact?'conflict':'pending')}
  </div>`;
}
function seatView(j){
  const v=j.report.current;
  return `<div class="key-cards">${v.seats.map((s,i)=>{
    const p=j.report.profile.seats[i],warn=!s.fits||!s.permitted,ok=s.board.wireCheck==='dimensions-checked';
    return `<article class="key-card"><div class="row between"><h3>${E(s.port)}</h3>${badge(warn?'conflict':ok?'pass':'pending',!s.fits?'线壳不配套':!s.permitted?'不允许':ok?'尺寸已核对':'线端待核对')}</div>
     <p>${E(s.plug)}　·　${s.board.count} 针　·　${E(s.board.key?s.board.key+' 键 · '+s.board.color:s.board.family)}</p>
     <b>${E(s.board.model)}</b><div class="key-ref">${icon('link',14)} ${E(s.housing)}</div>
     <small>${E(p.contact??'未指定压接件')}　·　AWG ${E(p.awg??'—')}　·　${E(p.od??'—')} mm</small>
     <p>${p.lockBoard?'板座已锁':'板座可换'}　/　${p.lockPlug?'线壳已锁':'线壳可换'}</p>
     <div class="row">${!j.report.applied?btn('key-seat:'+i,'调整此端','edit','sm soft'):''}<a href="${E(s.board.source)}" rel="noopener noreferrer" target="_blank">原厂手册</a></div></article>`;
  }).join('')}</div>`;
}
function eventsView(j){
  const v=priorSeats(j.report),e=v.events[j.event];
  if(!e)return '<p class="key-info">'+E(v.counts.events?'预期插合本身有冲突，不能按已装状态推出误插后果。':'没有确认能插入的错误座。未核实的配对仍须检查。')+'</p>';
  const two=e.kind==='swap',a=v.seats.find(x=>x.port===e.from),b=v.seats.find(x=>x.port===e.to);
  return `<div class="key-replay"><div class="key-options" aria-label="原装误插事件">${v.events.map((x,i)=>
    '<button data-act="key-event:'+i+'" aria-pressed="'+(i===j.event)+'"><small>'+compact(i+1)+'　'+keyText[x.kind]+'</small><b>'+E(x.from+(x.kind==='swap'?' ↔ ':' → ')+x.to)+'</b></button>').join('')}</div>
    <div class="key-effect"><div class="row between"><div class="row"><h3>${E(eventLabel(e))}</h3>${badge(e.status,keyText[e.status])}</div>${btn('key-event-file:'+j.event,'导出此装配','down','sm')}</div>
    <p>${E(a.plug)} 从 ${E(a.port)} 改插 ${E(b.port)}，${E(b.plug)} ${two?'改插 '+E(a.port):'悬空'}。</p>
    <p class="key-lead">${E(e.lead?.detail??'电气模型无法识别该位置差异，仍需检查机械键或通道。')}</p>
    ${e.lead?.path.length?'<h4>原装误插后的针脚路径</h4><div class="key-route">'+e.lead.path.map(pin=>'<b>'+E(pin)+'</b>').join('<span>→</span>')+'</div>':''}
    <p>涉及线芯　${E(e.lead?.wires.join('、')||'无跨板路径')}</p>
    <p>冲突 ${e.conflicts} 项　·　待确认 ${e.pending} 项</p>
    <div class="key-rules">${e.codes.map(t=>'<code>'+E(t)+'</code>').join('')}</div><p class="footnote">${E(keyScopeMessage(j.report))}</p></div></div>`;
}
function planView(j){
  const r=j.report,q=r.search,p=planOf(j);
  const canApply=p&&!r.applied&&p.changes.length>0&&p.status==='pass'&&!p.isolate.length;
  const cLink=j.models&&j.scenario!=='custom'&&p?.changes.some(t=>t.boardChange);
  return `<div class="key-plan">
   ${q.choices.length>1&&!r.applied?'<div class="row"><b>查看并列方案</b>'+pick('key-plan',Object.fromEntries(q.choices.map(t=>[t.id,'方案 '+t.id+' · '+(t.changes.map(x=>x.port).join('、')||'保留原件')])),p.id,'选择方案')+'</div>':''}
   ${!r.applied?q.blocks.map(x=>'<p class="key-stop">'+E(x)+'</p>').join(''):''}
   ${p?changeHTML(p):''}
   <div class="row mt">${canApply?btn('key-apply','采用方案 '+p.id+' 并复查','check','primary'):''}
   ${r.applied?btn('key-undo','恢复原装视图','back'):''}
   ${r.applied&&cLink&&!r.built?btn('key-build','生成并实读改版工程','chip','primary'):''}
   ${r.applied?btn('key-file:changes.csv','下载换件单','down','soft'):''}
   ${j.zip?btn('key-zip','下载完整工程包','down','primary'):''}</div>
   ${r.applied&&!r.built?'<p class="key-info">当前仅更新选型副本。板座和实际线壳都要核对，尚未改变设计文件或实物。</p>':''}
   ${q.plan?.checked?'<details class="mt"><summary>为什么是这个方案</summary><p>先减少已知可误插座对，再按总成本和更换件数择优。单向可达也会约束一对板座。按相邻关系逐座消去变量，最多同时保留 '+q.plan.width+' 个相邻座，检查 '+q.plan.checked+' 个局部赋值。最优方案共 '+E(q.count)+' 种，最多展示 16 种。未核实的配对另列。</p></details>':''}
  </div>`;
}
function editorView(j){
  const d=j.result;
  return d.entries.map((e,i)=>{
    const b=d.report.built.boards[i];
    return `<div class="key-built"><h3>${E(e.station)}　·　${E(b.entry)}</h3><p>专业版 ${E(b.editor)}　·　原理图 DRC ${b.drc.schematic.count}　·　PCB DRC ${b.drc.pcb.count}　·　${b.proof.pads} 焊盘、${b.proof.segments} 段走线与 ${b.proof.vias} 个过孔均保持原几何。</p>
    <div class="key-images">${['schematic','pcb'].map(k=>'<button data-act="key-view:'+i+':'+k+'"><img src="'+E(e[k])+'" alt="'+(k==='pcb'?'新版 PCB':'新版原理图')+'"></button>').join('')}</div>
    <p>目标型号已在双网表核对。用新网表回插三站，极性、供电、测阻和防呆目标均已复核。</p>
    <div class="row">${btn('key-zip','下载完整工程包','down','primary')+btn('open-source:'+e.entry.id,'到 EDA 联动页','chip')}</div>
    <details class="mt"><summary>校验工程包与新工程</summary><p>ZIP　<code>${E(d.archiveSha256)}</code></p><p>原生工程　<code>${E(b.sha256)}</code></p></details></div>`;
  }).join('');
}
function matrixView(j){
  const r=j.report,v=r.current,old=priorSeats(r),q=r.search,p=planOf(j);
  const note=v.mismatched.length?'现有线壳与预期座不匹配　'+v.mismatched.join('、'):v.counts.unknown?'有 '+v.counts.unknown+' 个方向缺少互斥证据，请对照厂家图纸和样件。':
    v.counts.risks?'相同线壳可插入其他座，PCB 上转动 180° 仍无法区分。':'在声明可达范围内，没有发现已知同壳误插。';
  const event=old.events.find(x=>x.lead?.code==='POWER_SHORT')??old.events.find(t=>t.kind==='swap')??old.events[0];
  return `<p class="key-note">${E(note)}</p>${matrixHTML(v)}
    ${r.applied?'<details class="mt"><summary>对比原装矩阵 · 原来有 '+old.counts.risks+' 个错误方向</summary>'+matrixHTML(old)+'</details>':''}
    <div class="key-next">${event?'<div><small>原装误插后果</small><b>'+E(event.from+(event.kind==='swap'?' ↔ ':' → ')+event.to)+'</b><p>'+E(eventLabel(event))+'</p>'+btn('key-event:'+old.events.indexOf(event),'追踪电气路径','arrow','sm soft')+'</div>':''}
    <div><small>${r.built?'已通过专业版实读':r.applied?'目标清单已复查':E(keyText[q.state])}</small>
    <b>${E(q.minimumPairs?'至少还要隔离 '+q.minimumPairs+' 对':p?.changes.length?p.changes.map(t=>t.port).join('、'):'检查装配声明与限制')}</b>
    <p>${E(q.blocks[0]&&!r.applied?q.blocks[0]:p?.changes.length?p.changes.map(t=>t.newModel+' / '+t.newHousing).join('，'):'保留现有座和线壳，核对实际可达范围。')}</p>
    ${btn(r.built?'key-tab:editor':'key-tab:plan',r.built?'查看专业版工程':'核对换型方案',r.built?'chip':'arrow','sm primary')}</div></div>`;
}
export function keyPage(s){
  const j=s.keying;
  if(!j?.report)return busy('正在核对端子与误插路径…');
  const r=j.report,v=r.current,states=j.scenario==='custom'?{custom:'当前自定义装配',...scenarios}:scenarios;
  const content={matrix:matrixView,events:eventsView,parts:seatView,plan:planView,editor:editorView}[j.tab];
  const desc={matrix:'按行查看每只插头。列为可插入的板座。',events:'复现错误插接后重新计算整机连通。',parts:'锁定既有物料，按同系列机械键选择替代件。',plan:'任何目标清单都需要核对实物与压接。',editor:'改版保存为独立工程，未覆盖原件。'};
  const names={...tabs,...(r.built?{editor:'原生改版'}:{})};
  const source=r.built?'专业版回读 · 目标工程':j.models?'三站原理图网表 · 线壳与可达性为示例声明':j.scenario==='panel'?'电气声明示例 · 未做实物测量':'自定义装配 · 本机核对';
  return `<style>${keySkin}</style><div class="key-app"><div class="heading"><div><span class="eyebrow">多座防呆　 /　${source}</span>
    <div class="row tight"><h1>端子防错座</h1>${badge(r.status,r.applied?'目标选型通过':keyText[r.status])}</div></div>
    <div class="row end">${pick('key-source',states,j.scenario,'端子应用场景')+btn('key-reach','可达范围','link','',disabled(r.applied))+btn('key-data','输入数据','file')+btn('key-export','导出','down','primary')}</div></div>
    ${summary(j)}
    <div class="row between key-title"><h3>${E(r.title)}${j.edited?' · 已手动调整':''}</h3>
    <div class="row">${j.models?btn('key-power','复核触点电流','bolt','sm soft'):''}${badge(v.electrical.status,'预期接线 · '+keyText[v.electrical.status])}${r.applied?btn('key-undo','恢复原装视图','back','sm'):''}</div></div>
    <div class="bus-tabs">${Object.entries(names).map(([k,t])=>'<button data-act="key-tab:'+k+'" aria-pressed="'+(k===j.tab)+'">'+t+'</button>').join('')}</div>
    <section class="panel key-page" id="keys-detail">${section(names[j.tab],desc[j.tab],j.tab==='matrix'?btn('key-tab:parts','查看端子','gear','sm soft'):'')}
     ${content(j)}</section><p class="footnote mt">${E(r.scope)}</p></div>`;
}

function exportSet(j){
  const r=j.report,files=keyingFiles(r);
  files['assembly.json']=json({project:r.project,profile:r.profile});
  if(r.built){
    // A standalone report downloaded outside the ZIP keeps both editor views.
    for(const [i,b] of r.built.boards.entries())for(const k of ['schematic','pcb']){
      files['index.html']=files['index.html'].replace('src="'+b[k]+'"','src="'+j.result.entries[i][k]+'"');
    }
  }
  return files;
}
export function keyActions(ctx){
  const {s,modal,dialog,close,render,task,selectFile,toast,post,edaAction,cliProgress}=ctx;
  let serial=0,ports;
  const guard=()=>{
    if(s.page!=='keying'||!s.keying||s.edaBusy||s.keying.busy)throw Error('正在复核，请稍候');
  };
  async function load(seed,{inside=false,reset=false,choice}={}){
    const token=++serial,prev=s.keying,button=inside?modal.querySelector('.dialog-actions .primary'):null;
    if(prev)prev.busy=true;
    if(button)button.disabled=true;
    try{
      const report=await task('keying',{system:seed.project,config:{profile:seed.profile,models:seed.models,choice}});
      if(token!==serial||s.page!=='keying'||inside&&(!modal.open||button&&!button.isConnected))return;
      s.keying={...seed,busy:false,report,profile:report.originalProfile??report.profile,project:report.project,event:0,
        tab:seed.tab??'matrix',choice:choice??1,result:null,zip:null};
      close();render();if(reset)window.scrollTo(0,0);
    }finally{if(prev)prev.busy=false;if(button?.isConnected)button.disabled=false;}
  }
  async function select(scenario){
    if(s.edaBusy){render();throw Error('请等待实读结束再切换场景');}
    if(scenario==='custom')return render();
    if(scenario==='panel')return load({scenario,project:s.data.panel.system,profile:s.data.panel.keys},{reset:true});
    const bus=assessBus(s.data.bus.kit).current.bus;
    return load({scenario,project:bus.project,profile:fieldSeats(bus,scenario),models:fieldModels(bus)},{reset:true});
  }
  function enter(){
    if(s.keying?.report)return render();
    render();return select('panel');
  }
  function choose(v){
    guard();const j=s.keying;
    if(!j.report.search.choices.some(x=>x.id===Number(v)))throw Error('方案不存在');
    j.choice=Number(v);render();
  }
  function family(i){guard();return changeFamily(s.keying.profile,modal,i);}
  const tab=(j,k)=>{
    if(!Object.hasOwn(tabs,k)&&!(k==='editor'&&j.result))throw Error('未知防呆视图');
    j.tab=k;render();
    const nav=document.querySelector('.key-app .bus-tabs');
    if(nav.getBoundingClientRect().top<0||nav.getBoundingClientRect().top>innerHeight*.65)nav.scrollIntoView({block:'start'});
  };
  async function importData(raw){
    guard();
    const project=raw?.schema===keyingSchema?s.keying.project:raw?.project??raw;
    const profile=raw?.schema===keyingSchema?raw:raw?.profile;
    if(project?.schema!==SYSTEM_SCHEMA)throw Error('请选择整机清单、配对清单或防错座组合包');
    if(!profile){
      ports=normalizeSystem(project);
      return dialog('选择要检查的端子',portForm(ports),true);
    }
    return load({scenario:'custom',project:normalizeSystem(project),profile},{reset:true,inside:modal.open});
  }
  function exportFile(name,text){return saveFile({id:name,text:()=>text});}
  async function build(j){
    if(!j.models||!j.report.applied||j.report.built||!planOf(j)?.changes.some(x=>x.boardChange))throw Error('未选定可生成新版的板座方案');
    await edaAction('三站换型 · 嘉立创 EDA 专业版',async()=>{
      cliProgress('重读原装三站，生成并复核目标工程','依次检查原工程、机械键和孔位。仅对换型板生成独立副本，复核双网表、双 DRC、原有布线和供电。');
      const x=await post('keying',{profile:j.profile,id:j.choice});
      const bytes=Uint8Array.from(atob(x.archive),v=>v.charCodeAt(0));
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
      if(x.archiveSha256!==hash||x.report?.status!=='pass'||!x.report?.built||!x.entries.length||
        JSON.stringify(x.report.profile)!==JSON.stringify(j.report.profile))throw Error('工程包摘要或实际选型与当前预览不同');
      if(s.keying!==j)throw Error('当前装配已切换，未沿用本次结果');
      for(const e of x.entries)s.data.local.push(e.entry);
      j.zip=bytes;j.result=x;j.report=x.report;j.tab='editor';
      const proof=Object.values(x.report.nativeProofs)[0];s.doctor={mode:proof.mode,version:proof.version};
      close();s.edaMessage='端子改版已复核，可下载完整工程包';toast(s.edaMessage);
    });
  }
  async function act(op,v,k){
    guard();const j=s.keying,r=j.report,i=Number(v);
    if(op==='key-power'&&j.models){
      const stage=r.built?'已回读的改版工程':r.applied?'选型副本，尚未改动原生工程':'原装网表';
      return dialog('从端子选型复核触点电流',`<p>${E(stage)}。移交 ${r.current.seats.length} 个板座、压接件、线规和外径。按 18 m 与 32 m 两段的供电配置，分别模拟 8 个单断。</p>
        <label class="field mt">额定值使用比例 %<input id="key-current-pct" type="number" min="0" max="100" step="any" placeholder="按设计要求填写"></label>
        <p class="footnote mt8">数值由设计者给出，可在供电复核中逐端调整。未改变机械防呆结论，未做实物通流或温升试验。</p>
        <div class="dialog-actions">${btn('close','取消')}${btn('key-power-run','带入选型并复算','bolt','primary')}</div>`);
    }
    if(op==='key-power-run'&&j.models){
      const pct=modal.querySelector('#key-current-pct').valueAsNumber;
      const preview=r.applied&&!r.built,models=r.built?.models??(preview?undefined:j.models);
      const profile=powerForSeats(r.project,r.profile,s.data.bus.kit.power,pct,models);
      const links=preview?{}:{...s.data.bus.stationIds};
      for(const e of j.result?.entries??[])links[e.station]=e.entry.id;
      const boundModels=Object.fromEntries(r.current.seats.map(t=>[t.port,t.board.model]));
      const origin=r.built?'已回读改版 · 线材按声明':preview?'换型预览 · 未变更工程':'原装网表 · 线材按声明';
      close();return ctx.toPower({system:r.project,profile,links,origin,boundModels,expectedSources:r.built?.sources});
    }
    if(op==='key-tab')return tab(j,v);
    if(op==='key-event'){
      if(!priorSeats(r).events[i])throw Error('无此误插事件');
      const from=j.tab;j.event=i;
      if(from==='events'){
        const area=document.querySelector('.key-options'),y=area.scrollTop;
        render();document.querySelector('.key-options').scrollTop=y;
      }else tab(j,'events');
      return;
    }
    if(op==='key-event-file')return exportFile('misplug-'+compact(i+1)+'.json',json(replayKeyEvent(r,i).project));
    if(op==='key-data')return dialog('防错座输入与自有工程',importForm(j),true);
    if(op==='key-use')return importData(parseJSON(modal.querySelector('#key-json').value,'防错座组合包'));
    if(op==='key-import')return selectFile('key-data');
    if(op==='key-system')return importData(s.sys);
    if(op==='key-ports-save')return importData(readPorts(ports,modal));
    if(op==='key-apply'){
      if(r.applied)throw Error('请先恢复原装');
      return load({...j,tab:'matrix'},{choice:j.choice,reset:true});
    }
    if(op==='key-undo')return load({...j,tab:'matrix'},{reset:true});
    if(op==='key-build')return build(j);
    if(op==='key-view'){
      if(!['pcb','schematic'].includes(k)||!j.result?.entries[i])throw Error('无此工程画布');
      return dialog('专业版回读 · '+(k==='pcb'?'PCB':'原理图'),'<img class="key-large" src="'+E(j.result.entries[i][k])+'" alt="改版工程画布">',true);
    }
    if(op==='key-zip'&&j.zip){
      const link=document.createElement('a'),url=URL.createObjectURL(new Blob([j.zip],{type:'application/zip'}));
      link.href=url;link.download=j.result.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return;
    }
    if(op==='key-export'){
      const picks=Object.keys(exportSet(j)).map(name=>btn('key-file:'+name,labels[name]+' · '+name,'down')).join('');
      return dialog('端子核对 · 本地导出','<p>矩阵和选型对应当前视图，误插事件对应原装。分享前请核对自有数据。</p><div class="bus-download mt">'+picks+
        (j.zip?btn('key-zip','完整工程包 · ZIP','down','primary'):'')+'</div>',true);
    }
    if(op==='key-file'){
      const files=exportSet(j);if(!Object.hasOwn(files,v))throw Error('当前没有此项输出');
      return exportFile(v,files[v]);
    }
    if(r.applied)throw Error('请先恢复原装视图再调整限制');
    if(op==='key-reach')return dialog('哪些插头能碰到其他座',reachForm(j.profile),true);
    if(['key-far','key-near','key-same'].includes(op)){
      for(const el of modal.querySelectorAll('[data-near]'))el.checked=op==='key-near'||op==='key-same'&&el.dataset.near==='true';
      return;
    }
    if(op==='key-reach-save')return load({...j,profile:readReach(j.profile,modal),tab:'matrix',edited:true},{inside:true});
    if(op==='key-seat')return dialog('端子、线材与换件限制',seatForm(j,i),true);
    if(op==='key-seat-save')return load({...j,profile:readSeat(j.profile,modal,i),edited:true},{inside:true});
    throw Error('未知端子操作');
  }
  return {enter,act,choose,select,family,importData};
}
