import {planConnection} from '/src/connect.mjs';
import {scanInterfaces} from '/src/interfaces.mjs';
import {reviewAdapters} from '/src/adapter.mjs';
import {designRequest} from '/src/synthesis.mjs';
import {solveHarness} from '/src/system.mjs';
import {campaign} from '/src/campaign.mjs';
import {planIsolation,diagnosticSession} from '/src/diagnosis.mjs';
import {fixedPlan} from '/src/fixed.mjs';
import {resilienceReport} from '/src/resilience-report.mjs';
import {replayOutage} from '/src/resilience.mjs';
import {assessKeying,adoptKeying} from '/src/keying.mjs';
import {assessBus} from '/src/rs485-review.mjs';
import {assessPower} from '/src/power-review.mjs';
let session;
self.onmessage=({data:{key,op,system,config,id,readings,hypothesis}})=>{
  try {
    let value;
    if(op==='connect')value=planConnection(system,config);
    else if(op==='ports')value=scanInterfaces(system,config.sources,config.filter);
    else if(op==='keying'){
      const r=assessKeying(system,config.profile,{models:config.models,limit:16});
      value=config.choice?adoptKeying(r,config.choice):r;
    }
    else if(op==='rs485')value=assessBus(system,config);
    else if(op==='power')value=assessPower(system,config.profile,config.options);
    else if(op==='resilience')value=resilienceReport(system,config);
    else if(op==='outage')value=replayOutage(system,config.from,config.to,config.kind,config.objects);
    else if(op==='design')value=designRequest(system,id);
    else if(op==='solve')value=solveHarness(system,id);
    else if(op==='adapters')value=reviewAdapters(system,id,config.records);
    else if(op==='fixed')value=fixedPlan(system,config);
    else if(op==='batch')value=campaign(system);
    else if(op==='isolate'){
      const plan=planIsolation(system,config);
      const release=config.intactOnly?[]:plan.best.release;
      session=diagnosticSession(system,{...config,release});
      value={plan,release,step:session.identify([]),verify:session.verify()};
    } else if(op==='read')value=session.identify(readings);
    else if(op==='replay')value=session.replay(hypothesis);
    else if(op==='simulate')value=session.simulate(id,hypothesis);
    else throw Error('未知操作');
    self.postMessage({key,value});
  } catch(e){self.postMessage({key,error:e.message});}
};
