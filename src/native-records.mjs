import {readFileSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {digest} from './eda.mjs';

export const uid=(bytes=8)=>randomBytes(bytes).toString('hex');
export const encode=rows=>rows.map(({type,ticket,id,data})=>
  JSON.stringify({type,ticket,id})+'||'+(data===null?'':JSON.stringify(data))+'|').join('\n')+'\n';
export function decode(text){
  const docs=[];
  for(const line of text.trim().split(/\r?\n/)){
    const i=line.indexOf('||');
    if(i<1||!line.endsWith('|'))throw Error('本地设计记录不完整');
    const h=JSON.parse(line.slice(0,i)),data=JSON.parse(line.slice(i+2,-1)||'null');
    if(h.type==='DOCHEAD')docs.push({type:data.docType,uuid:data.uuid,items:[]});
    else docs.at(-1).items.push({...h,data});
  }
  return docs;
}

// Only layer tables, display defaults and design rules are inherited. Whitelist
// both the source digest and the record types. No existing pads, placements,
// project identity, copper, net names or wire records are reused.
function defaults(){
  const bytes=readFileSync(new URL('../examples/adapters/eda/bridge-6/pcb/PCB1.epcb2',import.meta.url));
  if(digest(bytes)!=='0cc6c95d17cf9729e4f917089c4df05f63b57ce90500a072db72bb8678ae503f')
    throw Error('内置双层设计规则来源发生变化，请使用完整的发行包');
  const docs=decode(bytes.toString('utf8'));
  const types=new Set(['PRIMITIVE','CANVAS','LAYER','ACTIVE_LAYER','LAYER_PHYS','RULE_TEMPLATE','RULE',
    'SILK_OPTS','D3_ATTRIBUTE','PREFERENCE','PANELIZE']);
  return (doc,add)=>{
    for(const r of docs.find(d=>d.type===doc).items)if(types.has(r.type)&&r.data)add(r.type,r.data,r.id);
  };
}

export function projectRecords(name,pages=1){
  if(!/^BL-[a-zA-Z0-9-]{1,48}$/.test(name)||!Number.isInteger(pages)||pages<1||pages>32)throw Error('工程名称或页数无效');
  const owner=uid(16),board=uid(),sch=uid(),pcb=uid(),client=uid(),copyDefaults=defaults();
  const now=new Date(),stamp=now.toISOString().slice(0,19).replace('T',' ');
  const version={version:String(now.getTime()),updateTime:now.getTime()};
  const ids=Array.from({length:pages},()=>uid());
  const index={name,owner_uuid:owner,creator_uuid:owner,created_at:stamp,updated_at:stamp,modifier_uuid:owner,
    content:'',archive:false,cbb_project:0,thumb:'',ticket:1,g_ticket:1,boards:[],block_symbol_attrs_groups:{},
    default_sheet:'',branch_uuid:'',pcb_count:1,format:'folder',profile:{
      boards:{[board]:{uuid:board,title:'Board1',zIndex:1}},
      schematics:{[sch]:{uuid:sch,name:'Interface',board,source:'',...version}},
      sheets:Object.fromEntries(ids.map((uuid,i)=>[uuid,{uuid,title:'P'+(i+1),schematic_uuid:sch,zIndex:i+1,source:'',...version}])),
      pcbs:{[pcb]:{uuid:pcb,title:'PCB1',board,parent_uuid:'',source:'',...version}},
      panels:{},blockSymbols:{},owner:{uuid:owner},simSchematics:{},simulations:{}},config:{defaultSheet:'',settings:{}}};
  function document(docType,uuid,metadata){
    const rows=[{type:'DOCHEAD',ticket:1,data:{docType,client,uuid,...version,editVersion:'2.3.0',user:{}}}];
    const add=(type,data,id=uid())=>{rows.push({type,ticket:rows.length,id,data});return id;};
    add('META',metadata,'META');
    if(docType==='PCB'||docType==='FOOTPRINT')copyDefaults(docType,add);
    if(docType==='SYMBOL'||docType==='SCH_PAGE')add('CANVAS',{originX:0,originY:0,yAxisDirection:'up'},'CANVAS');
    return {uuid,add,rows};
  }
  const config=document('SCH',sch,{title:'Interface',source:'',board,zIndex:null});
  const sheets=ids.map((uuid,i)=>document('SCH_PAGE',uuid,{title:'P'+(i+1),schematic:sch,source:'',zIndex:i+1}));
  const circuit=document('PCB',pcb,{title:'PCB1',parent:'',source:'',board,zIndex:null});
  const source=()=>uid(16)+'|'+owner;
  function finish(libs){
    const joinDocs=items=>items.map(d=>encode(d.rows)).join('');
    const entry=name+'.eprj3',files={
      [entry]:JSON.stringify(index,null,2)+'\n','sch/Interface/Interface.ecfg':encode(config.rows),
      'sch/Interface/Interface.evar':'','pcb/PCB1.epcb2':joinDocs([...libs,circuit])};
    sheets.forEach((s,i)=>files['sch/Interface/P'+(i+1)+'.esch2']=joinDocs([...libs,s]));
    return {entry,files};
  }
  return {document,sheets,circuit,source,finish};
}

export async function writeNative(folder,project){
  const base=resolve(folder);
  const names=Object.keys(project.files);
  if(!names.includes(project.entry)||names.some(n=>!(/^(BL-[a-zA-Z0-9-]{1,48}\.eprj3|sch\/Interface\/(Interface\.e(cfg|var)|P[1-9][0-9]?\.esch2)|pcb\/PCB1\.epcb2)$/.test(n))))
    throw Error('工程内部文件名无效');
  await mkdir(dirname(base),{recursive:true});await mkdir(base);
  for(const [file,text] of Object.entries(project.files)){
    const path=join(base,file);
    await mkdir(dirname(path),{recursive:true});
    await writeFile(path,text,{flag:'wx'});
  }
  return join(base,project.entry);
}
