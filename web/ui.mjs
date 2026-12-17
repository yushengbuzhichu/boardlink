import {escapeHTML as E} from '/src/report.mjs';
import {STATUS} from '/src/engine.mjs';
export {E};
const paths={
 overview:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
 bus:'M3 9h18M3 15h18M5 5v4m7 0V5m7 0v4M5 15v4m7-4v4m7-4v4',
 wiring:'M4 6h3c5 0 5 12 10 12h3M4 18h3c5 0 5-12 10-12h3M2 4v4m20-4v4M2 16v4m20-4v4',
 probe:'M12 3v4m0 10v4M3 12h4m10 0h4M12 5a7 7 0 1 0 .01 0M12 10a2 2 0 1 0 .01 0',
 batch:'M3 5h4v4H3zM3 15h4v4H3zM11 7h10M11 17h10M15 3v8M18 13v8',
 chip:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
 check:'m5 12 4 4L19 6',warn:'M12 3 2 20h20L12 3ZM12 9v4m0 3v.4',
 up:'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',down:'M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5',
 arrow:'M4 12h16m-6-6 6 6-6 6',chev:'m9 6 6 6-6 6',close:'M6 6l12 12M18 6 6 18',
 refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',link:'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 4a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 unlock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8-1M12 14v3',
 book:'M12 6C7 3 3 5 3 5v14s4-2 9 1c5-3 9-1 9-1V5s-4-2-9 1Zm0 0v14',
 edit:'m4 16-1 5 5-1L20 8l-4-4L4 16Zm9-9 4 4',
 clock:'M12 3a9 9 0 1 0 .01 0M12 7v5l3 2',
 plus:'M12 5v14M5 12h14',minus:'M5 12h14',bolt:'m13 2-9 12h7l-1 8 10-13h-8l1-7',
 file:'M6 3h8l5 5v13H6zM14 3v6h5M9 13h7M9 17h5',
 chart:'M4 19V5M4 19h16M8 15v-4m5 4V6m5 9V9',
 eye:'M2 12q10-15 20 0-10 15-20 0ZM12 9a3 3 0 1 0 .01 0',
 back:'M9 6 3 12l6 6M3 12h12a5 5 0 0 1 5 5v2',
 layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
 shield:'M12 3 4 6v6q0 6 8 10 8-4 8-10V6L12 3Zm-4 9 3 3 5-6',
 gear:'M12 3v3m0 12v3M3 12h3m12 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M12 6a6 6 0 1 0 .01 0',
 menu:'M3 6h18M3 12h18M3 18h18',play:'M6 4v16l13-8z',dot:'M12 8a4 4 0 1 0 .01 0',
 camera:'M3 7h5l2-3h4l2 3h5v13H3zM12 9a4 4 0 1 0 .01 0',
};
export const icon=(name,size=17)=>'<svg class="ico" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(paths[name]??paths.dot)+'"/></svg>';
export const btn=(action,label,ic='',cls='',attr='')=>'<button type="button" class="btn '+cls+'" data-act="'+E(action)+'" '+attr+'>'+(ic?icon(ic):'')+E(label)+'</button>';
export const badge=(state,txt)=>'<span class="badge '+state+'">'+icon(state==='pass'?'check':state==='pending'?'clock':'warn',14)+E(txt??STATUS[state])+'</span>';
export const opts=(entries,chosen)=>Object.entries(entries).map(([k,v])=>'<option value="'+E(k)+'"'+(k===String(chosen)?' selected':'')+'>'+E(v)+'</option>').join('');
export const pick=(code,entries,v,label,cls='')=>'<select class="'+cls+'" data-control="'+E(code)+'" aria-label="'+E(label)+'">'+opts(entries,v)+'</select>';
export const section=(title,desc='',action='')=>'<div class="section-title"><div><h2>'+E(title)+'</h2>'+(desc?'<p>'+E(desc)+'</p>':'')+'</div>'+action+'</div>';
export const stat=(title,value,detail='',tone='')=>'<div class="stat '+tone+'"><span>'+E(title)+'</span><strong>'+E(value)+'</strong><small>'+E(detail)+'</small></div>';
export const busy=(msg='正在计算')=>'<div class="loading"><span class="spinner"></span>'+E(msg)+'</div>';
export const compact=n=>String(n).padStart(2,'0');
export const sourceLabel=p=>p.source?.type==='eprj3'?'EDA 直读':p.source?.type==='JLCEDA'?'JLCEDA 网表':'手工声明';
export const variants={v2:'驱动 V2 · 沿用旧线束',v1:'驱动 V1 · 基准装配',redundant:'V1 · 九芯双回地',locked:'V2 · 端子 1 锁定',sealed:'V2 · H2 封胶不可改线',overload:'V1 · 传感器过载',unknown:'V1 · 缺少负载数据',crossed:'V1 · 串口跨通道'};
