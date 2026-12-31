import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast, INTERSECTED, NOT_INTERSECTED } from 'three-mesh-bvh';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';
import { LoopSubdivision } from 'three-subdivide';

// BVH acceleration: O(log n) raycasts; safe global patch (falls back when no boundsTree).
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const $ = id => document.getElementById(id);
const $$ = sel => [...document.querySelectorAll(sel)];
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
const status = msg => { $('status-msg').textContent = msg; };
const download = (blob, name) => { const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href), 1000); };

// Blender brush falloff presets (BKE_brush_curve_strength), p = 1 - dist/radius, p=1 at center.
const FALLOFF = {
  smooth:   p => 3*p*p - 2*p*p*p,
  smoother: p => p*p*p * (p * (p*6 - 15) + 10),
  sphere:   p => Math.sqrt(2*p - p*p),
  sharp:    p => p*p,
  linear:   p => p,
};

// Easing presets stored on the outgoing key (CSS/GSAP convention).
const EASE = {
  linear:    t => t,
  easeIn:    t => t*t*t,
  easeOut:   t => 1 - Math.pow(1 - t, 3),
  easeInOut: t => t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2,
  smooth:    t => t*t*(3 - 2*t),
};

// 3D simplex noise — public domain (Stefan Gustavson, via josephg/noisejs port).
const noise3 = (() => {
  const grad3 = [[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]];
  const p = new Uint8Array(256);
  for (let i=0;i<256;i++) p[i]=i;
  let seed = 1337;
  for (let i=255;i>0;i--) { seed=(seed*16807)%2147483647; const j=seed%(i+1), t=p[i]; p[i]=p[j]; p[j]=t; }
  const perm=new Uint8Array(512), permMod12=new Uint8Array(512);
  for (let i=0;i<512;i++) { perm[i]=p[i&255]; permMod12[i]=perm[i]%12; }
  const F3=1/3, G3=1/6;
  return function(xin,yin,zin) {
    const s=(xin+yin+zin)*F3;
    const i=Math.floor(xin+s), j=Math.floor(yin+s), k=Math.floor(zin+s);
    const t=(i+j+k)*G3;
    const x0=xin-(i-t), y0=yin-(j-t), z0=zin-(k-t);
    let i1,j1,k1,i2,j2,k2;
    if (x0>=y0) {
      if (y0>=z0)      { i1=1;j1=0;k1=0; i2=1;j2=1;k2=0; }
      else if (x0>=z0) { i1=1;j1=0;k1=0; i2=1;j2=0;k2=1; }
      else             { i1=0;j1=0;k1=1; i2=1;j2=0;k2=1; }
    } else {
      if (y0<z0)       { i1=0;j1=0;k1=1; i2=0;j2=1;k2=1; }
      else if (x0<z0)  { i1=0;j1=1;k1=0; i2=0;j2=1;k2=1; }
      else             { i1=0;j1=1;k1=0; i2=1;j2=1;k2=0; }
    }
    const x1=x0-i1+G3,   y1=y0-j1+G3,   z1=z0-k1+G3;
    const x2=x0-i2+2*G3, y2=y0-j2+2*G3, z2=z0-k2+2*G3;
    const x3=x0-1+3*G3,  y3=y0-1+3*G3,  z3=z0-1+3*G3;
    const ii=i&255, jj=j&255, kk=k&255;
    let n=0, t0, g;
    t0=0.6-x0*x0-y0*y0-z0*z0;
    if (t0>0) { g=grad3[permMod12[ii+perm[jj+perm[kk]]]];          t0*=t0; n+=t0*t0*(g[0]*x0+g[1]*y0+g[2]*z0); }
    t0=0.6-x1*x1-y1*y1-z1*z1;
    if (t0>0) { g=grad3[permMod12[ii+i1+perm[jj+j1+perm[kk+k1]]]]; t0*=t0; n+=t0*t0*(g[0]*x1+g[1]*y1+g[2]*z1); }
    t0=0.6-x2*x2-y2*y2-z2*z2;
    if (t0>0) { g=grad3[permMod12[ii+i2+perm[jj+j2+perm[kk+k2]]]]; t0*=t0; n+=t0*t0*(g[0]*x2+g[1]*y2+g[2]*z2); }
    t0=0.6-x3*x3-y3*y3-z3*z3;
    if (t0>0) { g=grad3[permMod12[ii+1+perm[jj+1+perm[kk+1]]]];    t0*=t0; n+=t0*t0*(g[0]*x3+g[1]*y3+g[2]*z3); }
    return 32*n;
  };
})();

// ---- Promise-wrapped IndexedDB autosave (localStorage's ~5MB sync writes block the main thread) ----
const IDB = {
  open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('webmaya', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('autosave');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async set(key, value) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('autosave', 'readwrite');
      tx.objectStore('autosave').put(value, key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  },
  async get(key) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction('autosave', 'readonly').objectStore('autosave').get(key);
      req.onsuccess = () => { db.close(); resolve(req.result); };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  },
  async del(key) {
    const db = await this.open();
    return new Promise((resolve) => {
      const tx = db.transaction('autosave', 'readwrite');
      tx.objectStore('autosave').delete(key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    });
  }
};

const App = {
  scene:null, camera:null, renderer:null, orbit:null, transform:null,
  raycaster:new THREE.Raycaster(), mouse:new THREE.Vector2(), clock:new THREE.Clock(),
  objects:[], helpers:new THREE.Group(), grid:null, axes:null, selectionBox:null,
  vertexHandle:null, maskOverlay:null, sculpting:false, dirtySinceStroke:false, ctrlHeld:false,
  composer:null, bloomPass:null, shadowGround:null, keyLight:null,
  fpsFrames:0, fpsTime:0, fps:0
};

const State = {
  mode:'object', selection:null, faceIndex:-1, vertexIndex:-1,
  selectedFaces:new Set(), selectedVertexGroups:new Set(),
  undoStack:[], redoStack:[], maxUndo:30, suppressHistory:false,
  pendingBoolean:null, marqueeArmed:false
};

// Every editor-authored snapshot must remain loadable. Geometry-growing commands use the
// same limits as project restore, so an import or modifier can never create an autosave
// that the next reload refuses to open.
const ProjectLimits = {
  maxObjects:2500,
  maxCornersPerMesh:1200000,
  maxCornersTotal:3000000,
  maxCoordinate:1e12,
  corners(geometry) {
    if (!geometry?.attributes?.position) return 0;
    return geometry.index ? geometry.index.count : geometry.attributes.position.count;
  },
  validateGeometry(geometry) {
    const position=geometry?.attributes?.position, index=geometry?.index;
    if (!position || position.itemSize!==3 || !Number.isInteger(position.count) || position.count<0)
      throw new Error('A mesh has invalid triangle geometry.');
    for (let i=0;i<position.count;i++) {
      const values=[position.getX(i),position.getY(i),position.getZ(i)];
      if (!values.every(Number.isFinite)||values.some(value=>Math.abs(value)>this.maxCoordinate))
        throw new Error('A mesh contains unsafe vertex positions.');
    }
    if (index) {
      if (index.itemSize!==1 || index.count%3!==0) throw new Error('A mesh has an invalid triangle index.');
      for (let i=0;i<index.count;i++) {
        const value=index.getX(i);
        if (!Number.isInteger(value)||value<0||value>=position.count) throw new Error('A mesh has an out-of-range triangle index.');
      }
    } else if (position.count%3!==0) throw new Error('A mesh has an incomplete triangle.');
    const validateAttribute=(name,attribute) => {
      if (!attribute||!Number.isInteger(attribute.itemSize)||attribute.itemSize<1||attribute.itemSize>16||attribute.count!==position.count)
        throw new Error('Mesh attribute "'+name+'" has an invalid layout.');
      const array=attribute.isInterleavedBufferAttribute?attribute.data?.array:attribute.array;
      const stride=attribute.isInterleavedBufferAttribute?attribute.data?.stride:attribute.itemSize;
      const offset=attribute.isInterleavedBufferAttribute?attribute.offset:0;
      if (!array||!Number.isInteger(stride)) throw new Error('Mesh attribute "'+name+'" is unreadable.');
      for (let i=0;i<attribute.count;i++) for (let c=0;c<attribute.itemSize;c++) {
        if (!Number.isFinite(array[i*stride+offset+c])) throw new Error('Mesh attribute "'+name+'" contains non-finite values.');
      }
    };
    Object.entries(geometry.attributes).forEach(([name,attribute]) => { if (name!=='position') validateAttribute(name,attribute); });
    Object.entries(geometry.morphAttributes||{}).forEach(([name,attributes]) => attributes.forEach(attribute=>validateAttribute('morph '+name,attribute)));
    return index ? index.count : position.count;
  },
  sceneCorners(except=null) {
    return App.objects.reduce((sum,o) => sum + (o === except || o.userData?.isLight ? 0 : this.corners(o.geometry)), 0);
  },
  assertObjectCount(add=0) {
    if (App.objects.length + add > this.maxObjects) throw new Error('The project object limit would be exceeded.');
  },
  assertGeometry(corners, replacing=null, additionalTotal=0) {
    if (!Number.isInteger(corners) || corners < 0 || corners > this.maxCornersPerMesh)
      throw new Error('The mesh exceeds the safe editor geometry limit.');
    const total = this.sceneCorners(replacing) + corners + additionalTotal;
    if (total > this.maxCornersTotal) throw new Error('The project geometry limit would be exceeded.');
  },
  validateObjectTransform(object) {
    const position=object.position.toArray(), scale=object.scale.toArray(), quaternion=object.quaternion.toArray();
    if (position.some(v=>!Number.isFinite(v)||Math.abs(v)>this.maxCoordinate)||
        scale.some(v=>!Number.isFinite(v)||Math.abs(v)>1000000||Math.abs(v)<1e-8)||
        quaternion.some(v=>!Number.isFinite(v))||object.quaternion.lengthSq()<1e-12)
      throw new Error('An object transform exceeds the safe editor range.');
    return true;
  }
};

// Texture-aware recursive disposal shared by deletion, project replacement, and CSG.
// Surviving scene objects are inspected first so shared imported resources stay alive.
const Resources = {
  collectTextures(value, out, seen=new Set(), depth=0) {
    if (!value || depth > 3 || seen.has(value)) return;
    if (value.isTexture) { out.add(value); return; }
    if (typeof value !== 'object' || ArrayBuffer.isView(value)) return;
    seen.add(value);
    if (Array.isArray(value)) value.forEach(v => this.collectTextures(v,out,seen,depth+1));
    else Object.values(value).forEach(v => this.collectTextures(v,out,seen,depth+1));
  },
  collect(roots) {
    const geometries=new Set(), materials=new Set(), textures=new Set();
    roots.filter(Boolean).forEach(root => root.traverse?.(o => {
      if (o.geometry) geometries.add(o.geometry);
      const mats=Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      mats.forEach(m => { materials.add(m); this.collectTextures(m,textures); });
    }));
    return { geometries, materials, textures };
  },
  dispose(roots, survivors=[]) {
    const targets=this.collect(Array.isArray(roots)?roots:[roots]);
    const keep=this.collect(Array.isArray(survivors)?survivors:[survivors]);
    targets.geometries.forEach(g => {
      if (keep.geometries.has(g)) return;
      g.disposeBoundsTree?.(); g.dispose?.();
    });
    targets.textures.forEach(t => { if (!keep.textures.has(t)) t.dispose?.(); });
    targets.materials.forEach(m => { if (!keep.materials.has(m)) m.dispose?.(); });
  }
};

const History = {
  autosaveTimer:null,
  snapshot() {
    return JSON.stringify({
      version:5,
      title:$('project').value,
      selected:State.selection?.uuid||null, pristine:Studio.pristine,
      objects:Editor.getSceneData(),
      bg:$('bg-col').value.slice(1),
      settings:{
        env:$('env-sel').value === 'hdri' ? 'studio' : $('env-sel').value,
        envBg:$('env-bg').checked,
        exposure:parseFloat($('exposure').value),
        bloom:$('bloom-toggle').checked,
        bloomStrength:parseFloat($('bloom-strength').value),
        shadows:$('shadow-toggle').checked,
        grid:$('grid-toggle').checked,
        axes:$('axes-toggle').checked,
        camTrack:Anim.camTrack, frame:Anim.frame,
        viewport:Stage.snapshot(), bookmarks:Stage.bookmarks,
        snap:$('snap-toggle').checked, snapStep:+$('step-size').value,
        maxFrame:Anim.maxFrame,
        fps:parseFloat($('fps-val').value) || 24
      }
    });
  },
  push(label='change') {
    Stage.invalidate();
    if (State.suppressHistory) return;
    let snap;
    try { snap=this.snapshot(); }
    catch (e) { console.error(e); status('Change could not be saved safely: '+e.message); return; }
    if (State.undoStack[State.undoStack.length - 1] === snap) return;
    State.undoStack.push(snap);
    while (State.undoStack.length>2 && (State.undoStack.length > State.maxUndo ||
        State.undoStack.reduce((sum,item)=>sum+item.length,0)>128*1024*1024)) State.undoStack.shift();
    State.redoStack = [];
    this.scheduleAutosave(snap);
  },
  scheduleAutosave(snap) {
    Studio.historyUI();
    if (this.blocked) { $('autosave-msg').textContent='Autosave paused'; return; }
    $('autosave-msg').textContent='Saving…';
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      IDB.set('scene', snap)
        .then(() => { $('autosave-msg').textContent = 'Autosaved ' + new Date().toLocaleTimeString(); })
        .catch(() => { $('autosave-msg').textContent = 'Autosave unavailable'; });
    }, 1200);
  }
};

// ---- Topology cache: groups of duplicated vertices (triangle soup welding) + group adjacency ----
// Keyed by geometry object; new geometry after topology edits naturally invalidates the cache.
const TopoCache = new WeakMap();
const Topo = {
  get(geometry) {
    let t = TopoCache.get(geometry);
    if (!t) { t = this.build(geometry); TopoCache.set(geometry, t); }
    return t;
  },
  build(geometry) {
    const pos = geometry.attributes.position;
    const n = pos.count;
    const keyMap = new Map();
    const groupOf = new Int32Array(n);
    const groups = [];
    for (let i=0;i<n;i++) {
      const key = Math.round(pos.getX(i)*1e4) + '_' + Math.round(pos.getY(i)*1e4) + '_' + Math.round(pos.getZ(i)*1e4);
      let g = keyMap.get(key);
      if (g === undefined) { g = groups.length; groups.push([]); keyMap.set(key, g); }
      groups[g].push(i);
      groupOf[i] = g;
    }
    const neighbors = groups.map(() => new Set());
    const vertexFaces = groups.map(() => new Set());
    const faceVerts = [];
    const faceNeighbors = Array.from({ length:Math.floor(n/3) }, () => new Set());
    const edges = new Map();
    for (let i=0; i<n; i+=3) {
      const face = (i/3)|0;
      const fv = [groupOf[i], groupOf[i+1], groupOf[i+2]];
      faceVerts.push(fv);
      fv.forEach(g => vertexFaces[g].add(face));
      const addEdge = (from, to, fromIndex, toIndex) => {
        neighbors[from].add(to); neighbors[to].add(from);
        const key = from < to ? from + '_' + to : to + '_' + from;
        let edge = edges.get(key);
        if (!edge) { edge = { a:Math.min(from,to), b:Math.max(from,to), faces:[], halfEdges:[] }; edges.set(key, edge); }
        edge.faces.push(face);
        edge.halfEdges.push({ face, from, to, fromIndex, toIndex });
      };
      addEdge(fv[0], fv[1], i, i+1);
      addEdge(fv[1], fv[2], i+1, i+2);
      addEdge(fv[2], fv[0], i+2, i);
    }
    edges.forEach(edge => {
      for (let i=0; i<(edge.faces.length>32?1:edge.faces.length); i++) for (let j=i+1; j<edge.faces.length; j++) {
        faceNeighbors[edge.faces[i]].add(edge.faces[j]);
        faceNeighbors[edge.faces[j]].add(edge.faces[i]);
      }
    });
    return { groupOf, groups, neighbors, vertexFaces, faceVerts, faceNeighbors, edges };
  }
};

// ---- Environment, post-processing, shadows ----
const Env = {
  studioTex:null, hdriTex:null,
  initPost() {
    const vp = $('viewport');
    App.composer = new EffectComposer(App.renderer);
    App.composer.setPixelRatio(App.renderer.getPixelRatio());
    App.composer.addPass(new RenderPass(App.scene, App.camera));
    App.bloomPass = new UnrealBloomPass(new THREE.Vector2(vp.clientWidth, vp.clientHeight), 0.7, 0.4, 0.85);
    App.composer.addPass(App.bloomPass);
    App.composer.addPass(new OutputPass());
  },
  studio() {
    if (!this.studioTex) {
      const pmrem = new THREE.PMREMGenerator(App.renderer);
      this.studioTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }
    return this.studioTex;
  },
  apply() {
    const mode = $('env-sel').value;
    if (mode === 'hdri' && !this.hdriTex) { $('hdri-upl').click(); return; }
    const tex = mode === 'studio' ? this.studio() : mode === 'hdri' ? this.hdriTex : null;
    Stage.invalidate();
    App.scene.environment = tex;
    App.scene.background = (tex && $('env-bg').checked) ? tex : new THREE.Color($('bg-col').value);
  },
  loadHDRI(input) {
    const file = input.files?.[0]; if (!file) return;
    const url = URL.createObjectURL(file);
    new RGBELoader().load(url, tex => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const previous=this.hdriTex;
      this.hdriTex = tex;
      $('env-sel').value = 'hdri';
      this.apply();
      if (previous&&previous!==tex) previous.dispose();
      URL.revokeObjectURL(url);
      status('HDRI environment loaded.');
    }, undefined, () => { URL.revokeObjectURL(url); status('HDRI load failed.'); });
    input.value = '';
  },
  updateExposure() { App.renderer.toneMappingExposure = parseFloat($('exposure').value); },
  updateBloom() {
    App.bloomPass.enabled = $('bloom-toggle').checked;
    App.bloomPass.strength = parseFloat($('bloom-strength').value);
  },
  updateShadows() {
    const on = $('shadow-toggle').checked;
    App.renderer.shadowMap.enabled = on;
    App.shadowGround.visible = on && Display.mode==='solid'; if (Display._saved) Display._saved.shadow=on;
    App.objects.forEach(o => { if (o.material) o.material.needsUpdate = true; });
  },
  usePost() { return App.bloomPass?.enabled; }
};

// ---- Viewport shading modes (Solid / Wireframe / Matcap / Normals / X-ray) ----
// Uses scene.overrideMaterial so real per-object materials are never swapped — nothing to
// restore, nothing to mis-serialize. Scene chrome (grid/axes/helpers/gizmo) is hidden while
// previewing and restored from a snapshot when returning to Solid.
const Display = {
  mode:'solid', _mats:null, _saved:null,
  makeMatcap() {
    const s = 128, cv = document.createElement('canvas'); cv.width = cv.height = s;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#16171b'; ctx.fillRect(0, 0, s, s);
    const g = ctx.createRadialGradient(s*0.36, s*0.30, s*0.04, s*0.5, s*0.52, s*0.62);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#c7c8cf'); g.addColorStop(0.78, '#6c6d75'); g.addColorStop(1, '#26272d');
    ctx.beginPath(); ctx.arc(s/2, s/2, s/2 - 1, 0, Math.PI*2); ctx.fillStyle = g; ctx.fill();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  },
  mats() {
    if (!this._mats) this._mats = {
      wireframe: new THREE.MeshBasicMaterial({ color:0x9fd0ff, wireframe:true, side:THREE.DoubleSide }),
      matcap:    new THREE.MeshMatcapMaterial({ matcap:this.makeMatcap(), side:THREE.DoubleSide }),
      normals:   new THREE.MeshNormalMaterial({ side:THREE.DoubleSide }),
      xray:      new THREE.MeshBasicMaterial({ color:0x7cc8ff, transparent:true, opacity:0.3, depthWrite:false, side:THREE.DoubleSide, blending:THREE.AdditiveBlending }),
    };
    return this._mats;
  },
  set(mode) {
    if (mode !== 'solid' && this.mode === 'solid')
      this._saved = { grid:App.grid.visible, axes:App.axes.visible, shadow:App.shadowGround.visible, helpers:App.helpers.visible, vh:App.vertexHandle.visible };
    this.mode = mode;
    App.scene.overrideMaterial = mode === 'solid' ? null : (this.mats()[mode] || null);
    const show = mode === 'solid';
    if (show) {
      const s = this._saved;
      App.grid.visible    = s ? s.grid   : $('grid-toggle').checked;
      App.axes.visible    = s ? s.axes   : $('axes-toggle').checked;
      App.shadowGround.visible = s ? s.shadow : $('shadow-toggle').checked;
      App.helpers.visible = s ? s.helpers : true;
      App.vertexHandle.visible = s ? s.vh : false;
      this._saved = null;
      App.transform.enabled = true; App.transform.visible = true;
    } else {
      App.grid.visible = App.axes.visible = App.shadowGround.visible = false;
      App.helpers.visible = false; App.vertexHandle.visible = false;
      App.transform.enabled = false; App.transform.visible = false;
    }
    if (App.selectionBox) App.selectionBox.visible = show;
    if (App.transform) App.transform.visible=show && !!App.transform.object && Studio.toolMode!=='select';
    Stage.paint();
    if (App.maskOverlay) App.maskOverlay.visible = show;
    const sel = $('shading-sel'); if (sel) sel.value = mode;
    status('Shading: ' + (mode === 'solid' ? 'Solid' : mode[0].toUpperCase() + mode.slice(1)));
  },
  cycle() { const order = ['solid','wireframe','matcap','normals','xray']; this.set(order[(order.indexOf(this.mode) + 1) % order.length]); }
};

