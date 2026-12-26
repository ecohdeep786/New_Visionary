import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { drawLesson, initialCamera } from '@/lib/lessonModels';
import { lessonCopy } from '@/lib/visualLesson';

const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));

export default function LessonCanvas({model,setting,playing=false,preview=false,locale='en',label,onPause}) {
  const surface=useRef(null), camera=useRef(initialCamera(model)), drag=useRef(null);
  const elapsed=useRef(0), redraw=useRef(null);
  const [unavailable,setUnavailable]=useState(false);
  const t=lessonCopy(locale);
  useEffect(()=>{
    const canvas=surface.current;
    const ctx=canvas.getContext('2d');
    if(!ctx) { setUnavailable(true); return; }
    let active=false, id, last=0, width=0, height=0;
    const theme=canvas.closest('[data-appearance]') || document.documentElement;
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const draw=()=>{
      if(!width || !height) return;
      const still=motion.matches || theme.dataset.motion==='reduced' || preview;
      const view=camera.current;
      // A slow orbit adds parallax to static scenes. Direct manipulation
      // stops the lesson clock so the learner can inspect a precise angle.
      const yaw=view.yaw+(still?0:.105*Math.sin(elapsed.current*.47));
      drawLesson(ctx,width,height,model,setting,elapsed.current,{...view,yaw},theme.dataset.dark==='true');
    };
    const frame=now=>{
      if(now-last>=1000/30) {
        if(last) elapsed.current+=Math.min(.08,(now-last)/1000);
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
      width=canvas.clientWidth;
      height=canvas.clientHeight;
      if(!width || !height) return;
      const dpr=Math.min(2,window.devicePixelRatio || 1,2400/width);
      canvas.width=Math.round(width*dpr);
      canvas.height=Math.round(height*dpr);
      ctx.setTransform(dpr,0,0,dpr,0,0);
      if(active) draw();
    }
    const visible=new IntersectionObserver(([entry])=>{active=entry.isIntersecting;sync();});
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
  },[model,setting,playing,preview]);
  function rotate(dx,dy) {
    camera.current.yaw+=dx;
    camera.current.pitch=clamp(camera.current.pitch+dy,-1.42,1.42);
    redraw.current?.();
  }
  function zoom(factor) {
    camera.current.zoom=clamp(camera.current.zoom*factor,.69,2.2);
    redraw.current?.();
  }
  function reset() {
    elapsed.current=0;
    camera.current=initialCamera(model);
    redraw.current?.();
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
    {unavailable ? <p>{label}</p> : <div className="lesson-camera">
      {[[Minus,'Zoom out',()=>zoom(1/1.17)],[Plus,'Zoom in',()=>zoom(1.17)],[RotateCcw,'Reset view',reset]].map(([Icon,name,action])=>
        <button type="button" key={name} title={t(name)} aria-label={t(name)} onClick={()=>{onPause();action();}}><Icon size={17}/></button>)}
    </div>}
  </div>;
}
