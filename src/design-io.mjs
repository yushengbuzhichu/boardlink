import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {parseJSON} from './netlist.mjs';
import {connectInput,interfaceExamples} from './connect-io.mjs';
import {interfaceSchema} from './interfaces.mjs';
import {bridgeRequest,retainedRequest,verifyBridge} from './bridge.mjs';
import {library} from './library.mjs';
import {join,resolve,dirname} from 'node:path';
import {generateAdapter} from './generate-adapter.mjs';
import {writeNative} from './native-records.mjs';
import {designRequest,designScope,verifyInsertion} from './synthesis.mjs';
import {checkWritten,verifyGenerated} from './verify-generated.mjs';
import {repairInput} from './repair-io.mjs';
import {reviewAdapters} from './adapter.mjs';
import {systemHTML,systemCSV,auditSystem} from './system-report.mjs';
import {enteredMap,mapContacts,pinLabel} from './pin-map.mjs';
import {processProfile} from './fabrication.mjs';
import {digest} from './eda.mjs';
import {escapeHTML as E} from './report.mjs';
import {selectConnectors,wireNote,connectorArgument,connectorCSV,matingReview} from './connectors.mjs';

const json=v=>JSON.stringify(v,null,2)+'\n';
const summ=v=>v.counts??v.totals;
function imageFile(uri){
  const m=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(uri);
  if(!m)throw Error('专业版画布格式异常');
  return {extension:m[1],bytes:Buffer.from(m[2],'base64')};
}
export function designInputs({project,harness,order,traceWidth=20,connectors,direct=false},retained){
  if(typeof direct!=='boolean'||direct&&(!project||harness!==undefined)||retained&&(direct||harness!==undefined||project||order))
    throw Error('请分别选择从双板出板、保留成品线或按针序生成');
  if(!Number.isInteger(traceWidth)||traceWidth<12||traceWidth>28)throw Error('请指定 12 至 28 mil 的整数线宽');
  if(!retained&&Boolean(project)===Boolean(order))throw Error('请选择从故障求解或按给定针序生成');
  if(!project&&harness)throw Error('手工针序不能指定线束');
  const request=retained??(direct?bridgeRequest(project):project?designRequest(project,harness):null);
  const {map,counts}=mapContacts(request?.map??request?.order??order);
  const chosen=Object.fromEntries(selectConnectors(counts,connectors).map(t=>[t.ref,t.choice]));
  return {request,generated:generateAdapter(map,{traceWidth,connectors:chosen,simulation:request?.lead?.source.origin==='demo'})};
}

/** Generate into a fresh folder. Return only files made by this invocation.
 * No recursive directory scans for export, no mutation of existing projects.
 */
