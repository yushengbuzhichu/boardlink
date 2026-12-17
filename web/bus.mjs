import {E,icon,btn,badge,busy,pick,section,stat} from './ui.mjs';
import {saveFile} from './dialogs.mjs';
import {fieldScenarios,fieldScenario,readingSchema,portableKit} from '/src/rs485-kit.mjs';
import {busNetlist} from '/src/rs485-source.mjs';
import {busText,issuesOf,ohmText,placeText,canIssue} from '/src/rs485-review.mjs';
import {busSkin,busStrip,busPower,busPlan,busStations,busWires,busFindings,busMeter} from '/src/rs485-html.mjs';
import {busFiles} from '/src/rs485-export.mjs';
import {meterTicket,readTicket} from '/src/rs485-ticket.mjs';
import {editParameters,readParameters,readMeter,meterForm,linkForm,readLinks,kitEditor,readKit} from './bus-forms.mjs';

const tabs={review:'诊断与返工',meter:'测阻定位',wires:'逐芯核对',power:'断芯供电',eda:'原生工程'};
const labels={
  'index.html':'打印报告','report.json':'完整复算记录','kit.json':'当前总线便携包','original-kit.json':'原装便携包',
  'original-contacts.csv':'原装线序','proposed-kit.json':'返工建议副本','system.json':'整机输入','contacts.csv':'当前线序',
  'work-order.csv':'返工工单','findings.csv':'问题清单','meter-sheet.csv':'空白复测表','ranges.csv':'所有装法的读数区间',
  'meter-return.csv':'本次回填表','original-readings.json':'原装读数','original-meter-return.csv':'原装回填表',
  'readings.json':'当前读数','power.html':'供电报告','loads.csv':'负载电压','currents.csv':'各芯电流'
};
const sim={
  first:['只测控制柜',{CTRL:60.79}],misplaced:['再测末站',{CTRL:60.79,END:66.49}],
  normal:['标准装配',{CTRL:62.15,END:62.15}],inconsistent:['互相矛盾',{CTRL:61.24,END:63.05}]
};
const actualKit=j=>j.report.applied?{...j.kit,config:j.report.plan.proposed}:j.kit;
const allLinked=j=>j.kit.config.stations.every(x=>!!j.links[x.id]);
const attr=b=>b?'disabled':'';
const lineNames=values=>values.length?values.join('、'):'无';
function summary(r){
  const {bus:b,power:p,survey:m}=r.current,terms=b.terms;
  const reversed=b.reach.filter(x=>x.polarity==='reversed').map(t=>t.id),untraced=b.reach.filter(x=>x.polarity==='unknown');
  const issue=b.segments.filter(t=>t.polarity!=='straight'||t.pairState!=='paired').length;
  const endV=p?.nominal?.loads?.reduce((d,k)=>d&&d.minV<k.minV?d:k,null);
  return `<div class="stats bus-stats">
    ${stat('干线与线芯',b.topology.lengthM+' m',b.stations.length+' 站 · '+b.segments.length+' 束 · '+b.electrical.counts.wires+' 芯',b.topology.linear?'':'conflict')}
    ${stat('相对首站的极性',!b.topology.linear||untraced.length?'待核对':reversed.length?reversed.length+' 站反向':'全部同向',
      reversed.length?lineNames(reversed):issue?issue+' 段有极性或线对问题':'由收发器功能脚判定',!b.topology.linear||untraced.length?'pending':reversed.length?'conflict':'pass')}
    ${stat('忽略线阻的并联值',terms.equivalentOhm===null?'未确定':ohmText(terms.equivalentOhm,1),
      terms.positionOK?'首末各一只 · 阻值符合':'核对终端位置与阻值',terms.positionOK?'pass':terms.unknown?'pending':'conflict')}
    ${stat('正常供电 · 最低电压',endV?endV.minV.toFixed(3)+' V':'未计算',endV?endV.id+' · '+p.failed.length+' 项断芯未过':p?'先处理整机电气问题':'未提供供电参数',p?.status??'')}
  </div>`;
}
function hint(j){
  const r=j.report,b=r.current.bus,{plan:p}=r,issues=issuesOf(b);
  if(r.applied&&r.status!=='pass')return ['副本复测'+busText[r.status],'暂停签发工单，原装证据已保留。请核对测点、终端与模型，再独立复测。'];
  if(r.applied&&r.observations)return ['复测读数与副本相符',busText[r.observations.source]+'。保留原装记录，仍须核实实物与通讯。'];
  if(r.applied)return ['副本复核通过','保留原装记录。实际返工后还需独立复测，未改写 PCB 或线束实物。'];
  if(b.reach.at(-1)?.polarity==='straight'&&b.reach.some(t=>t.polarity==='reversed'))return ['末站同向，中间站仍然反接','两段交叉恰好抵消。依次追踪每个收发器，才能找出中间站接反的位置。'];
  if(issues.some(t=>t.code==='SPLIT_PAIR'))return [b.electrical.status==='pass'?'逐芯通断正确，差分线却被拆对':'差分对拆散，另有电气问题','两根数据芯不属于同一物理双绞对。改动端点时必须保留原有绞合。'];
  if(issues.some(t=>t.code==='TERM_INSIDE'))return ['终端装在了主干中间','仅凭总并联值无法判断安装位置。查看首末站的断电测阻范围。'];
  if(r.current.power?.nominal?.status==='conflict')return ['正常运行已存在供电风险','核对负载输入范围、导体线规、端接电阻和电源侧下限。'];
  if(r.current.power?.failed?.length)return ['正常供电可用，断芯余量不足','逐项检查最弱负载和电压下限，线序正常时也要复算供电。'];
  if(r.current.readingStatus!=='pass')return ['读数尚未确认当前装配','查看匹配候选、共同阻值与需要补测的站点。'];
  if(r.current.survey?.state==='blocked'&&!issues.length)return ['测阻模型尚未就绪',r.current.survey.reason];
  if(issues.length||p.blocks.length)return ['检查未完成',issues[0]?.detail??p.blocks[0].detail];
  return ['声明范围内的检查已完成','可改变装配、输入读数或查看实际工程。模型无法代替实物、共模和波形验证。'];
}
function repairView(j){
  const r=j.report,{bus:b}=r.current,p=r.plan;
  return `<div class="bus-columns"><section class="panel">
    ${section(r.applied?'原装问题定位':'问题定位','同一处错接可能触发逐段和整机两层检查。')}
    ${busFindings(r.before?.bus??b)}
    ${r.applied?'<details class="mt"><summary>查看原装拓扑</summary>'+busStrip(r.before.bus)+'</details>':''}
    ${r.originalObservations?'<details class="mt"><summary>查看原装读数 · '+E(busText[r.originalObservations.source])+'</summary>'+busMeter(r.before,r.originalObservations)+'</details>':''}
    ${r.current.readingStatus!=='pass'?'<p class="bl-conflict">当前读数未确认声明装配，请转到测阻定位。</p>':''}
    ${r.current.power?.failed?.length?'<p class="bl-conflict">指定断芯条件下存在欠压或超限，详见断芯供电。</p>':''}
    </section><section class="panel bus-work">
    ${section('返工工单',p.ready?'按移动触点总数最少、再优先保留 A 端选择。':'已锁定触点、物理绞对与保留位均参与复核。')}
    ${busPlan(r)}
    <div class="row mt">${p.ready?btn(r.applied?'bus-undo':'bus-fix',r.applied?'恢复原装视图':'生成并复核副本',r.applied?'back':'check','primary'):''}
    ${canIssue(r)?btn('bus-file:work-order.csv','下载工单','down','soft'):''}
    ${r.current.survey?.patterns?btn('bus-tab:meter','查看测阻','probe','ghost'):''}</div></section></div>`;
}
function meterView(j){
  const r=j.report,view=r.current,m=view.survey,ok=!!m?.patterns;
  const demo=ok&&j.scenario!=='custom'&&m.path.join(',')==='CTRL,LINE,END'&&m.settings.access.includes('CTRL')&&m.settings.access.includes('END');
  return `<section class="panel">${section('断电测阻定位','把仪表误差、线阻和终端容差放进同一组计算。',ok?'<div class="row">'+
    btn('bus-read','录入读数','edit','primary')+btn('bus-read-file','回填 CSV / JSON','up')+btn('bus-file:meter-sheet.csv','空白复测表','down')+'</div>':'')}
    ${ok?'<p class="bl-note">CSV 仅填写末两列。来源填 simulation 或 bench，读数填 Ω 数值或 open。未测的两列均留空。更换装配后请重新下载空表。JSON 不核对表单摘要。</p>':''}
    ${j.readingError?'<div role="alert" class="message conflict mt">未采用这份读数。'+E(j.readingError)+'。下方保留上一次计算结果。</div>':''}
    ${demo?'<div class="bus-sim"><b>模拟读数</b>'+Object.entries(sim).map(([k,[label]])=>btn('bus-sim:'+k,label,'','sm '+(j.sim===k?'primary':'soft'))).join('')+
      (r.observations?btn('bus-clear','清空读数','back','sm ghost'):'')+'</div>':r.observations?btn('bus-clear','清空读数','back','sm ghost'):''}
    ${m?.candidates&&r.observations?'<div class="bus-result"><div><small>'+E(busText[r.observations.source])+' · '+E(busText[m.state])+'</small><b>'+
      E(m.candidates.length===1?placeText(m,m.candidates[0]):'剩余 '+m.candidates.length+' 种装配')+'</b></div><div><small>下一步</small><strong>'+
      E(m.remaining?'再测 '+m.remaining.id+'，最坏剩 '+m.remaining.worstRemaining+' 种':m.state==='inconsistent'?'复测并检查模型假设':m.state==='unique'?'按实物核对终端位置':'检查可达测点与误差范围')+'</strong></div></div>':''}
    ${busMeter(view,r.observations)}
    ${ok?'<details class="mt"><summary>测点选择怎么算 · '+m.fixed.distinguishable+' / '+m.fixed.pairs+' 对可保证分开</summary><div class="mt8"><p>遍历允许测量站点的所有子集，覆盖所有能通过独立区间分开的候选对。只核对首末配置时需 '+m.verifyEnds.minimum+' 个测点，最少组合有 '+m.verifyEnds.ties+' 种。区间重叠不代表物理上完全相同。</p>'+
      '<p>区间无法可靠分开的装配组合示例</p>'+m.fixed.examples.map(([a,b])=>'<p>'+E(placeText(m,a))+'　↔　'+E(placeText(m,b))+'</p>').join('')+
      btn('bus-file:ranges.csv','下载完整区间表','down','sm soft')+'</div></details>':''}</section>`;
}
function engineering(j,s){
  const b=j.report.current.bus;
  return `<section class="panel">${section('收发器与原生画布','按功能脚核对极性。点击针号可查看对应工程并调用专业版定位。',btn('bus-bind','绑定工程','link','soft'))}
  <div class="bus-boards">${b.stations.map((t,i)=>{
    const link=j.links[t.id],proof=j.proofs?.[t.id];
    const picture=link?.startsWith('field-')?'/evidence/'+link+'/pcb.png':s.records[link]?.views?.pcb?.image;
    return `<article><div class="row between"><h3>${E(t.name)}</h3>${badge(proof?'pass':'pending',proof?'本次实读':link?'已关联':'未绑定')}</div>
      ${picture?'<button class="bus-preview" data-act="open-source:'+E(link)+'"><img alt="'+E(t.name)+' PCB" src="'+E(picture)+'"></button>':''}
      <p>${E(t.id+' · '+t.chip.model)}</p>
      <div class="row tight">${['p','n','g'].map((leg,k)=>btn('bus-pin:'+i+':'+leg,['正端','负端','地'][k]+' '+t.chip.ref+'.'+t.chip.terminal[leg],'probe','sm soft',attr(!link))).join('')}</div>
      ${proof?'<details class="mt8"><summary>实读证据 · '+E(proof.editor)+'</summary><p>源文件哈希一致，专用会话已关闭。'+(proof.drc?'原理图 / PCB DRC '+proof.drc.schematic+' / '+proof.drc.pcb+' 项。':'')+'</p><code>'+E(proof.projectSha256)+'</code></details>':''}</article>`;
  }).join('')}</div>${busStations(b)}</section>`;
}
function tabContent(j,s){
  const {bus:b,power:p}=j.report.current;
  if(j.tab==='meter')return meterView(j);
  if(j.tab==='power')return `<section class="panel">${section('远端供电与单芯断开','电源与回流芯按自身线规建模。信号对使用单独声明的往返电阻。',p?.state==='evaluated'?btn('bus-power','到供电页试算','bolt','primary'):'')}${busPower(p)}</section>`;
  if(j.tab==='wires')return `<section class="panel">${section('实际针位与双绞对','A、B 表示线束两端，差分功能由芯片引脚定义。',btn('bus-edit','编辑针位与锁定','edit','soft'))}${busWires(b)}${busStations(b)}</section>`;
  if(j.tab==='eda')return engineering(j,s);
  return repairView(j);
}
export function busPage(s){
  const j=s.bus;
  if(!j?.report)return busy('加载总线配置与各站网表…');
  const r=j.report,b=r.current.bus,[title,copy]=hint(j);
  const source=j.proofs?'专业版实读 '+Object.keys(j.proofs).length+' 站':j.scenario==='custom'?'自定义便携包':'原生工程网表回放';
  const options=j.scenario==='custom'?{custom:'当前自定义配置',...fieldScenarios}:fieldScenarios;
  return `<style>${busSkin}</style><div class="bus-app">
    <div class="heading"><div><span class="eyebrow">多站互联　/　${E(source)}</span>
      <div class="row tight"><h1>RS-485 干线检查</h1>${badge(r.status,r.applied&&r.status==='pass'?'副本复核通过':busText[r.status])}</div></div>
      <div class="row end">${pick('bus-source',options,j.scenario,'总线工况')}
      ${btn('bus-native','专业版实读','chip','',attr(s.edaBusy||!allLinked(j)))}
      ${btn('bus-edit','装配参数','gear')}${btn('bus-data','输入数据','file')}${btn('bus-export','导出','down','primary')}</div></div>
    ${summary(r)}
    <section class="panel bus-trunk bl-paper">${section(title,copy,btn('bus-tab:eda','收发器与 PCB','probe','sm soft'))}
      ${busStrip(b)}
      <div class="bus-foot"><span>${icon('bus')} ${E(r.title)}${j.modified?' · 已手动调整':''}</span>
      <span>${(r.applied?'返工副本 · ':'装配声明 · ')+(r.observations?E(busText[r.observations.source]):r.applied?'实物待复测':'未录入读数')}</span></div>
    </section>
    <div class="bus-tabs" aria-label="检查内容">${Object.entries(tabs).map(([k,t])=>'<button data-act="bus-tab:'+k+'" aria-pressed="'+(j.tab===k)+'">'+t+'</button>').join('')}</div>
    <div id="bus-detail" class="bl-paper">${tabContent(j,s)}</div>
    <p class="footnote mt">${E(b.scope)}</p></div>`;
}

