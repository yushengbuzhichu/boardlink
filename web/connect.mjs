import {E,btn,icon,badge,section,pick,busy} from './ui.mjs';
import {connectionHTML,stateNames,connectionNames} from '/src/connect-report.mjs';
import {normalizeProject,ROLES,inspect} from '/src/engine.mjs';
import {interfaceSchema,interfaceNetlist} from '/src/interfaces.mjs';
import {clean,record,readNetlist} from '/src/netlist.mjs';
import {buildReport,toCSV} from '/src/report.mjs';
import {saveFile} from './dialogs.mjs';
import {sourceNames,offline} from './native.mjs';
import {normalizeStock,compareStock} from '/src/cable-stock.mjs';
import {selectSources,newSignal,signalEditor,readSignal,finalizeSignal} from './connect-forms.mjs';

const sides=['left','right'],titles={left:'A',right:'B'};
const scenarios={field:'两站测温 · 从芯片找插座',drive:'电机驱动 · 9 针接 6 针',drive8:'替换主控 · 少一根回线'};
const free=()=>({schema:interfaceSchema,title:'自定义两板互联',left:{name:'A 板',signals:[]},right:{name:'B 板',signals:[]}});
const init=()=>({mode:'custom',spec:free(),ids:{},sources:{},filter:{},fixed:[],wait:false});
const qOf=r=>r?.pair??r;
const json=x=>JSON.stringify(x,null,2)+'\n';
const activated=on=>on?'soft':'ghost';
const sourceChoices=s=>sourceNames(s.data);
const action=(v,label,ic)=>btn('link-file:'+v,label,ic,'sm');
function portEvidence(r,k,chosen,w){
  const b=r[k],p=b.ports.find(x=>x.ref===chosen)??b.ports[0],side=titles[k];
  const hasNative=w.ids[k]&&!w.ids[k].startsWith('file-');
  const missing=x=>x.need.filter(n=>n.short).map(n=>n.net+' 缺 '+n.short+' 个触点').join('，');
  return `<div class="lc-card"><div class="row between"><div class="row tight"><span class="lc-letter">${side}</span><h3>${E(b.name)}</h3></div>
    <small>${b.components} 个器件 · ${b.ports.length} 个候选口</small></div>
    <div class="lc-project"><b>${E(p.ref)}</b><span>${E(p.model||p.count+' 针')}</span>
      ${badge(p.eligible?'pass':'conflict',p.eligible?'覆盖全部功能':p.note||'缺 '+p.missing+' 个触点')}</div>
    <div class="lc-traces">${p.need.map((e,i)=>`<div class="lc-trace ${e.short?'miss':''}">
      ${hasNative?btn('link-focus:'+k+':'+i,e.ref+'.'+e.number,'probe','sm ghost'):`<b>${E(e.ref+'.'+e.number)}</b>`}
      <span><code>${E(e.net)}</code><small>${E(ROLES[b.anchors[i].pin.role])}</small></span>${icon('arrow',15)}
      <b>${E(e.available.length?p.ref+' · '+e.available.join(' / '):'没有触点')}${e.short?'<small class="bad">还差 '+e.short+' 个</small>':''}</b></div>`).join('')}</div>
    <details class="lc-ports"><summary>查看 ${b.ports.length} 个候选口的依据</summary>
      ${b.ports.map(a=>`<div class="lc-compare"><b>${E(a.ref)} · ${a.count} 针</b><span>${E(a.note??(missing(a)||'功能齐全'))}</span></div>`).join('')}</details>
    </div>`;
}
function linkRows(q){
  const list=q.links;
  const spare=k=>q.spare[k].map(t=>k.toUpperCase()+'.'+t.pin+' '+t.net);
  const absent=[...spare('a'),...spare('b')];
  const refs=[q.project.left.ref,q.project.right.ref];
  const row=w=>{
    const tone=['load','supply'].includes(w.roleA)?'pwr':w.roleA==='gnd'?'gnd':w.roleA.startsWith('diff')?'bus':'data';
    return `<div class="lc-wire ${tone}">
      <div class="lc-pin a"><strong>${E(refs[0]+'.'+w.a)}</strong><span>${E(w.netA)}<small>${E(ROLES[w.roleA])}</small></span></div>
      <div class="lc-stroke"><span>${E(w.service||ROLES[w.roleA])}</span></div>
      <div class="lc-pin b"><strong>${E(refs[1]+'.'+w.b)}</strong><span>${E(w.netB)}<small>${E(ROLES[w.roleB])}</small></span></div></div>`;
  };
  return `<section class="panel lc-lines">${section('逐芯接法','按模壳标注的孔号装配。图按功能成行，左右位置不代表插头视角。',action('csv','接线 CSV','down'))}
    <div class="lc-labels"><b>A　${E(q.project.left.name)}</b><b>B　${E(q.project.right.name)}</b></div>
    ${list.map(row).join('')}
    ${absent.length?`<div class="message mt8"><b>本次留空</b>　${E(absent.join('、'))}</div>`:''}
    ${q.equivalentGroups?`<div class="footnote mt8">${q.equivalentGroups} 组同网触点有等效接法。上图给出一种明确孔位，做线和验收请固定同一版本。</div>`:''}
    <details class="lc-ports"><summary>逐芯电气依据和可选孔位</summary>
      ${list.map(w=>`<div class="lc-compare"><b>${E('A.'+w.a+' ↔ B.'+w.b)}</b><span>${E(w.reasons.join('，'))}
        ${q.options.find(o=>o.a===w.a)?.targets.length>1?'<small>等效位置　'+E(q.options.find(o=>o.a===w.a).targets.map(k=>k===null?'留空':'B.'+k).join('、'))+'</small>':''}</span></div>`).join('')}</details>
    </section>`;
}

