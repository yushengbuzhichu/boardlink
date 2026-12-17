import {randomBytes} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {digest} from './eda.mjs';
import {packageZip} from './zip.mjs';
import {runKeying} from './keying-io.mjs';
import {assessBus} from './rs485-review.mjs';
import {loadBus} from './rs485-load.mjs';
import {assessKeying,adoptKeying} from './keying.mjs';
import {checkSeat} from './keying-sites.mjs';
import {fieldModels} from './keying-field.mjs';
import {requireFieldBuild} from './keying-build.mjs';
import {record} from './netlist.mjs';

// No browser-provided paths, project records, native code or file names.
// Validate a fresh solution against the fixed sources before invoking EDA.
export async function serveKeying(input,{work,sources,local}){
  checkSeat(record(input)&&record(input.profile)&&Object.keys(input).every(k=>['profile','id'].includes(k))&&
    Number.isInteger(input.id)&&input.id>=1&&input.id<=16,'仅接受三站清单与有效方案号');
  const {kit}=await loadBus('field'),bus=assessBus(kit).current.bus;
  const original=assessKeying(bus.project,input.profile,{models:fieldModels(bus),limit:16});
  const test=adoptKeying(original,input.id);
  requireFieldBuild(test);
  const temp=resolve(work??join(tmpdir(),'boardlink')),out=join(temp,'keying-'+randomBytes(12).toString('hex'));
  const {report,files}=await runKeying('field',{out,work:temp,native:true,fix:true,use:String(input.id),build:true},original.profile);
  checkSeat(report.built&&report.status==='pass','原生改版没有通过复查');
  const bytes=packageZip(files);
  const entries=report.built.boards.map(b=>{
    const entry={id:'local-'+(local.length+1),label:b.station+' · 改版 '+report.profile.seats.filter(s=>s.port.startsWith(b.station+'/')).map(s=>s.family.toUpperCase()).join(' / ')};
    sources.set(entry.id,join(out,b.entry));local.push(entry);
    return {entry,station:b.station,pcb:'data:image/png;base64,'+files[b.pcb].toString('base64'),
      schematic:'data:image/png;base64,'+files[b.schematic].toString('base64')};
  });
  return {report,entries,name:'BL-Field-Keys.zip',archive:bytes.toString('base64'),archiveSha256:digest(bytes)};
}