function dataMenu(){
  return `<div class="docs"><div><h3>从工程开始</h3><p>选择内置工况，或从命令行导出的 kit.json 载入自定义板卡。仅在本地核对，不上传项目。绑定工程可在 EDA 联动页选择本机 .eprj3。</p></div>
  <div class="row">${btn('bus-import','导入便携包','up','primary')}${btn('bus-json','编辑 JSON','edit')}${btn('bus-bind','绑定专业版','link')}</div>
  <div><h3>准备自有数据</h3><p>先在清单中按收发器资料填写功能脚、供电参考、接口和绞对。将各站的专业版网表路径或原生工程路径绑定到站点编号，再导出便携包。</p>
  <pre>node bin/boardlink.mjs rs485 examples/stations/field.json --out reports/my-field</pre></div>
  <div class="row">${btn('bus-file:kit.json','下载当前便携包','down','soft')}${btn('bus-reset','恢复初始示例','back')}</div></div>`;
}
function exportMenu(files){
  return `<p>文件由本机生成。便携包保留器件、针脚、网络和装配参数，不含本机工程路径。对外分享前请检查自有数据。</p>
  <div class="bus-download mt">${Object.keys(files).map(id=>btn('bus-file:'+id,(labels[id]??'复核结果')+' · '+id,'down','')).join('')}</div>`;
}
const sameParts=(a,b)=>{
  const signature=x=>JSON.stringify(busNetlist(x).components.map(c=>[c.designator,c.name,c.value||c.name,c.pins]));
  return signature(a)===signature(b);
};
export function busActions(ctx){
  const {s,dialog,task,modal,render,toast,close,edaAction,cliProgress,readNative,showFocus,selectFile,toPower}=ctx;
  let epoch=0;
  const checkJob=()=>{if(!s.bus||s.page!=='rs485'||s.bus.busy||s.edaBusy)throw Error('当前装配正在读取或计算，请稍候');};
  async function run(next,{inside=false,reset=false}={}){
    const token=++epoch,previous=s.bus;
    const button=inside?modal.querySelector('.dialog-actions .btn.primary'):null;
    if(previous)previous.busy=true;
    if(button)button.disabled=true;
    try{
      const config=next.fix?{fix:true,initialReadings:next.originalReadings,retest:next.observations}:{observations:next.observations};
      const report=await task('rs485',{system:next.kit,config});
      if(token!==epoch||s.page!=='rs485'||inside&&(!modal.open||button&&!button.isConnected))return;
      if(next.proofs)report.nativeProofs=next.proofs;
      if(next.fix&&!report.applied)throw Error('方案已变化，请重新核对当前输入');
      s.bus={...next,busy:false,readingError:null,report};
      close();render();
      if(reset)window.scrollTo(0,0);
    }finally{
      if(previous)previous.busy=false;
      if(button?.isConnected)button.disabled=false;
    }
  }
  async function select(scenario){
    if(s.edaBusy){render();throw Error('正在读取工程，请等待本次读取结束');}
    if(scenario==='custom')return render();
    const base=s.data.bus;
    const kit=fieldScenario(base.kit,scenario);
    return run({kit,links:{...base.stationIds},scenario,proofs:null,tab:'review'},{reset:true});
  }
  async function enter(){
    if(s.bus?.report)return render();
    render();return select('crossed');
  }
  async function importData(kind,data){
    checkJob();
    if(kind==='bus-kit')return run({kit:portableKit(data),links:{},scenario:'custom',proofs:null,tab:'review'},{reset:true});
    const j=s.bus;
    try{
      const readings=kind==='bus-sheet'?readTicket(await meterTicket(j.report.current),data):data;
      checkJob();
      if(j!==s.bus)throw Error('装配已改变，请为当前装配重新选择读数');
      await withReadings(j,readings);
      if(s.bus?.observations===readings)toast(kind==='bus-sheet'?'已核对装配摘要和测点，读数已重新计算。':'已载入 JSON 读数，未核对装配摘要。');
    }catch(e){
      if(j!==s.bus||s.page!=='rs485')throw e;
      j.readingError=e.message;j.tab='meter';render();
      document.querySelector('#bus-detail [role="alert"]')?.scrollIntoView({block:'nearest'});
    }
  }
  const evolve=j=>({...j,kit:actualKit(j),fix:false,observations:undefined,sim:null,originalReadings:undefined,originalSim:null});
  const withReadings=(j,observations,sim=null,inside=false)=>run({...j,tab:'meter',observations,sim},{inside});
  async function native(j){
    if(!allLinked(j))throw Error('请先为每个站点绑定原生工程');
    const kit=structuredClone(j.kit),proofs=Object.create(null),stations=j.report.current.bus.stations;
    await edaAction('RS-485 · 收发器脚与焊盘实读',async()=>{
      for(const [i,t] of stations.entries()){
        const id=j.links[t.id],ref=t.chip.ref,number=t.chip.terminal.p,expectedNet=t.chip.nets.p;
        cliProgress((i+1)+' / '+stations.length+'　'+t.name+'　'+ref+'.'+number,
          '读取独立副本，复核器件和网络，在原理图与 PCB 定位收发器正端，再读取两项 DRC。');
        const a=await readNative(id,{station:true,view:true,ref,number,expectedNet});
        if(s.bus!==j||s.page!=='rs485')throw Error('读取期间已切换装配，本次结果不再沿用');
        if(!sameParts(kit.netlists[t.id],a.station.netlist))throw Error(t.id+' 的原生网表、器件值或型号已改变，请重新核对');
        const {schematic,pcb}=a.views;
        if(!pcb?.point?.netMatches||pcb.point.net!==expectedNet||schematic.point?.net!==expectedNet)
          throw Error(t.id+' 未能核实相应的 PCB 焊盘网络');
        if(!schematic.check?.passed||!pcb.check?.passed)throw Error(t.id+' 原理图或 PCB 详细检查有报告项，请在 EDA 联动页核对');
        kit.netlists[t.id]=a.station.netlist;
        proofs[t.id]={...a.station.proof,offlineMatch:true,drc:{schematic:schematic.check.count,pcb:pcb.check.count},
          focus:{ref,number,net:expectedNet,schematic:[schematic.point.x,schematic.point.y],pcb:[pcb.point.x,pcb.point.y],viewport:pcb.focus?.bounds}};
      }
      await run({...j,kit,proofs,tab:'eda'});
      s.edaMessage='RS-485 工程已从专业版实读，收发器正端网络一致。';
      toast('已复核 '+stations.length+' 份原理图、PCB 及其收发器正端。');
    });
  }
  async function act(op,v,k){
    checkJob();const j=s.bus,r=j.report,kit=actualKit(j),b=r.current.bus;
    if(op==='bus-tab'){
      if(!Object.hasOwn(tabs,v))throw Error('未知总线视图');
      j.tab=v;render();
      const nav=document.querySelector('.bus-tabs'),now=nav.getBoundingClientRect();
      if(now.top>innerHeight*.69||now.top<0)nav.scrollIntoView({block:'start'});
      return;
    }
    if(op==='bus-data')return dialog('总线输入与工程绑定',dataMenu());
    if(op==='bus-import')return selectFile('bus-kit');
    if(op==='bus-reset')return select('crossed');
    if(op==='bus-json')return dialog('总线便携包 · 编辑副本',kitEditor(kit),true);
    if(op==='bus-use-json')return run({kit:readKit(modal),scenario:'custom',links:{},proofs:null,tab:'review'},{inside:true,reset:true});
    if(op==='bus-bind')return dialog('站点与专业版工程',linkForm(s,j),true);
    if(op==='bus-bind-save')return run({...j,tab:'eda',links:readLinks(j,modal),proofs:null},{inside:true});
    if(op==='bus-native')return native(j);
    if(op==='bus-pin'){
      const t=b.stations[Number(v)];
      if(!t||!['p','n','g'].includes(k))throw Error('收发器针号不明');
      return showFocus(j.links[t.id],t.chip.ref,t.chip.terminal[k],t.chip.nets[k]);
    }
    if(op==='bus-edit')return dialog('站点、线束与测阻参数',editParameters(kit,b),true);
    if(op==='bus-save')return run({...evolve(j),kit:readParameters(kit,b,modal),modified:true,tab:'review'},{inside:true,reset:true});
    if(op==='bus-power'){
      if(r.current.power?.state!=='evaluated')throw Error('当前没有可移交的供电模型');
      return toPower({system:b.project,profile:kit.power,links:j.links,proofs:j.proofs});
    }
    if(op==='bus-fix'){
      if(!r.plan.ready||r.applied)throw Error('当前没有可直接采用的建议');
      const copy={...j,fix:true,tab:'review',observations:undefined,sim:null,originalReadings:j.observations,originalSim:j.sim};
      await run(copy,{reset:true});toast('已生成新配置并复算。原装读数没有沿用。');return;
    }
    if(op==='bus-undo')return run({...j,fix:false,tab:'review',observations:j.originalReadings,sim:j.originalSim},{reset:true});
    if(op==='bus-read')return dialog('断电测阻 · 原始读数',meterForm(r.current,r.observations),true);
    if(op==='bus-read-save')return withReadings(j,readMeter(r.current,modal),null,true);
    if(op==='bus-read-file')return selectFile('bus-readings');
    if(op==='bus-clear')return withReadings(j,undefined);
    if(op==='bus-sim'&&Object.hasOwn(sim,v))return withReadings(j,{schema:readingSchema,source:'simulation',readings:sim[v][1]},v);
    if(op==='bus-export')return dialog('RS-485 · 导出到本机',exportMenu(await busFiles(j.kit,r)),true);
    if(op==='bus-file'){
      const files=await busFiles(j.kit,r);
      if(!Object.hasOwn(files,v))throw Error('此配置没有对应的导出文件');
      return saveFile({id:v,text:()=>files[v]});
    }
    throw Error('未知总线操作');
  }
  return {enter,select,importData,act};
}