const Editor = {
  async init() {
    const vp = $('viewport');
    App.scene = new THREE.Scene();
    App.scene.background = new THREE.Color($('bg-col').value);
    App.scene.add(App.helpers);

    App.grid=Stage.makeGrid();
    App.axes = new THREE.AxesHelper(3); App.axes.visible=$('axes-toggle').checked;
    App.scene.add(App.grid, App.axes);

    const ambient = new THREE.AmbientLight(0xffffff, 0.3);
    ambient.name = 'Ambient light';
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.name = 'Key light'; key.position.set(5, 8, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1536,1536);
    key.shadow.camera.left = -14; key.shadow.camera.right = 14;
    key.shadow.camera.top = 14; key.shadow.camera.bottom = -14;
    key.shadow.bias = -0.0005;
    App.keyLight = key;
    const fill = new THREE.PointLight(0x99ccff, 0.8, 18);
    fill.name = 'Fill light'; fill.position.set(-5, 3, -4);
    App.scene.add(ambient, key, fill);

    App.shadowGround = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI/2),
      new THREE.ShadowMaterial({opacity:.46,depthWrite:false})
    );
    App.shadowGround.receiveShadow = true;
    App.shadowGround.position.y = -0.001;
    App.scene.add(App.shadowGround);

    App.camera = new THREE.PerspectiveCamera(36, vp.clientWidth / vp.clientHeight, 0.1, 1000);
    App.camera.position.set(6,5,8);

    App.renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true });
    App.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    App.renderer.setSize(vp.clientWidth, vp.clientHeight);
    App.renderer.outputColorSpace = THREE.SRGBColorSpace;
    App.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    App.renderer.toneMappingExposure = 1;
    App.renderer.shadowMap.enabled = true;
    App.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    App.renderer.domElement.tabIndex = 0;
    App.renderer.domElement.setAttribute('aria-label','3D viewport. Use the mouse to orbit and select, or press Ctrl K for commands.');
    vp.appendChild(App.renderer.domElement);

    App.raycaster.firstHitOnly = true;

    App.orbit = new OrbitControls(App.camera, App.renderer.domElement);
    App.orbit.enableDamping = true;
    App.orbit.addEventListener('change',()=>Stage.dirty=true);

    App.transform = new TransformControls(App.camera, App.renderer.domElement);
    App.transform.setSize(0.8);
    App.transform.addEventListener('change',()=>Stage.invalidate());
    App.transform.addEventListener('dragging-changed', e => App.orbit.enabled = !e.value && !State.marqueeArmed && !App.sculpting);
    App.transform.addEventListener('mouseDown', () => {
      if ((State.mode === 'vertex' || State.mode === 'face') && State.selection && Selection.componentGroups().size) Tools.beginComponentDrag();
    });
    App.transform.addEventListener('objectChange', () => {
      if (Tools.componentDrag) Tools.commitComponentHandle();
      else {
        try { if (App.transform.object) ProjectLimits.validateObjectTransform(App.transform.object); }
        catch (e) {
          App.transform.reset?.(); App.transform.dragging=false; App.transform.axis=null; App.orbit.enabled=true;
          status(e.message+' Transform cancelled.'); return;
        }
        Editor.syncUI(); Helpers.updateSelectionBox();
      }
    });
    App.transform.addEventListener('mouseUp', () => {
      if (State.mode === 'vertex' || State.mode === 'face') return Tools.endComponentDrag();
      if ($('autokey').checked && State.selection && State.mode === 'object') Anim.recordKey();
      else History.push('transform');
    });
    App.scene.add(App.transform);

    Env.initPost();
    Env.apply();

    this.makeVertexHandle();
    Studio.install();
    this.bindEvents();
    Anim.renderTicks();

    let loaded = false;
    try { loaded = await this.loadFromStorage(); } catch(e) { console.warn(e); }
    if (!loaded && !History.blocked) Studio.example(true);
    if (!loaded && !State.undoStack.length) History.push('initial empty scene');
    Studio.sync(); Studio.historyUI(); Stage.paint();
    document.body.classList.remove('loading');
    this.updateOutliner(); this.updateStats(); this.onResize();
    this.render();
  },

  bindEvents() {
    const vp = $('viewport');
    $$('.menu-btn, .mode-icon').forEach(el => {
      if (el.tagName === 'BUTTON') return;
      el.tabIndex=0; el.setAttribute('role','button');
      if (el.classList.contains('mode-icon')) el.setAttribute('aria-pressed',el.classList.contains('active')?'true':'false');
      el.addEventListener('keydown',e=>{ if (e.key==='Enter'||e.key===' ') { e.preventDefault(); e.stopPropagation(); el.click(); } });
    });
    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('keydown', e => this.onKey(e));
    window.addEventListener('keyup', e => {
      if (e.key === 'Shift' && $('brush-mode').dataset.prev) { $('brush-mode').value = $('brush-mode').dataset.prev; delete $('brush-mode').dataset.prev; }
      if (e.key === 'Control') { App.ctrlHeld = false; this.updateSnapping(); }
    });
    vp.addEventListener('pointerdown', e => this.onPointerDown(e));
    vp.addEventListener('pointermove', e => this.onPointerMove(e));
    window.addEventListener('pointerup', e => this.onPointerUp(e));
    vp.addEventListener('pointercancel', e => this.onPointerCancel(e));
    App.renderer.domElement.addEventListener('lostpointercapture', e => this.onLostPointerCapture(e));

    vp.addEventListener('dragover', e => { e.preventDefault(); $('drop-hint').style.display='flex'; });
    vp.addEventListener('dragleave', () => $('drop-hint').style.display='none');
    vp.addEventListener('drop', e => {
      e.preventDefault(); $('drop-hint').style.display='none';
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      Studio.importFile(file);
    });
  },

  makeVertexHandle() {
    const geo = new THREE.SphereGeometry(0.09, 16, 8);
    const mat = new THREE.MeshBasicMaterial({ color:0x00aaff, depthTest:false });
    App.vertexHandle = new THREE.Mesh(geo, mat);
    App.vertexHandle.visible = false;
    App.vertexHandle.renderOrder = 999;
    App.scene.add(App.vertexHandle);
  },

  prepareMesh(mesh, namePrefix='mesh') {
    if (!mesh.geometry) return null;
    if (!mesh.geometry.index && mesh.geometry.parameters) {
      // Built-in procedural classes often only serialize constructor arguments.
      mesh.geometry=new THREE.BufferGeometry().copy(mesh.geometry);
    }
    if (mesh.geometry.index) {
      const indexed=mesh.geometry;
      mesh.geometry=indexed.toNonIndexed();
      indexed.disposeBoundsTree?.(); indexed.dispose();
    }
    // Keep smooth normals copied from indexed geometry; only compute when missing
    // (computeVertexNormals on non-indexed soup produces faceted shading).
    if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
    if (!mesh.material || Array.isArray(mesh.material)) mesh.material = new THREE.MeshStandardMaterial({ color:0x888888, roughness:.55, metalness:.05, side:THREE.DoubleSide });
    mesh.material.side = THREE.DoubleSide;
    if (!mesh.name) mesh.name = namePrefix + '_' + App.objects.length;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.anim = mesh.userData.anim || {};
    mesh.userData.editor = mesh.userData.editor || { editable:true };
    return mesh;
  },

  addPrimitive(type) {
    try { ProjectLimits.assertObjectCount(1); }
    catch (e) { return status(e.message); }
    let geo;
    const seg = 24;
    if (type === 'cube') geo = new THREE.BoxGeometry(2,2,2,4,4,4);
    if (type === 'sphere') geo = new THREE.SphereGeometry(1.35,32,20);
    if (type === 'plane') geo = new THREE.PlaneGeometry(4,4,12,12);
    if (type === 'torus') geo = new THREE.TorusGeometry(1,0.32,18,54);
    if (type === 'cylinder') geo = new THREE.CylinderGeometry(1,1,2.2,seg,8);
    if (type === 'cone') geo = new THREE.ConeGeometry(1.2,2.4,seg,8);
    if (type === 'ico') geo = new THREE.IcosahedronGeometry(1.35,3);
    if (type === 'knot') geo = new THREE.TorusKnotGeometry(0.9,0.28,120,20);
    if (type === 'capsule') geo = new THREE.CapsuleGeometry(0.8,1.0,12,24);
    if (type === 'round') geo = new RoundedBoxGeometry(2,2,2,4,.25);
    if (type === 'ring') geo = new THREE.RingGeometry(.72,1.35,48,5);
    if (!geo) return status('Unknown shape.');
    if (geo.index) geo = geo.toNonIndexed();
    try { ProjectLimits.assertGeometry(ProjectLimits.corners(geo)); }
    catch (e) { geo.dispose(); return status(e.message); }
    const mat = new THREE.MeshStandardMaterial({ color:0xbab5cf, roughness:.55, metalness:.08, side:THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = Studio.uniqueName(type[0].toUpperCase()+type.slice(1));
    if (type==='plane') mesh.geometry.rotateX(-Math.PI/2);
    mesh.geometry.computeBoundingBox();
    mesh.position.y=-mesh.geometry.boundingBox.min.y;
    this.prepareMesh(mesh, type);
    App.scene.add(mesh); App.objects.push(mesh);
    this.select(mesh); this.updateStats(); History.push('add ' + type);
    status('Added ' + type);
  },

  addLight() {
    try { ProjectLimits.assertObjectCount(1); }
    catch (e) { return status(e.message); }
    const light = new THREE.PointLight(0xffffff, 1.6, 20);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(.16,16,8), new THREE.MeshBasicMaterial({ color:0xffee99 }));
    bulb.name = 'PointLight_' + App.objects.length;
    bulb.position.set(0,4,3);
    bulb.userData.isLight = true; bulb.userData.anim = {};
    bulb.add(light);
    App.scene.add(bulb); App.objects.push(bulb);
    this.select(bulb); this.updateStats(); History.push('add light');
  },

  lightOf(obj) { return obj?.children?.find(c => c.isLight) || null; },

  select(obj) {
    if (State.selection === obj) return;
    if (obj && this.lightOf(obj) && State.mode!=='object') this.setMode('object');
    Selection.cancelMarquee(true);
    State.selection = obj || null; State.faceIndex = -1; State.vertexIndex = -1;
    State.selectedFaces.clear(); State.selectedVertexGroups.clear();
    Anim.selectedKeyFrame = null;            // stale ease/highlight would otherwise bleed across objects
    Helpers.clearEditHelpers(); Helpers.hideMask();
    App.transform.detach();
    if (obj) {
      if (State.mode === 'object') App.transform.attach(obj);
      if (State.mode === 'vertex') Helpers.showVertices(obj);
      if (State.mode === 'sculpt') Helpers.showMask(obj);
      status('Selected ' + obj.name);
    } else status('Selection cleared.');
    this.syncUI(); this.updateOutliner(); Helpers.updateSelectionBox(); Anim.renderKeys(); Selection.updateUI();
  },

  setMode(mode) {
    Selection.cancelMarquee(true);
    if (mode!=='object' && this.lightOf(State.selection)) this.select(null);
    State.pendingBoolean=null;
    Stage.stopMeasure();
    State.mode = mode;
    State.faceIndex = -1; State.vertexIndex = -1;
    State.selectedFaces.clear(); State.selectedVertexGroups.clear();
    $$('.mode-icon').forEach(e => e.classList.remove('active'));
    $$('.mode-icon').forEach(e => e.setAttribute('aria-pressed','false'));
    $('m-' + mode).classList.add('active');
    $('m-' + mode).setAttribute('aria-pressed','true');
    $('mode-label').textContent = mode[0].toUpperCase() + mode.slice(1);
    ['object','face','vertex','sculpt'].forEach(m => $('tools-' + m)?.classList.add('hidden'));
    $('tools-' + mode).classList.remove('hidden');
    $('component-selection').classList.toggle('hidden', mode !== 'face' && mode !== 'vertex');
    Helpers.clearEditHelpers(); App.transform.detach();
    if (mode === 'object' && State.selection) App.transform.attach(State.selection);
    if (mode === 'vertex' && State.selection) Helpers.showVertices(State.selection);
    if (mode === 'sculpt' && State.selection) Helpers.showMask(State.selection); else Helpers.hideMask();
    if (mode === 'sculpt' && !State.selection) status('Select a mesh, then drag to sculpt.');
    this.syncUI(); Selection.updateUI();
    $('brush-ring').style.display='none';
    Studio.modeUI(mode);
  },

  sanitizeAnimationTrack(track,camera=false) {
    const clean={};
    if (!track||typeof track!=='object'||Array.isArray(track)) return clean;
    const vector=(value,length,max=ProjectLimits.maxCoordinate) => {
      if (!Array.isArray(value)||value.length<length) return null;
      const out=value.slice(0,length).map(Number);
      return out.every(v=>Number.isFinite(v)&&Math.abs(v)<=max)?out:null;
    };
    const entries=Object.entries(track).slice(0,10000);
    entries.forEach(([rawFrame,key]) => {
      const frame=Number(rawFrame);
      if (!Number.isInteger(frame)||frame<0||frame>10000||!key||typeof key!=='object'||Array.isArray(key)) return;
      const ease=Object.hasOwn(EASE,key.ease)?key.ease:'linear';
      if (camera) {
        const p=vector(key.p,3), t=vector(key.t,3), fov=Number(key.fov);
        if (p&&t&&Number.isFinite(fov)&&fov>=1&&fov<=179) clean[frame]={p,t,fov,ease};
        return;
      }
      const p=vector(key.p,3), s=vector(key.s,3,1000000);
      const q=vector(key.q,4,1e6), r=vector(key.r,3,1e6);
      if (!p||!s||s.some(v=>Math.abs(v)<1e-8)||(!q&&!r)) return;
      const record={p,s,ease};
      if (q&&q.some(v=>Math.abs(v)>1e-12)) {
        const normalized=new THREE.Quaternion().fromArray(q).normalize();
        record.q=normalized.toArray();
      } else if (r) record.r=r;
      else return;
      if (r) record.r=r;
      clean[frame]=record;
    });
    return clean;
  },

  getSceneData() {
    return App.objects.map(o => {
      ProjectLimits.validateObjectTransform(o);
      const light = this.lightOf(o);
      return {
        name:o.name, uuid:o.uuid, type:light ? 'light-bulb' : 'mesh',
        geo:light ? undefined : GeometryStore.pack(o.geometry), mat:light ? undefined : o.material?.toJSON?.(),
        pos:o.position.toArray(), rot:o.rotation.toArray(), scl:o.scale.toArray(),
        visible:o.visible,
        userData:{ anim:o.userData.anim || {}, editor:o.userData.editor || {}, light:light ? { color:light.color.getHex(), intensity:light.intensity, distance:light.distance } : null }
      };
    });
  },

  restoreState(jsonString) {
    const parsed = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;
    const data = Array.isArray(parsed) ? { objects:parsed } : parsed;
    if (!data || typeof data !== 'object' || !Array.isArray(data.objects)) throw new Error('Project must contain an objects array.');
    if (data.objects.length > ProjectLimits.maxObjects) throw new Error('Project contains too many objects.');
    if (data.bg !== undefined && !/^[0-9a-f]{6}$/i.test(String(data.bg))) throw new Error('Project background color is invalid.');
    const staged = [];
    const geoLoader = new THREE.BufferGeometryLoader(), matLoader = new THREE.MaterialLoader();
    let totalVertices = 0;
    let stagingObject = null;
    try {
      data.objects.forEach(d => {
        if (!d || typeof d !== 'object') throw new Error('Project contains an invalid object record.');
        let mesh;
        if (d.type === 'light-bulb') {
          mesh = new THREE.Mesh(new THREE.SphereGeometry(.16,16,8), new THREE.MeshBasicMaterial({ color:0xffee99 }));
          const ld = d.userData?.light || {};
          const light = new THREE.PointLight(ld.color ?? 0xffffff, Number.isFinite(ld.intensity) ? ld.intensity : 1.6, Number.isFinite(ld.distance) ? ld.distance : 20);
          mesh.userData.isLight = true; mesh.add(light);
        } else {
          if (!d.geo || typeof d.geo !== 'object') throw new Error('A mesh is missing geometry.');
          const geo = GeometryStore.unpack(d.geo,geoLoader);
          let cornerCount;
          try { cornerCount=ProjectLimits.validateGeometry(geo); }
          catch (e) { geo.dispose(); throw e; }
          totalVertices += cornerCount;
          if (cornerCount > ProjectLimits.maxCornersPerMesh || totalVertices > ProjectLimits.maxCornersTotal) { geo.dispose(); throw new Error('Project geometry exceeds the safe editor limit.'); }
          let mat;
          try {
            if (d.mat) {
              const objectLoader = new THREE.ObjectLoader();
              const images = objectLoader.parseImages(d.mat.images || [], () => Stage.invalidate());
              const textures = objectLoader.parseTextures(d.mat.textures || [], images);
              matLoader.setTextures(textures);
              mat = matLoader.parse(d.mat);
            } else mat = new THREE.MeshStandardMaterial({ color:0x888888 });
          }
          catch (_) { mat = new THREE.MeshStandardMaterial({ color:0x888888 }); }
          mesh = new THREE.Mesh(geo,mat);
        }
        stagingObject = mesh;
        const finiteArray = (value, length, fallback, max=ProjectLimits.maxCoordinate) => {
          if (value === undefined) return fallback;
          if (!Array.isArray(value)||value.length<length||value.slice(0,length).some(v=>!Number.isFinite(Number(v))||Math.abs(Number(v))>max)) throw new Error('An object has an invalid transform.');
          return value.slice(0,length).map(Number);
        };
        mesh.name = String(d.name || 'object').slice(0,256);
        if (typeof d.uuid === 'string' && d.uuid.length <= 64) mesh.uuid = d.uuid;
        mesh.position.fromArray(finiteArray(d.pos,3,[0,0,0]));
        mesh.rotation.fromArray(finiteArray(d.rot,3,[0,0,0],1000000));
        mesh.scale.fromArray(finiteArray(d.scl,3,[1,1,1],1000000));
        if ([mesh.scale.x,mesh.scale.y,mesh.scale.z].some(v=>Math.abs(v)<1e-8)) throw new Error('An object has a zero scale.');
        ProjectLimits.validateObjectTransform(mesh);
        mesh.visible=d.visible!==false;
        mesh.userData.anim=this.sanitizeAnimationTrack(d.userData?.anim);
        mesh.userData.editor=d.userData?.editor && typeof d.userData.editor==='object' ? d.userData.editor : {editable:true};
        if (d.type !== 'light-bulb') { this.prepareMesh(mesh); MeshOps.refreshWireOverlay(mesh); }
        staged.push(mesh);
        stagingObject = null;
      });
    } catch (err) {
      Resources.dispose([stagingObject,...staged]);
      throw err;
    }

    Anim.stop(); State.pendingBoolean=null; Stage.stopMeasure();
    State.suppressHistory = true;
    try {
      App.transform.detach(); Helpers.clearEditHelpers(); Helpers.hideMask();
      Anim.camTrack = {};   // cleared up front; applySettings repopulates from settings.camTrack if present
      const activeId=Object.hasOwn(data,'selected') ? data.selected : State.selection?.uuid;
      Studio.pristine=!!data.pristine && State.mode==='object';
      this.select(null);
      App.objects.forEach(o => {
        App.scene.remove(o);
      });
      Resources.dispose(App.objects);
      App.objects=staged;
      staged.forEach(mesh=>App.scene.add(mesh));
      if (data.bg) { App.scene.background = new THREE.Color('#' + data.bg); $('bg-col').value = '#' + data.bg; }
      $('project').value = typeof data.title==='string' ? data.title.slice(0,100) : 'Untitled';
      this.applySettings(data.settings || {});
      $('filter').value='';
      if(activeId && staged.some(o=>o.uuid===activeId)) this.select(staged.find(o=>o.uuid===activeId));
      this.syncUI();
      Stage.paint();
    } finally {
      State.suppressHistory = false;
    }
    this.updateOutliner(); this.updateStats();
  },

  applySettings(s) {
    if (s.env) $('env-sel').value = s.env === 'hdri' ? 'studio' : s.env;
    if (s.envBg !== undefined) $('env-bg').checked = s.envBg;
    if (Number.isFinite(Number(s.exposure))) $('exposure').value = clamp(Number(s.exposure),.2,2.5);
    if (s.bloom !== undefined) $('bloom-toggle').checked = s.bloom;
    if (Number.isFinite(Number(s.bloomStrength))) $('bloom-strength').value = clamp(Number(s.bloomStrength),0,2.5);
    if (s.shadows !== undefined) $('shadow-toggle').checked = s.shadows;
    if (s.grid !== undefined) { $('grid-toggle').checked = s.grid; App.grid.visible = s.grid; }
    if (s.axes !== undefined) { $('axes-toggle').checked = s.axes; App.axes.visible = s.axes; }
    if (Number.isFinite(Number(s.fps))) $('fps-val').value = clamp(Number(s.fps),1,60);
    Anim.frame=Number(s.frame)||0;
    Stage.restore(s);
    if (Number.isFinite(Number(s.maxFrame))) Anim.setRange(clamp(Math.round(Number(s.maxFrame)),1,10000));
    Anim.camTrack = this.sanitizeAnimationTrack(s.camTrack,true); Anim.renderKeys();
    Env.apply(); Env.updateExposure(); Env.updateBloom(); Env.updateShadows();
    if(Display.mode!=='solid'){
      Object.assign(Display._saved,{grid:$('grid-toggle').checked,axes:$('axes-toggle').checked,vh:false});
      App.grid.visible=App.axes.visible=false;
    }
  },

  async loadFromStorage() {
    let data = null;
    try { data = await IDB.get('scene'); } catch(e) { /* IDB unavailable */ }
    if(!data)try{data=localStorage.getItem('webmaya_scene_v2')||localStorage.getItem('webmaya_scene')}catch(e){}
    if (!data) return false;
    try { this.restoreState(data); History.push('restored autosave'); status('Autosave restored.'); return true; }
    catch (e) { console.warn(e); History.blocked=true; status('Unreadable autosave preserved. Save a project file before closing.'); return false; }
  },

  undo() {
    if (State.undoStack.length <= 1) return status('Nothing to undo.');
    const current = State.undoStack[State.undoStack.length - 1];
    const previous = State.undoStack[State.undoStack.length - 2];
    try {
      this.restoreState(previous);
      State.undoStack.pop(); State.redoStack.push(current);
      History.scheduleAutosave(previous);
      status('Undo.');
    } catch (e) {
      console.error(e); status('Undo failed safely: ' + e.message);
    }
  },

  redo() {
    if (!State.redoStack.length) return status('Nothing to redo.');
    const next = State.redoStack[State.redoStack.length - 1];
    try {
      this.restoreState(next);
      State.redoStack.pop(); State.undoStack.push(next);
      History.scheduleAutosave(next);
      status('Redo.');
    } catch (e) {
      console.error(e); status('Redo failed safely: ' + e.message);
    }
  },

  exportGLTF(binary=false) {
    const root = new THREE.Group(); root.name = 'WebMaya_Export';
    const fps = clamp(parseFloat($('fps-val').value) || 24, 1, 120);
    const used = new Set(); const tracks = [];
    App.objects.forEach((o, idx) => {
      const clone = o.clone(true);
      clone.children.filter(c=>c.name==='wire_overlay').forEach(c=>clone.remove(c));
      let nm = (o.name || 'node').replace(/[^\w]/g, '_') || 'node';
      while (used.has(nm)) nm = nm + '_' + idx;
      used.add(nm);
      clone.name = nm;
      clone.userData = {};
      root.add(clone);
      const anim = o.userData.anim || {};
      const frames = Object.keys(anim).map(Number).sort((a,b)=>a-b);
      if (frames.length >= 2) {
        const times=[], pv=[], qv=[], sv=[];
        const eu = new THREE.Euler(), q = new THREE.Quaternion();
        frames.forEach(f => {
          const k = anim[f];
          times.push(f / fps);
          pv.push(...k.p);
          if (k.q) qv.push(...k.q);
          else { eu.fromArray(k.r); q.setFromEuler(eu); qv.push(q.x, q.y, q.z, q.w); }
          sv.push(...k.s);
        });
        tracks.push(
          new THREE.VectorKeyframeTrack(nm + '.position', times, pv),
          new THREE.QuaternionKeyframeTrack(nm + '.quaternion', times, qv),
          new THREE.VectorKeyframeTrack(nm + '.scale', times, sv)
        );
      }
    });
    root.updateMatrixWorld(true);
    const animations = tracks.length ? [new THREE.AnimationClip('WebMayaTake', -1, tracks)] : [];
    new GLTFExporter().parse(root, result => {
      if (binary) download(new Blob([result], { type:'model/gltf-binary' }), 'webmaya_scene.glb');
      else download(new Blob([JSON.stringify(result, null, 2)], { type:'model/gltf+json' }), 'webmaya_scene.gltf');
      status('Export complete' + (animations.length ? ' (with animation clip).' : '.'));
    }, err => status('Export failed: ' + err.message), { binary, animations });
  },

  exportOBJ() {
    const root = new THREE.Group();
    App.objects.forEach(o => { if (o.isMesh && !this.lightOf(o)) root.add(o.clone(false)); });
    root.updateMatrixWorld(true);
    const text = new OBJExporter().parse(root);
    download(new Blob([text], { type:'text/plain' }), 'webmaya_scene.obj');
    status('OBJ exported.');
  },

  exportSTL() {
    const root = new THREE.Group();
    App.objects.forEach(o => { if (o.isMesh && !this.lightOf(o)) root.add(o.clone(false)); });
    root.updateMatrixWorld(true);
    const data = new STLExporter().parse(root, { binary:true });
    download(new Blob([data], { type:'model/stl' }), 'webmaya_scene.stl');
    status('STL exported.');
  },

  importGLTF(input) { const file=input.files?.[0]; if(file) this.importGLTFFile(file); input.value=''; },
  importGLTFFile(file) {
    const url = URL.createObjectURL(file);
    const loaded = gltf => {
      const staged=[]; let committed=false;
      try {
        gltf.scene.updateMatrixWorld(true);
        const sourceMeshes=[];
        gltf.scene.traverse(c => {
          if (c.isSkinnedMesh) throw new Error('Skinned GLTF meshes must be baked before import.');
          if (c.isInstancedMesh) {
            ProjectLimits.assertObjectCount(sourceMeshes.length+c.count);
            const instance=new THREE.Matrix4();
            for (let i=0;i<c.count;i++) {
              c.getMatrixAt(i,instance);
              sourceMeshes.push({source:c,matrix:c.matrixWorld.clone().multiply(instance),name:(c.name||'instance')+'_'+i});
            }
          } else if (c.isMesh) {
            ProjectLimits.assertObjectCount(sourceMeshes.length+1);
            sourceMeshes.push({source:c,matrix:c.matrixWorld.clone(),name:c.name||'import'});
          }
        });
        ProjectLimits.assertObjectCount(sourceMeshes.length);
        let stagedCorners=0;
        sourceMeshes.forEach(entry => {
          const c=entry.source;
          const corners=ProjectLimits.validateGeometry(c.geometry);
          if (corners > ProjectLimits.maxCornersPerMesh) throw new Error('An imported mesh exceeds the safe editor geometry limit.');
          stagedCorners += corners;
          if (ProjectLimits.sceneCorners() + stagedCorners > ProjectLimits.maxCornersTotal)
            throw new Error('The import would exceed the project geometry limit.');
          const material=(Array.isArray(c.material)?c.material[0]:c.material)?.clone?.()||new THREE.MeshStandardMaterial({color:0x888888});
          const mesh = new THREE.Mesh(c.geometry.clone(),material);
          mesh.name=entry.name;
          staged.push(mesh);
          mesh.position.set(0,0,0); mesh.quaternion.identity(); mesh.scale.set(1,1,1); mesh.updateMatrix();
          mesh.geometry.applyMatrix4(entry.matrix);
          this.prepareMesh(mesh,entry.name);
          ProjectLimits.validateGeometry(mesh.geometry);
        });
        if (!staged.length) throw new Error('No mesh geometry was found.');
        staged.forEach(mesh => { App.scene.add(mesh); App.objects.push(mesh); });
        committed=true;
        this.select(staged[0]); Stage.frame(staged);
        History.push('import'); this.updateOutliner(); this.updateStats(); status('Imported ' + staged.length + ' mesh(es).');
      } catch (e) {
        if (committed) {
          staged.forEach(mesh=>App.scene.remove(mesh));
          App.objects=App.objects.filter(object=>!staged.includes(object));
          if (staged.includes(State.selection)) this.select(null);
        }
        Resources.dispose(staged,App.objects);
        status('Import refused safely: ' + e.message);
        console.error(e);
      } finally {
        URL.revokeObjectURL(url);
        Resources.dispose(gltf.scene,App.objects);
      }
    };
    const failed=err=>{ URL.revokeObjectURL(url); status('Import failed: ' + err.message); };
    if (/\.stl$/i.test(file.name)) new STLLoader().load(url, g=>{
      const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0xbab5cf,vertexColors:!!g.attributes.color}));
      mesh.name=file.name.replace(/\.stl$/i,''); loaded({scene:mesh});
    },undefined,failed);
    else if (/\.obj$/i.test(file.name)) new OBJLoader().load(url, obj=>loaded({scene:obj}),undefined,failed);
    else new GLTFLoader().load(url,loaded,undefined,failed);
  },

  saveProjectFile() {
    try {
      const blob = new Blob([GeometryStore.portable(History.snapshot())], { type:'application/json' });
      download(blob,Studio.filename()+'.webmaya'); status('Project file saved.');
    } catch(e) {status('Save failed: '+e.message)}
  },
  openProjectFile(input) { const file=input.files?.[0]; if(file) this.openProjectBlob(file); input.value=''; },
  openProjectBlob(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try { this.restoreState(reader.result); History.push('open project'); status('Project opened.'); }
      catch(e) { status('Project open failed: '+e.message); console.error(e); }
    };
    reader.onerror=()=>status('Project could not be read.');
    reader.readAsText(file);
  },

  screenshot() {
    if (Env.usePost()) App.composer.render();
    else App.renderer.render(App.scene, App.camera);
    App.renderer.domElement.toBlob(blob => download(blob, 'webmaya_view.png'));
  },

  newScene() {
    if (App.objects.length && !confirm('Start a new, empty scene? You can undo this change.')) return;
    Studio.reset(); History.push('new scene'); status('New scene.');
  },

  duplicate() {
    if (!State.selection) return;
    const src = State.selection;
    const clone = src.clone(true);
    if (src.geometry) clone.geometry = src.geometry.clone();
    if (src.material) clone.material = src.material.clone();
    clone.position.x += 2; clone.name = src.name + '_copy';
    try {
      ProjectLimits.assertObjectCount(1);
      if (!this.lightOf(clone)) ProjectLimits.assertGeometry(ProjectLimits.corners(clone.geometry));
      ProjectLimits.validateObjectTransform(clone);
    } catch (e) {
      Resources.dispose(clone,App.objects); return status(e.message);
    }
    clone.userData = { ...clone.userData, anim:{} };
    App.scene.add(clone); App.objects.push(clone); this.select(clone); History.push('duplicate'); this.updateStats();
  },

  deleteSelection() {
    if (!State.selection) return;
    const o = State.selection;
    App.scene.remove(o); App.objects = App.objects.filter(x => x !== o);
    Resources.dispose(o,App.objects);
    this.select(null); History.push('delete'); this.updateStats();
  },

  deleteActiveSelection() {
    if (State.mode === 'face') {
      if (!State.selectedFaces.size) return status('Select one or more faces to delete.');
      return Tools.deleteFace();
    }
    if (State.mode === 'vertex') return status('Vertex deletion is disabled; delete the adjacent faces instead.');
    this.deleteSelection();
  },

  focusSelection() {
    Stage.frame(State.selection?[State.selection]:App.objects.filter(o=>o.visible));
  },

  view(v) {
    const t = App.orbit.target.clone(); const d = App.camera.position.distanceTo(t) || 10;
    if (v === 'front') App.camera.position.set(t.x, t.y, t.z + d);
    if (v === 'side') App.camera.position.set(t.x + d, t.y, t.z);
    if (v === 'top') App.camera.position.set(t.x, t.y + d, t.z + 0.001);
    if (v === 'persp') App.camera.position.set(t.x + d*.65, t.y + d*.5, t.z + d*.75);
    App.camera.lookAt(t); App.orbit.update();
  },

  updateSnapping() {
    const on = $('snap-toggle').checked !== App.ctrlHeld; $('snap-btn').classList.toggle('active',on); // Ctrl temporarily inverts
    App.transform.setTranslationSnap(on ? +$('step-size').value : null);
    App.transform.setRotationSnap(on ? THREE.MathUtils.degToRad(15) : null);
    App.transform.setScaleSnap(on ? 0.1 : null);
  },

  onPointerDown(e) {
    if (window.innerWidth <= 900) {
      document.body.classList.remove('show-left-panel','show-right-panel');
      this.syncResponsivePanels();
    }
    if (e.target!==App.renderer.domElement || e.button!==0 || App.transform.dragging) return;
    if ((State.mode === 'face' || State.mode === 'vertex') && State.marqueeArmed) {
      Selection.beginMarquee(e);
      return;
    }
    this.updateMouse(e);
    if (State.mode === 'sculpt') {
      if (e.button !== 0 || e.isPrimary === false) return;
      if (!State.selection?.isMesh) { status('Select a mesh first, then sculpt.'); return; }
      const hit = App.raycaster.intersectObject(State.selection, false)[0];
      if (!hit) return;
      App.orbit.enabled = false;
      try { App.renderer.domElement.setPointerCapture(e.pointerId); } catch (_) {}
      App.sculpting = true; App.dirtySinceStroke = false;
      const brush = e.shiftKey ? 'smooth' : $('brush-mode').value;
      if (brush === 'grab') {
        if (!Sculpt.beginGrab(State.selection, hit, e)) {
          App.sculpting = false; App.orbit.enabled = true;
          try { App.renderer.domElement.releasePointerCapture(e.pointerId); } catch (_) {}
          status('No vertices are inside the Grab brush.');
        }
      } else Sculpt.stroke(State.selection, hit, e);
      return;
    }
    const hit = this.pick();
    if (hit && State.mode!=='object' && this.lightOf(hit.object)) return status('Select lights in Object mode.');
    if (State.pendingBoolean && State.mode === 'object') {
      if (hit && hit.object !== State.selection && hit.object.isMesh && State.selection?.isMesh) Tools.runBoolean(hit.object);
      else { State.pendingBoolean = null; status('Boolean cancelled.'); }
      return;
    }
    if (!hit) {
      if (State.mode === 'object') this.select(null);
      else if (State.mode === 'face' || State.mode === 'vertex') Selection.clear();
      return;
    }
    if (State.mode === 'object') this.select(hit.object);
    if (State.mode === 'face') {
      if (State.selection !== hit.object) this.select(hit.object);
      Selection.selectFace(hit.object, hit.faceIndex, e);
    }
    if (State.mode === 'vertex') {
      if (State.selection !== hit.object) this.select(hit.object);
      Selection.selectClosestVertex(hit, e);
    }
  },

  onPointerMove(e) {
    if (Selection.marquee) { Selection.moveMarquee(e); return; }
    const ring = $('brush-ring');
    ring.style.left = e.offsetX + 'px'; ring.style.top = e.offsetY + 'px';
    ring.style.display = State.mode === 'sculpt' ? 'block' : 'none';
    if (State.mode === 'sculpt') {
      // Scale ring to projected world-space brush size.
      const radius = parseFloat($('sculpt-size').value);
      const dist = App.camera.position.distanceTo(App.orbit.target) || 8;
      const px=2*radius*$('viewport').clientHeight/Stage.height();
      ring.style.width = ring.style.height = clamp(px, 8, 500) + 'px';
    }
    if (State.mode === 'sculpt' && App.sculpting) {
      if (e.buttons === 0) { this.onPointerUp(); return; } // recover from a pointerup we never saw (focus loss / Alt-Tab)
      this.updateMouse(e);
      if (Sculpt.grab) { Sculpt.moveGrab(e); return; }
      if (!State.selection?.isMesh) return;
      const hit = App.raycaster.intersectObject(State.selection, false)[0];
      if (hit) Sculpt.stroke(State.selection, hit, e);
    }
  },

  onPointerUp(e) {
    if (Selection.marquee) { Selection.endMarquee(e); return; }
    const wasSculpting=App.sculpting;
    if (Sculpt.grab) Sculpt.endGrab();
    else if (App.sculpting && App.dirtySinceStroke) Sculpt.endStroke();
    App.sculpting = false; App.dirtySinceStroke = false;
    if (wasSculpting) {
      try { App.renderer.domElement.releasePointerCapture(e?.pointerId); } catch (_) {}
      App.orbit.enabled = true;
    }
  },
  onPointerCancel(e) {
    if (Selection.marquee) { Selection.endMarquee(e, true); return; }
    if (this.cancelTransformDrag('Transform cancelled.')) return;
    if (Sculpt.grab) Sculpt.endGrab();
    else if (App.sculpting && App.dirtySinceStroke) Sculpt.endStroke();
    App.sculpting = false; App.dirtySinceStroke = false; App.orbit.enabled = true;
  },
  onLostPointerCapture(e) {
    if (Selection.marquee) Selection.endMarquee(e, true);
    if (this.cancelTransformDrag('Transform cancelled.')) return;
    if (App.sculpting || Sculpt.grab) {
      if (Sculpt.grab) Sculpt.endGrab(); else if (App.dirtySinceStroke) Sculpt.endStroke();
      App.sculpting = false; App.dirtySinceStroke = false; App.orbit.enabled = true;
    }
  },

  cancelTransformDrag(message) {
    if (!App.transform?.dragging && !Tools.componentDrag) return false;
    if (Tools.componentDrag) Tools.cancelComponentDrag();
    else {
      App.transform.reset?.();
      App.transform.dragging = false;
      App.transform.axis = null;
      App.orbit.enabled = true;
      Editor.syncUI(); Helpers.updateSelectionBox();
    }
    if (message) status(message);
    return true;
  },

  updateMouse(e) {
    const r = App.renderer.domElement.getBoundingClientRect();
    App.mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    App.mouse.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    App.raycaster.setFromCamera(App.mouse, App.camera);
  },

  pick() { return App.raycaster.intersectObjects(App.objects.filter(o=>o.visible), false)[0]; },

  onKey(e) {
    if (Movie.active||$('cmdk').classList.contains('open')) return;
    if (['INPUT','TEXTAREA','SELECT','BUTTON'].includes(e.target.tagName) || e.target.isContentEditable || e.target.closest?.('[role="button"]')) return;
    const k = e.key.toLowerCase();
    if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey||e.metaKey) && k==='k') return;
    const mod = e.ctrlKey || e.metaKey;
    if ((App.transform.dragging||Tools.componentDrag) && k!=='escape' && k!=='control') {
      e.preventDefault(); return;
    }
    if (e.key === 'Control' && !App.ctrlHeld) { App.ctrlHeld = true; this.updateSnapping(); }
    if (mod && k === 'z' && !e.shiftKey) return (e.preventDefault(), this.undo());
    if ((mod && k === 'y') || (mod && e.shiftKey && k === 'z')) return (e.preventDefault(), this.redo());
    if (mod && k === 'd') return (e.preventDefault(), this.duplicate());
    if (mod) return;
    if (['F8','F9','F10','F11'].includes(e.key)) e.preventDefault();
    if (k === 'escape') {
      if (this.cancelTransformDrag('Transform cancelled.')) { e.preventDefault(); return; }
      if (Selection.marquee || State.marqueeArmed) Selection.cancelMarquee();
      else if (State.pendingBoolean) { State.pendingBoolean = null; status('Boolean cancelled.'); }
      else this.select(null);
      return;
    }
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); this.deleteActiveSelection(); }
    if (k === 'w') Studio.tool('translate');
    if (k === 'e') Studio.tool('rotate');
    if (k === 'r') Studio.tool('scale');
    if (k === 'k') Anim.recordKey();
    if (k === ' ') { e.preventDefault(); Anim.toggle(); }
    if (k === 'f') this.focusSelection();
    if (k === 'b' && !mod && (State.mode === 'face' || State.mode === 'vertex') && !e.repeat) { e.preventDefault(); Selection.armMarquee(); }
    if (k === '[') { const s=$('sculpt-size'); s.value = Math.max(parseFloat(s.min), parseFloat(s.value) - 0.1); }
    if (k === ']') { const s=$('sculpt-size'); s.value = Math.min(parseFloat(s.max), parseFloat(s.value) + 0.1); }
    if (k === '\\' && !mod) Display.cycle();
    if (k === 'o' && State.mode === 'vertex') { const c=$('vtx-prop'); c.checked = !c.checked; status('Proportional editing ' + (c.checked ? 'on.' : 'off.')); }
    if (e.key === 'F8') this.setMode('object');
    if (e.key === 'F9') this.setMode('face');
    if (e.key === 'F10') this.setMode('vertex');
    if (e.key === 'F11') { e.preventDefault(); this.setMode('sculpt'); }
    if (e.key === 'Shift' && State.mode === 'sculpt' && !$('brush-mode').dataset.prev) { $('brush-mode').dataset.prev = $('brush-mode').value; $('brush-mode').value = 'smooth'; }
  },

  onResize() {
    const div = $('viewport');
    if (!div.clientHeight || !div.clientWidth) return;
    App.camera.aspect = div.clientWidth / div.clientHeight;
    Stage.resize();
    App.camera.updateProjectionMatrix();
    if (this._width===div.clientWidth&&this._height===div.clientHeight){
      this.syncResponsivePanels();return;
    }
    this._width=div.clientWidth;this._height=div.clientHeight;
    App.renderer.setSize(div.clientWidth, div.clientHeight);
    App.composer.setSize(div.clientWidth, div.clientHeight);
    this.syncResponsivePanels();
  },

  syncUI() {
    Stage.invalidate();Studio.sync();
    const o = State.selection;
    const ids = ['px','py','pz','rx','ry','rz','sx','sy','sz']; ids.forEach(id => $(id).value = '');
    $('diagnostics').textContent = 'No selection.';
    if (!o) { $('obj-name').value=''; return; }
    $('obj-name').value = o.name || '';
    $('px').value=o.position.x.toFixed(3); $('py').value=o.position.y.toFixed(3); $('pz').value=o.position.z.toFixed(3);
    $('rx').value=THREE.MathUtils.radToDeg(o.rotation.x).toFixed(1); $('ry').value=THREE.MathUtils.radToDeg(o.rotation.y).toFixed(1); $('rz').value=THREE.MathUtils.radToDeg(o.rotation.z).toFixed(1);
    $('sx').value=o.scale.x.toFixed(3); $('sy').value=o.scale.y.toFixed(3); $('sz').value=o.scale.z.toFixed(3);
    if (o.material?.color) {
      $('mat-col').value = '#' + o.material.color.getHexString();
      $('mat-met').value = o.material.metalness ?? 0;
      $('mat-ruf').value = o.material.roughness ?? .5;
      $('mat-wir').checked = !!o.material.wireframe;
      $('mat-emi').value = o.material.emissive?.getHex?.() ? (o.material.emissiveIntensity ?? 0) : 0;
      $('mat-opa').value = o.material.opacity ?? 1;
    }
    const verts = o.geometry?.attributes?.position?.count || 0;
    const faces = Math.floor(verts / 3);
    const bvh = o.geometry?.boundsTree ? 'yes' : 'no';
    const componentCount = State.mode === 'face' ? State.selectedFaces.size : State.mode === 'vertex' ? State.selectedVertexGroups.size : 0;
    const diagnostics = $('diagnostics');
    diagnostics.replaceChildren();
    [`Name: ${o.name}`,`Vertices: ${verts}`,`Triangles: ${faces}`,`BVH: ${bvh}`,`Mode: ${State.mode}`,`Components: ${componentCount}`].forEach((line,i) => {
      if (i) diagnostics.appendChild(document.createElement('br'));
      diagnostics.appendChild(document.createTextNode(line));
    });
  },

  applyTransformUI() {
    if(!State.selection) return;
    const o=State.selection;
    const values=['px','py','pz','rx','ry','rz','sx','sy','sz'].map(id=>parseFloat($(id).value));
    if (!values.every(Number.isFinite)||values.slice(0,3).some(v=>Math.abs(v)>ProjectLimits.maxCoordinate)||
        values.slice(3,6).some(v=>Math.abs(v)>1000000)||values.slice(6).some(v=>Math.abs(v)<1e-8||Math.abs(v)>1000000))
      return status('Transform rejected: enter values inside the safe editor range.');
    o.position.set(values[0],values[1],values[2]);
    o.rotation.set(THREE.MathUtils.degToRad(values[3]),THREE.MathUtils.degToRad(values[4]),THREE.MathUtils.degToRad(values[5]));
    o.scale.set(values[6],values[7],values[8]);
    if (State.mode==='face'||State.mode==='vertex') Selection.refresh();
    Helpers.updateSelectionBox();
    if ($('autokey').checked && State.mode==='object') Anim.recordKey(); else History.push('transform UI');
    this.syncUI();
  },

  renameSelection() { if(State.selection) { State.selection.name = $('obj-name').value || State.selection.name; this.updateOutliner(); History.push('rename'); } },
  updateMat() {
    if(!State.selection?.material) return;
    const sel = State.selection;
    let m = sel.material;
    if (!m.isMeshStandardMaterial && !m.isMeshBasicMaterial) { m = new THREE.MeshStandardMaterial({ color:0x888888 }); sel.material = m; }
    m.color.set($('mat-col').value);
    if (m.isMeshStandardMaterial) {
      m.metalness=parseFloat($('mat-met').value); m.roughness=parseFloat($('mat-ruf').value);
      const emissive=parseFloat($('mat-emi').value || 0);
      m.emissive.set(emissive > 0 ? $('mat-col').value : 0x000000); m.emissiveIntensity=emissive;
    }
    m.wireframe=$('mat-wir').checked;
    const opacity = parseFloat($('mat-opa').value || 1);
    m.opacity = opacity; m.transparent = opacity < 1;
    const light = this.lightOf(sel);
    if (light) light.color.set($('mat-col').value);
    m.needsUpdate=true; Studio.materialUI(); Helpers.updateSelectionBox();
  },
  commitMaterial() { if (State.selection?.material) History.push('material'); },
  materialPreset(p) {
    if (!State.selection?.material) return;
    if (p === 'clay') Object.assign(State.selection.material, { metalness:0, roughness:.78, transparent:false, opacity:1 });
    if (p === 'metal') Object.assign(State.selection.material, { metalness:1, roughness:.22, transparent:false, opacity:1 });
    if (p === 'glass') Object.assign(State.selection.material, { metalness:0, roughness:.03, transparent:true, opacity:.42 });
    State.selection.material.needsUpdate = true; this.syncUI(); History.push('material preset');
  },
  loadTexture(input) {
    const file = input.files?.[0]; const mat = State.selection?.material; if (!file || !mat) return;
    const url = URL.createObjectURL(file);
    // Capture mat now — the object may be deleted/changed before this async load resolves.
    new THREE.TextureLoader().load(url, tex => {
      if (!Resources.collect(App.objects).materials.has(mat)) {
        tex.dispose(); URL.revokeObjectURL(url); status('Texture target no longer exists.'); return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      const previous=mat.map;
      mat.map = tex; mat.needsUpdate = true;
      if (previous&&!Resources.collect(App.objects).textures.has(previous)) previous.dispose();
      URL.revokeObjectURL(url); History.push('texture');
    }, undefined, () => { URL.revokeObjectURL(url); status('Texture load failed.'); });
    input.value = '';
  },
  updateBackground() { Env.apply(); },
  toggleGrid() {
    const on = $('grid-toggle').checked;
    if (Display.mode === 'solid') App.grid.visible = on; else if (Display._saved) Display._saved.grid = on;
    History.push('toggle grid');
  },
  toggleAxes() {
    const on = $('axes-toggle').checked;
    if (Display.mode === 'solid') App.axes.visible = on; else if (Display._saved) Display._saved.axes = on;
    History.push('toggle axes');
  },
  toggleSpace() {
    if (App.transform.dragging) return;   // switching space mid-drag desyncs the gizmo
    const sp = App.transform.space === 'local' ? 'world' : 'local';
    App.transform.setSpace(sp);
    $('space-btn').textContent = '' + (sp[0].toUpperCase() + sp.slice(1));
    status('Transform gizmo in ' + sp + ' space.');
  },
  togglePanel(side) {
    const left=side==='left' && !document.body.classList.contains('show-left-panel');
    const right=side==='right' && !document.body.classList.contains('show-right-panel');
    document.body.classList.toggle('show-left-panel',left);
    document.body.classList.toggle('show-right-panel',right);
    this.syncResponsivePanels(side);
  },
  syncResponsivePanels(focusSide=null) {
    const mobile=window.innerWidth<=900;
    const states=[
      { side:'left', panel:$('left-panel'), button:$('show-tools-btn'), open:mobile&&document.body.classList.contains('show-left-panel') },
      { side:'right', panel:$('right-panel'), button:$('show-inspector-btn'), open:mobile&&document.body.classList.contains('show-right-panel') }
    ];
    if (!mobile) document.body.classList.remove('show-left-panel','show-right-panel');
    states.forEach(({side,panel,button,open}) => {
      if (mobile&&!open&&panel.contains(document.activeElement)) button.focus();
      panel.inert = mobile && !open;
      if (mobile) panel.setAttribute('aria-hidden',open?'false':'true'); else panel.removeAttribute('aria-hidden');
      button.setAttribute('aria-expanded',open?'true':'false');
      if (focusSide===side && open) requestAnimationFrame(() => panel.querySelector('button,input,select,[tabindex]:not([tabindex="-1"])')?.focus());
    });
  },

  updateOutliner() { Studio.outliner(); },
  updateStats() {
    const count=App.objects.length, tris=ProjectLimits.sceneCorners()/3;
    $('stats-pill').textContent=count+' object'+(count===1?'':'s')+'   ·   '+tris.toLocaleString('en-US')+' tris';
    $('scene-count').textContent=count;
  },
  render() {
    requestAnimationFrame(() => this.render());
    const dt = App.clock.getDelta(); if(Movie.active)return; Anim.update(dt);
    if (Turntable.on && (!Record.active||Record.session?.ready)) Turntable.step(dt);
    App.orbit.update();
    // Post FX only in Solid; preview shading modes render raw for a predictable look.
    if (Stage.dirty) Stage.paint();
    // The retained drawing buffer keeps a static scene visible while the GPU sleeps.
    const active=Anim.playing||Record.active||Turntable.on||App.transform.dragging||App.sculpting;
    if(!active && !Stage.pending && !Stage.wasActive){
      if(App.fpsFrames>0 && App.fpsTime+dt>.5){
        App.fpsTime=App.fpsFrames=0; $('perf-msg').textContent='Idle · '+App.renderer.info.render.calls+' draws';
      } else if(App.fpsFrames) App.fpsTime+=dt;
      return;
    }
    Stage.wasActive=active;Stage.pending=false;
    Record.draw(()=>Stage.render());
    if (App.selectionBox && (Anim.playing||Record.active)) App.selectionBox.update();
    App.fpsFrames++; App.fpsTime += dt;
    if (App.fpsTime >= 0.5) {
      App.fps = Math.round(App.fpsFrames / App.fpsTime);
      App.fpsFrames = 0; App.fpsTime = 0;
      $('perf-msg').textContent = `${App.fps} fps · ${App.renderer.info.render.calls} draws`;
    }
  }
};

