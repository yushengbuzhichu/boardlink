import {E,icon,btn,section} from './ui.mjs';
import {auditSystem,systemCSV,systemHTML,batchCSV} from '/src/system-report.mjs';
import {buildReport,toHTML,toCSV} from '/src/report.mjs';
import {inspectSystem,cablesOf} from '/src/system.mjs';

export const help=`<div class="docs">
  <div><h3>先复现一个装机问题</h3><p>整机检查选择「驱动 V2 · 沿用旧线束」，检查 5 V 返回地的跨板路径。点 J30.1 查看原图，启动专业版后可调用 CLI 实时定位。选择 H2，点击「求最少改线」，复核后采用方案。</p></div>
  <div><h3>从检查到改线</h3><p>在唯一的可行候选中选择「生成改线工单」，核对原孔位与目标，下载可打印步骤、修正配置和复测表。已保存的工单可在此重新打开并核对回填。</p><div class="mt8">${btn('work-load','打开已保存的工单','file','sm soft')}</div></div>
  <div><h3>末站正常，中间站为何失联</h3><p>在 RS-485 选择「两段反接」，检查中间站的相对极性。点击收发器正端查看原生针脚，再按返工建议生成副本。切换到「末端电阻装在中间」，在断电测阻页依次加载控制柜和末站的模拟读数。</p><div class="mt8">${btn('goto:rs485','打开总线检查','bus','sm soft')}</div></div>
  <div><h3>连通以后电压够不够</h3><p>在供电复核页选择九芯演示，断开 H1:2，核对驱动端欠压。点击「求最少换芯」检查备料，再点「采用并复算」。自有装配请从整机页进入「压降与换芯」，按实物填写线长、端接和本板参考地。</p></div>
  <div><h3>不知道接哪个插座</h3><p>打开「两板互联」，可从芯片和供电要求反查候选插座。选择「我的两块板」导入两份网表或 .eprj3 工程，各自添加功能。已确定端口时，在「双板接线」点「自动配线」，可处理不等针数、并联触点和同类通道。</p></div>
  <div><h3>手里的成品线能用吗</h3><p>选好接法，点击「验收成品线」。按模壳孔号核对通断，或导入按当前图纸生成的 CSV。模拟演示可恢复到之前的自录状态，刷新页面前请保存档案。仅对完全断电、两端已拔下的无源线束做此检查。</p><div class="row mt8">${btn('goto:connect','先选两块板','link','sm soft')+btn('iq-open','打开验收档案','up','sm')}</div></div>
  <div><h3>检查自己的两块板</h3><p>在双板接线页分别导入 JLCEDA 原理图网表，选择连接器，确认功能、必接性和工作电压。也能从 EDA 联动页读取 .eprj3 工程。选择直通或反序，再根据实际线束逐芯调整。点「导出」保存可重算的配置。</p></div>
  <div><h3>验证与故障定位</h3><p>批量验证作用于已通过的基准。故障诊断枚举允许的拆接配置，可逐步录入通断、模拟单步或整轮回放。原装测不到的差异会保持为歧义。测试假定完全断电的无源独立夹具，无法代替对工作电路的量测。</p></div>
  <div><h3>本地命令</h3><pre>node bin/boardlink.mjs doctor
node bin/boardlink.mjs rs485 field --scenario crossed
node bin/boardlink.mjs demo C04 --native
node bin/boardlink.mjs system v2 --native --solve H2
node bin/boardlink.mjs system v1 --batch --diagnose
node --test</pre></div>
  <div><h3>数据与限制</h3><ul><li>修改保留在当前页面内存中。刷新网页前请导出配置。网页不把工程发送到外网。</li>
  <li>只读 CLI 打开本地独立副本。网页不改写原理图、PCB 和线束实物。工作副本由本机保留，可能包含设计资料。</li>
  <li>本工具按用户声明检查，不模拟完整的模拟电路、机械配合、信号完整性、热反馈或器件失效。通过不等于可以上电。</li>
  <li>整机支持 4096 针，单束精确求解最多开放 8 芯。诊断最多 4 束、32 芯、80 个板端和 600 个假设。</li></ul></div>
</div>`;
export function projects(canPick){
  return `<div class="docs"><div><h3>本地 .eprj3 目录工程</h3><p>先在嘉立创 EDA 专业版中保存工程，保留索引旁的 sch 和 pcb 文件夹。选择工程后，它只在本次服务中可用，网页显示编号，不显示本机路径。</p></div>
    ${canPick?'<div>'+btn('picker','打开 Windows 工程选择器','plus','primary')+'</div>':''}
    <div><h3>从命令行指定工程</h3><pre>node bin/boardlink.mjs serve --open --project "A/板卡.eprj3" --project "B/板卡.eprj3"</pre>
    <p>也可将工程索引拖到根目录「启动板间通.cmd」。工程名和路径有空格时请保留双引号。只对自己信任的工程调用专业版。</p></div>
    <div><h3>使用离线网表</h3><p>从专业版导出 JLCEDA 格式的原理图网表，在双板接线页选择 A 或 B 端的「网表」。</p></div>
    <div class="dialog-actions">${btn('goto:pair','转到双板接线','wiring')}</div></div>`;
}
export function editRig(s){
  return `<div class="downloads">${cablesOf(s.sys).map(h=>`<button class="download" data-act="cable:${E(h.id)}">${icon('wiring',22)}<span class="grow"><b>${E(h.id)}　·　${h.wires.length} 芯</b><small>${E(h.from+' → '+h.to)}　·　${h.wires.filter(w=>w.locked).length} 芯锁定</small></span>${icon('chev')}</button>`).join('')}
    <button class="download" data-act="work-load">${icon('file',22)}<span class="grow"><b>打开工单与核对复测</b><small>导入已保存的工单 JSON</small></span>${icon('chev')}</button>
    <button class="download" data-act="budget">${icon('bolt',22)}<span class="grow"><b>共享供电预算</b><small>设置电源上限和各支路最大电流</small></span>${icon('chev')}</button>
    <button class="download" data-act="import">${icon('up',22)}<span class="grow"><b>导入本地配置或报告</b><small>整机 boardlink-system/1 或双板 boardlink/1</small></span>${icon('chev')}</button></div>`;
}
const JSONtext=obj=>JSON.stringify(obj,null,2)+'\n';
export function reportFiles(s){
  const json=(id,title,sub,obj)=>({id:id+'.json',title,sub,text:()=>JSONtext(obj)});
  const html=(title,fn)=>({id:'report.html',title,sub:'自包含中文报告，可离线打开或打印为 PDF',text:fn});
  const csv=(name,title,sub,fn)=>({id:name+'.csv',title,sub,text:fn});
  if(s.page==='batch')return [
    csv('campaign','变体结果表','断芯、互换、拓扑等效与命中规则',()=>batchCSV(s.batch)),
    json('campaign','批测记录','包含基准装配与全部变体', {project:s.lab,campaign:s.batch})];
  if(s.page==='probe'){
    const {plan,release,step,verify}=s.diag;
    return [json('diagnosis','诊断与回放记录','可接触条件、测量、候选、穷举结果和各项回放',
      {format:'boardlink-diagnosis/1',project:s.lab,config:s.config,plan,release,readings:s.readings,step,verify}),
      json('isolation','枚举明细与歧义组','每种允许的拆接配置和可分性结果',plan)];
  }
  if(s.page==='pair'){
    const r=buildReport(s.pair,s.pairBefore);
    return [html('双板复查报告',()=>toHTML(r)),csv('wiring','逐芯接线表','包含两端针号、角色、范围及判定依据',()=>toCSV(r)),
      json('project','双板项目','可重新导入，包含声明、线序和比较基准',r.project),json('report','完整检查数据','含改线前后判定与来源摘要',r)];
  }
  const r=auditSystem(s.sys);
  if(s.prior){r.prior=s.prior;r.before=inspectSystem(s.prior);}
  if(s.plan)r.repair=s.plan;
  if(s.liveRig)r.nativeProofs=s.liveRig;
  if(s.adapterReview)r.adapter=s.adapterReview;
  return [html('整机检查报告',()=>systemHTML(r)),csv('wiring','线束装配表','每一芯的两端针号、网络和关联问题',()=>systemCSV(r)),
    json('system','整机配置','在网页或 CLI 中重新导入复算',s.sys),json('report','检查与复查数据','故障路径、受影响网络、预算和已有复查记录',r)];
}
export function exportsView(files){
  return '<div class="downloads">'+files.map((f,i)=>`<button class="download" data-act="download:${i}">${icon('file',22)}<span class="grow"><b>${E(f.title)}</b><small>${E(f.sub)}</small></span><code>${E(f.id)}</code>${icon('down')}</button>`).join('')+'</div><p class="footnote mt">文件保存到浏览器下载目录。报告可能包含工程中的板名、位号、网名等信息，分享前请检查。</p>';
}
export function saveFile(file){
  const mime={csv:'text/csv',json:'application/json',html:'text/html'};
  const type=mime[file.id.split('.').pop()]??'text/plain';
  const url=URL.createObjectURL(new Blob([file.text()],{type:type+';charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;a.download='boardlink-'+file.id;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