function stockView(report,chosen){
  const label={direct:'可直接使用','direct-review':'映射一致·待核配',reverse:'可调头使用','reverse-review':'调头映射一致·待核配',repin:'可退针返工',bridge:'保留成品线·加转接板','bridge-review':'可加转接板·待核配',unusable:'不可用于该目标'};
  return '<section class="panel mt"><div class="row between"><div><h2>库存成品线比对</h2><p class="footnote">目标映射 '+E(report.target.order.map(x=>x??'NC').join('、'))+'。先选一根声明线，再做全孔验收。</p></div>'+btn('link-stock','重新导入库存','up','sm')+'</div><div class="table-wrap"><table><thead><tr><th>编号</th><th>端子</th><th>结论</th><th>依据</th><th></th></tr></thead><tbody>'+report.items.map(x=>'<tr><td>'+E(x.id)+'<br><small>'+E(x.name)+'</small></td><td>'+E(x.left.model)+' → '+E(x.right.model)+'</td><td><b>'+E(label[x.result.action]??x.result.action)+'</b></td><td>'+E(x.result.reason)+(x.result.missing?.length?'<br>缺 A.'+E(x.result.missing.join('、')):'')+'</td><td>'+btn('link-stock-pick:'+E(x.id),chosen===x.id?'已选择':'选择','check','sm '+(chosen===x.id?'soft':''))+'</td></tr>').join('')+'</tbody></table></div><p class="footnote">选择仅锁定本次验收的样件编号。端子插合、压接、绝缘、长度、接触电阻和载流仍需按实物核对。</p></section>';
}
function unresolved(r,w){
  const q=qOf(r),problem=r.problems.map(p=>`<li>${E(p.message)}</li>`).join('');
  const tips= q.details?.map(item=>`<div class="lc-compare"><b>${E(item.side+'.'+item.pin+' '+item.net)}</b><span>${item.candidates.map(c=>E(c.pin+' · '+c.net+'　'+(c.why[0]?.message??'单针相容'))).join('<br>')}</span></div>`).join('')??'';
  const constraints=q.state==='ambiguous'?q.options.flatMap((o,i)=>{
    if(o.targets.length<2)return [];
    const a=q.original.left.pins[i];
    return [`<div class="lc-compare"><b>${E('A.'+o.a+' '+a.net)}</b>
      <div class="row tight">${o.targets.map((n,j)=>btn('link-fix:'+i+':'+j,n===null?'指定留空':'B.'+n+' · '+q.original.right.pins.find(p=>p.number===n).net,'lock','sm')).join('')}</div></div>`];
  }).join(''):'';
  const candidates=r.candidates?.length>1?`<div class="row mt8">${r.candidates.map((c,i)=>btn('link-choose:'+i,c.from+' → '+c.to+' · '+stateNames[c.state],'wiring','sm')).join('')}</div>`:'';
  return `<section class="panel"><h2>${E(stateNames[r.state])}</h2><ul class="lc-notes">${problem}</ul>${tips}${constraints}${candidates}
    <div class="row mt">${w.mode==='current'?btn('goto:pair','返回编辑两端声明','edit','soft'):btn('link-customize','调整功能与候选口','edit','soft')}
    ${w.mode==='drive8'?btn('link-sample:drive','改用双回地主控','refresh','primary'):''}</div></section>`;
}