const Helpers = {
  clearEditHelpers() {
    App.helpers.children.forEach(c => { c.geometry?.dispose?.(); c.material?.dispose?.(); }); // freed each select/mode change
    App.helpers.clear();
    App.vertexHandle.visible = false;
    if (App.transform.object === App.vertexHandle) App.transform.detach();
  },
  updateSelectionBox() {
    if (App.selectionBox) {
      App.scene.remove(App.selectionBox);
      App.selectionBox.geometry.dispose(); App.selectionBox.material.dispose();
      App.selectionBox = null;
    }
    if (!State.selection?.visible || Studio.pristine || State.mode!=='object') return;
    App.selectionBox = new THREE.BoxHelper(State.selection, 0xae99ff);
    App.selectionBox.material.transparent=true; App.selectionBox.material.opacity=.68; App.selectionBox.material.depthTest = false; App.selectionBox.renderOrder = 998;
    App.selectionBox.visible = Display.mode === 'solid';
    App.scene.add(App.selectionBox);
  },
  // Sculpt mask overlay: masked welded-vertices shown as dim red points (depth-independent).
  showMask(mesh) {
    this.hideMask();
    const geo = mesh?.geometry, mask = geo?.attributes.aMask; if (!mask) return;
    const pos = geo.attributes.position, pts = [];
    for (let i = 0; i < pos.count; i++) if (mask.getX(i) > 0.05) pts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (!pts.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    App.maskOverlay = new THREE.Points(g, new THREE.PointsMaterial({ color:0xff3a4a, size:0.06, depthTest:false, transparent:true, opacity:0.85 }));
    App.maskOverlay.renderOrder = 995; App.maskOverlay.visible = Display.mode === 'solid';
    App.maskOverlay.applyMatrix4(mesh.matrixWorld);
    App.scene.add(App.maskOverlay);
  },
  hideMask() {
    if (!App.maskOverlay) return;
    App.scene.remove(App.maskOverlay);
    App.maskOverlay.geometry.dispose(); App.maskOverlay.material.dispose();
    App.maskOverlay = null;
  },
  highlightFaces(mesh, indices=State.selectedFaces) {
    this.clearEditHelpers(); if (!mesh?.geometry || !indices?.size) return;
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position, verts = [], v = new THREE.Vector3();
    [...indices].sort((a,b)=>a-b).forEach(face => {
      const base = face * 3;
      if (base < 0 || base + 2 >= pos.count) return;
      for (let i=0; i<3; i++) {
        v.fromBufferAttribute(pos, base+i).applyMatrix4(mesh.matrixWorld);
        verts.push(v.x, v.y, v.z);
      }
    });
    if (!verts.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const mat = new THREE.MeshBasicMaterial({ color:0xff9900, transparent:true, opacity:.42, depthTest:false, side:THREE.DoubleSide });
    const selected = new THREE.Mesh(geo, mat); selected.renderOrder = 997;
    App.helpers.add(selected);
  },
  highlightFace(mesh, idx) {
    const set = new Set(); if (idx >= 0) set.add(idx);
    this.highlightFaces(mesh, set);
  },
  showVertices(mesh) {
    this.clearEditHelpers(); if (!mesh?.geometry) return;
    mesh.updateMatrixWorld(true);
    const topo = Topo.get(mesh.geometry), pos = mesh.geometry.attributes.position;
    const verts = [], colors = [], v = new THREE.Vector3();
    for (let g=0; g<topo.groups.length; g++) {
      v.fromBufferAttribute(pos, topo.groups[g][0]).applyMatrix4(mesh.matrixWorld);
      verts.push(v.x, v.y, v.z);
      if (State.selectedVertexGroups.has(g)) colors.push(1, .6, 0);
      else colors.push(0, .55, 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ vertexColors:true, size:.082, depthTest:false }));
    pts.renderOrder = 996; App.helpers.add(pts);
  }
};

// ---- Component Studio: welded multi-selection, topology traversal, shared pivot and marquee ----
const Selection = {
  marquee:null,

  updateUI() {
    const componentMode = State.mode === 'face' || State.mode === 'vertex';
    const count = State.mode === 'face' ? State.selectedFaces.size : State.selectedVertexGroups.size;
    const kind = State.mode === 'face' ? 'Face' : 'Vertex';
    const label = count + ' ' + (State.mode === 'face' ? (count === 1 ? 'face' : 'faces') : (count === 1 ? 'vertex' : 'vertices'));
    $('component-count').textContent = label + ' selected';
    $('component-kind').textContent = kind;
    $('component-hud-mode').textContent = kind;
    $('component-hud-count').textContent = label;
    $('component-hud').classList.toggle('visible', componentMode && !!State.selection);
    $('marquee-btn').classList.toggle('active', State.marqueeArmed);
    $('viewport').classList.toggle('marquee-armed', State.marqueeArmed);
  },

  componentGroups(mesh=State.selection) {
    const out = new Set();
    if (!mesh?.geometry) return out;
    if (State.mode === 'vertex') return new Set(State.selectedVertexGroups);
    if (State.mode === 'face') {
      const topo = Topo.get(mesh.geometry);
      State.selectedFaces.forEach(f => topo.faceVerts[f]?.forEach(g => out.add(g)));
    }
    return out;
  },

  updateHandle(mesh=State.selection) {
    const groups = this.componentGroups(mesh);
    if (!mesh?.geometry || !groups.size) {
      App.vertexHandle.visible = false;
      if (Display._saved) Display._saved.vh = false;
      if (App.transform.object === App.vertexHandle) App.transform.detach();
      return;
    }
    const topo = Topo.get(mesh.geometry), pos = mesh.geometry.attributes.position;
    const box = new THREE.Box3(), p = new THREE.Vector3();
    groups.forEach(g => {
      const vi = topo.groups[g]?.[0];
      if (vi !== undefined) box.expandByPoint(p.fromBufferAttribute(pos, vi));
    });
    if (box.isEmpty()) return;
    mesh.updateMatrixWorld(true);
    box.getCenter(p).applyMatrix4(mesh.matrixWorld);
    App.vertexHandle.position.copy(p);
    mesh.getWorldQuaternion(App.vertexHandle.quaternion);
    App.vertexHandle.scale.set(1,1,1);
    App.vertexHandle.updateMatrixWorld(true);
    App.vertexHandle.visible = Display.mode === 'solid';
    if (Display._saved) Display._saved.vh = true;
    App.transform.attach(App.vertexHandle);
  },

  refresh(message) {
    const mesh = State.selection;
    if (State.mode === 'face') Helpers.highlightFaces(mesh);
    else if (State.mode === 'vertex') Helpers.showVertices(mesh);
    this.updateHandle(mesh);
    this.updateUI();
    Editor.syncUI();
    if (message) status(message);
  },

  clear(silent=false) {
    State.selectedFaces.clear(); State.selectedVertexGroups.clear();
    State.faceIndex = -1; State.vertexIndex = -1;
    if (State.mode === 'face' || State.mode === 'vertex') this.refresh(silent ? null : 'Component selection cleared.');
    else this.updateUI();
  },

  selectFace(mesh, face, event={}) {
    if (!mesh?.geometry || face < 0 || face >= mesh.geometry.attributes.position.count/3) return;
    const remove = event.ctrlKey || event.metaKey;
    const toggle = event.shiftKey && !remove;
    if (!remove && !toggle) State.selectedFaces.clear();
    if (remove) State.selectedFaces.delete(face);
    else if (toggle && State.selectedFaces.has(face)) State.selectedFaces.delete(face);
    else State.selectedFaces.add(face);
    State.faceIndex = State.selectedFaces.has(face) ? face : (State.selectedFaces.values().next().value ?? -1);
    this.refresh(State.selectedFaces.size + ' face' + (State.selectedFaces.size === 1 ? '' : 's') + ' selected.');
  },

  selectClosestVertex(hit, event={}) {
    const mesh = hit.object, pos = mesh?.geometry?.attributes.position;
    if (!pos) return;
    const topo = Topo.get(mesh.geometry), base = hit.faceIndex * 3;
    let best = base, bestD = Infinity;
    for (let i=base; i<base+3; i++) {
      const w = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const d = w.distanceTo(hit.point);
      if (d < bestD) { bestD = d; best = i; }
    }
    const group = topo.groupOf[best];
    const remove = event.ctrlKey || event.metaKey;
    const toggle = event.shiftKey && !remove;
    if (!remove && !toggle) State.selectedVertexGroups.clear();
    if (remove) State.selectedVertexGroups.delete(group);
    else if (toggle && State.selectedVertexGroups.has(group)) State.selectedVertexGroups.delete(group);
    else State.selectedVertexGroups.add(group);
    const active = State.selectedVertexGroups.has(group) ? group : (State.selectedVertexGroups.values().next().value ?? -1);
    State.vertexIndex = active >= 0 ? topo.groups[active][0] : -1;
    this.refresh(State.selectedVertexGroups.size + ' welded ' + (State.selectedVertexGroups.size === 1 ? 'vertex' : 'vertices') + ' selected.');
  },

  selectAll() {
    const mesh = State.selection; if (!mesh?.geometry) return status('Select a mesh first.');
    if (State.mode === 'face') {
      State.selectedFaces = new Set(Array.from({ length:mesh.geometry.attributes.position.count/3 }, (_,i)=>i));
      State.faceIndex = State.selectedFaces.size ? 0 : -1;
    } else if (State.mode === 'vertex') {
      const topo = Topo.get(mesh.geometry);
      State.selectedVertexGroups = new Set(Array.from({ length:topo.groups.length }, (_,i)=>i));
      State.vertexIndex = topo.groups[0]?.[0] ?? -1;
    }
    this.refresh('Selected all components.');
  },

  invert() {
    const mesh = State.selection; if (!mesh?.geometry) return status('Select a mesh first.');
    if (State.mode === 'face') {
      const next = new Set();
      for (let f=0; f<mesh.geometry.attributes.position.count/3; f++) if (!State.selectedFaces.has(f)) next.add(f);
      State.selectedFaces = next; State.faceIndex = next.values().next().value ?? -1;
    } else if (State.mode === 'vertex') {
      const topo = Topo.get(mesh.geometry), next = new Set();
      for (let g=0; g<topo.groups.length; g++) if (!State.selectedVertexGroups.has(g)) next.add(g);
      State.selectedVertexGroups = next;
      const g = next.values().next().value; State.vertexIndex = g === undefined ? -1 : topo.groups[g][0];
    }
    this.refresh('Component selection inverted.');
  },

  grow() {
    const mesh = State.selection; if (!mesh?.geometry) return status('Select a mesh first.');
    const topo = Topo.get(mesh.geometry);
    if (State.mode === 'face') {
      const next = new Set(State.selectedFaces);
      State.selectedFaces.forEach(f => topo.faceNeighbors[f]?.forEach(n => next.add(n)));
      State.selectedFaces = next; State.faceIndex = next.values().next().value ?? -1;
    } else if (State.mode === 'vertex') {
      const next = new Set(State.selectedVertexGroups);
      State.selectedVertexGroups.forEach(g => topo.neighbors[g]?.forEach(n => next.add(n)));
      State.selectedVertexGroups = next;
      const g = next.values().next().value; State.vertexIndex = g === undefined ? -1 : topo.groups[g][0];
    }
    this.refresh('Selection grown.');
  },

  shrink() {
    const mesh = State.selection; if (!mesh?.geometry) return status('Select a mesh first.');
    const topo = Topo.get(mesh.geometry);
    if (State.mode === 'face') {
      const current = State.selectedFaces, next = new Set(current);
      current.forEach(f => { if ([...(topo.faceNeighbors[f] || [])].some(n => !current.has(n))) next.delete(f); });
      State.selectedFaces = next; State.faceIndex = next.values().next().value ?? -1;
    } else if (State.mode === 'vertex') {
      const current = State.selectedVertexGroups, next = new Set(current);
      current.forEach(g => { if ([...(topo.neighbors[g] || [])].some(n => !current.has(n))) next.delete(g); });
      State.selectedVertexGroups = next;
      const g = next.values().next().value; State.vertexIndex = g === undefined ? -1 : topo.groups[g][0];
    }
    this.refresh('Selection shrunk.');
  },

  connected() {
    const mesh = State.selection; if (!mesh?.geometry) return status('Select a mesh first.');
    const topo = Topo.get(mesh.geometry);
    const source = State.mode === 'face' ? State.selectedFaces : State.selectedVertexGroups;
    const seeds = [...source];
    if (!seeds.length) return status('Select a component first.');
    const out = new Set(seeds), queue = [...seeds];
    while (queue.length) {
      const cur = queue.pop();
      const neighbors = State.mode === 'face' ? topo.faceNeighbors[cur] : topo.neighbors[cur];
      neighbors?.forEach(n => { if (!out.has(n)) { out.add(n); queue.push(n); } });
    }
    if (State.mode === 'face') { State.selectedFaces = out; State.faceIndex = seeds[0]; }
    else { State.selectedVertexGroups = out; State.vertexIndex = topo.groups[seeds[0]][0]; }
    this.refresh('Connected component selection expanded.');
  },

  setFaces(faces, message) {
    State.selectedFaces = new Set(faces);
    State.faceIndex = State.selectedFaces.values().next().value ?? -1;
    this.refresh(message);
  },

  armMarquee() {
    if (State.marqueeArmed) { this.cancelMarquee(); return; }
    if ((State.mode !== 'face' && State.mode !== 'vertex') || !State.selection?.geometry)
      return status('Select a mesh in Face or Vertex mode first.');
    State.marqueeArmed = true;
    App.orbit.enabled = false;
    this.updateUI();
    status('Box select armed — drag in the viewport. Esc cancels.');
  },

  beginMarquee(e) {
    if (!State.marqueeArmed || e.button !== 0) return false;
    e.preventDefault();
    const bounds = $('viewport').getBoundingClientRect();
    const x = clamp(e.clientX - bounds.left, 0, bounds.width);
    const y = clamp(e.clientY - bounds.top, 0, bounds.height);
    this.marquee = {
      pointerId:e.pointerId, bounds, start:{x,y}, current:{x,y},
      operation:(e.ctrlKey || e.metaKey) ? 'remove' : e.shiftKey ? 'add' : 'replace'
    };
    const box = $('marquee-box');
    box.style.display = 'block'; box.style.left = x+'px'; box.style.top = y+'px'; box.style.width = box.style.height = '0px';
    try { App.renderer.domElement.setPointerCapture(e.pointerId); } catch (_) {}
    return true;
  },

  moveMarquee(e) {
    const m = this.marquee; if (!m) return;
    m.current.x = clamp(e.clientX - m.bounds.left, 0, m.bounds.width);
    m.current.y = clamp(e.clientY - m.bounds.top, 0, m.bounds.height);
    const x = Math.min(m.start.x, m.current.x), y = Math.min(m.start.y, m.current.y);
    const box = $('marquee-box');
    box.style.left=x+'px'; box.style.top=y+'px';
    box.style.width=Math.abs(m.current.x-m.start.x)+'px'; box.style.height=Math.abs(m.current.y-m.start.y)+'px';
  },

  cleanupMarquee(m, message) {
    this.marquee = null; State.marqueeArmed = false;
    $('marquee-box').style.display = 'none';
    try {
      if (m && App.renderer.domElement.hasPointerCapture?.(m.pointerId)) App.renderer.domElement.releasePointerCapture(m.pointerId);
    } catch (_) {}
    App.orbit.enabled = !App.transform.dragging && !App.sculpting;
    this.updateUI();
    if (message) status(message);
  },

  cancelMarquee(silent=false) {
    if (!State.marqueeArmed && !this.marquee) return;
    const m = this.marquee;
    this.cleanupMarquee(m, silent ? null : 'Box select cancelled.');
  },

  endMarquee(e, cancelled=false) {
    const m = this.marquee; if (!m) return;
    if (e?.clientX !== undefined) this.moveMarquee(e);
    const w = Math.abs(m.current.x-m.start.x), h = Math.abs(m.current.y-m.start.y);
    let message = cancelled ? 'Box select cancelled.' : 'Box selection was too small.';
    if (!cancelled && w >= 3 && h >= 3) message = this.applyMarquee(m);
    this.cleanupMarquee(m, message);
  },

  projectPoint(world, bounds) {
    const ndc = world.clone().project(App.camera);
    return { x:(ndc.x+1)*.5*bounds.width, y:(1-ndc.y)*.5*bounds.height, z:ndc.z, ndc };
  },

  pointInTriangle(p,a,b,c) {
    const s = (p1,p2,p3) => (p1.x-p3.x)*(p2.y-p3.y)-(p2.x-p3.x)*(p1.y-p3.y);
    const d1=s(p,a,b), d2=s(p,b,c), d3=s(p,c,a);
    const neg=d1<0||d2<0||d3<0, pos=d1>0||d2>0||d3>0;
    return !(neg && pos);
  },

  segmentsIntersect(a,b,c,d) {
    const orient=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
    const o1=orient(a,b,c), o2=orient(a,b,d), o3=orient(c,d,a), o4=orient(c,d,b);
    const eps=1e-8;
    const on=(p,q,r)=>q.x>=Math.min(p.x,r.x)-eps&&q.x<=Math.max(p.x,r.x)+eps&&q.y>=Math.min(p.y,r.y)-eps&&q.y<=Math.max(p.y,r.y)+eps;
    if (Math.abs(o1)<eps&&on(a,c,b)) return true;
    if (Math.abs(o2)<eps&&on(a,d,b)) return true;
    if (Math.abs(o3)<eps&&on(c,a,d)) return true;
    if (Math.abs(o4)<eps&&on(c,b,d)) return true;
    return (o1<0)!==(o2<0) && (o3<0)!==(o4<0);
  },

  triangleIntersectsRect(tri, rect) {
    const inside=p=>p.x>=rect.x0&&p.x<=rect.x1&&p.y>=rect.y0&&p.y<=rect.y1;
    if (tri.some(inside)) return true;
    const corners=[{x:rect.x0,y:rect.y0},{x:rect.x1,y:rect.y0},{x:rect.x1,y:rect.y1},{x:rect.x0,y:rect.y1}];
    if (corners.some(p=>this.pointInTriangle(p,tri[0],tri[1],tri[2]))) return true;
    const te=[[tri[0],tri[1]],[tri[1],tri[2]],[tri[2],tri[0]]];
    const re=[[corners[0],corners[1]],[corners[1],corners[2]],[corners[2],corners[3]],[corners[3],corners[0]]];
    return te.some(a=>re.some(b=>this.segmentsIntersect(a[0],a[1],b[0],b[1])));
  },

  nearestAt(ndc) {
    App.raycaster.setFromCamera(ndc, App.camera);
    return App.raycaster.intersectObjects(App.objects.filter(o=>o.visible), false)[0];
  },

  // Render component IDs against the scene depth buffer, then read only the marquee
  // rectangle. This scales with visible pixels rather than issuing one raycast per
  // component, and it gives partially covered faces true screen-space visibility.
  visibleComponentIds(mesh, topo, rect, bounds) {
    const width=Math.max(1,Math.floor(bounds.width)), height=Math.max(1,Math.floor(bounds.height));
    const x=Math.max(0,Math.floor(rect.x0)), top=Math.max(0,Math.floor(rect.y0));
    const readWidth=Math.max(1,Math.min(width-x,Math.ceil(rect.x1)-x));
    const readHeight=Math.max(1,Math.min(height-top,Math.ceil(rect.y1)-top));
    const readY=Math.max(0,height-(top+readHeight));
    const target=new THREE.WebGLRenderTarget(width,height,{
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,
      format:THREE.RGBAFormat,type:THREE.UnsignedByteType,depthBuffer:true,stencilBuffer:false
    });
    target.texture.colorSpace=THREE.NoColorSpace;
    const depthMaterial=new THREE.ShaderMaterial({
      vertexShader:'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader:'void main(){gl_FragColor=vec4(0.0,0.0,0.0,1.0);}',
      side:THREE.DoubleSide,depthTest:true,depthWrite:true,toneMapped:false
    });
    const idMaterial=new THREE.ShaderMaterial({
      vertexShader:State.mode==='face'
        ? 'attribute vec3 componentId; varying vec3 vId; void main(){vId=componentId;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}'
        : 'attribute vec3 componentId; varying vec3 vId; void main(){vId=componentId;gl_PointSize=9.0;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader:State.mode==='face'
        ? 'varying vec3 vId; void main(){gl_FragColor=vec4(vId,1.0);}'
        : 'varying vec3 vId; void main(){vec2 p=gl_PointCoord-vec2(0.5);if(dot(p,p)>0.25)discard;gl_FragColor=vec4(vId,1.0);}',
      side:THREE.DoubleSide,depthTest:true,depthWrite:false,depthFunc:THREE.LessEqualDepth,toneMapped:false
    });
    const depthScene=new THREE.Scene(), idScene=new THREE.Scene();
    const idGeometry=new THREE.BufferGeometry();
    const ids=[];
    if (State.mode==='face') {
      const position=mesh.geometry.attributes.position;
      idGeometry.setAttribute('position',position);
      for (let f=0;f<position.count/3;f++) {
        const id=f+1, r=id&255, g=(id>>8)&255, b=(id>>16)&255;
        for (let c=0;c<3;c++) ids.push(r,g,b);
      }
    } else {
      const source=mesh.geometry.attributes.position, positions=[];
      topo.groups.forEach((group,g) => {
        const vi=group[0], id=g+1;
        positions.push(source.getX(vi),source.getY(vi),source.getZ(vi));
        ids.push(id&255,(id>>8)&255,(id>>16)&255);
      });
      idGeometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    }
    idGeometry.setAttribute('componentId',new THREE.Uint8BufferAttribute(ids,3,true));
    App.scene.updateMatrixWorld(true);
    App.objects.filter(o=>o.visible&&o.geometry).forEach(o => {
      const proxy=new THREE.Mesh(o.geometry,depthMaterial);
      proxy.matrixAutoUpdate=false; proxy.matrix.copy(o.matrixWorld); proxy.frustumCulled=o.frustumCulled;
      depthScene.add(proxy);
    });
    const idProxy=State.mode==='face' ? new THREE.Mesh(idGeometry,idMaterial) : new THREE.Points(idGeometry,idMaterial);
    idProxy.matrixAutoUpdate=false; idProxy.matrix.copy(mesh.matrixWorld); idProxy.frustumCulled=false;
    idScene.add(idProxy);
    const renderer=App.renderer, previousTarget=renderer.getRenderTarget();
    const previousColor=renderer.getClearColor(new THREE.Color()).clone(), previousAlpha=renderer.getClearAlpha();
    const previousAutoClear=renderer.autoClear;
    const pixels=new Uint8Array(readWidth*readHeight*4), visible=new Set();
    try {
      renderer.setRenderTarget(target); renderer.setClearColor(0x000000,1); renderer.autoClear=true;
      renderer.clear(true,true,true); renderer.render(depthScene,App.camera);
      renderer.autoClear=false; renderer.render(idScene,App.camera);
      renderer.readRenderTargetPixels(target,x,readY,readWidth,readHeight,pixels);
      for (let i=0;i<pixels.length;i+=4) {
        const id=pixels[i]|(pixels[i+1]<<8)|(pixels[i+2]<<16);
        if (id) visible.add(id-1);
      }
    } finally {
      renderer.setRenderTarget(previousTarget); renderer.setClearColor(previousColor,previousAlpha); renderer.autoClear=previousAutoClear;
      target.dispose();
      if (State.mode==='face') idGeometry.deleteAttribute('position'); // shared with the edited mesh
      idGeometry.dispose(); depthMaterial.dispose(); idMaterial.dispose();
    }
    return visible;
  },

  applyMarquee(m) {
    const mesh = State.selection; if (!mesh?.geometry) return 'Select a mesh first.';
    mesh.updateMatrixWorld(true);
    const rect = {
      x0:Math.min(m.start.x,m.current.x), x1:Math.max(m.start.x,m.current.x),
      y0:Math.min(m.start.y,m.current.y), y1:Math.max(m.start.y,m.current.y)
    };
    const through = $('select-through').checked || Display.mode === 'wireframe' || Display.mode === 'xray';
    const pos = mesh.geometry.attributes.position, topo = Topo.get(mesh.geometry), candidates = [];
    const v = new THREE.Vector3();
    let visible=null;
    if (!through) {
      try { visible=this.visibleComponentIds(mesh,topo,rect,m.bounds); }
      catch (e) {
        console.error(e);
        return 'Visible box selection failed safely; enable Select Through to select without depth testing.';
      }
    }
    if (State.mode === 'face') {
      if (!through) visible.forEach(f => { if (f>=0&&f<pos.count/3) candidates.push(f); });
      else for (let f=0; f<pos.count/3; f++) {
        const projected = [];
        for (let c=0; c<3; c++) projected.push(this.projectPoint(v.fromBufferAttribute(pos,f*3+c).applyMatrix4(mesh.matrixWorld),m.bounds));
        if (projected.some(p=>p.z>=-1&&p.z<=1) && this.triangleIntersectsRect(projected,rect)) candidates.push(f);
      }
      if (m.operation === 'replace') State.selectedFaces.clear();
      candidates.forEach(f => m.operation === 'remove' ? State.selectedFaces.delete(f) : State.selectedFaces.add(f));
      State.faceIndex = candidates.find(f=>State.selectedFaces.has(f)) ?? State.selectedFaces.values().next().value ?? -1;
    } else {
      for (let g=0; g<topo.groups.length; g++) {
        const world = v.fromBufferAttribute(pos,topo.groups[g][0]).applyMatrix4(mesh.matrixWorld);
        const p = this.projectPoint(world,m.bounds);
        if (p.z < -1 || p.z > 1 || p.x < rect.x0 || p.x > rect.x1 || p.y < rect.y0 || p.y > rect.y1) continue;
        if (!through && !visible.has(g)) continue;
        candidates.push(g);
      }
      if (m.operation === 'replace') State.selectedVertexGroups.clear();
      candidates.forEach(g => m.operation === 'remove' ? State.selectedVertexGroups.delete(g) : State.selectedVertexGroups.add(g));
      const g = candidates.find(x=>State.selectedVertexGroups.has(x)) ?? State.selectedVertexGroups.values().next().value;
      State.vertexIndex = g === undefined ? -1 : topo.groups[g][0];
    }
    this.refresh();
    const count = State.mode === 'face' ? State.selectedFaces.size : State.selectedVertexGroups.size;
    return 'Box selected ' + count + ' ' + (State.mode === 'face' ? 'face' + (count===1?'':'s') : 'welded ' + (count===1?'vertex':'vertices')) + '.';
  }
};

const MeshOps = {
  key(v) { return Math.round(v.x*1e5) + '_' + Math.round(v.y*1e5) + '_' + Math.round(v.z*1e5); },
  getTri(mesh, idx) {
    const p = mesh.geometry.attributes.position; const i = idx * 3;
    return [new THREE.Vector3().fromBufferAttribute(p,i), new THREE.Vector3().fromBufferAttribute(p,i+1), new THREE.Vector3().fromBufferAttribute(p,i+2)];
  },
  getSources(idx) { return [idx*3, idx*3+1, idx*3+2]; },
  blend(...pairs) { return pairs; },
  allRecords(mesh, excluded=new Set()) {
    const skip = excluded instanceof Set ? excluded : new Set(excluded < 0 ? [] : [excluded]);
    const triangles=[], sources=[];
    const count = mesh.geometry.attributes.position.count/3;
    for (let f=0; f<count; f++) if (!skip.has(f)) {
      triangles.push(this.getTri(mesh,f));
      sources.push(this.getSources(f));
    }
    return { triangles, sources };
  },
  attributeValue(attr, index, component) {
    // Read storage values directly so normalized integer attributes retain their full
    // range when copied into a new attribute (getX/getY return normalized floats).
    if (attr.isInterleavedBufferAttribute)
      return attr.data.array[index*attr.data.stride+attr.offset+component];
    return attr.array[index*attr.itemSize+component];
  },
  normalizedStorageValue(array,value) {
    const v=Number(value)||0;
    if (array instanceof Uint8Array || array instanceof Uint8ClampedArray) return clamp(v,0,1)*255;
    if (array instanceof Uint16Array) return clamp(v,0,1)*65535;
    if (array instanceof Uint32Array) return clamp(v,0,1)*4294967295;
    if (array instanceof Int8Array) return clamp(v,-1,1)*127;
    if (array instanceof Int16Array) return clamp(v,-1,1)*32767;
    if (array instanceof Int32Array) return clamp(v,-1,1)*2147483647;
    return v;
  },
  refreshWireOverlay(mesh) {
    if (!mesh?.geometry) return;
    const existing = mesh.getObjectByName('wire_overlay');
    if (existing) { mesh.remove(existing); Resources.dispose(existing,App.objects.filter(o=>o!==mesh)); }
    if (!mesh.userData.editor?.wireOverlay) return;
    const wire = new THREE.LineSegments(
      new THREE.WireframeGeometry(mesh.geometry),
      new THREE.LineBasicMaterial({ color:0x111111, transparent:true, opacity:.35 })
    );
    wire.name='wire_overlay'; mesh.add(wire);
  },
  rebuild(mesh, triangles, sourceTris=[]) {
    if (!mesh?.geometry) throw new Error('Cannot rebuild a missing mesh.');
    ProjectLimits.assertGeometry(triangles.length*3,mesh);
    const old = mesh.geometry, oldPos = old.attributes.position;
    const positions=[], flatSources=[];
    triangles.forEach((tri, ti) => tri.forEach((v, ci) => {
      if (![v.x,v.y,v.z].every(Number.isFinite)) throw new Error('Geometry operation produced a non-finite vertex.');
      positions.push(v.x,v.y,v.z);
      flatSources.push(sourceTris[ti]?.[ci] ?? null);
    }));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    ProjectLimits.validateGeometry(geo); // catches finite doubles that overflowed while packing to Float32

    // Preserve every compatible per-corner attribute. Generated corners carry weighted
    // source descriptors, so UVs, colors and sculpt masks survive topology edits.
    const oldByPosition = new Map(), p = new THREE.Vector3();
    for (let i=0; i<oldPos.count; i++) {
      p.fromBufferAttribute(oldPos,i);
      const key=this.key(p); if (!oldByPosition.has(key)) oldByPosition.set(key,i);
    }
    Object.entries(old.attributes).forEach(([name, attr]) => {
      if (name === 'position' || name === 'normal' || name === 'tangent' || attr.count !== oldPos.count) return;
      const SourceArray=attr.isInterleavedBufferAttribute ? attr.data.array.constructor : attr.array.constructor;
      const out = new SourceArray(flatSources.length * attr.itemSize);
      const integer = !(out instanceof Float32Array || out instanceof Float64Array);
      for (let vi=0; vi<flatSources.length; vi++) {
        const sourceRecord=flatSources[vi];
        const override=sourceRecord && typeof sourceRecord==='object' && !Array.isArray(sourceRecord) ? sourceRecord.values?.[name] : null;
        let descriptor=sourceRecord && typeof sourceRecord==='object' && !Array.isArray(sourceRecord) ? sourceRecord.source : sourceRecord;
        if (override) {
          for (let c=0;c<attr.itemSize;c++) {
            let value=override[c]??0;
            if (attr.normalized&&integer) value=this.normalizedStorageValue(out,value);
            out[vi*attr.itemSize+c]=integer?Math.round(value):value;
          }
          continue;
        }
        if (typeof descriptor === 'number') descriptor = [[descriptor,1]];
        if (!descriptor) {
          p.set(positions[vi*3],positions[vi*3+1],positions[vi*3+2]);
          const exact = oldByPosition.get(this.key(p));
          if (exact !== undefined) descriptor = [[exact,1]];
        }
        if (!descriptor) continue;
        for (let c=0; c<attr.itemSize; c++) {
          let value=0;
          descriptor.forEach(([index,weight]) => value += this.attributeValue(attr,index,c)*weight);
          out[vi*attr.itemSize+c] = integer ? Math.round(value) : value;
        }
      }
      const next = new THREE.BufferAttribute(out, attr.itemSize, attr.normalized);
      next.name=attr.name; next.gpuType=attr.gpuType; next.setUsage(attr.usage);
      geo.setAttribute(name,next);
    });
    ProjectLimits.validateGeometry(geo);
    geo.computeVertexNormals();
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    old.disposeBoundsTree?.(); old.dispose();
    mesh.geometry = geo;
    Sculpt.recomputeNormals(mesh, !mesh.material?.flatShading);
    this.refreshWireOverlay(mesh);
    Editor.updateStats(); Editor.syncUI(); Helpers.updateSelectionBox();
    return geo;
  },
  allTriangles(mesh, skip=-1) {
    return this.allRecords(mesh, skip instanceof Set ? skip : new Set(skip < 0 ? [] : [skip])).triangles;
  },
  extrudeRegion(mesh, selectedFaces, amount) {
    const faceCount = mesh.geometry.attributes.position.count/3;
    const selected = new Set([...selectedFaces].filter(f=>f>=0&&f<faceCount));
    if (!selected.size) throw new Error('Select at least one face.');
    if (!Number.isFinite(amount) || Math.abs(amount) < 1e-6) throw new Error('Use a non-zero finite extrusion offset.');
    const topo = Topo.get(mesh.geometry), pos = mesh.geometry.attributes.position;
    const regionOf=new Map(), regions=[];
    [...selected].sort((x,y)=>x-y).forEach(seed => {
      if (regionOf.has(seed)) return;
      const region=regions.length, faces=[], queue=[seed]; regionOf.set(seed,region);
      while (queue.length) {
        const face=queue.pop(); faces.push(face);
        topo.faceNeighbors[face]?.forEach(next => {
          if (selected.has(next)&&!regionOf.has(next)) { regionOf.set(next,region); queue.push(next); }
        });
      }
      regions.push(faces);
    });
    const key=(region,group)=>region+'_'+group;
    const normals=new Map(), fallback=new Map();
    const a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3(), ab=new THREE.Vector3(), ac=new THREE.Vector3(), n=new THREE.Vector3();
    selected.forEach(f => {
      a.fromBufferAttribute(pos,f*3); b.fromBufferAttribute(pos,f*3+1); c.fromBufferAttribute(pos,f*3+2);
      n.crossVectors(ab.subVectors(b,a), ac.subVectors(c,a));
      const region=regionOf.get(f);
      topo.faceVerts[f].forEach(g => {
        const k=key(region,g);
        if (!normals.has(k)) { normals.set(k,new THREE.Vector3()); fallback.set(k,new THREE.Vector3()); }
        normals.get(k).add(n); if (fallback.get(k).lengthSq()===0) fallback.get(k).copy(n);
      });
    });
    const lifted = new Map(), rep = new THREE.Vector3();
    normals.forEach((normal,k) => {
      const group=Number(k.slice(k.indexOf('_')+1));
      rep.fromBufferAttribute(pos,topo.groups[group][0]);
      const direction=normal.lengthSq()>1e-16 ? normal.normalize() : fallback.get(k).normalize();
      if (direction.lengthSq()<1e-16) direction.set(0,1,0);
      lifted.set(k,rep.clone().addScaledVector(direction,amount));
    });

    const records = this.allRecords(mesh,selected);
    const triangles=records.triangles, sources=records.sources, capFaces=[];
    [...selected].sort((x,y)=>x-y).forEach(f => {
      const fv=topo.faceVerts[f], region=regionOf.get(f);
      capFaces.push(triangles.length);
      triangles.push([lifted.get(key(region,fv[0])).clone(),lifted.get(key(region,fv[1])).clone(),lifted.get(key(region,fv[2])).clone()]);
      sources.push(this.getSources(f));
    });
    let boundaryCount=0, nonManifold=0;
    topo.edges.forEach(edge => {
      const selectedHalf = edge.halfEdges.filter(h=>selected.has(h.face));
      if (edge.faces.length > 2 && selectedHalf.length) nonManifold++;
      if (selectedHalf.length !== 1) return;
      const h=selectedHalf[0], region=regionOf.get(h.face);
      const av=new THREE.Vector3().fromBufferAttribute(pos,h.fromIndex);
      const bv=new THREE.Vector3().fromBufferAttribute(pos,h.toIndex);
      const a2=lifted.get(key(region,h.from)), b2=lifted.get(key(region,h.to));
      const corner=(source,uv)=>({source,values:{uv,uv1:uv}});
      triangles.push([av,bv,b2.clone()],[av.clone(),b2.clone(),a2.clone()]);
      sources.push(
        [corner(h.fromIndex,[0,0]),corner(h.toIndex,[1,0]),corner(h.toIndex,[1,1])],
        [corner(h.fromIndex,[0,0]),corner(h.toIndex,[1,1]),corner(h.fromIndex,[0,1])]
      );
      boundaryCount++;
    });
    this.rebuild(mesh,triangles,sources);
    return { selectedFaces:capFaces, boundaryCount, nonManifold };
  }
};

// ---- Sculpt engine: BVH shapecast brush region, position-welded groups, partial normal updates ----
const Sculpt = {
  grab:null,
  _v:new THREE.Vector3(), _v2:new THREE.Vector3(), _v3:new THREE.Vector3(),
  _ta:new THREE.Vector3(), _tb:new THREE.Vector3(), _tc:new THREE.Vector3(),

  ensureBVH(geo) {
    if (!geo.boundsTree) geo.computeBoundsTree({ indirect:true }); // indirect: keeps triangle-soup order intact
    return geo.boundsTree;
  },

  localRadius(mesh, radius) {
    const ws = mesh.getWorldScale(this._v);
    const avg = (Math.abs(ws.x) + Math.abs(ws.y) + Math.abs(ws.z)) / 3 || 1;
    return radius / avg;
  },

  // Collect welded-position groups within the brush sphere (local space). Map groupId -> distance.
  collect(mesh, localCenter, rLocal) {
    const geo = mesh.geometry;
    const bvh = this.ensureBVH(geo);
    const topo = Topo.get(geo);
    const sphere = new THREE.Sphere(localCenter, rLocal);
    const r2 = rLocal * rLocal;
    const groupsHit = new Map();
    bvh.shapecast({
      intersectsBounds: box => sphere.intersectsBox(box) ? INTERSECTED : NOT_INTERSECTED,
      intersectsTriangle: (tri, ti) => {
        const t = ti; // Indirect shapecast already supplies the source triangle index.
        for (let c=0;c<3;c++) {
          const corner = c===0 ? tri.a : c===1 ? tri.b : tri.c;
          const d2 = corner.distanceToSquared(localCenter);
          if (d2 <= r2) {
            const g = topo.groupOf[t*3+c];
            const prev = groupsHit.get(g);
            const d = Math.sqrt(d2);
            if (prev === undefined || d < prev) groupsHit.set(g, d);
          }
        }
        return false;
      }
    });
    return groupsHit;
  },

  faceNormal(pos, t, out) {
    this._ta.fromBufferAttribute(pos, t*3); this._tb.fromBufferAttribute(pos, t*3+1); this._tc.fromBufferAttribute(pos, t*3+2);
    out.subVectors(this._tc, this._tb).cross(this._v3.subVectors(this._ta, this._tb));
    return out;
  },

  trianglesOf(topo, groupsHit) {
    const tris = new Set();
    groupsHit.forEach((d, g) => { for (const vi of topo.groups[g]) tris.add((vi/3)|0); });
    return tris;
  },

  areaNormal(pos, tris) {
    const n = new THREE.Vector3(), fn = new THREE.Vector3();
    tris.forEach(t => n.add(this.faceNormal(pos, t, fn)));
    return n.normalize();
  },

  // Recompute normals around the brush region only. Smooth = group-averaged; flat = per-face.
  updateNormalsPartial(mesh, tris) {
    const geo = mesh.geometry, pos = geo.attributes.position, nor = geo.attributes.normal;
    if (!nor) return;
    const topo = Topo.get(geo);
    const fn = new THREE.Vector3();
    if (mesh.material?.flatShading) {
      tris.forEach(t => {
        this.faceNormal(pos, t, fn).normalize();
        for (let c=0;c<3;c++) nor.setXYZ(t*3+c, fn.x, fn.y, fn.z);
      });
    } else {
      const borderGroups = new Set();
      tris.forEach(t => { for (let c=0;c<3;c++) borderGroups.add(topo.groupOf[t*3+c]); });
      const acc = new THREE.Vector3();
      borderGroups.forEach(g => {
        acc.set(0,0,0);
        const seen = new Set();
        for (const vi of topo.groups[g]) {
          const t = (vi/3)|0;
          if (seen.has(t)) continue; seen.add(t);
          acc.add(this.faceNormal(pos, t, fn));
        }
        acc.normalize();
        for (const vi of topo.groups[g]) nor.setXYZ(vi, acc.x, acc.y, acc.z);
      });
    }
    nor.needsUpdate = true;
  },

  applyAt(mesh, localCenter, brushDirLocal, opts) {
    const geo = mesh.geometry, pos = geo.attributes.position, nor = geo.attributes.normal;
    const maskAttr = geo.attributes.aMask;
    const topo = Topo.get(geo);
    const groupsHit = this.collect(mesh, localCenter, opts.rLocal);
    if (!groupsHit.size) return false;
    const tris = this.trianglesOf(topo, groupsHit);
    const areaN = this.areaNormal(pos, tris);
    if (brushDirLocal && areaN.dot(brushDirLocal) < 0) areaN.negate();
    const rep = new THREE.Vector3(), out = new THREE.Vector3(), gn = new THREE.Vector3(), tmp = new THREE.Vector3();
    const planeOffset = opts.rLocal * 0.2;
    groupsHit.forEach((dist, g) => {
      const gverts = topo.groups[g];
      rep.fromBufferAttribute(pos, gverts[0]);
      const p = clamp(1 - dist/opts.rLocal, 0, 1);
      let w = opts.power * Math.pow(FALLOFF[opts.falloff](p), opts.hardExp || 1) * (opts.invert ? -1 : 1);
      if (maskAttr) w *= (1 - maskAttr.getX(gverts[0]));   // masked groups resist the brush
      out.copy(rep);
      switch (opts.mode) {
        case 'draw':
          out.addScaledVector(areaN, w);
          break;
        case 'inflate': {
          gn.set(0,0,0);
          for (const vi of gverts) gn.add(tmp.fromBufferAttribute(nor, vi));
          gn.normalize();
          out.addScaledVector(gn, w);
          break;
        }
        case 'clay': {
          tmp.copy(localCenter).addScaledVector(areaN, planeOffset * Math.sign(w || 1));
          const s = tmp.sub(rep).dot(areaN);
          if (s * w > 0) out.addScaledVector(areaN, Math.sign(s) * Math.min(Math.abs(w), Math.abs(s)));
          break;
        }
        case 'pinch': {
          tmp.copy(localCenter).sub(rep);
          tmp.addScaledVector(areaN, -tmp.dot(areaN));
          out.addScaledVector(tmp, clamp(w*4, -0.9, 0.9));
          break;
        }
        case 'crease': {
          tmp.copy(localCenter).sub(rep);
          tmp.addScaledVector(areaN, -tmp.dot(areaN));
          out.addScaledVector(tmp, clamp(Math.abs(w)*2, 0, 0.9));
          out.addScaledVector(areaN, -w);
          break;
        }
        case 'smooth': {
          tmp.set(0,0,0); let c = 0;
          topo.neighbors[g].forEach(ng => { tmp.add(gn.fromBufferAttribute(pos, topo.groups[ng][0])); c++; });
          if (c > 0) { tmp.multiplyScalar(1/c); out.lerp(tmp, clamp(Math.abs(w)*3, 0, 1)); }
          break;
        }
        case 'flatten': {
          const s = tmp.copy(rep).sub(localCenter).dot(areaN);
          out.addScaledVector(areaN, -s * clamp(Math.abs(w)*4, 0, 1));
          break;
        }
      }
      if (![out.x,out.y,out.z].every(Number.isFinite)) return;
      out.clampScalar(-ProjectLimits.maxCoordinate,ProjectLimits.maxCoordinate);
      for (const vi of gverts) pos.setXYZ(vi, out.x, out.y, out.z);
    });
    pos.needsUpdate = true;
    this.updateNormalsPartial(mesh, tris);
    geo.boundsTree?.refit();
    App.dirtySinceStroke = true;
    return true;
  },

  // ---- Mask painting: writes per-vertex weights into an aMask attribute (rides geo.toJSON for save/undo) ----
  ensureMask(geo) {
    const n = geo.attributes.position.count;
    let m = geo.attributes.aMask;
    if (!m || m.count !== n) { m = new THREE.BufferAttribute(new Float32Array(n), 1); geo.setAttribute('aMask', m); }
    return m;
  },
  paintMask(mesh, localCenter, opts) {
    const geo = mesh.geometry, topo = Topo.get(geo);
    const mask = this.ensureMask(geo);
    const groupsHit = this.collect(mesh, localCenter, opts.rLocal);
    if (!groupsHit.size) return false;
    const sign = opts.invert ? -1 : 1;
    groupsHit.forEach((dist, g) => {
      const gverts = topo.groups[g];
      const p = clamp(1 - dist/opts.rLocal, 0, 1);
      const v = clamp(mask.getX(gverts[0]) + 0.5 * FALLOFF[opts.falloff](p) * sign, 0, 1);
      for (const vi of gverts) mask.setX(vi, v);
    });
    mask.needsUpdate = true;
    App.dirtySinceStroke = true;
    return true;
  },
  invertMask() {
    const mesh = Tools.ensureMesh(); if (!mesh?.geometry) return status('Select a mesh.');
    const mask = this.ensureMask(mesh.geometry);
    for (let i = 0; i < mask.count; i++) mask.setX(i, 1 - mask.getX(i));
    mask.needsUpdate = true; Helpers.showMask(mesh); History.push('invert mask'); status('Mask inverted.');
  },
  clearMask() {
    const mesh = State.selection, mask = mesh?.geometry?.attributes.aMask;
    if (!mask) return status('No mask to clear.');
    for (let i = 0; i < mask.count; i++) mask.setX(i, 0);
    mask.needsUpdate = true; Helpers.hideMask(); History.push('clear mask'); status('Mask cleared.');
  },

  stroke(mesh, hit, e) {
    const radius = parseFloat($('sculpt-size').value);
    const power = parseFloat($('sculpt-power').value);
    const invert = $('brush-invert').checked || e.altKey;
    const mode = e.shiftKey ? 'smooth' : $('brush-mode').value;
    const falloff = $('brush-falloff').value;
    const hardExp = 1 + (parseFloat($('sculpt-hardness').value) || 0) * 3; // higher = tighter tip
    const rLocal = this.localRadius(mesh, radius);
    const localCenter = mesh.worldToLocal(hit.point.clone());
    const dirLocal = hit.face ? hit.face.normal.clone() : null;
    const opts = { mode, power, invert, falloff, rLocal, hardExp };
    const apply = (c, d) => mode === 'mask' ? this.paintMask(mesh, c, opts) : this.applyAt(mesh, c, d, opts);
    apply(localCenter, dirLocal);
    if ($('sculpt-sym').checked && Math.abs(localCenter.x) > 1e-5) {
      const mc = localCenter.clone(); mc.x *= -1;
      const md = dirLocal ? dirLocal.clone() : null; if (md) md.x *= -1;
      apply(mc, md);
    }
  },

  endStroke() {
    const mesh = State.selection;
    if (mesh?.geometry) { mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere(); }
    if (mesh?.geometry?.attributes.aMask) Helpers.showMask(mesh);  // keep overlay in sync after the stroke
    MeshOps.refreshWireOverlay(mesh);
    Helpers.updateSelectionBox();
    History.push('sculpt stroke');
  },

  beginGrab(mesh, hit, e) {
    const radius = parseFloat($('sculpt-size').value);
    const rLocal = this.localRadius(mesh, radius);
    const localCenter = mesh.worldToLocal(hit.point.clone());
    const topo = Topo.get(mesh.geometry);
    const falloff = $('brush-falloff').value;
    const hardExp = 1 + (parseFloat($('sculpt-hardness').value) || 0) * 3;
    const pos = mesh.geometry.attributes.position;
    const maskAttr = mesh.geometry.attributes.aMask;
    const capture = (center) => {
      const groupsHit = this.collect(mesh, center, rLocal);
      const entries = [];
      groupsHit.forEach((dist, g) => {
        const p = clamp(1 - dist/rLocal, 0, 1);
        let w = Math.pow(FALLOFF[falloff](p), hardExp);
        if (maskAttr) w *= (1 - maskAttr.getX(topo.groups[g][0]));
        entries.push({ g, w, orig:new THREE.Vector3().fromBufferAttribute(pos, topo.groups[g][0]) });
      });
      return entries;
    };
    const main = capture(localCenter);
    if (!main.length) return false;
    let sym = null;
    if ($('sculpt-sym').checked && Math.abs(localCenter.x) > 1e-5) {
      const mc = localCenter.clone(); mc.x *= -1;
      sym = capture(mc);
    }
    const depth = hit.point.clone().project(App.camera).z;
    this.grab = {
      mesh, main, sym, depth,
      startNDC:{ x:App.mouse.x, y:App.mouse.y },
      invM:mesh.matrixWorld.clone().invert(),
      tris:null
    };
    return true;
  },

  moveGrab() {
    const g = this.grab; if (!g) return;
    const topo = Topo.get(g.mesh.geometry);
    const pos = g.mesh.geometry.attributes.position;
    const w0 = new THREE.Vector3(g.startNDC.x, g.startNDC.y, g.depth).unproject(App.camera);
    const w1 = new THREE.Vector3(App.mouse.x, App.mouse.y, g.depth).unproject(App.camera);
    const l0 = w0.applyMatrix4(g.invM);
    const l1 = w1.applyMatrix4(g.invM);
    const localDelta = l1.sub(l0);
    const out = new THREE.Vector3();
    const apply = (entries, delta) => {
      for (const ent of entries) {
        out.copy(ent.orig).addScaledVector(delta, ent.w);
        if (![out.x,out.y,out.z].every(Number.isFinite)) continue;
        out.clampScalar(-ProjectLimits.maxCoordinate,ProjectLimits.maxCoordinate);
        for (const vi of topo.groups[ent.g]) pos.setXYZ(vi, out.x, out.y, out.z);
      }
    };
    apply(g.main, localDelta);
    if (g.sym) { const md = localDelta.clone(); md.x *= -1; apply(g.sym, md); }
    pos.needsUpdate = true;
    if (!g.tris) {
      const all = new Map();
      g.main.forEach(ent => all.set(ent.g, 0));
      if (g.sym) g.sym.forEach(ent => all.set(ent.g, 0));
      g.tris = this.trianglesOf(topo, all);
    }
    this.updateNormalsPartial(g.mesh, g.tris);
    g.mesh.geometry.boundsTree?.refit();
    App.dirtySinceStroke = true;
  },

  endGrab() {
    if (!this.grab) return;
    const mesh=this.grab.mesh;
    mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh);
    Helpers.updateSelectionBox();
    this.grab = null;
    if (App.dirtySinceStroke) History.push('grab sculpt');
  },

  // Full-mesh smooth normal recompute using welded groups (true smooth shading for triangle soup).
  recomputeNormals(mesh, smooth=true) {
    const geo = mesh.geometry, pos = geo.attributes.position;
    if (!geo.attributes.normal) geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.count*3), 3));
    const nor = geo.attributes.normal;
    const fn = new THREE.Vector3();
    if (!smooth) {
      for (let t=0; t<pos.count/3; t++) {
        this.faceNormal(pos, t, fn).normalize();
        for (let c=0;c<3;c++) nor.setXYZ(t*3+c, fn.x, fn.y, fn.z);
      }
    } else {
      const topo = Topo.get(geo);
      const acc = new THREE.Vector3();
      for (let g=0; g<topo.groups.length; g++) {
        acc.set(0,0,0);
        const seen = new Set();
        for (const vi of topo.groups[g]) {
          const t = (vi/3)|0;
          if (seen.has(t)) continue; seen.add(t);
          acc.add(this.faceNormal(pos, t, fn));
        }
        acc.normalize();
        for (const vi of topo.groups[g]) nor.setXYZ(vi, acc.x, acc.y, acc.z);
      }
    }
    nor.needsUpdate = true;
  }
};

