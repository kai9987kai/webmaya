// Camera, viewport and measurement instruments. Switching lenses leaves the target and
// framing plane unchanged. Orbit, selection and postprocessing share the active camera.
const Stage={
  pending:true,wasActive:false,invalidate(){this.pending=true;},
  dirty:true, bookmarks:[], measuring:false, points:[],
  makeGrid(){
    // Derivatives give constant pixel width at oblique camera angles. The grid
    // fades before the perspective horizon instead of forming a band of moiré.
    const m=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,side:THREE.DoubleSide,extensions:{derivatives:true},
      vertexShader:`varying vec2 worldXZ;
      void main(){worldXZ=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 worldXZ;
      float grid(vec2 st){
        vec2 pixel=max(fwidth(st),vec2(0.00001));
        vec2 nearest=abs(fract(st-0.5)-0.5)/pixel;
        vec2 coverage=(1.0-smoothstep(vec2(.0),vec2(1.0),nearest))*(1.-smoothstep(vec2(.17),vec2(.6),pixel));
        return max(coverage.x,coverage.y);
      }
      void main(){
        float fade=1.-smoothstep(6.,28.,length(worldXZ));
        float strength=max(.16*grid(worldXZ),.24*grid(worldXZ/5.));
        gl_FragColor=vec4(.55,.56,.66,fade*strength);
      }`
    });
    const grid=new THREE.Mesh(new THREE.PlaneGeometry(64,64).rotateX(-Math.PI/2),m);
    grid.position.y=-.002;grid.renderOrder=-1;return grid;
  },
  snapshot(){
    const c=App.camera;
    return {p:c.position.toArray(),t:App.orbit.target.toArray(),fov:c.fov,
      ortho:!!c.isOrthographicCamera, height:this.height()};
  },
  isView(s){
    return s && ['p','t'].every(k=>Array.isArray(s[k]) && s[k].length===3 && s[k].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e12))
      && Number.isFinite(s.fov) && s.fov>=1 && s.fov<=179 && (!s.ortho || (Number.isFinite(s.height)&&s.height>1e-9 && s.height<1e13));
  },
  restore(s){
    this.bookmarks=Array.isArray(s.bookmarks)?s.bookmarks.slice(0,12).filter(v=>this.isView(v)):[];
    this.listViews();
    if(this.isView(s.viewport)) this.recall(s.viewport);
    else if(App.objects.length) this.frame();
    $('snap-toggle').checked=!!s.snap;
    $('step-size').value=[.01,.05,.1,.25,.5,1,2,5].includes(s.snapStep)?s.snapStep:.5;
    Editor.updateSnapping();
  },
  recall(view){
    if (!this.isView(view)) return;
    this.projection(!!view.ortho);
    const c=App.camera;
    c.position.fromArray(view.p); App.orbit.target.fromArray(view.t);
    c.fov=view.fov; c.zoom=1;
    if(view.ortho){c.top=view.height/2; c.bottom=-c.top;}
    this.resize(); c.updateProjectionMatrix(); c.lookAt(App.orbit.target);
    App.orbit.update(); this.paint();
  },
  bookmark(){
    if(this.bookmarks.length>=12) return status('Remove a saved view before adding another.');
    this.bookmarks.push(this.snapshot()); this.listViews(); History.push('save view');
    status('View saved in Render settings.');
  },
  listViews(){
    $('bookmarks').replaceChildren();
    this.bookmarks.forEach((v,i)=>{
      const r=el('div','row'),b=button('camera','View '+(i+1)+(v.ortho?' · Ortho':''),()=>this.recall(v),'btn',true);
      r.append(b,button('trash-2','Remove view',()=>{this.bookmarks.splice(i,1);this.listViews();History.push('delete view')}));
      $('bookmarks').append(r);
    });
  },
  fov(value){
    App.camera.fov=clamp(Number(value)||36,1,179);
    App.camera.updateProjectionMatrix(); this.paint(); History.push('lens');
  },
  height(){
    const c=App.camera;
    return c.isOrthographicCamera?(c.top-c.bottom)/c.zoom:2*c.position.distanceTo(App.orbit.target)*Math.tan(c.fov*Math.PI/360);
  },
  projection(ortho=!App.camera.isOrthographicCamera){
    const old=App.camera;
    if (!!old.isOrthographicCamera===ortho || App.transform.dragging) return;
    const h=Math.max(.001,this.height()),t=App.orbit.target;
    const c=ortho?new THREE.OrthographicCamera(-h/2,h/2,h/2,-h/2,old.near,old.far):new THREE.PerspectiveCamera(old.fov,old.aspect,old.near,old.far);
    c.position.copy(old.position); c.quaternion.copy(old.quaternion);c.fov=old.fov;
    if (!ortho) c.position.sub(t).setLength(h/(2*Math.tan(c.fov*Math.PI/360))).add(t);
    App.camera=App.orbit.object=App.transform.camera=App.composer.passes[0].camera=c;
    this.resize(); c.updateProjectionMatrix(); App.orbit.update(); this.paint();
  },
  resize(){
    const c=App.camera, vp=$('viewport');
    c.aspect=vp.clientWidth/Math.max(vp.clientHeight,1);
    if(c.isOrthographicCamera){ c.right=c.top*c.aspect; c.left=-c.right; }
    this.dirty=true;
  },
  frame(objects=App.objects.filter(o=>o.visible)){
    const box=new THREE.Box3();
    objects.forEach(o=>{o.updateMatrixWorld(true);box.expandByObject(o,true)});
    if(box.isEmpty()) return status('No geometry to frame.');
    const c=App.camera,center=box.getCenter(new THREE.Vector3()),r=Math.max(.01,box.getSize(new THREE.Vector3()).length()/2);
    const dir=c.position.clone().sub(App.orbit.target).normalize();
    if(!dir.lengthSq())dir.set(1,.6,1).normalize();
    const a=Math.atan(Math.tan(c.fov*Math.PI/360)*Math.min(1,c.aspect));
    const d=r*1.14/Math.sin(a);
    c.near=Math.max(.00001,Math.min(d/100,.1)); c.far=Math.max(1000,5*d);
    c.position.copy(center).addScaledVector(dir,d); App.orbit.target.copy(center); c.zoom=1;
    if(c.isOrthographicCamera) { c.top=r*1.17/Math.min(1,c.aspect); c.bottom=-c.top; }
    this.resize(); c.updateProjectionMatrix(); App.orbit.update(); this.paint();
  },
  render(){
    if(Env.usePost() && Display.mode==='solid') App.composer.render();
    else App.renderer.render(App.scene,App.camera);
  },
  png(){
    try{
      Record.draw(()=>this.render(),true);this.invalidate();
      App.renderer.domElement.toBlob(blob=>{
        if(blob){download(blob,Studio.filename()+'.png');status('Clean image saved.');}
        else status('Could not capture image.');
      });
    }catch(err){status('Image export failed. '+err.message)}
  },
  stopMeasure(){
    this.measuring=false;this.points=[];
    $('measure').replaceChildren(); $('tool-measure')?.classList.remove('active');
    $('viewport').classList.remove('measuring');
    if(App.transform) Studio.gizmo();
  },
  measure(){
    if(this.measuring) return this.stopMeasure();
    if(State.mode!=='object')Editor.setMode('object');
    State.pendingBoolean=null; this.measuring=true;this.points=[];
    $('tool-measure').classList.add('active');$('viewport').classList.add('measuring');
    Studio.gizmo();status('Pick two surface points. Shift snaps to a vertex. Esc exits.');
  },
  measurePoint(e){
    Editor.updateMouse(e);const hit=Editor.pick(); if(!hit)return status('Pick a visible surface.');
    let p=hit.point;
    if(e.shiftKey && hit.face){
      p=[hit.face.a,hit.face.b,hit.face.c].map(i=>new THREE.Vector3().fromBufferAttribute(hit.object.geometry.attributes.position,i).applyMatrix4(hit.object.matrixWorld))
        .sort((a,b)=>a.distanceTo(hit.point)-b.distanceTo(hit.point))[0];
    }
    if(this.points.length>=2)this.points=[];
    this.points.push(p.clone());this.paint();
    const [a,b]=this.points;
    if(!b)return status('Pick the second point.');
    status('Distance '+a.distanceTo(b).toFixed(4)+'   ·   Δ XYZ   '+b.clone().sub(a).toArray().map(n=>n.toFixed(3)).join('   '));
  },
  paint(){
    this.dirty=false;this.invalidate();
    const c=App.camera;if(!c)return;
    $('view-label').textContent=c.isOrthographicCamera?'Orthographic':'Perspective';
    $('fov').value=Number(c.fov.toFixed(2));
    $('shade-btn').title='Viewport shading · '+Display.mode;
    $('grid-btn').classList.toggle('active',$('grid-toggle').checked);
    const q=c.quaternion.clone().invert();
    let axes=['X','Y','Z'].map((s,i)=>({s,d:new THREE.Vector3().setComponent(i,1).applyQuaternion(q),color:['#ff7981','#7bd7a3','#73afff'][i]})).sort((a,b)=>a.d.z-b.d.z);
    let svg='<svg width="86" height="86" viewBox="-43 -43 86 86">';
    for(const {d,color} of axes)svg+='<path d="M0 0L'+(-d.x*24)+' '+(d.y*24)+'" stroke="'+color+'" stroke-opacity=".5" stroke-width="1.6"/><circle cx="'+(-d.x*24)+'" cy="'+d.y*24+'" r="4" fill="'+color+'" opacity=".58"/>';
    for(const {d,s,color} of axes){
      const x=d.x*29,y=-d.y*29;
      svg+='<path d="M0 0L'+x+' '+y+'" stroke="'+color+'" stroke-width="2"/><g data-axis="'+s+'" transform="translate('+x+','+y+')"><circle r="10" fill="'+color+'"/><text fill="#1a2029" font-size="11" text-anchor="middle" y="4" font-weight="750">'+s+'</text></g>';
    }
    $('gimbal').innerHTML=svg+'</svg>';
    if(this.measuring){
      c.updateMatrixWorld();
      const p=this.points.map(point=>point.clone().project(c)).filter(v=>v.z>=-1&&v.z<=1).map(v=>[(v.x+1)*.5*$('viewport').clientWidth,(1-v.y)*.5*$('viewport').clientHeight]);
      const m=$('measure'); let contents='<svg width="100%" height="100%" fill="#ffd267">';
      if(p.length===2){
        const [[x,y],[u,v]]=p,dist=this.points[0].distanceTo(this.points[1]);
        contents+='<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'" stroke="#ffd267" stroke-width="2"/><text x="'+(x+u)/2+'" y="'+((y+v)/2-10)+'" text-anchor="middle" font-weight="600" paint-order="stroke" stroke="#12141e" stroke-width="5">'+dist.toFixed(4)+' u</text>';
      }
      m.innerHTML=contents+p.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="4"/>').join('')+'</svg>';
    }
  }
};