function resultView(s,w,r){
  const q=qOf(r),ready=!!r.project&&r.status==='pass',scan=!!r.candidates;
  const title=ready?connectionNames[q.mode]+' · '+q.minimumCores+' 芯':stateNames[r.state];
  const left=scan?r.left.name:q.original.left.name,right=scan?r.right.name:q.original.right.name;
  const live=!!r.nativeProofs,current=w.mode==='current',stock=w.stockReport?stockView(w.stockReport,w.stockChoice):'';
  const upper=scan?`<span>${r.combinations} 对候选接口</span>${icon('arrow')}<b>${r.matched} 对符合要求</b>`:
    `<span>当前双板</span><b>${q.original.left.pins.length} 针 ↔ ${q.original.right.pins.length} 针</b>`;
  const pairRefs=ready?r.project.left.ref+' → '+r.project.right.ref:'';
  const context=live?'本次 CLI 实读':current?w.detached?'已指定孔位':'来自当前接线':w.mode==='custom'?'自定义需求':'内置网表回放';
  const now=ready?`<div class="row tight">${btn('link-apply','载入双板并复查','check','primary')}${action('project','保存接线','down')}${btn('iq-start:link','验收成品线','probe','sm')}${btn('link-stock','比对库存成品线','wiring','sm')}${btn('design-start:link','按此接法出板','layers','sm',s.edaBusy?'disabled':'')}</div>`:'';
  return `<div class="lc-result ${r.status}"><div><div class="lc-info"><span class="lc-kicker">${context}</span>${upper}</div>
    <div class="row"><h2>${E(title)}</h2>${pairRefs?`<code>${E(pairRefs)}</code>`:''}</div>
    <p>${E(left)}　↔　${E(right)}</p></div>${now}</div>
    ${w.fixed.length||Object.keys(w.filter).length?`<div class="row mb">${w.fixed.map(f=>`<span class="tag">${E('A.'+f.a+' → '+(f.b===null?'留空':'B.'+f.b))}</span>`).join('')}${btn('link-release','取消本次指定','back','sm')}</div>`:''}
    ${ready?'':unresolved(r,w)}
    ${scan?`<section class="panel lc-coverage">${section('从器件引脚追到插座','按本板同网关系定位。点击参考针号，可回到专业版原理图和 PCB 核对。')}
      <div class="lc-grid">${portEvidence(r,'left',r.choice?.from,w)}${portEvidence(r,'right',r.choice?.to,w)}</div></section>`:''}
    ${ready?linkRows(q):''}${stock}
    <section class="panel lc-foot"><div class="row between"><h2>保留计算依据</h2><div class="row tight">${action('html','打印报告','file')+action('result','结果 JSON','down')+
      (scan?action('kit','工作文件','down'):'')}</div></div>
    ${live?`<details class="lc-ports"><summary>CLI 读取的工程与摘要</summary>${Object.entries(r.nativeProofs).map(([k,b])=>`<p>${titles[k]} 端 · 专业版 ${E(b.editor)} · ${b.sessionClosed?'独立会话已关闭':'请检查会话'} · ${b.before===b.after?'原文件摘要一致':'摘要不一致'}<br><code>${E(b.before)}</code></p>`).join('')}</details>`:''}
    <p class="footnote mt8">通过仅覆盖已声明的连接要求。另需核对插头机械配合、载流、压降、时序、终端和实物。工作文件包含板名、网名和器件信息，请在本机妥善保存。</p></section>`;
}