const Tools = {
  ensureMesh() { return State.selection?.isMesh && !Editor.lightOf(State.selection) ? State.selection : null; },
  ensureFace() { const m=this.ensureMesh(); return (m && State.selectedFaces.size) ? m : null; },
  snapshotAttribute(attribute) {
    return (attribute.isInterleavedBufferAttribute?attribute.data.array:attribute.array).slice();
  },
  validatePositionEdit(mesh,attribute,original,label) {
    try { ProjectLimits.validateGeometry(mesh.geometry); return true; }
    catch (e) {
      (attribute.isInterleavedBufferAttribute?attribute.data.array:attribute.array).set(original);
      attribute.needsUpdate=true; mesh.geometry.boundsTree?.refit();
      status(label+' refused safely: '+e.message); return false;
    }
  },
  selectedFaces() {
    const mesh=this.ensureMesh(); if (!mesh) return new Set();
    const count=mesh.geometry.attributes.position.count/3;
    return new Set([...State.selectedFaces].filter(f=>f>=0&&f<count));
  },
  preflightFaceGrowth(mesh,selected,extraFacesPerSelection) {
    const current=mesh.geometry.attributes.position.count/3;
    const predicted=current+selected.size*extraFacesPerSelection;
    ProjectLimits.assertGeometry(predicted*3,mesh);
  },

  extrudeFace(amount=null) {
    const mesh=this.ensureFace(); if(!mesh) return status('Select a face first.');
    const selected=this.selectedFaces();
    const offset = clamp(amount === null ? parseFloat($('face-offset').value) : amount,-10000,10000);
    try {
      this.preflightFaceGrowth(mesh,selected,6);
      const result=MeshOps.extrudeRegion(mesh,selected,offset);
      Selection.setFaces(result.selectedFaces);
      History.push('extrude face region');
      const warning=result.nonManifold ? ' · warning: '+result.nonManifold+' non-manifold edge(s)' : '';
      status(result.selectedFaces.length+' face'+(result.selectedFaces.length===1?'':'s')+' extruded as one region across '+result.boundaryCount+' boundary edge'+(result.boundaryCount===1?'':'s')+warning+'.');
    } catch (err) { status('Extrude failed: '+err.message); }
  },

  insetFace(scale=.72) {
    const mesh=this.ensureFace(); if(!mesh) return status('Select a face first.');
    const selected=this.selectedFaces();
    try { this.preflightFaceGrowth(mesh,selected,6); } catch (e) { return status('Inset refused: '+e.message); }
    const records=MeshOps.allRecords(mesh,selected);
    const tris=records.triangles, sources=records.sources, inner=[];
    [...selected].sort((x,y)=>x-y).forEach(f => {
      const [a,b,c]=MeshOps.getTri(mesh,f), [sa,sb,sc]=MeshOps.getSources(f);
      const center=a.clone().add(b).add(c).multiplyScalar(1/3);
      const ia=center.clone().lerp(a,scale), ib=center.clone().lerp(b,scale), ic=center.clone().lerp(c,scale);
      const other=(1-scale)/3;
      const sia=MeshOps.blend([sa,scale+other],[sb,other],[sc,other]);
      const sib=MeshOps.blend([sa,other],[sb,scale+other],[sc,other]);
      const sic=MeshOps.blend([sa,other],[sb,other],[sc,scale+other]);
      inner.push(tris.length);
      tris.push([ia,ib,ic],[a,b,ib],[a,ib,ia],[b,c,ic],[b,ic,ib],[c,a,ia],[c,ia,ic]);
      sources.push([sia,sib,sic],[sa,sb,sib],[sa,sib,sia],[sb,sc,sic],[sb,sic,sib],[sc,sa,sia],[sc,sia,sic]);
    });
    MeshOps.rebuild(mesh,tris,sources); Selection.setFaces(inner); History.push('inset faces');
    status(selected.size+' face'+(selected.size===1?'':'s')+' inset individually.');
  },

  subdivideFace(){ return Surface.subdivide(); },

  pokeFace(height=.16) {
    const mesh=this.ensureFace(); if(!mesh) return status('Select a face first.');
    const selected=this.selectedFaces();
    try { this.preflightFaceGrowth(mesh,selected,2); } catch (e) { return status('Poke refused: '+e.message); }
    const records=MeshOps.allRecords(mesh,selected);
    const tris=records.triangles, sources=records.sources, children=[];
    [...selected].sort((x,y)=>x-y).forEach(f => {
      const [a,b,c]=MeshOps.getTri(mesh,f), [sa,sb,sc]=MeshOps.getSources(f);
      const n=new THREE.Triangle(a,b,c).getNormal(new THREE.Vector3());
      const center=a.clone().add(b).add(c).multiplyScalar(1/3).addScaledVector(n,height);
      const centerSource=MeshOps.blend([sa,1/3],[sb,1/3],[sc,1/3]);
      const start=tris.length; children.push(start,start+1,start+2);
      tris.push([a,b,center],[b,c,center],[c,a,center]);
      sources.push([sa,sb,centerSource],[sb,sc,centerSource],[sc,sa,centerSource]);
    });
    MeshOps.rebuild(mesh,tris,sources); Selection.setFaces(children); History.push('poke faces');
    status(selected.size+' face'+(selected.size===1?'':'s')+' poked.');
  },

  deleteFace() {
    const mesh=this.ensureFace(); if(!mesh) return status('Select a face first.');
    const selected=this.selectedFaces(), records=MeshOps.allRecords(mesh,selected);
    MeshOps.rebuild(mesh,records.triangles,records.sources);
    Selection.clear(true); History.push('delete faces');
    status(selected.size+' face'+(selected.size===1?'':'s')+' deleted.');
  },

  flipFace() {
    const mesh=this.ensureFace(); if(!mesh) return status('Select a face first.');
    const selected=this.selectedFaces(), tris=[], sources=[];
    const count=mesh.geometry.attributes.position.count/3;
    for (let f=0; f<count; f++) {
      const tri=MeshOps.getTri(mesh,f), src=MeshOps.getSources(f);
      if (selected.has(f)) { tris.push([tri[0],tri[2],tri[1]]); sources.push([src[0],src[2],src[1]]); }
      else { tris.push(tri); sources.push(src); }
    }
    MeshOps.rebuild(mesh,tris,sources); Selection.setFaces(selected); History.push('flip faces');
    status(selected.size+' face'+(selected.size===1?'':'s')+' flipped.');
  },

  // Shared component-pivot editing. A world-space delta matrix moves, rotates or scales every
  // selected welded group without tearing duplicated triangle corners.
  componentDrag:null,
  beginComponentDrag() {
    const mesh=State.selection, groups=Selection.componentGroups(mesh);
    if (!mesh?.geometry || !groups.size) return;
    const geo=mesh.geometry, pos=geo.attributes.position, topo=Topo.get(geo);
    const selectedOriginals=new Map(), p=new THREE.Vector3();
    groups.forEach(g=>selectedOriginals.set(g,p.fromBufferAttribute(pos,topo.groups[g][0]).clone()));
    const affected=[];
    const proportional=State.mode==='vertex' && $('vtx-prop').checked;
    const radius=parseFloat($('vtx-prop-radius').value)||1.2;
    for (let g=0; g<topo.groups.length; g++) {
      p.fromBufferAttribute(pos,topo.groups[g][0]);
      let weight=groups.has(g)?1:0;
      if (!weight && proportional) {
        let distance=Infinity;
        selectedOriginals.forEach(origin=>distance=Math.min(distance,p.distanceTo(origin)));
        if (distance<=radius) weight=FALLOFF.smooth(clamp(1-distance/radius,0,1));
      }
      if (weight>0) affected.push({g,w:weight,orig:p.clone()});
    }
    mesh.updateMatrixWorld(true); App.vertexHandle.updateMatrixWorld(true);
    this.componentDrag={
      mesh, affected,
      meshWorld:mesh.matrixWorld.clone(),
      meshWorldInverse:mesh.matrixWorld.clone().invert(),
      startHandleInverse:App.vertexHandle.matrixWorld.clone().invert()
    };
    App.helpers.visible=false;
    if (App.selectionBox) App.selectionBox.visible=false;
  },
  commitComponentHandle() {
    const drag=this.componentDrag; if (!drag) return;
    const mesh=drag.mesh, geo=mesh.geometry, pos=geo.attributes.position, topo=Topo.get(geo);
    App.vertexHandle.updateMatrixWorld(true);
    const delta=App.vertexHandle.matrixWorld.clone().multiply(drag.startHandleInverse);
    const world=new THREE.Vector3(), target=new THREE.Vector3();
    for (const ent of drag.affected) {
      world.copy(ent.orig).applyMatrix4(drag.meshWorld).applyMatrix4(delta).applyMatrix4(drag.meshWorldInverse);
      target.copy(ent.orig).lerp(world,ent.w);
      if (![target.x,target.y,target.z].every(Number.isFinite)||[target.x,target.y,target.z].some(v=>Math.abs(v)>ProjectLimits.maxCoordinate)) {
        this.cancelComponentDrag(); status('Component transform exceeded the safe coordinate range and was cancelled.'); return;
      }
      for (const vi of topo.groups[ent.g]) pos.setXYZ(vi,target.x,target.y,target.z);
    }
    pos.needsUpdate=true;
    Sculpt.recomputeNormals(mesh,!mesh.material?.flatShading);
    geo.boundsTree?.refit();
  },
  endComponentDrag() {
    const drag=this.componentDrag; if (!drag) return;
    this.componentDrag=null;
    const mesh=drag.mesh;
    mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh);
    App.helpers.visible=true;
    Selection.refresh();
    Helpers.updateSelectionBox();
    History.push('transform components');
    status((State.mode==='face'?State.selectedFaces.size:State.selectedVertexGroups.size)+' components transformed.');
  },
  cancelComponentDrag() {
    const drag=this.componentDrag; if (!drag) return;
    this.componentDrag=null;
    App.transform.reset?.();
    App.transform.dragging=false; App.transform.axis=null; App.orbit.enabled=true;
    const mesh=drag.mesh, pos=mesh.geometry.attributes.position, topo=Topo.get(mesh.geometry);
    drag.affected.forEach(ent => {
      for (const vi of topo.groups[ent.g]) pos.setXYZ(vi,ent.orig.x,ent.orig.y,ent.orig.z);
    });
    pos.needsUpdate=true;
    Sculpt.recomputeNormals(mesh,!mesh.material?.flatShading);
    mesh.geometry.boundsTree?.refit();
    mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh);
    App.helpers.visible=true;
    Selection.refresh(); Helpers.updateSelectionBox();
  },
  selectNextVertex(dir=1) {
    const mesh=this.ensureMesh(); if(!mesh) return;
    const topo=Topo.get(mesh.geometry), count=topo.groups.length;
    if (!count) return status('The mesh has no vertices.');
    const current=State.vertexIndex<0?-1:topo.groupOf[State.vertexIndex];
    const next=clamp(current<0?0:current+dir,0,count-1);
    State.selectedVertexGroups=new Set([next]); State.vertexIndex=topo.groups[next][0];
    Selection.refresh('Welded vertex '+(next+1)+' of '+count+' selected.');
  },
  weldClose() {
    const mesh=this.ensureMesh(); if(!mesh) return;
    const old = mesh.geometry;
    mesh.geometry = BufferGeometryUtils.mergeVertices(old, 0.015).toNonIndexed();
    old.disposeBoundsTree?.(); old.dispose();
    mesh.geometry.computeVertexNormals(); mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh); State.selectedVertexGroups.clear(); State.vertexIndex=-1;
    Helpers.showVertices(mesh); Selection.updateUI(); Helpers.updateSelectionBox(); Editor.updateStats(); History.push('weld close'); status('Close vertices welded.');
  },
  relaxMesh() {
    const mesh=this.ensureMesh(); if(!mesh) return;
    const geo = mesh.geometry, pos = geo.attributes.position;
    const topo = Topo.get(geo);
    const targets = new Array(topo.groups.length);
    const rep = new THREE.Vector3(), avg = new THREE.Vector3();
    for (let g=0; g<topo.groups.length; g++) {
      avg.set(0,0,0); let c = 0;
      topo.neighbors[g].forEach(ng => { avg.add(rep.fromBufferAttribute(pos, topo.groups[ng][0])); c++; });
      if (c > 0) { avg.multiplyScalar(1/c); targets[g] = avg.clone(); }
    }
    for (let g=0; g<topo.groups.length; g++) {
      if (!targets[g]) continue;
      rep.fromBufferAttribute(pos, topo.groups[g][0]).lerp(targets[g], 0.25);
      for (const vi of topo.groups[g]) pos.setXYZ(vi, rep.x, rep.y, rep.z);
    }
    pos.needsUpdate=true;
    Sculpt.recomputeNormals(mesh, !mesh.material?.flatShading);
    geo.boundsTree?.refit(); geo.computeBoundingBox(); geo.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh); Helpers.showVertices(mesh); Selection.updateHandle(mesh); History.push('relax mesh');
    Helpers.updateSelectionBox();
  },

  // ---- Boolean operations (three-bvh-csg) ----
  startBoolean(op) {
    if (!this.ensureMesh()) return status('Select a mesh first.');
    if (State.mode!=='object') Editor.setMode('object');
    State.pendingBoolean = op;
    status(op[0].toUpperCase() + op.slice(1) + ': click the second object in the viewport (Esc cancels).');
  },
  runBoolean(target) {
    const op = State.pendingBoolean;
    State.pendingBoolean = null;
    const a = State.selection, b = target;
    if (a===b || !a?.isMesh || !b?.isMesh || Editor.lightOf(b)) return status('Boolean needs two meshes.');
    let brushA=null, brushB=null, result=null, flat=null;
    try {
      const evaluator = new Evaluator();
      evaluator.attributes = ['position', 'normal']; // both inputs always have these; avoids missing-uv crash
      evaluator.useGroups = false;
      const OPS = { union:ADDITION, subtract:SUBTRACTION, intersect:INTERSECTION };
      brushA = new Brush(a.geometry.clone(), a.material);
      brushB = new Brush(b.geometry.clone(), b.material);
      a.updateMatrixWorld(); b.updateMatrixWorld();
      brushA.position.copy(a.position); brushA.quaternion.copy(a.quaternion); brushA.scale.copy(a.scale);
      brushB.position.copy(b.position); brushB.quaternion.copy(b.quaternion); brushB.scale.copy(b.scale);
      brushA.updateMatrixWorld(); brushB.updateMatrixWorld();
      result = evaluator.evaluate(brushA, brushB, OPS[op]);
      flat = this.flattenGeometry(result.geometry); // trim drawRange, bake to triangle soup
      ProjectLimits.assertGeometry(ProjectLimits.validateGeometry(flat),a,-ProjectLimits.corners(b.geometry));
      if (!flat.attributes.position.count) throw new Error('Empty result. Both inputs retained.');
      const oldGeo = a.geometry;
      a.geometry = flat; flat=null; oldGeo.disposeBoundsTree?.(); oldGeo.dispose();
      MeshOps.refreshWireOverlay(a);
      // CSG output is baked in world space — reset transform to identity.
      a.position.set(0,0,0); a.quaternion.identity(); a.scale.set(1,1,1);
      App.scene.remove(b); App.objects = App.objects.filter(o => o !== b);
      Resources.dispose(b,App.objects);
      State.selection = null; Editor.select(a);
      Editor.updateStats(); History.push('boolean ' + op);
      status('Boolean ' + op + ' applied.');
    } catch (err) {
      console.error(err);
      status('Boolean failed: ' + err.message);
    } finally {
      flat?.dispose?.();
      brushA?.geometry?.dispose?.(); brushB?.geometry?.dispose?.(); result?.geometry?.dispose?.();
    }
  },
  // Trim a CSG result (oversized buffers + drawRange) into clean non-indexed triangle soup.
  flattenGeometry(g) {
    const pos = g.attributes.position, nor = g.attributes.normal;
    const out = new THREE.BufferGeometry();
    let count;
    if (g.index) {
      count = Math.min(g.drawRange.count, g.index.count);
      const p = new Float32Array(count*3), n = new Float32Array(count*3);
      for (let i=0;i<count;i++) {
        const vi = g.index.getX(g.drawRange.start + i);
        p[i*3]=pos.getX(vi); p[i*3+1]=pos.getY(vi); p[i*3+2]=pos.getZ(vi);
        if (nor) { n[i*3]=nor.getX(vi); n[i*3+1]=nor.getY(vi); n[i*3+2]=nor.getZ(vi); }
      }
      out.setAttribute('position', new THREE.BufferAttribute(p, 3));
      if (nor) out.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    } else {
      count = Math.min(g.drawRange.count, pos.count);
      const start = g.drawRange.start;
      out.setAttribute('position', new THREE.BufferAttribute(pos.array.slice(start*3, (start+count)*3), 3));
      if (nor) out.setAttribute('normal', new THREE.BufferAttribute(nor.array.slice(start*3, (start+count)*3), 3));
    }
    if (!out.attributes.normal) out.computeVertexNormals();
    out.computeBoundingBox(); out.computeBoundingSphere();
    return out;
  },

  // ---- Modifiers ----
  modMirror() {
    if(!this.ensureMesh()) return;
    try {
      ProjectLimits.assertObjectCount(1);
      ProjectLimits.assertGeometry(ProjectLimits.corners(State.selection.geometry));
    } catch (e) { return status(e.message); }
    const clone=State.selection.clone(true); clone.geometry=State.selection.geometry.clone(); clone.material=State.selection.material.clone();
    clone.scale.x*=-1; clone.position.x*=-1; clone.name=State.selection.name+'_mirror'; clone.userData = { ...clone.userData, anim:{} };
    App.scene.add(clone); App.objects.push(clone); Editor.select(clone); History.push('mirror'); Editor.updateStats();
  },
  modRadialMirror() {
    if(!this.ensureMesh()) return;
    const src=State.selection;
    try {
      ProjectLimits.assertObjectCount(5);
      const corners=ProjectLimits.corners(src.geometry);
      ProjectLimits.assertGeometry(corners,null,corners*4);
    } catch (e) { return status(e.message); }
    for(let i=1;i<6;i++){ const c=src.clone(true); c.geometry=src.geometry.clone(); c.material=src.material.clone(); c.rotation.y += i*Math.PI*2/6; c.name=src.name+'_radial_'+i; c.userData = { ...c.userData, anim:{} }; App.scene.add(c); App.objects.push(c); }
    History.push('radial mirror'); Editor.updateOutliner(); Editor.updateStats();
  },
  modSmoothNormals() {
    const mesh=this.ensureMesh(); if(!mesh) return;
    mesh.material.flatShading=false;
    Sculpt.recomputeNormals(mesh, true);
    mesh.material.needsUpdate=true; History.push('smooth normals');
  },
  modFlatNormals() {
    const mesh=this.ensureMesh(); if(!mesh) return;
    mesh.material.flatShading=true;
    Sculpt.recomputeNormals(mesh, false);
    mesh.material.needsUpdate=true; History.push('flat normals');
  },
  subdivideMesh() {
    const mesh=this.ensureMesh(); if(!mesh) return status('Select a mesh first.');
    const triCount = mesh.geometry.attributes.position.count / 3;
    if (triCount * 4 > 400000) return status('Mesh too dense to subdivide (' + Math.floor(triCount) + ' tris).');
    try { ProjectLimits.assertGeometry(triCount*4*3,mesh); }
    catch (e) { return status(e.message); }
    const out = LoopSubdivision.modify(mesh.geometry, 1, { split:true, uvSmooth:true, preserveEdges:false, flatOnly:false, maxTriangles:400000 });
    try {ProjectLimits.assertGeometry(ProjectLimits.validateGeometry(out),mesh);}
    catch (e) { out.dispose(); return status(e.message); }
    mesh.geometry.disposeBoundsTree?.(); mesh.geometry.dispose();
    mesh.geometry = out; // already non-indexed with smoothed normals — do NOT recompute
    out.computeBoundingBox(); out.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh);
    if (State.mode === 'face' || State.mode === 'vertex') Selection.clear(true);
    Editor.updateStats(); Editor.syncUI(); Helpers.updateSelectionBox();
    History.push('loop subdivide'); status('Loop subdivision applied (' + Math.floor(out.attributes.position.count/3) + ' tris).');
  },
  noiseDisplace() {
    const mesh=this.ensureMesh(); if(!mesh) return status('Select a mesh first.');
    const amt = clamp(parseFloat($('noise-amt').value) || 0.15,-1000,1000);
    const scl = clamp(parseFloat($('noise-scale').value) || 1.5,.001,1000);
    const geo = mesh.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, original=this.snapshotAttribute(pos);
    const topo = Topo.get(geo);
    const rep = new THREE.Vector3(), gn = new THREE.Vector3(), tmp = new THREE.Vector3();
    for (let g=0; g<topo.groups.length; g++) {
      const gverts = topo.groups[g];
      rep.fromBufferAttribute(pos, gverts[0]);
      gn.set(0,0,0);
      for (const vi of gverts) gn.add(tmp.fromBufferAttribute(nor, vi));
      gn.normalize();
      const n = noise3(rep.x*scl, rep.y*scl, rep.z*scl);
      rep.addScaledVector(gn, n * amt);
      for (const vi of gverts) pos.setXYZ(vi, rep.x, rep.y, rep.z);
    }
    pos.needsUpdate=true;
    if (!this.validatePositionEdit(mesh,pos,original,'Noise displacement')) return;
    Sculpt.recomputeNormals(mesh, !mesh.material?.flatShading);
    geo.boundsTree?.refit(); geo.computeBoundingBox(); geo.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh);
    if (State.mode==='face'||State.mode==='vertex') Selection.refresh();
    Helpers.updateSelectionBox();
    History.push('noise displace'); status('Noise displacement applied.');
  },
  shellOffset(amount) {
    const mesh=this.ensureMesh(); if(!mesh) return status('Select a mesh first.');
    const geo = mesh.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, original=this.snapshotAttribute(pos);
    const topo = Topo.get(geo);
    const rep = new THREE.Vector3(), gn = new THREE.Vector3(), tmp = new THREE.Vector3();
    for (let g=0; g<topo.groups.length; g++) {
      const gverts = topo.groups[g];
      rep.fromBufferAttribute(pos, gverts[0]);
      gn.set(0,0,0);
      for (const vi of gverts) gn.add(tmp.fromBufferAttribute(nor, vi));
      gn.normalize();
      rep.addScaledVector(gn, amount);
      for (const vi of gverts) pos.setXYZ(vi, rep.x, rep.y, rep.z);
    }
    pos.needsUpdate=true;
    if (!this.validatePositionEdit(mesh,pos,original,'Shell offset')) return;
    Sculpt.recomputeNormals(mesh, !mesh.material?.flatShading);
    geo.boundsTree?.refit(); geo.computeBoundingBox(); geo.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh);
    if (State.mode==='face'||State.mode==='vertex') Selection.refresh();
    Helpers.updateSelectionBox();
    History.push(amount > 0 ? 'fatten' : 'shrink'); status(amount > 0 ? 'Fattened.' : 'Shrunk.');
  },
  arrayModifier() {
    const mesh=this.ensureMesh(); if(!mesh) return status('Select a mesh first.');
    const count = clamp(parseInt($('arr-count').value) || 3, 2, 50);
    const ox = clamp(parseFloat($('arr-ox').value) || 0,-1000000,1000000);
    const oy = clamp(parseFloat($('arr-oy').value) || 0,-1000000,1000000);
    try {
      ProjectLimits.assertObjectCount(count-1);
      const corners=ProjectLimits.corners(mesh.geometry);
      ProjectLimits.assertGeometry(corners,null,corners*(count-2));
    } catch (e) { return status(e.message); }
    const staged=[];
    try {
      for (let i=1; i<count; i++) {
        const c = mesh.clone(true);
        c.geometry = mesh.geometry.clone(); c.material = mesh.material.clone();
        c.position.x += ox*i; c.position.y += oy*i;
        c.name = mesh.name + '_arr_' + i; c.userData = { ...c.userData, anim:{} };
        staged.push(c); ProjectLimits.validateObjectTransform(c);
      }
    } catch (e) { Resources.dispose(staged,App.objects); return status('Array refused safely: '+e.message); }
    staged.forEach(c=>{App.scene.add(c);App.objects.push(c);});
    History.push('array'); Editor.updateOutliner(); Editor.updateStats(); status('Array x' + count + ' applied.');
  },
  // ---- Procedural deformers (twist / bend / taper) over welded topology groups ----
  deform(kind) {
    const mesh = this.ensureMesh(); if (!mesh) return status('Select a mesh first.');
    const amt = clamp(parseFloat($('deform-amt').value) || 0,-3600,3600);
    if (!amt) return status('Set a non-zero deform amount.');
    const axis = $('deform-axis').value;
    const ai = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;   // length axis
    const bi = ai === 1 ? 0 : 1;                            // bend/twist plane partner axis
    const geo = mesh.geometry, pos = geo.attributes.position, original=this.snapshotAttribute(pos);
    const topo = Topo.get(geo);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const minA = bb.min.getComponent(ai), maxA = bb.max.getComponent(ai), span = (maxA - minA) || 1;
    const ci = bb.getCenter(new THREE.Vector3());
    const rad = THREE.MathUtils.degToRad(amt);
    if (kind === 'bend' && Math.abs(rad) < 1e-3) return status('Bend angle too small — use a larger amount.');
    const rep = new THREE.Vector3();
    for (let g = 0; g < topo.groups.length; g++) {
      const gverts = topo.groups[g];
      rep.fromBufferAttribute(pos, gverts[0]);
      const aVal = rep.getComponent(ai);
      const t = (aVal - minA) / span;          // 0..1 along the length axis
      if (kind === 'twist') {
        const ang = rad * (t - 0.5);            // centered: ends counter-rotate
        const cs = Math.cos(ang), sn = Math.sin(ang);
        const ux = (ai + 1) % 3, uz = (ai + 2) % 3;
        const x = rep.getComponent(ux) - ci.getComponent(ux);
        const z = rep.getComponent(uz) - ci.getComponent(uz);
        rep.setComponent(ux, ci.getComponent(ux) + x * cs - z * sn);
        rep.setComponent(uz, ci.getComponent(uz) + x * sn + z * cs);
      } else if (kind === 'taper') {
        const s = 1 + (amt / 100) * (t - 0.5) * 2;   // amt% taper from min->max end
        const ux = (ai + 1) % 3, uz = (ai + 2) % 3;
        rep.setComponent(ux, ci.getComponent(ux) + (rep.getComponent(ux) - ci.getComponent(ux)) * s);
        rep.setComponent(uz, ci.getComponent(uz) + (rep.getComponent(uz) - ci.getComponent(uz)) * s);
      } else if (kind === 'bend') {
        const sLen = aVal - ci.getComponent(ai);     // signed dist along length from center
        const h = rep.getComponent(bi) - ci.getComponent(bi);
        const R = span / rad;                        // bend radius
        const a = sLen / R;
        const r = R - h;
        rep.setComponent(ai, ci.getComponent(ai) + r * Math.sin(a));
        rep.setComponent(bi, ci.getComponent(bi) + R - r * Math.cos(a));
      }
      for (const vi of gverts) pos.setXYZ(vi, rep.x, rep.y, rep.z);
    }
    pos.needsUpdate = true;
    if (!this.validatePositionEdit(mesh,pos,original,kind[0].toUpperCase()+kind.slice(1))) return;
    Sculpt.recomputeNormals(mesh, !mesh.material?.flatShading);
    geo.boundsTree?.refit(); geo.computeBoundingBox(); geo.computeBoundingSphere();
    MeshOps.refreshWireOverlay(mesh);
    if (State.mode==='face'||State.mode==='vertex') Selection.refresh();
    Editor.syncUI(); Helpers.updateSelectionBox();
    History.push('deform ' + kind);
    status(kind[0].toUpperCase() + kind.slice(1) + ' applied (' + amt + (kind === 'taper' ? '%' : '°') + ').');
  },
  addWireOverlay() {
    const mesh=this.ensureMesh(); if(!mesh?.geometry) return;
    mesh.userData.editor = mesh.userData.editor || {};
    const existing = mesh.getObjectByName('wire_overlay');
    if (existing) {   // toggle off
      mesh.remove(existing); Resources.dispose(existing,App.objects.filter(o=>o!==mesh));
      mesh.userData.editor.wireOverlay = false; History.push('wire overlay off'); status('Wire overlay removed.'); return;
    }
    const wire=new THREE.LineSegments(new THREE.WireframeGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color:0x111111, transparent:true, opacity:.35 }));
    wire.name='wire_overlay'; mesh.add(wire);
    mesh.userData.editor.wireOverlay = true; History.push('wire overlay'); status('Wire overlay added.');
  },
  symmetrize(sign=1){ return Surface.symmetrize(sign); },
  applyTransform() {
    const mesh=this.ensureMesh(); if(!mesh?.geometry) return;
    mesh.updateMatrix();
    const baked=mesh.geometry.clone();
    try { baked.applyMatrix4(mesh.matrix); ProjectLimits.validateGeometry(baked); }
    catch (e) { baked.dispose(); return status('Apply Transform refused safely: '+e.message); }
    const old=mesh.geometry; mesh.geometry=baked; old.disposeBoundsTree?.(); old.dispose();
    mesh.position.set(0,0,0); mesh.rotation.set(0,0,0); mesh.scale.set(1,1,1);
    Sculpt.recomputeNormals(mesh, !mesh.material?.flatShading);
    mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
    mesh.geometry.disposeBoundsTree?.();
    MeshOps.refreshWireOverlay(mesh);
    if (State.mode==='face'||State.mode==='vertex') Selection.refresh();
    Editor.syncUI(); Helpers.updateSelectionBox(); History.push('apply transform');
  },
  centerPivot() {
    const mesh=this.ensureMesh(); if(!mesh?.geometry) return;
    mesh.geometry.computeBoundingBox(); const c=mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    const delta=c.clone().multiply(mesh.scale).applyQuaternion(mesh.quaternion);
    const next=mesh.position.clone().add(delta);
    if(next.toArray().some(v=>!Number.isFinite(v)||Math.abs(v)>ProjectLimits.maxCoordinate))return status('Centre pivot would exceed the transform limits.');
    const before=mesh.geometry, baked=before.clone().translate(-c.x,-c.y,-c.z);
    try { ProjectLimits.validateGeometry(baked); }
    catch (e){baked.dispose();return status(e.message)}
    mesh.geometry=baked; before.disposeBoundsTree?.();before.dispose();mesh.position.copy(next);
    mesh.geometry.disposeBoundsTree?.();
    MeshOps.refreshWireOverlay(mesh);
    if (State.mode==='face'||State.mode==='vertex') Selection.refresh();
    Editor.syncUI(); Helpers.updateSelectionBox(); History.push('center pivot');
  },
  dropToGround() {
    if(!State.selection) return;
    const box=new THREE.Box3().setFromObject(State.selection,true);
    if(box.isEmpty() || Math.abs(State.selection.position.y-box.min.y)>ProjectLimits.maxCoordinate)return status('Cannot ground this geometry safely.');
    State.selection.position.y -= box.min.y;
    if (State.mode==='face'||State.mode==='vertex') Selection.refresh();
    Editor.syncUI(); Helpers.updateSelectionBox(); History.push('drop to ground');
  }
};

