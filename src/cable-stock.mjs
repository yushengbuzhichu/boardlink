import {pinMap} from './pin-map.mjs';
import {bridgeRequest} from './bridge.mjs';
import {SCHEMA,normalizeProject,inspect} from './engine.mjs';
import {terminal} from './connectors.mjs';

export const STOCK_SCHEMA='boardlink-cable-stock/1';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const text=(v,name,max=120)=>{
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v))
    throw Error(name+' 必须是可读短文本');
  return v.trim();
};
const bool=(v,name)=>{if(typeof v!=='boolean')throw Error(name+' 必须是布尔值');return v;};

function shell(raw,name){
  if(!raw||typeof raw!=='object')throw Error(name+' 端子声明缺失');
  const family=text(raw.family,name+' 系列',40),count=Number(raw.count),pin1=raw.pin1??'top';
  if(!Number.isInteger(count)||count<2||count>16)throw Error(name+' 针数必须是 2 至 16');
  if(pin1!=='top'&&pin1!=='bottom')throw Error(name+' 针 1 方向只能是 top 或 bottom');
  const spec=terminal(name==='A 端'?'J51':'J52',count,{family,pin1,...(raw.contact?{contact:text(raw.contact,name+' 压接件',80)}:{}),
    ...(raw.awg!==undefined?{awg:Number(raw.awg)}:{}),...(raw.od!==undefined?{od:Number(raw.od)}:{})});
  return {family,count,pin1,model:spec.model,mate:spec.mate,choice:spec.choice,defense:spec.defense};
}

export function normalizeStock(data){
  if(!data||data.format!==STOCK_SCHEMA||!Array.isArray(data.items)||!data.items.length||data.items.length>256)
    throw Error('库存档案应为 boardlink-cable-stock/1，并至少包含一根线');
  const ids=new Set();
  const items=data.items.map((raw,i)=>{
    if(!raw||typeof raw!=='object')throw Error('第 '+(i+1)+' 根成品线格式无效');
    const id=text(raw.id??String(i+1),'成品线编号',64);
    if(ids.has(id))throw Error('成品线编号 '+id+' 重复');ids.add(id);
    const map=pinMap(raw.map);
    const left=shell(raw.left,'A 端'),right=shell(raw.right,'B 端');
    if(left.count!==map.order.length||right.count!==map.outputs)
      throw Error(id+' 的端子针数与映射不一致');
    const source=raw.source??'user';
    if(!['user','demo'].includes(source))throw Error(id+' 来源只能是 user 或 demo');
    const item={id,name:text(raw.name??id,id+' 名称'),map,left,right,source,
      sealed:bool(raw.sealed??false,id+' sealed'),repinnable:bool(raw.repinnable??false,id+' repinnable'),
      reversible:bool(raw.reversible??false,id+' reversible'),
      mating:raw.mating??'unknown'};
    if(!['confirmed','unknown'].includes(item.mating))throw Error(id+' mating 只能是 confirmed 或 unknown');
    if(raw.lengthMm!==undefined&&(!Number.isFinite(raw.lengthMm)||raw.lengthMm<=0||raw.lengthMm>10000))
      throw Error(id+' 长度必须是 0 至 10000 mm 的数字');
    if(raw.lengthMm!==undefined)item.lengthMm=raw.lengthMm;
    if(raw.notes!==undefined)item.notes=text(raw.notes,id+' 备注',400);
    return item;
  });
  return {format:STOCK_SCHEMA,items};
}

function inverse(map){
  const out=Array(map.outputs).fill(null);
  for(const [i,to] of map.order.entries())if(to!==null)out[to-1]=i+1;
  return pinMap({format:map.format,order:out,outputs:map.order.length});
}
function missingFor(target,candidate){
  return target.order.map((to,i)=>to!==null&&candidate.order[i]===null?i+1:null).filter(Boolean);
}
function canRepin(target,item){
  if(!item.repinnable||item.sealed)return false;
  if(target.order.length!==item.map.order.length||target.outputs!==item.map.outputs)return false;
  return target.order.every((to,i)=>to===null?item.map.order[i]===null:to!==null);
}
function score(action,item){
  const base={direct:500,'direct-review':460,reverse:430,'reverse-review':400,repin:350,bridge:260,'bridge-review':220,unusable:0}[action]??0;
  return base+(item.mating==='confirmed'?40:0)+(item.source==='user'?10:0)-(item.sealed&&!['direct','direct-review'].includes(action)?25:0);
}