export function connectPage(s){
  const w=s.connect??init(),custom=w.mode==='custom',readable=!['custom','current'].includes(w.mode)||
    custom&&sides.every(k=>w.ids[k]&&!w.ids[k].startsWith('file-'));
  const heading=`<div class="heading"><div><span class="eyebrow">双板接线　/　互联规划</span><h1>从两块板找到接法</h1>
    <p>从芯片、供电和回线出发，检查可用插座，再按真实孔号配线。</p></div>
    <div class="row">${btn('goto:pair','回到双板接线','back')+btn('link-open','打开工作文件','up')}</div></div>
    <div class="lc-bar"><div class="row tight">${btn('link-new','我的两块板','plus','sm '+activated(custom))+
       btn('link-start:current','规划当前接线','wiring','sm '+activated(w.mode==='current'))+
       pick('link-sample',{'':'工程示例',...scenarios},Object.hasOwn(scenarios,w.mode)?w.mode:'','互联示例')}</div>
       <div class="row tight">${Object.hasOwn(scenarios,w.mode)?btn('link-customize','以此为模板','edit','sm'):''}
       ${readable?btn('link-reread','从专业版重读两板','chip','sm soft',s.edaBusy||w.wait?'disabled':''):''}</div></div>`;
  const editing=custom&&!w.result&&!w.wait;
  const content=w.wait?busy('正在对照两块板的功能与全部候选端口…'):
    editing?selectSources(s,w,sourceChoices(s)):w.result?resultView(s,w,w.result):'';
  return `<div class="lc">${heading}${w.error?'<div class="message conflict mb" role="alert">'+E(w.error)+'</div>':''}
    ${custom&&w.result?'<div class="row end mb">'+btn('link-customize','返回功能声明','edit','sm soft')+'</div>':''}${content}</div>`;
}

