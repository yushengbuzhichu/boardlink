import {E,btn,section} from './ui.mjs';
import {saveFile} from './dialogs.mjs';
import {incomingPlan,blankReadings,simulateCable,scenarios} from '/src/continuity.mjs';
import {correctiveOrder,inspectionRecord,verifyInspection} from '/src/inspection.mjs';
import {incomingCSV,matrixCSV,readIncoming} from '/src/incoming-sheet.mjs';
import {incomingHTML} from '/src/incoming-report.mjs';
import {parseJSON} from '/src/netlist.mjs';

const page='incoming';
const pickUnit=w=>w.record?.result.measured||w.prior.length?w.unit:
  document.querySelector('#iq-unit')?.value.trim()??w.unit;
const choose=(w,n)=>{w.at=n;w.page=0;w.filter='focus';};
const metadata=w=>({origin:w.origin,unit:w.unit,scenario:w.scenario,prior:w.prior});
const json=v=>JSON.stringify(v,null,2)+'\n';
async function fresh(plan,back,record){
  const r=record??await inspectionRecord(plan,blankReadings(plan)),last=r.rounds.at(-1);
  return {plan,record:r,unit:r.unit,back,bits:last.readings,origin:r.origin,scenario:last.scenario,prior:r.rounds.slice(0,-1),
    at:r.result.next??r.result.wrong[0]??1,keys:false,undo:[],page:0,filter:'focus',wait:false};
}
function download(w,k){
  const {plan:p,record:r,bits}=w;
  const options=metadata(w),prefix=w.origin==='demo'?'simulated-':'';
  const files={empty:['blank.csv',()=>incomingCSV(p,undefined,{unit:w.unit})],
    matrix:['matrix.csv',()=>matrixCSV(p,undefined,{unit:w.unit})],
    filled:[prefix+'readings.csv',()=>incomingCSV(p,bits,options)],grid:[prefix+'readings-matrix.csv',()=>matrixCSV(p,bits,options)],
    html:[prefix+'inspection.html',()=>incomingHTML(p,r)],archive:[prefix+'inspection.json',()=>json(r)]};
  if(!Object.hasOwn(files,k))throw Error('请重新选择验收文件');
  const [id,text]=files[k];saveFile({id,text});
}
export function inspectionActions({s,render,go,dialog,modal,close,toast,selectFile,getOrder,setOrder,problem}){
  const at=()=>s.inspection;
  let replacement;
  const redraw=()=>{if(s.page===page)render();};
  const publish=async w=>{s.inspection=w;close();await go(page);};
  const protect=async next=>{
    const w=at();
    if(w&&(w.record.result.measured||w.prior.length||w.savedInput)){
      replacement=next;
      const backup=w.savedInput&&(w.savedInput.record.result.measured||w.savedInput.prior.length);
      dialog('保留当前验收记录',`<p>当前样件 ${E(w.unit||'未编号')} 已录 ${w.record.result.measured} 对。切换会结束当前页的记录，请先保存需要保留的档案。</p>
        ${backup?'<div class="message pending">演示前的自录档案仍在本页。保存并切换只会下载这份自录档案。如需保留模拟记录，可先单独下载。</div><div class="row mt">'+btn('iq-save-demo','下载模拟档案','down','sm')+'</div>':''}
        <div class="dialog-actions">${btn('close','保留当前记录')+btn('iq-replace','切换','arrow')+btn('iq-save-switch',backup?'保存自录并切换':'保存并切换','down','primary')}</div>`);return;
    }
    return publish(next);
  };
  async function start(kind,id){
    const order=kind==='order'?getOrder():null;
    const data=kind==='system'?s.sys:kind==='link'?s.connect?.result?.project:order?.order.project??s.pair;
    const harness=kind==='system'?id??s.cable:order?.order.harness;
    if(!data)throw Error('请先确定一份接法');
    const plan=await incomingPlan(data,harness);
    const back=kind==='link'?'connect':kind==='system'?'overview':s.page===page?at()?.back??'pair':s.page;
    const w=at();
    if(!order&&w&&w.plan.sha256===plan.sha256){w.back=back;return publish(w);}
    const item=await fresh(plan,back);
    if(order){
      const o=order.order;
      if(o.tests.length!==plan.tests.length||o.tests.some((t,i)=>t.p!==plan.tests[i].p||t.q!==plan.tests[i].q||
        t.connected!==plan.tests[i].connected))throw Error('原工单的测点顺序不同，请重新导出验收表');
      if(order.result){
        const r=await inspectionRecord(plan,order.result.readings,{origin:o.source?.origin??'entered',unit:o.source?.unit??''});
        return protect(await fresh(plan,back,r));
      }
      item.unit=o.source?.unit??'';
      if(o.source?.origin==='demo')item.origin='demo';
      item.record=await inspectionRecord(plan,item.bits,metadata(item));
    }
    return protect(item);
  }
  async function stage(w,fields,select=true){
    if(w.wait)throw Error('本轮正在计算，请稍候');
    w.wait=true;
    try{
      const next={...w,unit:pickUnit(w),...fields};
      const r=await inspectionRecord(next.plan,next.bits,metadata(next));
      if(at()!==w)return;
      Object.assign(w,fields,{record:r,unit:next.unit,error:null});
      if(select)choose(w,r.result.next??r.result.wrong[0]??w.at);
    }finally{w.wait=false;}
    redraw();
  }
  function anchor(w){
    if(!w.record.result.canRepin)throw Error(w.record.result.barrier);
    dialog('按读数生成二次返工单',`<div class="message pending">${w.origin==='demo'?'模拟演示。生成的工单仅用于验证操作流程。':'仅使用本轮完整读数。'}图纸和原工程保持不变。</div>
      <div class="mt">${section('请核实装配条件')}<p>仅凭导通无法确定哪一端压错。请确认 A 端线芯身份、B 端确实可退针，且已核对模壳孔号、端子规格和锁止方式。</p>
      <label class="checkline mt"><input type="checkbox" id="iq-anchor">我确认以 A 端为基准，B 端允许退针</label></div>
      <div class="dialog-actions">${btn('close','取消')+btn('iq-confirm','生成工单','file','primary')}</div>`);
  }
  async function act(op,k,j){
    const w=at();
    if(op==='iq-start')return start(k,j);
    if(op==='iq-open')return selectFile('iq-archive');
    if(op==='iq-last')return go(page);
    if(!w)throw Error('请先选择成品线的目标接法');
    if(w.wait)return;
    if(op==='iq-save-switch'||op==='iq-replace'){
      if(!replacement)throw Error('请选择下一份验收记录');
      if(op==='iq-save-switch')download(w.savedInput&&(w.savedInput.record.result.measured||w.savedInput.prior.length)?w.savedInput:w,'archive');
      const next=replacement;replacement=null;return publish(next);
    }
    if(op==='iq-save-demo'&&w.origin==='demo')return download(w,'archive');
    if(op==='iq-file'){
      if(pickUnit(w)!==w.unit)await stage(w,{unit:pickUnit(w)},false);
      return download(w,k);
    }
    if(op==='iq-new')return protect(await fresh(w.plan,w.back));
    if(op==='iq-resume'&&w.savedInput)return publish(w.savedInput);
    if(op==='iq-order')return anchor(w);
    if(op==='iq-confirm'){
      if(!modal.querySelector('#iq-anchor')?.checked)throw Error('请先确认 A 端线芯身份与 B 端退针条件');
      const order=await correctiveOrder(w.plan,w.bits,{...metadata(w),anchorA:true});
      if(w!==at())throw Error('目标接线已变化，请重新验收');
      setOrder({order,imported:true,fromInspection:true});return;
    }
    if(op==='iq-input')return selectFile('iq-input');
    if(op==='iq-demo'){
      const id=document.querySelector('[data-control="iq-demo"]').value;
      if(!Object.hasOwn(scenarios,id))throw Error('请重新选择演示');
      const bits=simulateCable(w.plan,id);
      const savedInput=w.origin==='entered'?w:w.savedInput;
      if(w.origin==='entered'){
        const next=await fresh(w.plan,w.back);next.savedInput=savedInput;
        next.unit=pickUnit(w);next.origin='demo';next.scenario=id;next.bits=bits;
        next.record=await inspectionRecord(next.plan,bits,metadata(next));
        choose(next,next.record.result.next??next.record.result.wrong[0]??1);
        return publish(next);
      }
      return stage(w,{bits,scenario:id,origin:'demo',undo:[]});
    }
    if(op==='iq-round'){
      if(!w.record.result.measured)throw Error('本轮还没有读数');
      if(w.prior.length>=31)throw Error('已达 32 轮，请保存本档后另建记录');
      await stage(w,{bits:blankReadings(w.plan),prior:w.record.rounds,scenario:null,undo:[],keys:false});
      toast('上轮已保留，本轮从空白读数开始');return;
    }
    if(op==='iq-page'){w.page=Number(k);return redraw();}
    if(op==='iq-next'||op==='iq-go'){
      const n=op==='iq-next'?w.record.result.next:Number(k);
      if(!n||!w.plan.tests[n-1])return;
      choose(w,n);redraw();
      document.querySelector('#iq-bench')?.scrollIntoView({block:'nearest'});return;
    }
    if(op==='iq-mark'){
      if(!['1','0','?'].includes(k))throw Error('仅接收通、断或未测');
      const pos=w.at-1,bits=w.bits.slice(0,pos)+k+w.bits.slice(w.at);
      const undo=w.bits===bits?w.undo:[...w.undo.slice(-127),{at:w.at,previous:w.bits[pos],scenario:w.scenario}];
      const prior=w.at;
      await stage(w,{bits,scenario:null,undo});
      if(k==='?'&&prior===w.at&&w.record.result.missing.length>1){
        const rows=w.record.result.missing;
        choose(w,rows.find(i=>i>prior)??rows[0]);redraw();
      }else if(prior===w.at&&w.record.result.cycles.length){
        const rows=w.record.result.revisit;
        choose(w,rows[(rows.findIndex(x=>x.seq===prior)+1)%rows.length].seq);redraw();
      }
      return;
    }
    if(op==='iq-undo'&&w.undo.length){
      const old=w.undo.at(-1);
      const bits=w.bits.slice(0,old.at-1)+old.previous+w.bits.slice(old.at);
      await stage(w,{bits,scenario:old.scenario,undo:w.undo.slice(0,-1),at:old.at},false);
    }
  }
  async function change(op,v,node){
    const w=at();if(!w)return;
    if(op==='iq-keys'){w.keys=node.checked;return;}
    if(op==='iq-filter'){w.filter=v;w.page=0;return redraw();}
    if(op==='iq-scope'){
      const plan=await incomingPlan(w.plan.project,w.plan.harness,{populated:v==='populated'});
      node.value=w.plan.populated?'populated':'all';
      const next=await fresh(plan,w.back);next.unit=pickUnit(w);next.record=await inspectionRecord(plan,next.bits,metadata(next));
      return protect(next);
    }
  }
  async function load(kind,text){
    if(kind==='iq-archive'){
      const {plan,record}=await verifyInspection(parseJSON(text));
      return protect(await fresh(plan,plan.project.schema==='boardlink/1'?'pair':'overview',record));
    }
    const w=at();
    if(!w||s.page!==page)throw Error('请先打开要验收的线束');
    const unit=pickUnit(w);
    const bits=readIncoming(w.plan,text,{origin:w.origin,unit});
    if(w.record.result.measured){
      const item=await inspectionRecord(w.plan,bits,{...metadata(w),unit,scenario:null});
      const next=await fresh(w.plan,w.back,item);next.savedInput=w.savedInput;
      return protect(next);
    }
    await stage(w,{bits,unit,scenario:null,undo:[]});toast('已按图纸、样件号和测试顺序重新核对');
  }
  document.addEventListener('keydown',e=>{
    const w=at();
    if(s.page!==page||modal.open||!w?.keys||w.wait||e.repeat||e.ctrlKey||e.metaKey||e.altKey||
      e.target.closest('input:not([data-control="iq-keys"]),select,textarea,[contenteditable]')||!['1','0','?'].includes(e.key))return;
    e.preventDefault();act('iq-mark',e.key).catch(problem);
  });
  return {act,change,load};
}
