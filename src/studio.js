import previews from './src/previews.json';
function el(tag,cl='',text=''){
  const e=document.createElement(tag); e.className=cl; e.textContent=text; return e;
}
function button(key,label,action,cl='ib',show=false){
  const b=el('button',cl); b.title=label; b.setAttribute('aria-label',label);
  if(key) b.innerHTML=icon(key);
  if(show)b.append(el('span','',label));
  b.onclick=action;return b;
}
const primitives={cube:'Cube',sphere:'Sphere',cylinder:'Cylinder',cone:'Cone',torus:'Torus',plane:'Plane',ico:'Icosphere',capsule:'Capsule',knot:'Knot',round:'Rounded',ring:'Ring',light:'Light'};
const Studio={
  pristine:false,toolMode:'translate',activeTab:'object',
  filename(){return $('project').value.trim().replace(/[^a-z0-9 _-]/gi,'_')||'WebMaya'},
  rename(){ $('project').value=$('project').value.trim()||'Untitled'; History.push('project name'); },
  uniqueName(n){const used=new Set(App.objects.map(o=>o.name));let out=n,i=1;while(used.has(out))out=n+' '+(++i);return out},
  change(name,fn){if(!State.selection)return status('Select an object first.');fn(State.selection);Editor.syncUI();History.push(name)},
  reset(){
    Anim.stop(); Turntable.set(false); Stage.stopMeasure(); this.pristine=false;
    Display.set('solid'); Editor.setMode('object'); Editor.select(null);
    App.objects.forEach(o=>App.scene.remove(o)); Resources.dispose(App.objects); App.objects=[];
    $('project').value='Untitled'; $('filter').value=''; Stage.bookmarks=[]; Stage.listViews();
    Anim.camTrack={}; Anim.clipboard=null;Anim.selectedKeyFrame=null;Anim.goto(0);Anim.renderKeys();
    Stage.recall({p:[5,4.2,7.2],t:[0,1,0],fov:40});
    Editor.updateStats();Editor.updateOutliner();this.sync();this.tool('translate');
  },
  example(first=false){
    if(!first && App.objects.length && !confirm('Load the instant camera example? Undo restores this scene.')) return;
    const parts=buildCameraModel();
    for(const m of parts) {Editor.prepareMesh(m);ProjectLimits.validateGeometry(m.geometry)}
    this.reset();$('project').value='Instant Camera';
    $('env-sel').value='studio'; $('env-bg').checked=false; $('bg-col').value='#34363f';
    $('grid-toggle').checked=true; $('axes-toggle').checked=false;
    App.grid.visible=true; App.axes.visible=false; $('bloom-toggle').checked=false;Env.updateBloom();
    $('exposure').value='1';Env.updateExposure(); Env.apply();
    App.objects=parts;App.scene.add(...parts);
    this.pristine=true;
    const aspect=App.camera.aspect, fov=34;
    const d=6.82/(2*Math.tan(fov*Math.PI/360)*Math.min(1,aspect/1.17));
    const key=(az,y,dScale)=>{const t=[0,1.79,.28];return {p:new THREE.Vector3(az,y,1).setLength(d*dScale).add(new THREE.Vector3(...t)).toArray(),t,fov,ease:'smooth'}};
    const start=key(.48,.29,1);
    Stage.recall(start); Anim.maxFrame=100; Anim.setRange(100);
    Anim.camTrack={0:start,50:key(-.55,.19,1.04),100:start};Anim.renderKeys();
    Editor.select(parts[0]); Editor.updateStats();this.gizmo();
    History.push('instant camera'); status('Instant Camera · Editable example');
  },
  importFile(file){
    if(/\.(json|webmaya)$/i.test(file.name)) Editor.openProjectBlob(file);
    else if(/\.(glb|gltf|obj|stl)$/i.test(file.name))Editor.importGLTFFile(file);
    else status('Choose a WebMaya, GLB, GLTF, OBJ or STL file.');
  },
  check(id){ $(id).click();Stage.paint(); },
  fold(b,id){const closed=$(id).toggleAttribute('hidden'); b.setAttribute('aria-expanded',!closed);},
  commands(C){
    const actions=[
      ['Select planar patch','Face',()=>Surface.patch(+$('patch-angle').value)],['Inset planar region','Face',()=>Surface.inset(+$('inset-amt').value)],
      ['Inspect mesh health','Tools',()=>this.analyse()],['Clean mesh','Tools',()=>Surface.clean()],['Select mesh problems','Tools',()=>Surface.issues()],
      ['Import STL, OBJ or glTF','File',()=>$('file-imp').click()],['Open project','File',()=>$('project-open').click()],['Load instant camera example','File',()=>this.example()],
      ['Toggle orthographic projection','View',()=>Stage.projection(),'5'],['Save view bookmark','View',()=>Stage.bookmark()],['Measure distance','View',()=>Stage.measure(),'M'],['Frame all objects','View',()=>Stage.frame(),'A'],
      ['Export clean PNG','File',()=>Stage.png()],['Render animation frame by frame','File',()=>Movie.export()],['Maximise viewport','View',()=>this.maximise(),'Tab'],['Shortcuts','Help',()=>this.help(),'?'],
      ['Previous key','Animation',()=>Anim.jump('prev')],['Next key','Animation',()=>Anim.jump('next')],['Copy selected key','Animation',()=>Anim.copyKey()],['Paste key','Animation',()=>Anim.pasteKey()],
      ['Delete selected key','Animation',()=>Anim.deleteSelected()],['Select only','Tool',()=>this.tool('select'),'Q'],
      ['Move','Tool',()=>this.tool('translate'),'W'],['Rotate','Tool',()=>this.tool('rotate'),'E'],['Scale','Tool',()=>this.tool('scale'),'R']
    ];return actions.map(([title,g,fn,h],i)=>C('studio'+i,title,g,'◇',fn,h));
  },
  choices(){
    return {
      File:[['New scene',()=>Editor.newScene(),'file-plus-2'],['Open project…',()=>$('project-open').click(),'folder-open','Ctrl O'],['Save project',()=>Editor.saveProjectFile(),'save','Ctrl S'],['Import model…',()=>$('file-imp').click(),'file-up'],['Instant camera example',()=>this.example(),'camera']],
      Edit:[['Undo',()=>Editor.undo(),'undo-2','Ctrl Z'],['Redo',()=>Editor.redo(),'redo-2','Ctrl Y'],['Duplicate',()=>Editor.duplicate(),'copy','Ctrl D'],['Delete',()=>Editor.deleteActiveSelection(),'trash-2','Del'],['Command palette',()=>Palette.open(),'search','Ctrl K']],
      Selection:[['Frame selected',()=>Editor.focusSelection(),'focus','F'],['Isolate selected',()=>this.isolate(),'scan-eye'],['Show all',()=>this.isolate(true),'eye'],['Clear selection',()=>Editor.select(null),'x','Esc'],['Inspect topology',()=>this.analyse(),'scan-line']],
      Create:Object.entries(primitives).map(([t,s])=>[s,()=>this.create(t),t==='light'?'lightbulb':'box']),
      Export:[['GLB model',()=>Editor.exportGLTF(true),'box'],['glTF model',()=>Editor.exportGLTF(false),'box'],['OBJ mesh',()=>Editor.exportOBJ(),'file-box'],['STL mesh',()=>Editor.exportSTL(),'file-box'],['Clean PNG',()=>Stage.png(),'camera'],['Viewport PNG',()=>Editor.screenshot(),'file-image'],['Render animation · WebM',()=>Movie.export(),'file-video'],['Live playblast · WebM',()=>Record.playblast(),'clapperboard']],
      Scene:[['Clear selection',()=>Editor.select(null),'x','Esc'],['Frame scene',()=>Stage.frame(),'focus','A'],['Show all objects',()=>this.isolate(true),'eye'],['Isolate selected',()=>this.isolate(),'scan-eye'],['Import model…',()=>$('file-imp').click(),'import']],
      Shading:['solid','wireframe','matcap','normals','xray'].map((m,i)=>[['Solid','Wireframe','Matcap','Normals','X-ray'][i],()=>Display.set(m),m===Display.mode?'check':'circle']),
      Material:Object.keys(this.materials).map(m=>[m,()=>this.preset(m),'palette']),
      View:[['Perspective',()=>{Stage.projection(false);Editor.view('persp')},'box'],['Orthographic',()=>Stage.projection(true),'square'],['Front',()=>Editor.view('front'),'square','1'],['Side',()=>Editor.view('side'),'square','3'],['Top',()=>Editor.view('top'),'square','7'],['Frame scene',()=>Stage.frame(),'focus','A'],['Save current view',()=>Stage.bookmark(),'camera'],['Show saved views',()=>this.showViews(),'layers'],['Measure distance',()=>Stage.measure(),'ruler','M'],['Maximise viewport',()=>this.maximise(),'maximize','Tab']],
      Range:[...([60,100,120,240,480].map(n=>[n+' frames',()=>Anim.setRange(n),'clapperboard'])),['Custom range…',()=>{const n=prompt('Last frame (1–10000)',Anim.maxFrame);if(n&&Number.isInteger(+n)&&+n>0&&+n<=10000) Anim.setRange(+n);else if(n)status('Enter a whole frame from 1 to 10,000.')},'pencil']],
      Keys:[['Copy key',()=>Anim.copyKey(),'copy'],['Paste key at playhead',()=>Anim.pasteKey(),'clipboard'],['Delete selected key',()=>Anim.deleteSelected(),'diamond-minus'],['Clear object keys',()=>Anim.clearKeys(),'trash-2'],['Clear camera keys',()=>Anim.clearCamKeys(),'trash-2'],['Turntable',()=>Turntable.set(),'rotate-3d']],
      Help:[['Controls and shortcuts',()=>this.help(),'keyboard','?'],['Command palette',()=>Palette.open(),'search','Ctrl K'],['About WebMaya 7',()=>this.about(),'info']]
    };
  },
  menu(b,which){
    const m=$('menu'); if(m.matches(':popover-open')) m.hidePopover(); m.replaceChildren();
    const map=this.choices();
    const list=which==='Main' ? [...map.File,...map.Edit,...map.Help] : map[which];
    for(const [label,fn,key,hint] of list){
      const item=button(key,label,()=>{m.hidePopover();App.renderer.domElement.focus();fn()},'item',true);
      if(hint)item.append(el('small','',hint)); m.append(item);
    }
    const r=b.getBoundingClientRect();m.showPopover();
    m.style.left=clamp(r.left,6,innerWidth-m.offsetWidth-6)+'px';
    m.style.top=clamp(r.bottom+5,6,innerHeight-m.offsetHeight-6)+'px';
    if(r.top>innerHeight*.65 && r.top>m.offsetHeight+10)m.style.top=(r.top-m.offsetHeight-6)+'px';
    m.firstChild?.focus({preventScroll:true});
  },
  isolate(all=false){
    if(!all&&!State.selection)return status('Select an object first.');
    App.objects.forEach(o=>o.visible=all||o===State.selection);
    Editor.updateOutliner();Helpers.updateSelectionBox();this.gizmo();History.push('visibility');
  },
  historyUI(){
    $('undo').disabled=State.undoStack.length<=1;$('redo').disabled=!State.redoStack.length;
    $('grid-btn').classList.toggle('active',$('grid-toggle').checked);
  },
  showViews(){
    this.tab('render');this.panel('right');$('inspect-scroll').scrollTop=10000;
  },
  tab(tab){
    this.activeTab=tab;
    for(const b of $$('[data-tab]')){
      const on=b.dataset.tab===tab;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on);
      $('tab-'+b.dataset.tab).hidden=!on;
    }
    $('inspect-scroll').scrollTop=0;
  },
  panel(side){
    if(innerWidth<=900 && !document.body.classList.contains('show-'+side+'-panel'))Editor.togglePanel(side);
  },
  modeUI(mode){
    this.pristine=false;
    this.tab(mode==='object'?'object':'modify');
    if(mode!=='object') {
      const tools=$('tools-'+mode).closest('.section');
      tools.classList.remove('folded');tools.querySelector('.disclosure')?.setAttribute('aria-expanded','true');
      if(innerWidth<=900)this.panel('right');
    }
    this.gizmo(); Helpers.updateSelectionBox();
  },
  tool(name){
    if(App.transform.dragging)return;
    this.pristine=false;
    if(Stage.measuring)Stage.stopMeasure();
    this.toolMode=name;
    if(name!=='select')App.transform.setMode(name);
    this.gizmo(); Helpers.updateSelectionBox();
    if(!State.selection)status('Pick an object in the scene.');
  },
  gizmo(){
    if(!App.transform)return;
    const enable=Display.mode==='solid'&&this.toolMode!=='select'&&!this.pristine&&!Stage.measuring&&State.selection?.visible&&!State.marqueeArmed;
    App.transform.enabled=!!enable;App.transform.visible=!!enable&&!!App.transform.object;
    for(const b of $$('#rail button[data-tool]')){
      const on=this.toolMode===b.dataset.tool&&!Stage.measuring;
      b.classList.toggle('active',on); b.setAttribute('aria-pressed',on);
    }
  },
  timeline(){document.body.classList.toggle('collapsed');},
  maximise(){document.body.classList.toggle('max'); $('max-btn').innerHTML=icon(document.body.classList.contains('max')?'minimize':'maximize');},
  sync(){
    const o=State.selection;
    $('unselected').hidden=!!o;$('properties').hidden=!o;
    $('lane-name').textContent=o?.name||'Object';this.gizmo();
    if(!o)return;
    const light=Editor.lightOf(o);
    $('physical').hidden=!!light;$('light-props').hidden=!light;
    if(light){$('li-intensity').value=light.intensity;$('li-distance').value=light.distance; o.material.color.copy(light.color)}
    this.materialUI();
  },
  outliner(){
    const q=$('filter').value.trim().toLowerCase(), parent=$('outliner'),top=parent.scrollTop;
    parent.replaceChildren();
    for (const o of App.objects) {
      if(!o.name.toLowerCase().includes(q))continue;
      const sel=o===State.selection, row=el('div','out-row'+(sel?' selected':'')+(o.visible?'':' dim'));
      const name=button(Editor.lightOf(o)?'lightbulb':'box',o.name,()=>{
        if(State.pendingBoolean && State.selection!==o)return Tools.runBoolean(o);
        this.pristine=false;Editor.select(o);this.gizmo();Helpers.updateSelectionBox();
        if(State.mode==='object')this.tab('object');
        if(innerWidth<=900)Editor.togglePanel('left');
        App.renderer.domElement.focus();
      },'object-name',true);
      name.setAttribute('aria-pressed',sel);name.ondblclick=()=>Editor.focusSelection();
      const eye=button(o.visible?'eye':'eye-off',(o.visible?'Hide ':'Show ')+o.name,()=>{
        o.visible=!o.visible;if(!o.visible&&o===State.selection) Editor.select(null);
        this.outliner();this.gizmo(); History.push('visibility');
      },'ib eye');
      row.append(name,eye); parent.append(row);
    }
    if(!parent.children.length)parent.append(el('div','none',q?'No matching objects':'Add a primitive to begin.'));
    parent.scrollTop=top;
    if(this.lastSelection!==State.selection)parent.querySelector('.selected')?.scrollIntoView({block:'nearest'});
    this.lastSelection=State.selection;
  },
  create(type){
    this.pristine=false;$('filter').value='';
    if(State.mode!=='object')Editor.setMode('object');
    if(type==='light')Editor.addLight(); else Editor.addPrimitive(type);
    this.tab('object');this.gizmo();
    if(document.body.classList.contains('show-left-panel'))Editor.togglePanel('left');
    App.renderer.domElement.focus();
  },
  materials:{
    Clay:['#d69c81',0,.78,1],Metal:['#bdc3cf',1,.22,1],Glass:['#a6defe',0,.03,.42],
    Gold:['#e7b75e',1,.23,1],Ceramic:['#fff3d6',.04,.2,1],Rubber:['#363944',.02,.85,1]
  },
  preset(name){
    if(!Tools.ensureMesh())return status('Choose a mesh first.');
    const [col,m,r,a]=this.materials[name];
    if(['Clay','Metal','Glass'].includes(name))return Editor.materialPreset(name.toLowerCase());
    $('mat-col').value=col;$('mat-met').value=m;$('mat-ruf').value=r;$('mat-opa').value=a;
    Editor.updateMat();Editor.commitMaterial();Editor.syncUI();
  },
  unmap(){
    const m=State.selection?.material;if(!m?.map)return status('No texture assigned.');
    const tex=m.map;m.map=null;m.needsUpdate=true;if(!Resources.collect(App.objects).textures.has(tex))tex.dispose();History.push('remove texture');status('Texture removed.');
  },
  materialUI(){
    const m=State.selection?.material;if(!m)return;
    if(m.color)$('hex').value='#'+m.color.getHexString().toUpperCase();
    const vals=[m.metalness||0,m.roughness??.5,m.emissive?.getHex()?m.emissiveIntensity:0,m.opacity??1];
    $$('#ranges input[type=range]').forEach((e,i)=>{
      e.style.setProperty('--filled',(vals[i]-Number(e.min))/(Number(e.max)-Number(e.min))*100+'%');$(e.id+'-n').value=vals[i].toFixed(2);
    });
  },
  hex(){ const v=$('hex').value.trim().replace(/^#/,'');if(!/^[0-9a-f]{6}$/i.test(v)){this.materialUI();return status('Enter a six-digit hex colour.');}
    this.color('#'+v);},
  color(c){$('mat-col').value=c;Editor.updateMat();Editor.commitMaterial();},
  light(){const li=Editor.lightOf(State.selection); if(!li)return;li.intensity=clamp(+$('li-intensity').value,0,10000);li.distance=clamp(+$('li-distance').value,0,100000);Editor.syncUI();History.push('light');},
  resetTransform(){if(!State.selection)return;for(const key of 'prs')for(const axis of 'xyz')$(key+axis).value=key==='s'?1:0;Editor.applyTransformUI();},
  sheet(title){
    $('sheet-title').textContent=title;const root=$('sheet-body');root.replaceChildren();$('sheet').showModal();return root;
  },
  analyse(){
    if(!Tools.ensureMesh())return status('Select a mesh first.');
    const r=Surface.analyse(); if(!r)return;
    const s=this.sheet('Mesh health');
    s.append(el('h3','',State.selection.name));
    for(const [label,key] of Object.entries({'Welded vertices':'vertices','Triangles':'triangles','Open edges':'boundary','Non-manifold edges':'nonManifold','Collapsed triangles':'degenerate','Winding conflicts':'flipped','Duplicate faces':'duplicate','Surface area (u²)':'area','Volume (u³)':'volume'})){
      const row=el('div','stat',label);row.append(el('strong','',r[key]==null?'—':Number(r[key].toFixed(6)).toLocaleString('en',{maximumFractionDigits:6})));s.append(row);
    }
    s.append(el('p','hint','Counts use welded positions. Volume is an estimate for closed meshes. Self-intersections are not checked.'));
    const row=el('div','row');s.append(row);
    row.append(button('scan','Select issues',()=>{$('sheet').close();Surface.issues('all')},'btn primary',true),button('refresh-ccw','Clean mesh',()=>{$('sheet').close();Surface.clean()},'btn',true));
    s.append(el('p','hint','Clean removes duplicate and collapsed triangles and reconciles neighbouring face winding. It leaves holes and non-manifold edges for inspection.'));
  },
  help(){
    const root=this.sheet('Controls and shortcuts');
    const pairs=[['Orbit / pan / zoom','Drag / right drag / scroll'],['Select / move / rotate / scale','Q   W   E   R'],['Object / face / vertex / sculpt','F8 – F11'],['Select components','Shift toggle · Ctrl remove'],['Box select / proportional','B / O'],['Brush size / smooth / invert','[ ] / Shift / Alt'],['Frame selected / frame all','F / A'],['Measure / snap to vertex','M / Shift + click'],['Front / side / top / projection','1 / 3 / 7 / 5'],['Shading / maximise viewport','\\ / Tab'],['Key / play or pause','K / Space'],['Move key / delete key','Drag / right click'],['Nudge focused key','Shift + Left or Right'],['Duplicate / undo / redo','Ctrl D / Z / Y'],['Open / save / commands','Ctrl O / S / K'],['Cancel','Esc']];
    for(const [l,r] of pairs){const row=el('div','stat',l);row.append(el('span','kbd',r));root.append(row);}
  },
  about(){
    const root=this.sheet('WebMaya Studio 7');root.append(el('p','','Projects and autosaves stay in this browser. Save a .webmaya file to keep your own copy. HDR environments must be reloaded after opening a project.'));
    const d=el('details');d.append(el('summary','','Open-source credits'),el('pre','',$('credits').textContent));root.append(d);
  },
  thumbnails(){
    // These are local renders of Three geometry produced with tools/thumbnails.js.
    for(const [type,label] of Object.entries(primitives)){
      const b=button(null,label,()=>this.create(type),'primitive',true);
      if(previews[label]){
        const img=el('img');img.alt='';img.src=previews[label];b.prepend(img);
      }else b.insertAdjacentHTML('afterbegin',icon('lightbulb'));
      $('primitives').append(b);
    }
  },
  controls(){
    for(const node of $$('[data-i]'))node.outerHTML=icon(node.dataset.i);
    for(const name of ['File','Edit','Create','View','Help'])$('menubar').append(button(null,name,e=>this.menu(e.currentTarget,name),'text-button',true));
    for(const [i,[id,n,key]] of [['object','Object','box'],['face','Face','triangle'],['vertex','Vertex','waypoints'],['sculpt','Sculpt','brush']].entries()){
      const btn=button(key,n,()=>Editor.setMode(id),'mode-icon'+(i?'':' active'),true);btn.title=n+' (F'+(8+i)+')';btn.id='m-'+id;
      $('modes').append(btn);
    }
    for(const [id,n,key,fn] of [['select','Select (Q)','mouse-pointer-2'],['translate','Move (W)','move'],['rotate','Rotate (E)','rotate-3d'],['scale','Scale (R)','scaling'],['measure','Measure (M)','ruler',()=>Stage.measure()],['focus','Frame selected (F)','focus',()=>Editor.focusSelection()]]){
      if(id==='measure')$('rail').append(el('hr'));
      const b=button(key,n,fn||(()=>this.tool(id)));b.id='tool-'+id; if(!fn)b.dataset.tool=id;$('rail').append(b);
    }
    for (const [n,key,d] of [['Start','skip-back','start'],['Previous key','step-back','prev'],['Play','play','play'],['Next key','step-forward','next'],['End','skip-forward','end']]){
      const b=button(key,n,()=>d==='play'?Anim.toggle():Anim.jump(d));if(d==='play')b.id='play-btn';$('transport').append(b);
    }
    Anim.init();
    for(const [id,name] of [['p','Position'],['r','Rotation'],['s','Scale']]){
      const row=el('div','coord');row.append(el('span','',name));
      for(const a of ['x','y','z']){
        const wrap=el('label',a,a.toUpperCase()),field=el('input','prop-input');
        field.id=id+a; field.type='number';field.step=id==='r'?'1':'.01';field.setAttribute('aria-label',name+' '+a.toUpperCase());
        field.addEventListener('keydown',e=>{if(e.key==='Enter'){Editor.applyTransformUI();field.blur()}});
        wrap.append(field);row.append(wrap);
      }
      $('coords').append(row);
    }
    for (const [name,id,lo,hi] of [['Metalness','met',0,1],['Roughness','ruf',0,1],['Emission','emi',0,3],['Opacity','opa',.05,1]]){
      const row=el('div','prop-row'),l=el('label','prop-label',name),range=el('input'),num=el('input','mini prop-input');
      range.type='range';num.type='number';range.id='mat-'+id;num.id=range.id+'-n';l.htmlFor=range.id;
      for(const i of [range,num]){i.min=lo;i.max=hi;i.step='.01';i.setAttribute('aria-label',name+(i===num?' value':''))}
      num.onchange=()=>{range.value=num.value;Editor.updateMat();Editor.commitMaterial()};
      range.oninput=()=>Editor.updateMat();range.onchange=()=>Editor.commitMaterial();
      row.append(l,range,num);$('ranges').append(row);
    }
    for(const c of ['#f7f7f8','#9da2b0','#272934','#f56b50','#ffc15f','#72c9ab','#5e9dfb','#9a79f3','#ed8ec1']){
      const b=button(null,c,()=>this.color(c),'swatch'); b.style.backgroundColor=c;$('swatches').append(b);
    }
    for(const [name,[color]] of Object.entries(this.materials)){
      const b=button(null,name,()=>this.preset(name),'preset',true);b.style.setProperty('--paint',color);$('presets').append(b);
    }
    // Collapsible sections preserve native controls and all original action handlers.
    for (const h of $$('.section-head')){
      const b=button('chevron-down',h.firstChild.textContent.trim(),()=>{const collapsed=h.parentElement.classList.toggle('folded');b.setAttribute('aria-expanded',!collapsed)},'disclosure',true);
      b.setAttribute('aria-expanded','true');h.firstChild.replaceWith(b);
    }
    for(const input of $$('.section input, .section select'))if(!input.hasAttribute('aria-label')){
      const label=input.title||input.closest('.prop-row')?.querySelector('.prop-label')?.textContent||input.id;
      input.setAttribute('aria-label',label);
    }
    for(const b of $$('button[title]'))if(!b.getAttribute('aria-label')&&!b.textContent.trim())b.setAttribute('aria-label',b.title);
    this.thumbnails();this.tab('object');
  },
  install(){
    this.controls();
    $('project').addEventListener('keydown',e=>{if(e.key==='Enter')e.target.blur()});
    $('obj-name').addEventListener('keydown',e=>{if(e.key==='Enter')e.target.blur()});
    $('hdri-upl').addEventListener('cancel',()=>{
      if(!Env.hdriTex){$('env-sel').value=App.scene.environment?'studio':'none'; Env.apply()}
    });
    for(const type of ['input','change','click','keydown','pointerdown','pointerup','webglcontextrestored']){
      window.addEventListener(type,()=>Stage.invalidate(),true);
    }
    const canvas=App.renderer.domElement;
    const onSelect=Editor.select.bind(Editor);
    Editor.select=obj=>{
      if(App.objects.length && State.selection!==obj && State.selection && !State.suppressHistory)this.pristine=false;
      onSelect(obj);
    };
    const renderAnchors=Stage.paint.bind(Stage);
    Stage.paint=()=>{renderAnchors();this.gizmo();$('spin-btn').classList.toggle('active',Turntable.on)};
    $('gimbal').onclick=e=>{const ax=e.target.closest('[data-axis]')?.dataset.axis;if(ax)Editor.view({X:'side',Y:'top',Z:'front'}[ax]);};
    $('menu').addEventListener('keydown',e=>{
      if(!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();
      const items=[...$('menu').children],delta=e.key==='ArrowDown'?1:-1;
      items[(items.indexOf(document.activeElement)+delta+items.length)%items.length].focus();
    });
    const events=window;
    events.addEventListener('keydown',e=>{
      if(Movie.active||$('sheet').open||$('cmdk').classList.contains('open')||e.defaultPrevented)return;
      const k=e.key.toLowerCase(), mod=e.ctrlKey||e.metaKey;
      if($('menu').matches(':popover-open')){if(k==='escape'){e.preventDefault();$('menu').hidePopover()}return}
      if(App.transform.dragging||App.sculpting)return;
      if(mod && ['s','o'].includes(k)){
        e.preventDefault();if(k==='s')Editor.saveProjectFile();else $('project-open').click();return;
      }
      if(mod||e.target.closest('input,textarea,select,[contenteditable]'))return;
      const mapping={q:()=>this.tool('select'),m:()=>Stage.measure(),a:()=>Stage.frame(),1:()=>Editor.view('front'),3:()=>Editor.view('side'),7:()=>Editor.view('top'),5:()=>Stage.projection(),'?':()=>this.help()};
      if(k==='tab'&&(e.target===canvas||e.target===document.body)) mapping.tab=()=>this.maximise();
      if(k==='escape'){
        if(Stage.measuring)mapping.escape=()=>Stage.stopMeasure();
        else if(document.body.classList.contains('max'))mapping.escape=()=>this.maximise();
        else if(document.body.matches('.show-left-panel,.show-right-panel'))mapping.escape=()=>Editor.togglePanel('none');
      }
      if(Object.hasOwn(mapping,k)){e.preventDefault();if(!e.repeat)mapping[k]();}
    });
    window.addEventListener('blur',()=>{App.ctrlHeld=false; Editor.updateSnapping();Editor.cancelTransformDrag();if(App.sculpting)Editor.onPointerUp();});
    // Keep the editor selected when orbiting. Only a primary click is a pick.
    const down=Editor.onPointerDown.bind(Editor);
    let press=null;
    canvas.addEventListener('pointerdown',e=>{
      canvas.focus({preventScroll:true});
      if(!e.isPrimary){press=null;return}
      if(Stage.measuring&&e.button===0){e.stopImmediatePropagation();Stage.measurePoint(e);return}
      if(State.marqueeArmed&&e.button===0){e.stopImmediatePropagation();Selection.beginMarquee(e);return}
      if(State.mode==='sculpt'&&e.button===0&&e.isPrimary&&Tools.ensureMesh()){
        Editor.updateMouse(e);
        if(App.raycaster.intersectObject(State.selection,false).length){e.stopImmediatePropagation();down(e)}
      }
    },true);
    Editor.onPointerDown=e=>{
      if(e.target!==canvas||App.transform.dragging||e.button!==0||!e.isPrimary||e.altKey||State.mode==='sculpt')return;
      press=e;
    };
    canvas.addEventListener('pointermove',e=>{if(press&&Math.hypot(press.clientX-e.clientX,press.clientY-e.clientY)>4)press=null});
    canvas.addEventListener('pointercancel',()=>press=null);
    window.addEventListener('blur',()=>press=null);
    canvas.addEventListener('pointerup',e=>{
      if(!press||e.pointerId!==press.pointerId)return;
      const p=press; press=null;this.pristine=false;down(p);this.gizmo();Helpers.updateSelectionBox();
      if(State.selection&&State.mode==='object'&&this.activeTab!=='modify')this.tab('object');
    });
    canvas.addEventListener('pointerleave',()=>$('brush-ring').style.display='none');
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();status('Graphics context lost. You can still save your project.')});
    canvas.addEventListener('webglcontextrestored',()=>status('Graphics context restored.'));
    $('viewport').addEventListener('pointerdown',e=>{
      if(e.target===canvas&&innerWidth<=900)Editor.togglePanel('none');
    },true);
    document.addEventListener('click',e=>{
      if(e.target.closest('button') && e.detail && !e.target.closest('dialog,#menu') && !$('cmdk').classList.contains('open') && !$('sheet').open && !$('menu').matches(':popover-open'))canvas.focus({preventScroll:true});
    });
    new ResizeObserver(()=>Editor.onResize()).observe($('viewport'));
    const run=Selection.updateUI.bind(Selection);Selection.updateUI=()=>{run();this.gizmo()};
    const before=Turntable.set.bind(Turntable);Turntable.set=v=>{before(v);$('spin-btn').classList.toggle('active',Turntable.on)};
  }
};