function portable(w){
  return {format:'boardlink-link-kit/1',spec:w.spec,filter:w.filter,netlists:Object.fromEntries(sides.map(k=>[k,w.sources[k].netlist]))};
}
function fromKit(raw){
  if(raw?.format!=='boardlink-link-kit/1'||raw.spec?.schema!==interfaceSchema||!record(raw.netlists))throw Error('请选择双板互联的工作文件');
  const w=init();
  w.spec.title=clean(raw.spec.title,'任务名称',160);
  if(raw.spec.externalReturn!==undefined&&typeof raw.spec.externalReturn!=='boolean')throw Error('请检查外部回路确认项');
  if(typeof raw.spec.externalReturn==='boolean')w.spec.externalReturn=raw.spec.externalReturn;
  if(raw.filter)for(const k of ['from','to'])if(raw.filter[k]!=null)w.filter[k]=clean(raw.filter[k],'候选端口',80);
  for(const k of sides){
    const item=raw.spec[k],netlist=interfaceNetlist(raw.netlists[k]);
    if(!Array.isArray(item?.signals)||item.signals.length>64||item.refs!==undefined&&!Array.isArray(item.refs))throw Error('请核对工作文件的功能和候选口');
    if(item.refs&&item.refs.some(r=>!netlist.components.some(c=>c.designator===r)))throw Error('工作文件含失效的候选口');
    const signals=item.signals.map(a=>{
      if(!record(a))throw Error('功能声明无效');
      const fx=newSignal(netlist,a),v=finalizeSignal(netlist,fx);
      if(a.net!==v.net||a.model!==undefined&&a.model!==v.model)throw Error('工作文件的器件、针脚或网络已变化');
      return {...v,...(a.model===undefined?{model:undefined}:{})};
    });
    w.spec[k]={name:clean(item.name,'板名',100),signals,...(item.refs?{refs:item.refs}:{})};
    w.sources[k]={netlist,source:{type:'JLCEDA'}};w.ids[k]='file-'+k;
  }
  return w;
}
const identity=n=>JSON.stringify(readNetlist(n).components.map(c=>[c.ref,c.pins.map(p=>[p.number,p.net])]));
export function connectActions({s,go,task,modal,dialog,close,render,toast,edaAction,cliProgress,readNative,post,selectFile,showFocus}){
  let form,token=0;
  const at=()=>s.connect;
  const current=w=>w===s.connect&&s.page==='connect';
  const publish=w=>{if(w.mode==='custom')s.linkDraft=w;s.connect=w;return go('connect');};
  const assign=(w,k,id,source,name)=>{
    w.sources[k]=source;w.ids[k]=id;w.spec[k]={name,signals:[]};
    if(!w.renamed)w.spec.title='自定义两板互联';
    w.result=null;w.error=null;w.filter={};w.fixed=[];
  };
  const preset=key=>{
    const data=s.data.connect[key],w={...init(),mode:key,spec:structuredClone(data.profile)};
    sides.forEach((k,i)=>{
      const id=data.ids[i],r=offline(id,s);
      w.ids[k]=id;w.sources[k]={netlist:interfaceNetlist(r.netlist),source:{type:'JLCEDA'}};
    });
    return w;
  };
  async function compute(w){
    const serial=++token;w.wait=true;w.error=null;
    if(current(w))render();
    try{
      const r=w.mode==='current'?await task('connect',{system:w.base,config:{fixed:w.fixed}}):
        await task('ports',{system:w.spec,config:{sources:w.sources,filter:w.filter}});
      if(serial!==token)return;
      if(w.mode!=='current'&&sides.every(k=>w.sources[k].proof))
        r.nativeProofs=Object.fromEntries(sides.map(k=>[k,w.sources[k].proof]));
      w.result=r;
    }catch(e){if(serial===token){w.error=e.message;w.result=null;}}
    finally{w.wait=false;if(current(w))render();}
  }
  async function open(w){
    s.connect=w;if(w.mode==='custom')s.linkDraft=w;
    if(w.mode==='custom'&&!sides.every(k=>w.spec[k].signals.length))return go('connect');
    w.wait=true;await go('connect');await compute(w);
  }
  function file(kind,w){
    const r=w.result;
    if(kind==='kit')return saveFile({id:'link-kit.json',text:()=>json(portable(w))});
    if(!r)throw Error('请先完成计算');
    const items={html:['connection.html',()=>connectionHTML(r)],result:['connection.json',()=>json(r)],
      project:['project.json',()=>json(r.project)],csv:['wiring.csv',()=>toCSV(buildReport(r.project))]};
    if(!Object.hasOwn(items,kind)||['project','csv'].includes(kind)&&!r.project)throw Error('当前没有可导出的接线');
    const [id,text]=items[kind];saveFile({id,text});
  }
  async function live(w,only,pickProject=false){
    if(w.wait)return;
    const before=JSON.stringify([w.spec,w.ids]),fresh=structuredClone(w);
    await edaAction('双板互联 · 专业版实读',async()=>{
      const chosen=only?[only]:sides;
      for(const [index,k] of chosen.entries()){
        let id=fresh.ids[k];
        if(pickProject){
          cliProgress('请在本机选择 '+titles[k]+' 端的 .eprj3 工程索引','只读取独立副本。取消后保留已有项目。');
          const result=await post('pick');
          if(result.cancelled){close();return;}
          s.data.local.push(result.entry);id=result.entry.id;
          assign(fresh,k,id,null,result.entry.label);
        }
        if(!id||id.startsWith('file-'))throw Error('该端未绑定原生工程，请从本机选择工程');
        cliProgress((index+1)+' / '+chosen.length+'　'+titles[k]+' 端 · '+sourceChoices(s)[id],'核对原始文件 → 在独立会话提取 JLCEDA 网表 → 比较每个针号和网络');
        const r=await readNative(id,{interfaces:true});
        const prior=fresh.sources[k];
        if(prior&&identity(prior.netlist)!==identity(r.netlist))throw Error(titles[k]+' 端网表已变化，请重新载入板卡并复核声明。');
        fresh.sources[k]={netlist:interfaceNetlist(r.netlist),source:r.source,proof:{...r.proof,netlistSha256:r.source.sha256}};
      }
      if(!current(w)||JSON.stringify([w.spec,w.ids])!==before)throw Error('读取期间已切换板卡，请在当前配置重试');
      if(!only){
        await compute(fresh);
        if(fresh.error||!fresh.result)throw Error(fresh.error||'计算被新操作替代');
      }
      if(!current(w)||JSON.stringify([w.spec,w.ids])!==before)throw Error('读取期间已切换配置');
      s.connect=fresh;if(fresh.mode==='custom')s.linkDraft=fresh;close();toast(only?'已读取该板，原工程摘要一致':'已从专业版重读两块板并重新计算');
    });
  }
  function paintForm(){
    const {side,fields}=form;
    dialog('选择 '+titles[side]+' 端功能',signalEditor(at().sources[side].netlist,fields));
  }
  async function act(op,v,j){
    const w=at();
    if(op==='link-start'){
      if(v==='current')return open({...init(),mode:'current',base:s.pair,ids:{...s.pairSources},live:s.pairLive});
      if(v==='source'){
        const own=init(),id=s.source,entry=s.records[id]??offline(id,s);
        assign(own,'left',id,{netlist:interfaceNetlist(entry.netlist),source:entry.source??{type:'JLCEDA'}},sourceChoices(s)[id]);
        return publish(own);
      }
      if(w&&w.mode!=='current')return go('connect');
      if(s.linkDraft)return publish(s.linkDraft);
      return open(preset('field'));
    }
    if(op==='link-new'){
      const draft=s.linkDraft??init();
      if(draft.result)return publish({...draft,result:null,error:null,filter:{},fixed:[]});
      return publish(draft);
    }
    if(op==='link-open')return selectFile('link-open');
    if(!w)throw Error('请重新打开互联规划');
    if(op==='link-sample')return open(preset(v));
    if(op==='link-live'||op==='link-pick')return live(w,v,op==='link-pick');
    if(op==='link-reread')return live(w);
    if(op==='link-stock')return selectFile('link-stock');
    if(op==='link-stock-pick'){
      if(!w.stockReport?.items.some(x=>x.id===v))throw Error('库存编号已变化，请重新导入');
      w.stockChoice=v;return render();
    }
    if(op==='link-file')return file(v,w);
    if(op==='link-apply'){
      const r=w.result;
      if(!r?.project||r.status!=='pass'||inspect(r.project).current.status!=='pass')throw Error('当前接法尚未通过复查');
      if(w.mode==='current'&&!w.detached&&s.pair!==w.base)throw Error('双板配置已改变，请从当前接线重新规划');
      const project=normalizeProject(r.project);
      s.pairUndo={pair:s.pair,pairId:s.pairId,pairLive:s.pairLive,pairSources:s.pairSources,pairBefore:s.pairBefore};
      Object.assign(s,{pair:project,pairId:'custom',pairLive:w.mode==='current'?!!w.live:!!r.nativeProofs,
        pairBefore:w.mode==='current'&&!w.detached?s.pair:null,row:null,pairSources:Object.fromEntries(sides.flatMap(k=>
          w.ids[k]&&!w.ids[k].startsWith('file-')?[[k,w.ids[k]]]:[]))});
      await go('pair');toast('已按所选孔位逐芯复查，可从接线页撤回或导出');return;
    }
    if(op==='link-focus'){
      const a=w.result[v].anchors[Number(j)];
      return showFocus(w.ids[v],a.ref,a.number,a.net);
    }
    if(op==='link-fix'){
      const q=qOf(w.result),item=q.options[Number(v)],target=item.targets[Number(j)];
      if(w.mode!=='current'){
        const fixed={...init(),mode:'current',base:q.original,ids:{...w.ids},live:!!w.result.nativeProofs,detached:true};
        fixed.fixed=[{a:item.a,b:target}];return open(fixed);
      }
      w.fixed.push({a:item.a,b:target});return compute(w);
    }
    if(op==='link-choose'){
      const c=w.result.candidates[Number(v)];w.filter={from:c.from,to:c.to};return compute(w);
    }
    if(op==='link-release'){w.fixed=[];w.filter={};return compute(w);}
    if(op==='link-customize'){
      const next={...structuredClone(w),result:null,mode:'custom',filter:{},error:null};
      s.linkDraft=next;return publish(next);
    }
    if(op==='link-upload')return selectFile('link-'+v);
    if(op==='link-run')return compute(w);
    if(op==='link-edit'){
      form={side:v,index:j,fields:newSignal(w.sources[v].netlist,w.spec[v].signals[Number(j)])};return paintForm();
    }
    if(op==='link-keep'){
      const {side,index,fields}=form,rows=w.spec[side].signals;
      const item=finalizeSignal(w.sources[side].netlist,readSignal(modal,fields));
      if(rows.some((row,i)=>i!==Number(index)&&row.net===item.net))throw Error('此网络已有功能要求。并联时请编辑原行的触点数。');
      if(index==='new')rows.push(item);else rows[Number(index)]=item;
      close();w.error=null;render();return;
    }
    if(op==='link-drop'){w.spec[v].signals.splice(Number(j),1);w.error=null;render();}
  }
  async function change(op,k,j,v,node){
    const w=at();
    if(op==='link-title'){w.renamed=true;w.spec.title=v.trim()||'自定义两板互联';return;}
    if(op==='link-name'){w.spec[k].name=v.trim()||titles[k]+' 板';return;}
    if(op==='link-sample')return v?open(preset(v)):render();
    if(op==='link-external'){w.spec.externalReturn=node.checked;return;}
    if(op==='link-ref'){
      const row=w.spec[k],name=w.sources[k].netlist.components[Number(j)].designator;
      const refs=new Set(row.refs??[]);
      if(node.checked)refs.add(name);else refs.delete(name);
      if(refs.size)row.refs=[...refs];else delete row.refs;
      const details=node.closest('details');details.querySelector('summary').textContent=(refs.size?'已指定 '+refs.size+' 个候选接口':'自动识别候选接口')+'　·　手动选择';return;
    }
    if(op==='link-source'){
      if(!v){assign(w,k,null,null,titles[k]+' 板');render();return;}
      const entry=s.records[v]??offline(v,s);
      const n=entry?{netlist:interfaceNetlist(entry.netlist),source:entry.source??{type:'JLCEDA'}}:null;
      assign(w,k,v,n,sourceChoices(s)[v]);render();return;
    }
    if(!form)return;
    const f=readSignal(modal,form.fields);
    if(op==='link-part'||op==='link-pin'){
      const netlist=w.sources[form.side].netlist;
      const index=op==='link-part'?Number(v):f.index;
      form.fields={...newSignal(netlist),index,number:op==='link-pin'?v:netlist.components[index].pins[0].number};
    }
    if(op==='link-role'){
      if(f.role&&f.role!==v)Object.assign(f,{current:null,low:null,high:null,lowMax:null,highMin:null});
      f.role=v;
    }
    paintForm();
  }
  async function load(kind,data,bytes){
    if(kind==='link-stock'){
      const w=at();
      if(!w?.result?.project||w.result.status!=='pass')throw Error('请先完成两板接法，再导入库存档案');
      w.stockReport=compareStock(w.result.project,normalizeStock(data));
      w.stockChoice=w.stockReport.chosen;return render();
    }
    if(kind==='link-open'){
      const fresh=fromKit(data);
      for(const k of sides){
        const bytes=new TextEncoder().encode(JSON.stringify(fresh.sources[k].netlist));
        fresh.sources[k].source.sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      }
      if(sides.every(k=>fresh.spec[k].signals.length)){
        await compute(fresh);
        if(fresh.error)throw Error(fresh.error);
      }
      return publish(fresh);
    }
    const w=at(),k=kind.slice(5);
    if(!w||w.mode!=='custom'||!sides.includes(k))throw Error('请重新选择要导入的板卡');
    const netlist=interfaceNetlist(data);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(!current(w))return;
    assign(w,k,'file-'+k,{netlist,source:{type:'JLCEDA',sha256:hash}},titles[k]+' 板 · 本地网表');render();
  }
  return {act,change,load};
}
