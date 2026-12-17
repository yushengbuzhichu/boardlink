import {inspectSystem} from './system.mjs';
import {checkSeat} from './keying-sites.mjs';

// A cable plug retains its wire positions. The panel seat maps cavity i
// to a possibly different *electrical pin label*. Moving a plug never
// means renaming the net or flipping pin numbers with the part rotation.
export function replayPlug(ctx,from,to,swap=false){
  const a=ctx.seats.find(x=>x.port===from),b=ctx.seats.find(x=>x.port===to);
  checkSeat(a&&b&&a!==b&&a.reach.includes(to)&&a.plug.mate===b.board.mate,'该方向没有已确认的可达同壳插合');
  checkSeat(!swap||b.reach.includes(from)&&b.plug.mate===a.board.mate,'缺少反向可达或配套线壳，不能当作整对互换');
  const project=structuredClone(ctx.project);
  for(const h of project.harnesses){
    const original=[h.from,h.to];
    let cut=false;
    for(const [i,key] of ['from','to'].entries()){
      const port=original[i];
      if(port!==from&&port!==to)continue;
      const [old,target]=port===from?[a,b]:[b,a];
      h[key]=target.port;
      const pin=i?'b':'a';
      for(const w of h.wires)if(w[pin]!==null){
        const k=old.cavities.indexOf(w[pin]);
        checkSeat(k!==-1&&target.cavities[k]!==undefined,'线壳腔位映射缺失');
        w[pin]=target.cavities[k];
      }
      if(!swap&&port===to)cut=true;
    }
    // The displaced plug is free. The vacated seat remains as a bookkeeping
    // endpoint with every core open, never as an electrical connection.
    if(cut)for(const w of h.wires)w.b=null;
  }
  project.title=(swap?'互换模拟 ':'单插模拟 ')+from+' → '+to;
  return {project,current:inspectSystem(project),disconnected:swap?null:b.endpoint.plug};
}

const group=[
  ['POWER_SHORT','SOURCE_FIGHT','POWER_SIGNAL','LOAD_GROUND','PAIR_MIXED'],
  ['VOLTAGE_RANGE','LOGIC_RANGE','RAIL_MISMATCH','OVER_BUDGET','NC_CONNECTED'],
  ['TX_TX','RX_RX','DRIVER_FIGHT','SERVICE_MISMATCH','PAIR_REVERSED'],
  ['NO_SUPPLY','NO_DRIVER','NO_RECEIVER'],['REQUIRED_OPEN']
];
const priority=code=>{const k=group.findIndex(set=>set.includes(code));return k<0?group.length:k;};
export function eventResult(ctx,a,b,swap){
  const {current,disconnected}=replayPlug(ctx,a.port,b.port,swap);
  const sorted=[...current.findings].sort((x,y)=>Number(x.level!=='conflict')-Number(y.level!=='conflict')||
    priority(x.code)-priority(y.code));
  const f=sorted[0];
  return {kind:swap?'swap':'single',from:a.port,to:b.port,plug:a.endpoint.plug,disconnected,
    status:current.status,conflicts:current.counts.conflict,pending:current.counts.pending,
    codes:[...new Set(sorted.map(x=>x.code))],lead:f?{code:f.code,title:f.title,detail:f.detail,
      path:f.path.map(x=>x.pin),wires:f.pathWires}:null};
}
