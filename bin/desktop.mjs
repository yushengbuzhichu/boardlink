#!/usr/bin/env node
import {serve} from '../src/server.mjs';
import {resolve,extname} from 'node:path';
import {snapshot} from '../src/eda.mjs';

try{
  if(Number(process.versions.node.split('.')[0])<22)throw Error('请先安装 Node.js 22 或更高版本。');
  const projects=process.argv.slice(2).map(f=>resolve(f));
  for(const f of projects){
    if(extname(f).toLowerCase()!=='.eprj3')throw Error('拖入的文件应为 .eprj3 工程索引。离线网表请双击启动后在网页导入。');
    await snapshot(f);
  }
  await serve({open:true,projects});
  console.log('只在本机运行。请保留此窗口，关闭窗口或按 Ctrl+C 可以停止服务。');
}catch(e){
  console.error('板间通 · '+(e.code?'工程无法读取或服务启动失败，请检查文件权限。':e.message));
  process.exitCode=1;
}