function candidate(target,item){
  const direct=same(target,item.map);
  if(direct)return {action:item.mating==='confirmed'?'direct':'direct-review',reason:item.mating==='confirmed'?
    '映射、两端针数和已声明插合条件一致，可按原图纸使用。':'映射一致，但两端插合尚未由用户核配。',map:item.map};
  const rev=item.reversible&&same(target,inverse(item.map));
  if(rev)return {action:item.mating==='confirmed'?'reverse':'reverse-review',
    reason:'成品线调头后的逆映射与目标一致。调头方向、键位和锁扣仍需按实物确认。',map:inverse(item.map)};
  const missing=missingFor(target,item.map);
  if(!missing.length&&canRepin(target,item))
    return {action:'repin',reason:'目标每根线芯均存在，线束声明允许退针，可按目标针序生成返工表。',map:target};
  if(!missing.length&&!item.repinnable&&item.sealed){
    return {action:item.mating==='confirmed'?'bridge':'bridge-review',
      reason:'原线序与目标不同且不能退针，可保留成品线，在出口加换序转接板。',map:target};
  }
  return {action:'unusable',reason:missing.length?'目标需要的 A 端孔位缺少线芯，转接板也无法补齐。':
    '线序不符，且未声明可退针或封胶保留路径。',missing};
}

export function compareStock(project,stock){
  if(!project||project.schema!==SCHEMA)throw Error('目标必须是已经确认的 boardlink/1 双板接法');
  const p=normalizeProject(project),current=inspect(p).current;
  if(current.status!=='pass'||!current.totals.connected)throw Error('目标双板仍有冲突或没有可连接通道');
  const target=(()=>{const order=Array(p.left.pins.length).fill(null);
    for(const w of p.wires)if(w.a!==null&&w.b!==null)order[Number(w.a)-1]=Number(w.b);
    return pinMap({format:'boardlink-pin-map/1',order,outputs:p.right.pins.length});})();
  const rows=stock.items.map(item=>{
    const r=candidate(target,item);
    let adapter=null;
    if(r.action==='bridge'||r.action==='bridge-review'){
      const lead={map:item.map,source:{type:'stock',origin:item.source,id:item.id}};
      try{adapter=bridgeRequest(p,lead);}catch(e){return {...item,result:{action:'unusable',reason:e.message}};}
    }
    return {...item,result:{...r,score:score(r.action,item),...(adapter?{adapter}: {})}};
  }).sort((a,b)=>b.result.score-a.result.score||a.id.localeCompare(b.id));
  return {format:'boardlink-cable-reuse/1',title:p.title,target,items:rows,
    chosen:rows.find(x=>x.result.action!=='unusable')?.id??null,
    note:'库存映射只依据档案中的孔位和声明。插合、防呆、线径、长度、接触电阻、绝缘和载流仍需按实物与厂家资料核对。'};
}

export function stockHTML(report){
  const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const label={direct:'可直接使用','direct-review':'映射一致·待核配',reverse:'可调头使用','reverse-review':'调头映射一致·待核配',repin:'可退针返工',bridge:'保留成品线·加转接板','bridge-review':'可加转接板·待核配',unusable:'不可用于该目标'};
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>板间通·成品线库存比对</title>'+
    '<style>body{font:15px/1.6 system-ui,Microsoft YaHei,sans-serif;max-width:1100px;margin:30px auto;padding:0 20px;color:#183843}header{border-top:6px solid #08796c;padding:12px 0;color:#08796c;font-weight:700}section{background:#eff7f7;padding:14px;margin:14px 0}table{width:100%;border-collapse:collapse}th,td{text-align:left;border-bottom:1px solid #c7d7da;padding:8px}code{overflow-wrap:anywhere}.ok{color:#08796c}.warn{color:#9a6300}.bad{color:#a73332}</style>'+
    '<header>BOARDLINK / 成品线库存比对</header><h1>'+esc(report.title)+'</h1><section>目标映射 J51 → J52：<code>'+esc(report.target.order.map(x=>x??'NC').join(', '))+'</code>，输出 '+report.target.outputs+' 针。'+
    '<br>'+esc(report.note)+'</section><table><thead><tr><th>编号 / 名称</th><th>两端端子</th><th>判断</th><th>理由</th></tr></thead><tbody>'+
    report.items.map(x=>'<tr><td>'+esc(x.id)+'<br>'+esc(x.name)+'</td><td>'+esc(x.left.model)+' → '+esc(x.right.model)+'<br>'+x.left.count+' → '+x.right.count+' 针</td><td class="'+(x.result.action==='unusable'?'bad':x.result.action.includes('review')?'warn':'ok')+'">'+esc(label[x.result.action]??x.result.action)+'</td><td>'+esc(x.result.reason)+(x.result.missing?.length?'<br>缺 A.'+esc(x.result.missing.join('、')):'')+'</td></tr>').join('')+
    '</tbody></table><p>本报告不替代断电全孔验收。成品线来源 '+report.items.map(x=>esc(x.source)).join('、')+'。</p></html>';
}
