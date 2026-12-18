import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {parseJSON} from './netlist.mjs';
import {connectInput} from './connect-io.mjs';
import {normalizeStock,compareStock,stockHTML} from './cable-stock.mjs';
const json=v=>JSON.stringify(v,null,2)+'\n';
export async function runReuse(key,opts){
  if(!opts.stock)throw Error('请用 --stock 指定成品线库存档案');
  const stock=normalizeStock(parseJSON(await readFile(opts.stock,'utf8'),'成品线库存'));
  const result=await connectInput(key,opts);
  if(result.status!=='pass'||!result.project)throw Error('目标双板尚未确定唯一接法');
  const report=compareStock(result.project,stock);
  if(opts.out){
    const dir=resolve(opts.out);await mkdir(dirname(dir),{recursive:true});await mkdir(dir);
    for(const [name,body] of Object.entries({'reuse.json':json(report),'index.html':stockHTML(report)}))
      await writeFile(join(dir,name),body,{flag:'wx'});
  }
  if(opts.json)console.log(json(report));else{
    console.log('成品线库存比对　目标 '+report.target.order.map(x=>x??'NC').join(','));
    for(const x of report.items)console.log(x.id+'　'+x.result.action+'　'+x.result.reason);
    if(opts.out)console.log('已写出 '+resolve(opts.out));
  }
  process.exitCode=report.chosen?0:2;
}