export async function buildDesign(out,options){
  const retained=options.inspection!==undefined?await retainedRequest(options.inspection):null;
  const {request,generated:g}=designInputs(options,retained);
  const root=resolve(out),files=Object.create(null);
  await mkdir(dirname(root),{recursive:true});
  try{await mkdir(root);}catch(e){
    if(e.code==='EEXIST')throw Error('输出目录已存在，请另选新目录，原文件不会被覆盖');
    throw e;
  }
  const index=await writeNative(join(root,'project'),g);
  for(const [name,text] of Object.entries(g.files))files['project/'+name]=text;
  const put=async(name,content)=>{
    const data=typeof content==='string'||Buffer.isBuffer(content)?content:json(content);
    const file=join(root,name);await mkdir(dirname(file),{recursive:true});
    await writeFile(file,data,{flag:'wx'});files[name]=data;
  };
  await put('layout.json',g.layout);
  const specs=Object.values(g.layout.connectorSpecs);
  await put('connectors.csv',connectorCSV(specs,g.layout.metrics.nets));
  if(g.layout.map)await put('spares.csv','\uFEFFREFERENCE,PIN,STATE\r\n'+g.layout.spares.map(k=>k.replace('.',',')+',NC').join('\r\n')+'\r\n');
  await put('fabrication.json',{profile:processProfile,measured:g.written.process,comparison:g.comparison});
  await put('pin-map.csv','\uFEFFJ51,J52,NET,TRACE_MIL,LENGTH_MM,VIAS\r\n'+g.layout.routes.map(r=>
    [r.from,r.to,r.net,g.layout.traceWidth,(r.lengthMil*.0254).toFixed(3),r.viaCount].join(',')).join('\r\n')+'\r\n');
  if(request)await put('input.json',request.original);
  if(request?.mode){
    await put('bridge.json',request);
    if(options.inspection)await put('inspection.json',options.inspection);
    if(request.lead?.source.origin==='demo')await put('SIMULATION.txt','本工程演示受控模拟读数下的转接流程，不得据此认定实物接法或下单制造。\n');
  }
  const report={format:'boardlink-design/1',status:options.draft?'draft':'verified',code:g.code,
    entry:'project/'+g.entry,order:g.layout.order,...(g.layout.map?{map:g.layout.map,spares:g.layout.spares}:{}),metrics:g.layout.metrics,traceWidth:g.layout.traceWidth,scope:designScope,
    comparison:g.comparison,process:processProfile.id,connectors:g.layout.connectorSpecs,mating:matingReview(specs),
    mode:request?.mode??(request?'automatic':'given'),
    ...(request?.mode?{connectionNote:request.note,targetPaths:request.paths,...(request.lead?{lead:request.lead}:{})}:{}),...(request?{title:request.title,harness:request.harness,from:request.from,to:request.to,
      search:request.search,before:request.before,inputSha256:digest(JSON.stringify(request.original))}:{})};
  if(options.proofs&&Object.keys(options.proofs).length)report.sourceProofs=options.proofs;
  let applied,images,record;
  try{
    if(options.draft){
      const result=await checkWritten(index,g);
      report.projectSha256=result.snapshot.sha256;report.written=result.written;
    }else{
      const v=await verifyGenerated(index,g,{work:options.work});
      record=v.record;images=v.images;
      Object.assign(report,{formatChecks:v.format,checks:record.checks,native:v.proof,written:v.written,connectorPads:v.connectorPads,locatingPads:v.locatingPads,
        projectSha256:v.snapshot.sha256,observed:v.order,screens:{}});
      await put('native/connector-pads.json',v.connectorPads);
      if(v.locatingPads.length)await put('native/locating-holes.json',v.locatingPads);
      for(const [name,uri] of Object.entries(images)){
        const img=imageFile(uri),file='native/'+name+'.'+img.extension;
        report.screens[name]=file;
        await put(file,img.bytes);await put('native/'+name+'.json',record[name]);
      }
      if(request){
        applied=request.mode?verifyBridge(request,record):verifyInsertion(request,record);
        report.after={status:applied.current.status,counts:summ(applied.current)};
        report.kind=applied.kind;
        await put('assembly/paths.json',applied.paths);
        if(applied.kind==='system'){
          const review=reviewAdapters(request.original,request.harness,[record],{design:false});
          const audit={...auditSystem(applied.project),before:auditSystem(request.original).current,adapter:{...review,applied}};
          await put('assembly/system.json',applied.project);
          await put('assembly/report.html',systemHTML(audit));await put('assembly/wiring.csv',systemCSV(audit));
        }else{
          await put('assembly/effective.json',applied.effective);
          await put('assembly/evaluation.json',applied.current);
        }
      }
    }
  }catch(e){
    await put('UNVERIFIED.txt','专业版验证或整机复算未完成。保留草稿用于排查，不得视为通过。\n');
    throw e;
  }
  await put('review.json',report);
  await put('index.html',designHTML(report,g.layout));
  await put('SHA256SUMS',Object.keys(files).sort().map(name=>digest(files[name])+'  '+name+'\n').join(''));
  return {report,layout:g.layout,record,applied,images,files,index};
}

