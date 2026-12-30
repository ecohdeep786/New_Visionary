import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Minus, Plus, RotateCcw, ScanSearch, X } from 'lucide-react';
import { drawLesson, initialCamera } from '@/lib/lessonModels';
import { placeLessonPins } from '@/lib/lessonProjection';
import { lessonCopy } from '@/lib/visualLesson';

const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));

export default function LessonCanvas({model,setting,playing=false,preview=false,locale='en',label,onPause,linkedParts,onSelect,words,pose,onCamera,onPart,onUnavailable,replay,temporary=false,clock,step}) {
  const surface=useRef(null), camera=useRef(initialCamera(model)), drag=useRef(null);
  const elapsed=useRef(0), redraw=useRef(null);
  const [unavailable,setUnavailable]=useState(false);
  const [inspecting,inspect]=useState(false), [pins,setPins]=useState([]), [part,select]=useState(0);
  const expanded=inspecting && !playing && !preview;
  const selected=linkedParts?setting:part<pins.length?part:0;
  const t=lessonCopy(locale);
  const shared=Boolean(onCamera);
  const {yaw,pitch,zoom:scale}=pose ?? {};
  useEffect(()=>{
    const current=camera.current;
    if(yaw===undefined || (current.yaw===yaw && current.pitch===pitch && current.zoom===scale)) return;
    camera.current={yaw,pitch,zoom:scale};
    redraw.current?.();
  },[yaw,pitch,scale]);
  const inspectPart=n=>{
    if (linkedParts) onSelect(n);
    else { select(n); onPart?.(pins[n]?.label); }
  };
  const interrupted=useRef(null);
  const lastReplay=useRef(replay);
  useEffect(()=>{
    if(replay===undefined && !temporary && !interrupted.current) {
      lastReplay.current=undefined;
      if(clock) redraw.current?.();
      return;
    }
    if(temporary && !interrupted.current) interrupted.current={time:elapsed.current,view:{...camera.current}};
    if(!temporary && interrupted.current) {
      elapsed.current=interrupted.current.time;
      camera.current=interrupted.current.view;
      interrupted.current=null;
    } else if (replay!==undefined && (lastReplay.current!==undefined || replay>0)) elapsed.current=0;
    lastReplay.current=replay;
    redraw.current?.();
  },[replay,setting,temporary,clock,step,locale]);
  const partLabel=expanded ? pins[selected]?.label : null;
  useEffect(()=>{onPart?.(partLabel || null);},[onPart,partLabel]);
  useEffect(()=>{ if (unavailable) onUnavailable?.(); },[unavailable,onUnavailable]);
  const partName=n=>linkedParts?.[n] ?? t(pins[n]?.label);
  useEffect(()=>{ if(playing) inspect(false); },[playing]);
  useEffect(()=>{ select(0); },[setting]);
  useEffect(()=>{
    const canvas=surface.current;
    let ctx;
    try { ctx=canvas.getContext('2d'); } catch { setUnavailable(true); return; }
    if(!ctx) { setUnavailable(true); return; }
    let active=false, id, last=0, width=0, height=0;
    const theme=canvas.closest('[data-appearance]') || document.documentElement;
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const draw=()=>{
      if(!width || !height) return;
      if(clock) elapsed.current=clock.elapsed()/1000;
      const still=shared || motion.matches || theme.dataset.motion==='reduced' || preview || model==='trolley';
      const view=camera.current;
      // A slow orbit adds parallax to static scenes. Direct manipulation
      // stops the lesson clock so the learner can inspect a precise angle.
      const yaw=view.yaw+(still?0:.105*Math.sin(elapsed.current*.47));
      const parts=drawLesson(ctx,width,height,model,setting,elapsed.current,{...view,yaw},theme.dataset.dark==='true',words);
      if(expanded) setPins(placeLessonPins(parts,width,height));
    };
    const frame=now=>{
      if(now-last>=1000/30) {
        if(last && !clock) elapsed.current+=Math.min(.08,(now-last)/1000);
        last=now;
        draw();
      }
      id=requestAnimationFrame(frame);
    };
    function sync() {
      cancelAnimationFrame(id);
      last=0;
      if(active && !document.hidden) {
        draw();
        // Reduced motion starts paused and removes camera movement. Pressing
        // Play explicitly still demonstrates the motion being taught.
        if(playing && !preview) id=requestAnimationFrame(frame);
      }
    }
    function resize() {
      if(preview && !active) return;
      width=canvas.clientWidth;
      height=canvas.clientHeight;
      if(!width || !height) return;
      const dpr=Math.min(2,window.devicePixelRatio || 1,2400/width);
      const w=Math.round(width*dpr), h=Math.round(height*dpr);
      if(canvas.width!==w) canvas.width=w;
      if(canvas.height!==h) canvas.height=h;
      ctx.setTransform(dpr,0,0,dpr,0,0);
      // Resizing clears the bitmap. Paint the paused scene immediately even
      // when visibility events lag behind a dialog opening or a tab switch.
      // Off-screen previews still exit above. Only sync() starts animation.
      draw();
    }
    const visible=new IntersectionObserver(([entry])=>{
      active=entry.isIntersecting;
      if(preview && active) resize();
      else sync();
    });
    const size=new ResizeObserver(resize);
    const changes=new MutationObserver(sync);
    changes.observe(theme,{attributes:true,attributeFilter:['data-dark','data-motion']});
    size.observe(canvas);
    visible.observe(canvas);
    document.addEventListener('visibilitychange',sync);
    motion.addEventListener('change',sync);
    redraw.current=draw;
    resize();
    return ()=>{
      size.disconnect(); visible.disconnect(); changes.disconnect();
      document.removeEventListener('visibilitychange',sync);
      motion.removeEventListener('change',sync);
      redraw.current=null;
      cancelAnimationFrame(id);
    };
  },[model,setting,playing,preview,expanded,words,shared,clock]);
  function changed() {
    redraw.current?.();
    onCamera?.({...camera.current});
  }
  function rotate(dx,dy) {
    camera.current.yaw+=dx;
    camera.current.pitch=clamp(camera.current.pitch+dy,-1.42,1.42);
    changed();
  }
  function zoom(factor) {
    camera.current.zoom=clamp(camera.current.zoom*factor,.69,2.2);
    changed();
  }
  function reset() {
    clock?.reset();
    elapsed.current=0;
    camera.current=initialCamera(model);
    changed();
  }
  if(preview) return <canvas className="demo-drawing lesson-preview" width="420" height="224" ref={surface} aria-hidden="true"/>;
  return <div className="lesson-viewport">
    <canvas ref={surface} role="img" tabIndex={0} aria-label={label+' · '+t('Drag or use the arrow keys to rotate')}
      onPointerDown={e=>{
        if(!e.isPrimary || e.button!==0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current=[e.clientX,e.clientY];
        onPause();
      }}
      onLostPointerCapture={()=>{drag.current=null;}}
      onPointerMove={e=>{
        if(!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const [x,y]=drag.current;
        drag.current=[e.clientX,e.clientY];
        rotate((e.clientX-x)*.009,(e.clientY-y)*.009);
      }}
      onKeyDown={e=>{
        const delta={ArrowLeft:[-.16,0],ArrowRight:[.16,0],ArrowUp:[0,-.16],ArrowDown:[0,.16]}[e.key];
        if(!delta) return;
        e.preventDefault(); e.stopPropagation(); onPause(); rotate(...delta);
      }}/>
    {!unavailable && <>
      <div className="lesson-inspector">
        <button type="button" aria-label={t('Inspect parts')} title={t('Inspect parts')} aria-pressed={expanded}
          onClick={()=>{onPause();inspect(!expanded);select(0);onPart?.(null);}}>
          {expanded?<X size={17}/>:<><ScanSearch size={16}/>{t('Inspect')}</>}
        </button>
        {expanded && pins.length>0 && <>
          <span role="status">{selected+1} · {partName(selected)}</span>
          {pins.length>1 && <button type="button" aria-label={t('Next part')} title={t('Next part')}
            onClick={()=>inspectPart((selected+1)%pins.length)}><ChevronRight size={17}/></button>}
        </>}
      </div>
      {expanded && <div className="lesson-pins">
        <svg aria-hidden="true">{pins.map(({label:name,x,y,left,top},i)=>
          <g key={name} data-active={i===selected || undefined}>
            <line x1={x} y1={y} x2={left} y2={top}/><circle cx={x} cy={y} r="3.5"/>
          </g>)}</svg>
        {pins.map(({label:name,left,top},i)=>
          <button type="button" key={name} aria-label={linkedParts?(i+1)+' · '+partName(i):partName(i)}
            aria-pressed={selected===i} title={partName(i)}
            style={{left,top}} onClick={()=>inspectPart(i)}><span>{i+1}</span></button>)}
      </div>}
    </>}
    {unavailable ? <p>{label}</p> : <div className="lesson-camera">
      {[[Minus,'Zoom out',()=>zoom(1/1.17)],[Plus,'Zoom in',()=>zoom(1.17)],[RotateCcw,'Reset view',reset]].map(([Icon,name,action])=>
        <button type="button" key={name} title={t(name)} aria-label={t(name)} onClick={()=>{onPause();action();}}><Icon size={17}/></button>)}
    </div>}
  </div>;
}
