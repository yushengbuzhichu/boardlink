import {deflateRawSync} from 'node:zlib';

// One in-memory, UTF-8, non-ZIP64 archive of explicit delivery files. Never
// walks a directory or follows filesystem links to collect neighboring data.
const lut=Uint32Array.from({length:256},(_,i)=>{
  let c=i;
  for(let j=0;j<8;j++)c=c&1?0xEDB88320^(c>>>1):c>>>1;
  return c;
});
function crc32(bytes){
  let v=-1;for(const x of bytes)v=lut[(v^x)&255]^(v>>>8);
  return (v^-1)>>>0;
}
function ints(...parts){
  const buffer=Buffer.alloc(parts.reduce((n,p)=>n+(Array.isArray(p)?4:2),0));
  let offset=0;
  for(const p of parts)offset=Array.isArray(p)?buffer.writeUInt32LE(p[0],offset):buffer.writeUInt16LE(p,offset);
  return buffer;
}
export function packageZip(files){
  const keys=Object.keys(files).sort(),seen=new Set();
  if(!keys.length||keys.length>300)throw Error('工程包文件数量超限');
  const data=[],directory=[];
  let offset=0,total=0;
  for(const key of keys){
    if(key.length>180||key.split('/').some(k=>!/^[A-Z0-9_-][A-Z0-9._-]*$/i.test(k)||k.endsWith('.'))||
      seen.has(key.toLowerCase()))throw Error('工程包文件名无效或重复');
    seen.add(key.toLowerCase());
    const name=Buffer.from(key),body=Buffer.from(files[key]);
    total+=body.length;
    if(total>64*1024*1024)throw Error('工程包超过 64 MiB');
    const packed=deflateRawSync(body,{level:6});
    // 1980-01-01 is the minimum DOS timestamp. Time of creation, where
    // relevant, is in the engineering evidence rather than ZIP metadata.
    const common=ints(20,0x800,8,0,33,[crc32(body)],[packed.length],[body.length],name.length,0);
    const local=Buffer.concat([ints([0x04034b50]),common,name,packed]);
    data.push(local);
    directory.push(Buffer.concat([ints([0x02014b50],20),common,ints(0,0,0,[0],[offset]),name]));
    offset+=local.length;
  }
  const central=Buffer.concat(directory),n=keys.length;
  return Buffer.concat([...data,central,ints([0x06054b50],0,0,n,n,[central.length],[offset],0)]);
}