export function designHTML(r,layout){
  const m=r.metrics,draft=r.status==='draft',p=r.written.process,c=r.comparison;
  const connectorRows=Object.values(r.connectors).map(t=>`<tr><td>${E(t.ref)}<br>${t.pin1==='top'?'针 1 朝上':'针 1 朝下'}</td>
    <td>${t.source?'<a href="'+E(t.source)+'">'+E(t.model)+'</a>':E(t.model)}${t.item?'<br>'+E(t.item):''}<br>${t.pitchMm} mm 节距，孔径 ${t.holeMm} mm</td>
    <td>${E(t.mate)}${t.choice.contact?'<br>'+E(t.choice.contact)+' × '+m.nets:''}
    ${t.choice.awg?'<br>AWG '+t.choice.awg:''}${t.choice.od?'　外径 '+t.choice.od+' mm':''}<br>${E(wireNote(t))}</td>
    <td>${E(t.defense)}${t.key?'<br>'+t.key+' 键 · '+E(t.color):''}${t.mechanical?'<br>非金属化定位孔 Ø '+t.mechanical.drill+' mm':''}
    ${t.retainer?'<br>可选保持器 '+E(t.retainer):''}</td></tr>`).join('');
  const caption=draft?'工程草稿 · 尚未在专业版验证':r.after?'专业版与装配复核通过':'专业版复核通过 · 未关联整机';
  const pics=draft?'':Object.entries(r.screens).map(([k,src])=>'<figure><figcaption>嘉立创 EDA 专业版　'+
    (k==='pcb'?'双层 PCB':'原理图')+'</figcaption><img alt="'+E(k)+'" src="'+E(src)+'"></figure>').join('');
  const warning=r.lead?.source?.origin==='demo'?'<p class="caution"><b>模拟演示 · 非实测</b>　原生工程检查针对模拟输入，不得视作实物接法或生产凭证。</p>':'';
  const connection=r.connectionNote?'<section>'+E(r.from)+' → '+E(r.to)+'<br>'+E(r.connectionNote)+
    (r.lead?.source?.type==='inspection'?'<br>'+E(r.lead.source.origin==='demo'?'模拟读数':'自录读数')+' · '+E(r.lead.source.reference)+' · 第 '+r.lead.source.round+' 轮':'')+
    '<table><thead><tr><th>A 端</th><th>J51</th><th>J52</th><th>B 端</th></tr></thead><tbody>'+
    r.targetPaths.map(p=>'<tr><td>'+E(p.a+' / '+p.sourceNet)+'</td><td>'+E(p.adapterIn)+'</td><td>'+E(p.adapterOut)+'</td><td>'+E(p.b+' / '+p.targetNet)+'</td></tr>').join('')+'</tbody></table></section>':'';
  const counts=r.mode==='direct'?'<p>按目标接法生成独立转接板。'+(r.after?'从专业版回读后，逐芯恢复了目标接法，双板复核通过。':'未用专业版复核此草稿。')+'</p>':r.before?'<p>'+E(r.harness)+'　'+E(r.from)+' → '+E(r.to)+'　原装 '+r.before.counts.conflict+
    ' 项冲突，'+r.before.counts.pending+' 项待确认。'+(r.after?'插入后 '+r.after.counts.conflict+' 项冲突，'+r.after.counts.pending+
    ' 项待确认。旧线束保持原装。':'未采用此草稿。')+'</p>':'<p>按指定针序生成，尚未检查与任何外部装配的相容性。</p>';
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>板间通 · ${E(r.code)} 转接板</title><style>body{margin:30px auto;max-width:1080px;padding:0 24px;font:15px/1.65 "Microsoft YaHei",sans-serif;color:#183843}header{border-top:6px solid #08796c;color:#08796c;padding-top:12px;font-weight:bold}h1{font-size:26px;margin:12px 0}h2{font-size:19px}section{background:#edf6f6;padding:14px 18px;margin:12px 0}.caution{background:#fff6df;padding:12px}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #c5d6db;text-align:left;padding:6px}a{color:#046856}figure{margin:22px 0;break-inside:avoid}img{max-width:100%}code{overflow-wrap:anywhere}tr{break-inside:avoid}@media print{body{margin:0;font-size:11px}} </style>
<header>BOARDLINK　/　自动转接板　　${E(r.code)}</header><h1>${E(r.title??'手动指定针序')}　·　${caption}</h1>
${warning}${counts}${connection}<section>${m.nets} 芯　·　${m.widthMm} × ${m.heightMm} mm　·　${r.traceWidth} mil 线宽　·　${m.segments} 段铜线　·　${m.vias} 个过孔　·　平面线长合计 ${m.lengthMm} mm<br>
文件复查　${r.written.pins} 个针脚　·　最小异网铜间距 ${r.written.copper.clearanceMil} mil　·　最小铜到板边 ${r.written.copper.edgeMil} mil
${draft?'':'<br>专业版 '+E(r.native.editor)+'　原理图违规 '+r.checks.schematic.count+' 项　·　PCB 违规 '+r.checks.pcb.count+' 项　·　两份网表逐针一致'}</section>
${r.spares?'<section><b>预留针脚　'+E(r.spares.join('、'))+'</b><br>原理图标为 NC，PCB 保留金属化焊盘，无分配网络或相接铜线。压接件数量按实际接线数计算。<a href="spares.csv">预留针表</a></section>':''}
<h2>端子选型与物理防呆</h2><p>${E(r.mating.text)} <a href="connectors.csv">下载两端选料表</a></p>
<table><thead><tr><th>位号与方向</th><th>板端与设计尺寸</th><th>线端与压接件</th><th>防呆范围</th></tr></thead><tbody>${connectorRows}</tbody></table>
<p>${draft?'已在工程文件中复查端子几何，尚无专业版实读结果。':'专业版已逐个复核 <a href="native/connector-pads.json">'+r.connectorPads.length+' 个电气焊盘</a>的坐标、孔径、外径、孔壁金属化和网络。'}${p.mechanicalHoles?'另有 '+p.mechanicalHoles+' 个非金属化定位孔，孔壁距铜至少 '+p.holeToCopperMil+' mil。'+(draft?'':'<a href="native/locating-holes.json">查看定位孔实读</a>'):''}本结果未验证外部插头能否插合。请核对所用板端后缀、插拔空间、成品孔公差及连接方向。</p>
<h2>布局布线对照</h2>
<p>同一针序、板框和线宽，以每个需要绕行的通道两次换层为基准。过孔 ${c.baseline.vias} → ${m.vias}，平面线长 ${c.baseline.lengthMm} → ${m.lengthMm} mm。${c.states?'通道排序比较了 '+c.states+' 个子集状态。':'本例可直接分层。'} 线长不含过孔的垂直距离。</p>
<p>按双层 FR-4、1 oz、锣边预检。最小孔壁间距 ${p.drillGapMil} mil，插件焊环 ${p.pthRingMil} mil，${p.viaRingMil?'过孔焊环 '+p.viaRingMil+' mil，':''}同层 45° 转弯 ${p.bends45} 处，最小丝印字号 ${p.silk.minFontMil} mil。字符距焊盘用包围框估算。<a href="fabrication.json">检查参数与结果</a>　<a href="https://www.jlc.com/portal/vtechnology.html">嘉立创工艺能力</a></p>
<p class="caution">${E(r.scope)} 本记录没有验证实物。当前模板没有连续参考平面，不能据此判断高速、差分或阻抗受控信号合格。打开工程时请保留 project 整个目录。</p>
<p>工程入口　<code>${E(r.entry)}</code>　<a href="pin-map.csv">针序表</a>　<a href="review.json">核验记录</a>　${r.kind==='system'?'<a href="assembly/report.html">整机路径与复算</a>':r.kind==='pair'?'<a href="assembly/paths.json">穿过转接板的实际路径</a>':''}</p>
<h2>从输入端 J51 到输出端 J52</h2><table><thead><tr><th>输入</th><th>输出</th><th>网络</th><th>平面线长</th><th>过孔</th></tr></thead><tbody>${layout.routes.map(t=>'<tr><td>'+t.from+'</td><td>'+t.to+'</td><td>'+E(t.net)+'</td><td>'+(t.lengthMil*.0254).toFixed(2)+' mm</td><td>'+t.viaCount+'</td></tr>').join('')}</tbody></table>
${pics}<p>工程摘要 SHA-256　<code>${E(r.projectSha256)}</code></p></html>`;
}

async function sourceForDesign(key,opts){
  if(opts.direct&&opts.retain||(opts.direct||opts.retain)&&(key==='pins'||opts.harness))
    throw Error('请为 --direct 提供双板目标，或为 --retain 提供双板验收记录');
  if(opts.retain){
    if(opts.native)throw Error('验收档案不含来源工程路径，输出工程默认使用专业版校验');
    return {inspection:parseJSON(await readFile(key,'utf8'),'验收记录')};
  }
  if(opts.direct){
    let scan=interfaceExamples.includes(key);
    if(!scan&&!Object.hasOwn(library().cases,key.toUpperCase())){
      const raw=parseJSON(await readFile(key,'utf8'),'双板目标');
      scan=raw?.schema===interfaceSchema||raw?.format==='boardlink-link-kit/1';
    }
    if(scan){
      const result=await connectInput(key,opts);
      if(result.status!=='pass'||!result.project)throw Error('双板接口没有确定接法，请先通过 connect 核对');
      return {direct:true,project:result.project,proofs:result.nativeProofs};
    }
    return {direct:true,...await repairInput(key,opts)};
  }
  return key==='pins'?{order:enteredMap(opts.order,opts.outputs)}:repairInput(key,opts);
}
export async function runDesign(key,opts){
  if(!opts.out)throw Error('请用 --out 指定一个全新的工程输出目录');
  if(opts.draft&&opts.native)throw Error('--draft 与 --native 不能同时使用');
  if(key==='pins'&&!opts.order||key!=='pins'&&opts.order!==undefined)throw Error('仅 design pins 使用 --order 指定完整针序');
  if(key==='pins'&&(opts.harness||opts.native))throw Error('手工针序没有原装线束或来源工程');
  if(opts.outputs!==undefined&&(key!=='pins'||!opts.outputs))throw Error('请仅为 design pins 指定 --outputs 输出总针数');
  const source=await sourceForDesign(key,opts);
  const {report:r}=await buildDesign(opts.out,{...source,work:opts.work,harness:opts.harness,draft:opts.draft,
    traceWidth:opts.trace===undefined?20:Number(opts.trace),connectors:{J51:connectorArgument(opts.j51),J52:connectorArgument(opts.j52)}});
  if(opts.json)console.log(json(r).trimEnd());
  else{
    console.log('自动转接板 '+r.code+'　输入 1 至 '+r.order.length+' → '+pinLabel(r.order));
    if(r.spares)console.log('保留独立焊盘　'+r.spares.join('、'));
    for(const t of Object.values(r.connectors))console.log(t.ref+' '+t.model+' → '+t.mate+'，针 1 '+(t.pin1==='top'?'朝上':'朝下')+'。'+wireNote(t));
    console.log(r.mating.text);
    console.log(r.entry+'　'+r.metrics.widthMm+' × '+r.metrics.heightMm+' mm　'+r.metrics.segments+' 段线，'+r.metrics.vias+' 个过孔。');
    console.log(opts.draft?'只完成文件级复查，草稿未经过专业版验证。':'专业版原理图和 PCB 两份网表逐针匹配，两项设计规则检查均为 0。');
    if(r.connectionNote)console.log((r.lead?.source?.origin==='demo'?'模拟演示 · 非实测。':'')+r.connectionNote);
    if(r.after&&r.mode==='direct')console.log('从两份原生网表恢复目标接法，双板复核通过。');
    if(r.after&&r.mode!=='direct')console.log('保留旧线束，插入后冲突 '+r.before.counts.conflict+' → '+r.after.counts.conflict+'，待确认 '+r.after.counts.pending+'。');
    console.log(r.scope+' 请打开输出目录里的 index.html。');
  }
  if(opts.draft)process.exitCode=3;
}
