import { useEffect, useRef, useState } from 'react';
import { attachPreview } from '../../lib/projectPreview';

export function BuildPreview({files,storageKey}) {
  const ref=useRef(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const target=ref.current;
    const frame=document.createElement('iframe');
    frame.title='Project preview';
    frame.style.cssText='display:block;border:0;width:100%;height:100%;min-height:inherit;background:white';
    let dispose;
    setError('');
    try {
      dispose=attachPreview(frame,files,{storageKey,onResult:result=>{
        if (!result.ok) { frame.remove(); setError(result.detail); }
      }});
      target.append(frame);
    } catch (failure) { setError(failure.message); }
    return ()=>{dispose?.();frame.remove();};
  },[files,storageKey]);
  return <div className="sb-preview" style={{height:'100%',minHeight:'min(52dvh, 540px)'}}>
    {error && <p role="alert">{error}</p>}
    <div style={{minHeight:'inherit',height:'100%'}} ref={ref}/>
  </div>;
}
