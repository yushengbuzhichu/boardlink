import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {check} from './rs485-source.mjs';
import {loadBus,readBusJSON} from './rs485-load.mjs';
import {assessBus,busSummary} from './rs485-review.mjs';
import {busFiles} from './rs485-export.mjs';
import {meterTicket,readTicket} from './rs485-ticket.mjs';

export async function writeBus(out,files){
  const dir=resolve(out);
  await mkdir(dirname(dir),{recursive:true});
  try{await mkdir(dir);}catch(e){
    if(e.code==='EEXIST')throw Error('输出目录已存在，请换一个新目录，原文件不会被覆盖');
    throw e;
  }
  for(const [name,content] of Object.entries(files))await writeFile(join(dir,name),content,{flag:'wx'});
}
export async function runBus(key,opts){
  check(!opts.fix||opts.out,'--fix 需要 --out 新目录保存返工副本');
  check(!opts.fix||!opts.read,'原装读数不能充当返工后的复测，请将 --read 与 --fix 分开执行');
  const sheet=opts.read!==undefined&&/\.csv$/i.test(opts.read);
  let observations=opts.read===undefined||sheet?undefined:await readBusJSON(opts.read);
  const csv=sheet?await readFile(opts.read,'utf8'):null;
  const {kit,proofs}=await loadBus(key,opts);
  if(opts.meter!==undefined)kit.meter=await readBusJSON(opts.meter);
  if(opts.profile!==undefined)kit.power=await readBusJSON(opts.profile);
  if(sheet)observations=readTicket(await meterTicket(assessBus(kit).current),csv);
  const r=assessBus(kit,{observations,fix:!!opts.fix});
  if(proofs)r.nativeProofs=proofs;
  if(opts.out)await writeBus(opts.out,await busFiles(kit,r));
  console.log(opts.json?JSON.stringify(r,null,2):busSummary(r));
  process.exitCode={pass:0,conflict:2,pending:3}[r.status];
}
