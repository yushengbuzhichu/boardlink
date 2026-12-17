import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {editorViews} from '../src/eda-assets.mjs';

function session(box,fail=''){
  const calls=[],selected=[];
  const image=new Blob(['sample'],{type:'image/png'});
  const part={getState_Designator:()=> 'U2',getState_PrimitiveId:()=> 'only-this-part'};
  const pin={getState_X:()=>1370,getState_Y:()=>1900,getState_PadNumber:()=>6,getState_PinNumber:()=>6,getState_Net:()=> 'D1_POS'};
  const parts={getAll:()=>[part],getAllPinsByPrimitiveId:()=>[pin]};
  const eda={sch_PrimitiveComponent:parts,pcb_PrimitiveComponent:parts,
    dmt_Pcb:{getAllPcbsInfo:()=>[{uuid:'pcb'}]},
    dmt_EditorControl:{
      openDocument:id=>id,waitForDocumentReady:()=>true,activateDocument:()=>true,zoomToAllPrimitives:()=>true,
      zoomToRegion:(...args)=>{calls.push('region '+args.at(-1));return true;},
      zoomToSelectedPrimitives:id=>{calls.push('fit '+id);return box;},
      getCurrentRenderedAreaImage:id=>{
        if(id==='pcb'&&fail==='during-fit'&&selected.length)throw Error('fit image');
        if(id==='pcb'&&fail==='during-mark'&&calls.includes('mark pcb'))throw Error('mark image');
        return image;
      },
      generateIndicatorMarkers:(...args)=>{calls.push('mark '+args.at(-1));return true;},
      removeIndicatorMarkers:id=>{calls.push('unmark '+id);return true;}
    },
    pcb_SelectControl:{
      doSelectPrimitives:ids=>{calls.push('select '+ids.join());selected.push(...ids);return true;},
      clearSelected:()=>{calls.push('clear');selected.length=0;return true;}
    }};
  // The real CLI serializes this function. Ensure no accidental Node closure
  // is needed to select, fit and release a component in the editor.
  const fn=runInNewContext('('+editorViews.toString()+')',{eda,btoa,setTimeout:cb=>cb()});
  return {calls,selected,run:()=>fn({page:[{uuid:'sch',name:'P1'}]},'sch',{ref:'U2',number:'6',expectedNet:'D1_POS'})};
}
const good={left:900,right:1700,bottom:1400,top:2020};
test('PCB focus fits the exact component and releases it before rendering the temporary pad marker',async()=>{
  const s=session(good),v=await s.run();
  assert.equal(v.pcb.point.netMatches,true);
  assert.deepEqual({...v.pcb.focus.bounds},good);assert.equal(v.pcb.focus.method,'component');
  assert.deepEqual(s.calls,['region sch','mark sch','unmark sch','select only-this-part','fit pcb','clear','mark pcb','unmark pcb']);
  assert.deepEqual(s.selected,[]);
});
test('a false viewport, off-screen pad or capture failure cannot leave a stale selection or marker',async()=>{
  for(const box of [false,{...good,top:1600},{...good,right:1000},{...good,left:NaN},{}]){
    const s=session(box);
    await assert.rejects(s.run(),/视口/);assert.equal(s.calls.at(-1),'clear');assert.deepEqual(s.selected,[]);
  }
  for(const failure of ['during-fit','during-mark']){
    const s=session(good,failure);
    await assert.rejects(s.run(),/image/);assert.deepEqual(s.selected,[]);
    assert.equal(s.calls.at(-1),failure==='during-mark'?'unmark pcb':'clear');
  }
});
