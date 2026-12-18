/** Physical contact numbers are one-based. A full permutation remains the
 * shorthand used by the original adapter generator. A sparse map must carry
 * the exact output size, including any trailing unpopulated positions. */
export const mapFormat='boardlink-pin-map/1';
export function pinOrder(order){
  if(!Array.isArray(order)||order.length<2||order.length>16)throw Error('转接板需要 2 至 16 个针位');
  const out=Array.from(order,k=>contact(k,order.length));
  if(new Set(out).size!==out.length)throw Error('同一输出针不能分配给多个输入针');
  return out;
}
function contact(k,n){
  if(!['number','string'].includes(typeof k)||!/^([1-9]|1[0-6])$/.test(String(k))||Number(k)>n)
    throw Error('目标针号须从 1 连续编号，不能缺针或越界');
  return Number(k);
}
export function pinMap(request){
  if(Array.isArray(request))return {format:mapFormat,order:pinOrder(request),outputs:request.length};
  if(request?.format!==mapFormat||!Array.isArray(request.order)||request.order.length<2||request.order.length>16||
      !Number.isInteger(request.outputs)||request.outputs<2||request.outputs>16||
      Object.keys(request).some(k=>!['format','order','outputs'].includes(k)))
    throw Error('转接板映射须明确给出两端各 2 至 16 个针位');
  const order=Array.from(request.order,k=>k===null?null:contact(k,request.outputs));
  const used=order.filter(n=>n!==null);
  if(!used.length)throw Error('转接板至少需要一条有效接线');
  if(new Set(used).size!==used.length)throw Error('同一输出针不能分配给多个输入针');
  return {format:mapFormat,order,outputs:request.outputs};
}
export function mapContacts(request){
  const map=pinMap(request),{order,outputs}=map;
  const counts=[order.length,outputs],spares=[],pairs=[];
  for(const [i,to] of order.entries()){
    if(to===null)spares.push('J51.'+(i+1));
    else pairs.push({from:i+1,to});
  }
  for(let i=1;i<=outputs;i++)if(!order.includes(i))spares.push('J52.'+i);
  return {map,counts,spares,pairs};
}
export const pinLabel=order=>order.map(n=>n??'NC').join(' · ');
export function enteredMap(text,outputs){
  if(typeof text!=='string')throw Error('请按输入端针号填写输出针序');
  const values=text.trim().split(/\s*[,，]\s*|\s+/);
  if(outputs===undefined||outputs===''){
    if(values.some(v=>/^nc$/i.test(v)))throw Error('有预留针时请明确填写输出总针数');
    return pinOrder(values);
  }
  if(!/^([2-9]|1[0-6])$/.test(String(outputs)))throw Error('输出总针数为 2 至 16 的整数');
  return pinMap({format:mapFormat,outputs:Number(outputs),order:values.map(v=>/^nc$/i.test(v)?null:v)});
}
