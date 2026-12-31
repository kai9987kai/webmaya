// Object and camera tracks retain v6's frame-keyed project format.
const Anim = {
  frame:0, maxFrame:100, playing:false, accum:0, selectedKeyFrame:null,
  lane:'object', defaultEase:'linear', camTrack:{}, clipboard:null, gesture:null,
  _qa:new THREE.Quaternion(), _qb:new THREE.Quaternion(), _eu:new THREE.Euler(),
  _p:new THREE.Vector3(), _local:new WeakMap(),
  fps(){ return clamp(Number($('fps-val').value)||24,1,60); },
  track(lane=this.lane){ return lane==='camera' ? this.camTrack : State.selection?.userData.anim; },
  selected(){ return this.selectedKeyFrame===null ? undefined : this.track()?.[this.selectedKeyFrame]; },
  setRange(n){
    n=clamp(Math.round(Number(n)||1),1,10000);
    const changed=n!==this.maxFrame;
    if (!State.suppressHistory) this.stop();
    this.maxFrame=n;
    $('max-frame-label').textContent=n;
    $('frame-val').max=n;
    $('scrub-track').setAttribute('aria-valuemax',n);
    if (this.selectedKeyFrame>n) this.selectedKeyFrame=null;
    this.renderTicks(); this.renderKeys();
    // Restore snapshots exactly, including unkeyed edits at the current playhead.
    if (State.suppressHistory || this.frame<=n) this.place(clamp(this.frame,0,n));
    else this.goto(n);
    if (changed && !State.suppressHistory) History.push('timeline range');
  },
  renderTicks(){
    const ticks=$('ticks'), end=this.maxFrame, doc=document.createDocumentFragment();
    const steps=clamp(Math.floor($('scrub-track').clientWidth/58),2,20);
    const raw=end/steps, decade=10**Math.floor(Math.log10(raw));
    const step=Math.max(1,[1,2,2.5,5,10].map(x=>Math.round(x*decade)).find(x=>x>=raw)||1);
    const tick=(f,label)=>{
      const line=document.createElement('div');
      line.className='frame-line'; line.style.left=f/end*100+'%';
      if (!label) line.style.opacity='.45';
      doc.append(line);
      if (label) {
        const lab=document.createElement('div');
        lab.className='frame-label'; lab.style.left=line.style.left; lab.textContent=f;
        doc.append(lab);
      }
    };
    for(let f=0;f<end;f+=step){
      tick(f,f===0 || end-f>=step*.65);
      if(step%5===0) for(let i=1;i<5 && f+i*step/5<end;i++) tick(f+i*step/5,false);
    }
    tick(end,true); ticks.replaceChildren(doc);
  },
  renderKeys(){
    if (!this.selected()) this.selectedKeyFrame=null;
    $('ease-sel').value=this.selected()?.ease || this.defaultEase;
    const doc=document.createDocumentFragment();
    for (const lane of ['camera','object']){
      const track=this.track(lane); if (!track) continue;
      for (const f of Object.keys(track)) {
        const frame=Number(f); if(frame>this.maxFrame) continue;
        const k=document.createElement('div');
        k.className='keyframe'+(lane==='camera'?' cam':'');
        const selected=this.lane===lane && this.selectedKeyFrame===frame;
        k.classList.toggle('selected',selected);
        k.dataset.frame=f; k.dataset.lane=lane; k.tabIndex=0;
        k.setAttribute('role','button'); k.setAttribute('aria-pressed',String(selected));
        k.style.left=frame/this.maxFrame*100+'%';
        k.title=(lane==='camera'?'Camera':'Object')+' · frame '+f+' · '+(track[f].ease||'linear')+' · Drag to move, right-click to delete';
        k.setAttribute('aria-label',k.title); doc.append(k);
      }
    }
    $('key-container').replaceChildren(doc);
  },
  selectKey(frame,lane='object'){
    if (!this.track(lane)?.[frame]) return;
    this.selectedKeyFrame=Number(frame); this.lane=lane;
    $('ease-sel').value=this.selected()?.ease||'linear';
    const con=$('key-container');
    for (const k of con.querySelectorAll('.selected')){
      k.classList.remove('selected'); k.setAttribute('aria-pressed','false');
    }
    const key=con.querySelector('[data-frame="'+Number(frame)+'"][data-lane="'+lane+'"]');
    if (key) { key.classList.add('selected'); key.setAttribute('aria-pressed','true'); }
  },
  deleteKey(frame,lane='object'){
    const track=this.track(lane);
    if (!track?.[frame]) return;
    this.stop(); delete track[frame];
    if (this.lane===lane && this.selectedKeyFrame===Number(frame)) this.selectedKeyFrame=null;
    this.renderKeys(); this.goto(this.frame);
    History.push('delete '+lane+' key'); status('Deleted '+lane+' key at frame '+frame+'.');
  },
  deleteSelected(){
    if (!this.selected()) return status('Select a key on the timeline.');
    this.deleteKey(this.selectedKeyFrame,this.lane);
  },
  copyKey(){
    if (!this.selected()) return status('Select a key on the timeline.');
    this.clipboard={ lane:this.lane, key:JSON.stringify(this.selected()) };
    status('Copied '+this.lane+' key. Scrub to another frame to paste.');
  },
  pasteKey(){
    if (!this.clipboard) return status('Copy a key first.');
    const {lane,key}=this.clipboard, track=this.track(lane);
    if (!track) return status('Select the destination object.');
    if (track[this.frame]) return status('This frame already has a '+lane+' key. Choose another frame.');
    if (Object.keys(track).length>=10000) return status('This track has reached its key limit.');
    this.stop(); track[this.frame]=JSON.parse(key); this.lane=lane; this.selectedKeyFrame=this.frame;
    this.renderKeys(); this.goto(this.frame);
    History.push('paste key'); status('Pasted '+lane+' key at frame '+this.frame+'.');
  },
  moveKey(from,to,lane){
    const track=this.track(lane);
    if (!track?.[from] || from===to) return;
    if (track[to]) { this.renderKeys(); return status('Frame '+to+' is occupied. Both keys were kept.'); }
    track[to]=track[from]; delete track[from];
    this.lane=lane; this.selectedKeyFrame=to;
    this.renderKeys(); this.goto(to);
    History.push('move '+lane+' key'); status('Moved '+lane+' key to frame '+to+'.');
  },
  jump(where){
    this.stop();
    if (where==='start'||where==='end') return this.goto(where==='start'?0:this.maxFrame);
    const sign=where==='prev'?-1:1;
    let closest=Infinity, target=null, type=null;
    for(const lane of ['object','camera']){
      for (const key of Object.keys(this.track(lane)||{})){
        const f=Number(key), distance=(f-this.frame)*sign;
        if (f<=this.maxFrame && distance>0 && distance<closest){ closest=distance; target=f; type=lane; }
      }
    }
    if (target===null) return status('No '+(sign===1?'later':'earlier')+' keys in range.');
    this.goto(target); this.selectKey(target,type);
  },
  setEase(ease){
    if (!Object.hasOwn(EASE,ease)) return;
    this.defaultEase=ease;
    if (this.selected()){
      this.selected().ease=ease; this.renderKeys(); this.goto(this.frame);
      History.push('key easing'); status('Updated outgoing easing at frame '+this.selectedKeyFrame+'.');
    }
  },
  put(lane,record){
    const track=this.track(lane);
    if (!track[this.frame] && Object.keys(track).length>=10000) return status('This track has reached its key limit.');
    record.ease=track[this.frame]?.ease || this.defaultEase;
    track[this.frame]=record;
    this.lane=lane; this.selectedKeyFrame=this.frame; this.renderKeys();
    History.push('record '+lane+' key'); status('Recorded '+lane+' key at frame '+this.frame+'.');
  },
  recordKey(){
    const o=State.selection;
    if (!o) return status('Select an object to keyframe.');
    try { ProjectLimits.validateObjectTransform(o); } catch(e){ return status(e.message); }
    o.userData.anim ||= {};
    this.put('object',{ p:o.position.toArray(), q:o.quaternion.toArray(), r:o.rotation.toArray(), s:o.scale.toArray() });
  },
  recordCamKey(){
    this.put('camera',{p:App.camera.position.toArray(),t:App.orbit.target.toArray(),fov:App.camera.fov});
  },
  clearKeys(){
    if(!State.selection) return status('Select an object to clear its keys.');
    this.stop(); State.selection.userData.anim={}; this.renderKeys();
    History.push('clear keys'); status('Object keys cleared.');
  },
  clearCamKeys(){
    this.stop(); this.camTrack={}; this.renderKeys();
    History.push('clear camera keys'); status('Camera keys cleared.');
  },

  // Frame keys are canonical non-negative integer property names. Object.keys
  // enumerates them in ascending order. Lower bound clamps both endpoints.
  segment(track,f){
    if (!track) return null;
    const keys=Object.keys(track);
    if (!keys.length) return null;
    let l=0,r=keys.length;
    while(l<r){ const m=(l+r)>>1; if (Number(keys[m])<f) l=m+1; else r=m; }
    const end=Number(keys[Math.min(l,keys.length-1)]);
    const start=f===end ? end : Number(keys[Math.max(0,l-1)]);
    const a=track[start],b=track[end];
    const u=start===end ? 0 : clamp((f-start)/(end-start),0,1);
    return {a,b,t:(Object.hasOwn(EASE,a.ease)?EASE[a.ease]:EASE.linear)(u)};
  },
  keyQuat(k,out){
    if (k.q) return out.fromArray(k.q).normalize();
    this._eu.set(k.r[0],k.r[1],k.r[2],k.r[3]||'XYZ');
    return out.setFromEuler(this._eu);
  },
  evaluate(obj,f){
    const seg=this.segment(obj.userData.anim,f); if(!seg) return false;
    const {a,b,t}=seg;
    obj.position.fromArray(a.p).lerp(this._p.fromArray(b.p),t);
    this.keyQuat(a,this._qa); this.keyQuat(b,this._qb);
    obj.quaternion.slerpQuaternions(this._qa,this._qb,t);
    obj.scale.fromArray(a.s).lerp(this._p.fromArray(b.s),t);
    // Opposite-signed scales can cross zero. Never leave a singular edit matrix.
    for(let i=0;i<3;i++){
      const s=obj.scale.getComponent(i);
      if(Math.abs(s)<1e-8) obj.scale.setComponent(i,Math.sign(s||b.s[i])*1e-8);
    }
    return true;
  },
  evaluateCam(f){
    const seg=this.segment(this.camTrack,f); if(!seg) return;
    const {a,b,t}=seg;
    App.camera.position.fromArray(a.p).lerp(this._p.fromArray(b.p),t);
    App.orbit.target.fromArray(a.t).lerp(this._p.fromArray(b.t),t);
    const fov=a.fov+(b.fov-a.fov)*t;
    if (Math.abs(fov-App.camera.fov)>1e-6){ App.camera.fov=fov; App.camera.updateProjectionMatrix(); }
    App.camera.lookAt(App.orbit.target);
  },
  place(f){
    f=clamp(Math.round(Number(f)||0),0,this.maxFrame);
    this.frame=f;
    $('playhead').style.left=f/this.maxFrame*100+'%';
    $('playhead').dataset.frame=f;
    $('frame-val').value=f;
    $('scrub-track').setAttribute('aria-valuenow',f);
  },
  goto(f){
    Stage.invalidate();this.place(clamp(Math.round(Number(f)||0),0,this.maxFrame));
    const selected=State.selection;
    // Keep world-space overlays registered without rebuilding the mesh each frame.
    const overlays=selected ? [...App.helpers.children,...(App.maskOverlay?[App.maskOverlay]:[])] : [];
    for (const child of overlays) if (!this._local.has(child)) {
      selected.updateMatrixWorld(true);
      child.updateMatrixWorld(true);
      this._local.set(child,selected.matrixWorld.clone().invert().multiply(child.matrixWorld));
    }
    let moved=false;
    for(const o of App.objects) if(this.evaluate(o,this.frame) && o===selected) moved=true;
    this.evaluateCam(this.frame);
    if (moved) {
      selected.updateMatrixWorld(true);
      for (const child of overlays) {
        child.matrixAutoUpdate=false; child.matrix.multiplyMatrices(selected.matrixWorld,this._local.get(child));
        child.matrixWorldNeedsUpdate=true;
      }
      if (App.transform.object===App.vertexHandle && !App.transform.dragging) Selection.updateHandle(selected);
      App.selectionBox?.update();
      if (!this.playing && !Record.active) Editor.syncUI();
      else if (!Record.active) this.syncAnimatedInputs(selected);
    }
  },
  syncAnimatedInputs(o){
    for(const a of ['x','y','z']){
      const values=[['p',o.position[a].toFixed(3)],['r',THREE.MathUtils.radToDeg(o.rotation[a]).toFixed(1)],['s',o.scale[a].toFixed(3)]];
      for(const [prefix,v] of values) {
        const el=$(prefix+a);
        if(el && el!==document.activeElement && el.value!==v) el.value=v;
      }
    }
  },
  playIcon(){
    const active=this.playing || Record.active;
    const btn=$('play-btn');
    btn.innerHTML=icon(active?'pause':'play');
    btn.setAttribute('aria-label',Record.active?'Cancel recording':active?'Pause':'Play');
    btn.title=btn.getAttribute('aria-label')+' (Space)';
  },
  stop(){
    if (this.gesture) this.pointerEnd(null,true);
    if (Record.active) Record.cancel();
    const wasPlaying=this.playing;
    this.playing=false; this.accum=0; this.playIcon();
    if(wasPlaying && State.selection) Editor.syncUI();
  },
  toggle(){
    if (Record.active || this.playing) return this.stop();
    this.accum=0; this.playing=true; this.playIcon();
  },
  update(dt){
    if (!(dt>0) || !Number.isFinite(dt)) return;
    if (Record.active) {
      // The first dt includes time spent starting the encoder. Always render
      // frame zero at least once before advancing a real-time capture.
      const session=Record.session;
      if(session&&!session.ready) {
        if(performance.now()-session.startedAt>15000){
          Record.cancel();status('WebM encoder did not start. Try Render animation in the Export menu.');
        }
        return;
      }
      if (Record.firstFrame) { Record.firstFrame=false; return; }
      Record.acc+=dt;
      const steps=Math.floor(Record.acc*Record.fps+1e-8);
      if (!steps) return;
      Record.acc-=steps/Record.fps;
      if (this.frame>=this.maxFrame) {
        if(!session?.endedAt) { if(session)session.endedAt=performance.now();return; }
        if(performance.now()-session.endedAt>=Math.min(90,1000/Record.fps)) return Record.finish();
        return;
      }
      this.goto(Math.min(this.maxFrame,this.frame+steps)); return;
    }
    if (!this.playing) return;
    const fps=this.fps();
    this.accum+=dt;
    const steps=Math.floor(this.accum*fps+1e-8);
    if (steps>0) {
      this.accum-=steps/fps;
      this.goto((this.frame+steps)%(this.maxFrame+1));
    }
  },

  // A single captured pointer owns the timeline. A key drag stays provisional
  // until release, so cancelling never mutates project data or destroys a key.
  scrubStart(e){
    if (e.button!==0 || e.isPrimary===false || this.gesture || Record.active) return;
    this.stop(); e.preventDefault();
    const track=$('scrub-track'), key=e.target.closest('.keyframe');
    const id=e.pointerId;
    if (key) this.dragKey(e,Number(key.dataset.frame),key.dataset.lane);
    else {
      track.focus({preventScroll:true});
      this.gesture={id,key:null,rect:track.getBoundingClientRect()};
      this.pointerMove(e,true);
    }
    if(this.gesture) {
      try { track.setPointerCapture(id); } catch(_) {}
    }
  },
  dragKey(e,frame,lane='object'){
    const track=this.track(lane); if (!track?.[frame]) return;
    const key=e.target.closest('.keyframe');
    this.selectKey(frame,lane); this.goto(frame);
    this.gesture={
      id:e.pointerId,key,track,frame,lane,fromX:e.clientX,to:frame,
      rect:$('scrub-track').getBoundingClientRect()
    };
    key?.focus({preventScroll:true});
  },
  pointerMove(e,initial=false){
    const g=this.gesture; if (!g || e.pointerId!==g.id) return;
    const width=Math.max(1,g.rect.width);
    if (!g.key) {
      const f=Math.round(clamp((e.clientX-g.rect.left)/width,0,1)*this.maxFrame);
      if(initial || f!==this.frame) this.goto(f);
      return;
    }
    if (!g.dragging && Math.abs(e.clientX-g.fromX)<3) return;
    const target=clamp(g.frame+Math.round((e.clientX-g.fromX)*this.maxFrame/width),0,this.maxFrame);
    if(g.dragging && target===g.to) return;
    g.dragging=true; g.to=target;
    g.key.classList.add('dragging'); g.key.style.left=target/this.maxFrame*100+'%';
    this.place(target);
    status(g.track[target] && target!==g.frame ? 'Frame '+target+' is occupied.' : 'Move '+g.lane+' key to frame '+target+'.');
  },
  pointerEnd(e,cancel=false){
    const g=this.gesture; if(!g || (e && e.pointerId!==g.id)) return;
    if (e && !cancel) this.pointerMove(e);
    this.gesture=null;
    const track=$('scrub-track');
    try { if(track.hasPointerCapture(g.id)) track.releasePointerCapture(g.id); } catch(_) {}
    if (!g.key) return;
    g.key.classList.remove('dragging');
    g.key.style.left=g.frame/this.maxFrame*100+'%';
    if (!g.dragging) return;
    if (cancel || this.track(g.lane)!==g.track || g.to===g.frame || g.track[g.to]) {
      this.place(g.frame);
      status(!cancel && g.to!==g.frame && g.track[g.to] ? 'Frame occupied. Both keys were kept.' : 'Move cancelled.');
      return;
    }
    this.moveKey(g.frame,g.to,g.lane);
    $('key-container').querySelector('.selected')?.focus({preventScroll:true});
  },
  init(){
    const track=$('scrub-track');
    track.removeAttribute('onmousedown');
    track.tabIndex=0; track.style.touchAction='none';
    track.setAttribute('role','slider'); track.setAttribute('aria-label','Timeline frame');
    track.setAttribute('aria-valuemin','0'); track.setAttribute('aria-valuemax',this.maxFrame);
    track.addEventListener('pointerdown',e=>this.scrubStart(e));
    track.addEventListener('pointermove',e=>this.pointerMove(e));
    track.addEventListener('pointerup',e=>this.pointerEnd(e));
    for (const name of ['pointercancel','lostpointercapture']) track.addEventListener(name,e=>this.pointerEnd(e,true));
    window.addEventListener('blur',()=>this.pointerEnd(null,true));
    track.addEventListener('contextmenu',e=>{
      const key=e.target.closest('.keyframe'); if(!key) return;
      e.preventDefault(); if (!Record.active) this.deleteKey(Number(key.dataset.frame),key.dataset.lane);
    });
    track.addEventListener('keydown',e=>{
      if (e.key==='Escape' && this.gesture) {
        e.preventDefault(); e.stopPropagation(); this.pointerEnd(null,true); return;
      }
      if (Record.active || this.gesture) return;
      const key=e.target.closest('.keyframe');
      const dir=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
      if (dir || e.key==='Home' || e.key==='End') {
        this.stop();
        if (key && e.shiftKey && dir) {
          const f=Number(key.dataset.frame), to=clamp(f+dir,0,this.maxFrame);
          this.moveKey(f,to,key.dataset.lane);
          $('key-container').querySelector('.selected')?.focus({preventScroll:true});
        } else {
          this.goto(dir ? this.frame+dir : e.key==='Home' ? 0 : this.maxFrame);
        }
      } else if (key && e.key===' ') {
        this.toggle();
      } else if (key && e.key==='Enter') {
        this.stop(); this.selectKey(Number(key.dataset.frame),key.dataset.lane); this.goto(this.selectedKeyFrame);
      } else if (key && (e.key==='Delete'||e.key==='Backspace')) {
        this.deleteKey(Number(key.dataset.frame),key.dataset.lane); track.focus();
      } else if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='c') this.copyKey();
      else if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='v') this.pasteKey();
      else return;
      e.preventDefault(); e.stopPropagation();
    });
    $('fps-val').addEventListener('change',()=>{
      $('fps-val').value=this.fps();
      History.push('frame rate');
    });
    if ('ResizeObserver' in window) new ResizeObserver(()=>this.renderTicks()).observe(track);
    this.place(0); this.playIcon();
  }
};