// ---- Command palette: fuzzy launcher for every action (Ctrl+K) ----
const Palette = {
  commands:[], filtered:[], active:0, recent:[], returnFocus:null,
  toggleCheck(id, fn) { const c = $(id); c.checked = !c.checked; fn?.(); return c.checked; }, // history handled by caller
  build() {
    const C = (id, label, group, ico, run, hint) => ({ id, label, group, ico, run, hint });
    const prim = ['cube','sphere','plane','torus','cylinder','cone','ico','knot','capsule','ring','round'];
    this.commands = [
      ...Studio.commands(C),
      ...prim.map(p => C('add-'+p, 'Add ' + p[0].toUpperCase()+p.slice(1), 'Create', '✚', () => Editor.addPrimitive(p))),
      C('add-light', 'Add Point Light', 'Create', '💡', () => Editor.addLight()),

      C('mode-object', 'Object Mode', 'Mode', '📦', () => Editor.setMode('object'), 'F8'),
      C('mode-face', 'Face Edit Mode', 'Mode', '▰', () => Editor.setMode('face'), 'F9'),
      C('mode-vertex', 'Vertex Edit Mode', 'Mode', '✣', () => Editor.setMode('vertex'), 'F10'),
      C('mode-sculpt', 'Sculpt Mode', 'Mode', '🖌', () => Editor.setMode('sculpt'), 'F11'),
      C('select-box', 'Box Select Components', 'Selection', '⬚', () => Selection.armMarquee(), 'B'),
      C('select-all-components', 'Select All Components', 'Selection', '◫', () => Selection.selectAll()),
      C('select-grow', 'Grow Component Selection', 'Selection', '⊕', () => Selection.grow()),
      C('select-shrink', 'Shrink Component Selection', 'Selection', '⊖', () => Selection.shrink()),
      C('select-connected', 'Select Connected Components', 'Selection', '⛓', () => Selection.connected()),
      C('select-invert', 'Invert Component Selection', 'Selection', '◩', () => Selection.invert()),
      C('select-through', 'Toggle Select Through', 'Selection', '◌', () => { $('select-through').checked=!$('select-through').checked; status('Select Through '+($('select-through').checked?'on.':'off.')); }),
      C('face-extrude-region', 'Extrude Selected Face Region', 'Face', '⇧', () => Tools.extrudeFace()),
      C('face-inset', 'Inset Selected Faces', 'Face', '▣', () => Tools.insetFace()),
      C('face-subdivide', 'Subdivide Selected Faces', 'Face', '⊞', () => Tools.subdivideFace()),
      C('face-delete', 'Delete Selected Faces', 'Face', '⌫', () => Tools.deleteFace()),

      C('duplicate', 'Duplicate Selection', 'Edit', '⧉', () => Editor.duplicate(), 'Ctrl+D'),
      C('delete', 'Delete Selection', 'Edit', '🗑', () => Editor.deleteActiveSelection(), 'Del'),
      C('undo', 'Undo', 'Edit', '↶', () => Editor.undo(), 'Ctrl+Z'),
      C('redo', 'Redo', 'Edit', '↷', () => Editor.redo(), 'Ctrl+Y'),
      C('center-pivot', 'Center Pivot', 'Object', '⌖', () => Tools.centerPivot()),
      C('apply-xform', 'Apply Transform', 'Object', '✓', () => Tools.applyTransform()),
      C('to-ground', 'Drop To Ground', 'Object', '⬇', () => Tools.dropToGround()),

      C('mod-mirror', 'Mirror X', 'Modifier', '⇋', () => Tools.modMirror()),
      C('mod-radial', 'Radial Mirror ×6', 'Modifier', '❉', () => Tools.modRadialMirror()),
      C('mod-smooth', 'Smooth Normals', 'Modifier', '◠', () => Tools.modSmoothNormals()),
      C('mod-flat', 'Flat Normals', 'Modifier', '◇', () => Tools.modFlatNormals()),
      C('mod-subdiv', 'Loop Subdivide', 'Modifier', '⊞', () => Tools.subdivideMesh()),
      C('mod-fatten', 'Fatten (Shell +)', 'Modifier', '◉', () => Tools.shellOffset(0.05)),
      C('mod-shrink', 'Shrink (Shell −)', 'Modifier', '◎', () => Tools.shellOffset(-0.05)),
      C('mod-noise', 'Noise Displace', 'Modifier', '∿', () => Tools.noiseDisplace()),
      C('mod-array', 'Array', 'Modifier', '⋯', () => Tools.arrayModifier()),
      C('mod-wire', 'Wire Overlay', 'Modifier', '#', () => Tools.addWireOverlay()),

      C('deform-twist', 'Deform: Twist', 'Deform', '🌀', () => Tools.deform('twist')),
      C('deform-bend', 'Deform: Bend', 'Deform', '◡', () => Tools.deform('bend')),
      C('deform-taper', 'Deform: Taper', 'Deform', '▽', () => Tools.deform('taper')),

      C('bool-union', 'Boolean Union', 'Boolean', '∪', () => Tools.startBoolean('union')),
      C('bool-subtract', 'Boolean Subtract', 'Boolean', '∖', () => Tools.startBoolean('subtract')),
      C('bool-intersect', 'Boolean Intersect', 'Boolean', '∩', () => Tools.startBoolean('intersect')),

      C('mat-clay', 'Material: Clay', 'Material', '🟤', () => Editor.materialPreset('clay')),
      C('mat-metal', 'Material: Metal', 'Material', '⬜', () => Editor.materialPreset('metal')),
      C('mat-glass', 'Material: Glass', 'Material', '🔷', () => Editor.materialPreset('glass')),

      C('view-front', 'View: Front', 'View', '▢', () => Editor.view('front')),
      C('view-side', 'View: Side', 'View', '▢', () => Editor.view('side')),
      C('view-top', 'View: Top', 'View', '▢', () => Editor.view('top')),
      C('view-persp', 'View: Perspective', 'View', '◰', () => Editor.view('persp')),
      C('frame', 'Frame Selected', 'View', '⛶', () => Editor.focusSelection(), 'F'),
      C('toggle-grid', 'Toggle Grid', 'View', '▦', () => this.toggleCheck('grid-toggle', () => Editor.toggleGrid())),
      C('toggle-axes', 'Toggle Axes', 'View', '✛', () => this.toggleCheck('axes-toggle', () => Editor.toggleAxes())),
      C('toggle-bloom', 'Toggle Bloom', 'Render', '✨', () => { this.toggleCheck('bloom-toggle', () => Env.updateBloom()); History.push('bloom'); }),
      C('toggle-shadows', 'Toggle Shadows', 'Render', '◐', () => { this.toggleCheck('shadow-toggle', () => Env.updateShadows()); History.push('shadows'); }),

      C('anim-play', 'Play / Pause Timeline', 'Animation', '▶', () => Anim.toggle(), 'Space'),
      C('anim-key', 'Record Keyframe', 'Animation', '◆', () => Anim.recordKey(), 'K'),
      C('anim-clear', 'Clear Keyframes', 'Animation', '✕', () => Anim.clearKeys()),

      C('file-new', 'New Scene', 'File', '✦', () => Editor.newScene()),
      C('file-save', 'Save Project (.webmaya)', 'File', '💾', () => Editor.saveProjectFile()),
      C('exp-gltf', 'Export GLTF', 'File', '⇪', () => Editor.exportGLTF(false)),
      C('exp-glb', 'Export GLB', 'File', '⇪', () => Editor.exportGLTF(true)),
      C('exp-obj', 'Export OBJ', 'File', '⇪', () => Editor.exportOBJ()),
      C('exp-stl', 'Export STL', 'File', '⇪', () => Editor.exportSTL()),
      C('shot', 'Screenshot', 'File', '📷', () => Editor.screenshot()),

      C('shade-solid', 'Shading: Solid', 'Display', '▢', () => Display.set('solid'), '\\'),
      C('shade-wire', 'Shading: Wireframe', 'Display', '#', () => Display.set('wireframe')),
      C('shade-matcap', 'Shading: Matcap', 'Display', '◍', () => Display.set('matcap')),
      C('shade-normals', 'Shading: Normals', 'Display', '◈', () => Display.set('normals')),
      C('shade-xray', 'Shading: X-ray', 'Display', '◌', () => Display.set('xray')),

      C('mask-invert', 'Mask: Invert', 'Sculpt', '▣', () => Sculpt.invertMask()),
      C('mask-clear', 'Mask: Clear', 'Sculpt', '□', () => Sculpt.clearMask()),

      C('sym-plus', 'Symmetrize +', 'Modifier', '◑', () => Tools.symmetrize(1)),
      C('sym-minus', 'Symmetrize −', 'Modifier', '◐', () => Tools.symmetrize(-1)),

      C('gizmo-space', 'Toggle Gizmo Space (local/world)', 'Object', '⊹', () => Editor.toggleSpace()),
      C('turntable', 'Toggle Turntable', 'View', '⟳', () => Turntable.set()),
      C('playblast', 'Playblast → WebM', 'File', '⏺', () => Record.playblast()),
      C('cam-key', 'Record Camera Keyframe', 'Animation', '🎥', () => Anim.recordCamKey()),
      C('cam-clear', 'Clear Camera Keyframes', 'Animation', '✕', () => Anim.clearCamKeys()),
    ];
  },
  score(cmd, q) {
    if (!q) return 1;
    const hay = (cmd.label + ' ' + cmd.group).toLowerCase();
    if (hay.includes(q)) return 100 - hay.indexOf(q);
    // subsequence (fuzzy) match
    let qi = 0;
    for (let i = 0; i < hay.length && qi < q.length; i++) if (hay[i] === q[qi]) qi++;
    return qi === q.length ? 1 : 0;
  },
  render() {
    const list = $('cmdk-list');
    if (!this.filtered.length) { list.innerHTML = '<div class="cmdk-empty">No matching commands</div>'; return; }
    list.innerHTML = '';
    this.filtered.forEach((cmd, i) => {
      const row = document.createElement('div');
      row.className = 'cmdk-item' + (i === this.active ? ' active' : '');
      row.id = 'cmdk-option-' + i; row.setAttribute('role','option'); row.setAttribute('aria-selected',i === this.active ? 'true' : 'false');
      row.innerHTML = `<span class="ci-ico">${cmd.ico}</span><span class="ci-label"></span>` +
        (cmd.hint ? `<span class="ci-hint">${cmd.hint}</span>` : '') + `<span class="ci-grp">${cmd.group}</span>`;
      row.querySelector('.ci-label').textContent = cmd.label;
      row.addEventListener('mousemove', () => { if (this.active !== i) { this.active = i; this.render(); } });
      row.addEventListener('mousedown', e => { e.preventDefault(); this.run(cmd); });
      list.appendChild(row);
    });
    $('cmdk-input').setAttribute('aria-activedescendant','cmdk-option-' + this.active);
    list.children[this.active]?.scrollIntoView({ block:'nearest' });
  },
  filter() {
    const q = $('cmdk-input').value.trim().toLowerCase();
    let pool = this.commands;
    if (!q && this.recent.length) {
      const order = id => { const i = this.recent.indexOf(id); return i < 0 ? 999 : i; };
      pool = [...this.commands].sort((a, b) => order(a.id) - order(b.id));
    }
    this.filtered = pool.map(c => ({ c, s:this.score(c, q) })).filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s).map(x => x.c);
    this.active = 0;
    this.render();
  },
  open() {
    if (!this.commands.length) this.build();
    this.returnFocus = document.activeElement;
    $('cmdk').classList.add('open');
    const inp = $('cmdk-input'); inp.value = ''; inp.setAttribute('aria-expanded','true'); this.filter(); inp.focus();
  },
  close() {
    $('cmdk').classList.remove('open'); $('cmdk-input').setAttribute('aria-expanded','false');
    const target=this.returnFocus; this.returnFocus=null;
    if (target?.isConnected && typeof target.focus === 'function') target.focus(); else App.renderer?.domElement.focus?.();
  },
  toggle() { $('cmdk').classList.contains('open') ? this.close() : this.open(); },
  run(cmd) {
    this.recent = [cmd.id, ...this.recent.filter(id => id !== cmd.id)].slice(0, 8);
    this.close();
    try { cmd.run(); } catch (e) { console.error(e); status('Command failed: ' + e.message); }
  },
  onInputKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); this.active = Math.min(this.active + 1, this.filtered.length - 1); this.render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.active = Math.max(this.active - 1, 0); this.render(); }
    else if (e.key === 'Enter') { e.preventDefault(); const c = this.filtered[this.active]; if (c) this.run(c); }
    else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
  },
  init() {
    this.build();
    $('cmdk-input').addEventListener('input', () => this.filter());
    $('cmdk-input').addEventListener('keydown', e => this.onInputKey(e));
    $('cmdk').addEventListener('mousedown', e => { if (e.target.id === 'cmdk') this.close(); });
    window.addEventListener('keydown', e => {
      if ($('sheet').open||Movie.active)return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); this.toggle(); }
      else if (e.key === 'Escape' && $('cmdk').classList.contains('open')) { e.preventDefault(); this.close(); }
    });
  }
};

// Expose the runtime for power users / devtools console (e.g. WebMaya.App.scene, WebMaya.objects()).
window.WebMaya = { THREE, Topo, MeshOps, ProjectLimits, Helpers, App, State, Editor, Tools, Anim, Env, History, Palette, Sculpt, Display, Selection, Record, Turntable, objects:() => App.objects };
window.Editor=Editor; window.Tools=Tools; window.Anim=Anim; window.Env=Env; window.History=History; window.Palette=Palette;
window.Sculpt=Sculpt; window.Display=Display; window.Selection=Selection; window.Record=Record; window.Turntable=Turntable;
