// Screen tracks stay in the browser. The class API exchanges SDP between the
// teacher and one enrolled participant per connection. No automatic capture.
async function description(pc,offer) {
  await pc.setLocalDescription(offer?await pc.createOffer():await pc.createAnswer());
  if (pc.iceGatheringState!=='complete') await new Promise(resolve=>{
    const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);resolve();};
    const check=()=>{if(pc.iceGatheringState==='complete') done();};
    const timer=setTimeout(done,3500);
    pc.addEventListener('icegatheringstatechange',check);
    check();
  });
  return pc.localDescription.sdp;
}

export function classroomScreens(send,changed,problem) {
  const peers=new Map();
  const streams=new Map();
  let source=null,session=0,disposed=false,starting=false;
  let pendingCapture,generation=0;
  function update() {
    if (!disposed) changed({source,streams:new Map(streams),starting,
      outgoing:[...peers.values()].filter(p=>p.outgoing && p.viewing && p.pc.connectionState==='connected').length});
  }
  function close(id,notify=false) {
    const peer=peers.get(id);
    if (!peer) return;
    peers.delete(id);
    clearTimeout(peer.watch);
    clearTimeout(peer.deadline);
    peer.pc.close();
    streams.delete(id);
    if (notify && !disposed) void send({action:'media',session,signals:[{id,call:peer.call,type:'stop'}]}).catch(()=>{});
    update();
  }
  function stop(notify=true) {
    generation++;
    starting=false;
    pendingCapture?.();
    const tracks=source?.getTracks()??[];
    source=null;
    for (const track of tracks) track.stop();
    const signals=[];
    for (const [id,p] of peers) if (p.outgoing) {
      signals.push({id,call:p.call,type:'stop'});
      close(id);
    }
    if (notify) for (let i=0;i<signals.length;i+=20) {
      void send({action:'media',session,signals:signals.slice(i,i+20)}).catch(()=>{});
    }
    update();
  }
  function reset() {
    stop(false);
    for (const id of peers.keys()) close(id);
    session=0;
  }
  function watchFrames(id,peer,stream) {
    // Chrome can fire track while ICE is still connecting. Do not show an
    // empty tile or acknowledge delivery before a real video frame arrives.
    const check=async()=>{
      if (disposed || peers.get(id)!==peer) return;
      let decoded=false;
      try {
        const stats=await peer.pc.getStats();
        stats.forEach(r=>{
          if (r.type==='inbound-rtp' && r.kind==='video' && r.framesDecoded>0) decoded=true;
        });
      } catch { /* Closed or still negotiating. */ }
      if (disposed || peers.get(id)!==peer) return;
      if (decoded && peer.pc.connectionState==='connected') {
        streams.set(id,stream);update();
        if (peer.answered) {
          try {
            await send({action:'media',session,signals:[{id,call:peer.call,type:'viewing'}]});
            return;
          } catch { /* Retry the receipt only while this call is active. */ }
        }
      }
      if (peers.get(id)===peer) peer.watch=setTimeout(check,decoded?1500:400);
    };
    void check();
  }
  function peerFor(id,call,outgoing) {
    const pc=new RTCPeerConnection({iceServers:[]});
    const p={pc,call,outgoing,registered:false};
    peers.set(id,p);
    const expire=()=>{
      if (peers.get(id)!==p) return;
      close(id,true);
      problem('Screen connection failed. Stop sharing and try again on the same network.');
      if (!starting && ![...peers.values()].some(row=>row.outgoing)) stop();
    };
    p.deadline=setTimeout(expire,45000);
    pc.onconnectionstatechange=()=>{
      if (peers.get(id)!==p) return;
      if (['failed','closed'].includes(pc.connectionState)) return expire();
      if (pc.connectionState==='connected' && p.viewing) clearTimeout(p.deadline);
      if (pc.connectionState==='disconnected') {
        clearTimeout(p.deadline);p.deadline=setTimeout(expire,10000);
      }
      update();
    };
    pc.ontrack=event=>{
      if (peers.get(id)!==p || outgoing || event.track.kind!=='video') return;
      const stream=event.streams[0]??new MediaStream([event.track]);
      event.track.onended=()=>{if (peers.get(id)===p) close(id);};
      watchFrames(id,p,stream);
    };
    return p;
  }
  async function present(ids) {
    if (disposed || starting || !session || !ids.length) return;
    if (!navigator.mediaDevices?.getDisplayMedia || !globalThis.RTCPeerConnection) {
      problem('Screen sharing is unavailable in this browser. Use a desktop browser with screen capture.');return;
    }
    const active=session,attempt=++generation;
    starting=true;update();
    try {
      const capture=await new Promise((resolve,reject)=>{
        // Some embedded browsers never display or reject a capture prompt.
        // Ignore and stop any late permission result after navigation or timeout.
        const cancel=()=>{
          clearTimeout(timer);
          pendingCapture=null;
          reject(new DOMException('Cancelled','AbortError'));
        };
        const timer=setTimeout(cancel,30000);
        pendingCapture=cancel;
        navigator.mediaDevices.getDisplayMedia({
          video:{displaySurface:'browser',frameRate:{ideal:10,max:15},width:{ideal:1280}},
          audio:false,preferCurrentTab:true,monitorTypeSurfaces:'exclude',surfaceSwitching:'exclude'
        }).then(stream=>{
          if (pendingCapture!==cancel) {stream.getTracks().forEach(t=>t.stop());return;}
          clearTimeout(timer);pendingCapture=null;resolve(stream);
        },error=>{clearTimeout(timer);if(pendingCapture===cancel) pendingCapture=null;reject(error);});
      });
      if (disposed || session!==active || generation!==attempt) {capture.getTracks().forEach(t=>t.stop());return;}
      source=capture;
      const track=capture.getVideoTracks()[0];
      track.onended=()=>{if (source===capture) stop();};
      update();
      for (let i=0;i<ids.length;i+=10) {
        if (source!==capture || disposed || session!==active) return;
        const offers=await Promise.all(ids.slice(i,i+10).map(async id=>{
          const call=crypto.randomUUID();
          if (peers.has(id)) throw Error();
          const peer=peerFor(id,call,true);
          peer.pc.addTrack(track,capture);
          const sdp=await description(peer.pc,true);
          return {id,call,type:'offer',sdp};
        }));
        if (source!==capture || disposed || session!==active) return;
        await send({action:'media',session:active,signals:offers});
        for (const row of offers) {
          const peer=peers.get(row.id);
          if (peer?.call===row.call) peer.registered=true;
        }
      }
    } catch(error) {
      if (disposed || session!==active || generation!==attempt) return;
      stop();
      if (error.name==='AbortError') problem('Screen selection timed out. Open this class in a browser with screen sharing.');
      else problem(error.name==='NotAllowedError'?'Screen sharing was cancelled.':'Could not share the screen. Check browser permissions and try again.');
    } finally {
      // A late picker completion must not overwrite a newer attempt.
      if (generation===attempt) {starting=false;update();}
    }
  }
  async function receive(row,active) {
    const {id,call,sdp,outgoing,viewing}=row;
    let peer=peers.get(id);
    if (peer && peer.call!==call) {close(id);peer=null;}
    if (peer && viewing && !peer.viewing) {
      peer.viewing=true;
      if (peer.pc.connectionState==='connected') clearTimeout(peer.deadline);
      update();
    }
    try {
      if (outgoing) {
        if (!peer || !sdp || peer.answering || peer.pc.remoteDescription) return;
        peer.answering=true;
        await peer.pc.setRemoteDescription({type:'answer',sdp});
      } else if (!peer) {
        peer=peerFor(id,call,false);
        peer.registered=true;
        await peer.pc.setRemoteDescription({type:'offer',sdp});
        const answer=await description(peer.pc,false);
        if (active===session && peers.get(id)===peer && !disposed) {
          await send({action:'media',session,signals:[{id,call,type:'answer',sdp:answer}]});
          peer.answered=true;
        }
      }
    } catch {
      if (session===active && peers.get(id)===peer && !disposed) {
        close(id,true);problem('Could not connect the shared screen.');
      }
    }
  }
  return {present,stop,reset,update(room) {
    if (session!==room.session) {reset();session=room.session;}
    if (!session) return;
    for (const [id,p] of peers) if (p.registered && !room.calls.some(row=>row.call===p.call)) close(id);
    for (const row of room.calls) void receive(row,session);
    if (source && !starting && ![...peers.values()].some(p=>p.outgoing)) stop();
  },destroy(){disposed=true;reset();}};
}