const Turntable = {
  on:false, speed:36,
  set(v){
    this.on=v===undefined ? !this.on : !!v;
    if ($('turntable')) $('turntable').checked=this.on;
    status('Turntable '+(this.on?'on.':'off.'));
  },
  step(dt){
    const ang=THREE.MathUtils.degToRad(this.speed)*Math.min(dt,.25);
    const t=App.orbit.target,c=App.camera.position,dx=c.x-t.x,dz=c.z-t.z;
    c.x=t.x+dx*Math.cos(ang)-dz*Math.sin(ang);
    c.z=t.z+dx*Math.sin(ang)+dz*Math.cos(ang);
  }
};

// Each recording owns its stream and chunk array. A late stop event cannot
// cause a cancelled recording to download or corrupt a subsequent capture.
const Record = {
  rec:null, chunks:[], active:false, acc:0, aborting:false, fps:24, session:null,
  supported(){ return typeof MediaRecorder==='function' && !!App.renderer?.domElement?.captureStream; },
  draw(render,clean=this.active && ($('clean-playblast')?.checked ?? true)){
    if(!clean) return render();
    const hide=[App.grid,App.axes,App.helpers,App.transform,App.vertexHandle,App.selectionBox,App.maskOverlay];
    for(const o of App.objects){
      for(const c of o.children) if(c.name==='wire_overlay') hide.push(c);
      // Hide just the point light marker, leaving its child light active.
      if(o.userData.isLight) hide.push(o.material);
    }
    const visible=hide.filter(o=>o?.visible);
    try { for(const o of visible) o.visible=false; return render(); }
    finally { for(const o of visible) o.visible=true; }
  },
  start(){
    if(this.session) return false;
    if(!this.supported()){ status('WebM recording is unavailable in this browser.'); return false; }
    const session={chunks:[],cancelled:false};
    this.fps=Anim.fps();
    try {
      const type=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(m=>MediaRecorder.isTypeSupported(m));
      if (!type) throw new Error('The browser does not support WebM encoding.');
      session.stream=App.renderer.domElement.captureStream(this.fps);
      const rec=new MediaRecorder(session.stream,{mimeType:type,videoBitsPerSecond:16000000});
      session.rec=rec; session.startedAt=performance.now();
      rec.onstart=()=>{session.ready=true};
      rec.ondataavailable=e=>{ if (!session.cancelled && e.data.size) session.chunks.push(e.data); };
      rec.onerror=e=>{
        session.cancelled=true;
        if (this.session===session) {
          this.cancel(); status('Recording failed. '+(e.error?.message||'Try a smaller viewport.'));
        }
      };
      rec.onstop=()=>{
        session.stream.getTracks().forEach(t=>t.stop());
        if(this.session===session) this.finish();
        if(session.cancelled) return;
        const blob=new Blob(session.chunks,{type:'video/webm'});
        session.chunks.length=0;
        if (!blob.size) return status('The browser produced an empty recording.');
        download(blob,'webmaya_playblast.webm'); status('Playblast saved as WebM.');
      };
      rec.start(1000);
      this.rec=rec; this.session=session; this.aborting=false; this.chunks=session.chunks;
      return true;
    } catch(err){
      session.stream?.getTracks().forEach(t=>t.stop());
      status('Recorder could not start. '+err.message); return false;
    }
  },
  stop(){
    const s=this.session; if(!s) return;
    this.session=null; this.rec=null; this.chunks=[];
    try { if (s.rec.state!=='inactive') s.rec.stop(); }
    finally { s.stream.getTracks().forEach(t=>t.stop()); }
  },
  playblast(){
    if(this.active) return this.cancel();
    if(Anim.maxFrame<1) return status('Set a frame range first.');
    if(!this.start()) return;
    this.active=true; this.firstFrame=true; this.acc=0; Anim.playing=false; Anim.accum=0; Anim.goto(0);
    Anim.playIcon(); $('playblast-btn').classList.add('primary');
    status('Recording frames 0–'+Anim.maxFrame+'. Press Space to cancel.');
  },
  finish(){
    this.active=false; this.stop(); Anim.playIcon();
    $('playblast-btn').classList.remove('primary');
    if (State.selection) Editor.syncUI();
  },
  cancel(){
    this.aborting=true;
    if(this.session) { this.session.cancelled=true; this.session.chunks.length=0; }
    this.finish(); status('Playblast discarded.');
  }
};
