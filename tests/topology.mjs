// Node-only geometry checks against WebMaya's mesh and selection code.
// UI and history hooks are stubbed. Run with node tests/topology.mjs.
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const base = readFileSync('src/editor.js','utf8');
const extension = readFileSync('src/topology.js','utf8');
const code = base.slice(base.indexOf('const $ = id =>'),base.indexOf('const Palette ='));
const status = {value:'x'};
const harness = new Function('THREE','document','window',code+'\n'+extension+
  '\nreturn {App, State, History, Selection, Helpers, Editor, Tools, Surface, ProjectLimits}');
const {App,State,History,Selection,Helpers,Editor,Tools,Surface,ProjectLimits} =
  harness(THREE,{getElementById:()=>status},{});
const edits = [];
App.transform={dragging:false};
History.push=label=>edits.push(label);
Editor.updateStats=Editor.syncUI=Helpers.updateSelectionBox=Selection.refresh=()=>{};
Editor.setMode=mode=>State.mode=mode;
const box=(n=4)=>new THREE.BoxGeometry(2,2,2,n,n,n).toNonIndexed();
const prepare=geometry=>{
  const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial());
  App.objects=[mesh];
  State.mode='face';
  State.selection=mesh;
  State.faceIndex=0;
  State.selectedFaces=new Set([0]);
  return mesh;
};
const approx=(a,b,eps=1e-5)=>assert.ok(Math.abs(a-b)<eps,a+' expected '+b);
const validBox=()=>{
  const r=Surface.analyse();
  assert.equal(r.issues,0,JSON.stringify(r));
  approx(r.volume,8); approx(r.area,24);
  return r;
};
const mesh=prepare(box());
const n=mesh.geometry.attributes.position.count;
const mask=new THREE.Float32BufferAttribute(new Float32Array(n).fill(.75),1);
mesh.geometry.setAttribute('aMask',mask);
mesh.geometry.setAttribute('color',new THREE.Uint8BufferAttribute(new Uint8Array(n*3).fill(125),3,true));
assert.equal(validBox().vertices,98);
assert.equal(Surface.patch(0).size,32);
assert.equal(edits.length,0);
const inset=Surface.inset();
assert.ok(inset,status.textContent);
assert.equal(inset.regions,1);
assert.equal(inset.boundary,16);
assert.equal(inset.caps.length,32);
assert.equal(validBox().triangles,224);
assert.equal(edits.length,1);
assert.ok(mesh.geometry.attributes.aMask.array.every(x=>x===.75));
assert.ok(mesh.geometry.attributes.color.array.every(x=>x===125));
assert.ok(mesh.geometry.attributes.color.normalized);
const uv=mesh.geometry.attributes.uv, p=mesh.geometry.attributes.position;
for (const f of inset.caps) for (let i=f*3;i<f*3+3;i++) {
  approx(uv.getX(i),.5-p.getZ(i)/2);
  approx(uv.getY(i),.5+p.getY(i)/2);
}
mesh.position.set(1e8,1e8,-1e8);
mesh.rotation.set(.38,.44,.12);
mesh.scale.set(2,-3,4);
const transformed=Surface.analyse();
approx(transformed.area,208);
approx(transformed.volume,192);

prepare(box());
assert.equal(Surface.patch(90).size,160);
assert.equal(Surface.patch(180).size,192);
const before=State.selection.geometry;
assert.equal(Surface.inset(20),null);
assert.equal(Surface.inset(0),null);
assert.equal(Surface.inset(101),null);
assert.equal(before,State.selection.geometry);
assert.equal(edits.length,1);

prepare(box());
const refined=Tools.subdivideFace();
assert.equal(refined.transitions,3);
assert.equal(refined.children.length,4);
assert.equal(validBox().triangles,198);
assert.equal(edits.length,2);
const limit=ProjectLimits.maxCornersPerMesh;
ProjectLimits.maxCornersPerMesh=600;
assert.equal(Surface.subdivide(),null);
assert.equal(edits.length,2);
assert.equal(validBox().triangles,198);
ProjectLimits.maxCornersPerMesh=limit;

// Exhaust all nonempty subsets of a 12-triangle cube. This exercises mixed
// 1-, 2- and 3-edge transitions and mirrored winding on all six faces.
for (let mask=1;mask<4096;mask++) {
  prepare(box(1));
  const selected=Array.from({length:12},(_,i)=>i).filter(i=>mask&(1<<i));
  Selection.setFaces(selected);
  const result=Surface.subdivide();
  assert.ok(result,status.textContent);
  assert.equal(result.children.length,4*selected.length);
  validBox();
}

prepare(box(4));
Surface.patch(1);
Surface.inset(20);
Tools.extrudeFace(.5);
const tower=Surface.analyse();
assert.equal(tower.issues,0);
assert.equal(tower.triangles,256);
approx(tower.area,24+4*1.6*.5);
approx(tower.volume,8+1.6*1.6*.5);
assert.equal(State.selectedFaces.size,32);
prepare(box(1));
Selection.setFaces([0,1,2,3]);
assert.equal(Surface.inset(30).regions,2);
assert.equal(validBox().triangles,28);
prepare(new THREE.PlaneGeometry(2,2).toNonIndexed());
const open=Surface.analyse();
assert.equal(open.volume,null);
assert.equal(open.boundary,4);
assert.equal(Surface.issues('boundary'),2);
assert.deepEqual(State.selectedFaces,new Set([0,1]));

prepare(box(1));
Tools.flipFace();
const bad=Surface.analyse();
assert.equal(bad.flipped,3);
assert.equal(bad.volume,null);
assert.equal(Surface.issues('flipped'),4);
assert.deepEqual(Surface.clean(),{removed:0,reversed:1});
validBox();
assert.deepEqual(Surface.clean(),{removed:0,reversed:0});
const damaged=new THREE.BufferGeometry();
damaged.setAttribute('position',new THREE.Float32BufferAttribute([
  0,0,0, 1,0,0, 0,1,0,
  0,0,0, 1,0,0, 0,1,0,
  1,0,0, 0,0,0, 1,1,0,
  1,0,0, 1,0,0, 1,1,0
],3));
prepare(damaged);
State.mode='object';
const issues=Surface.analyse();
assert.equal(issues.duplicate,1);
assert.equal(issues.degenerate,1);
assert.equal(issues.nonManifold,1);
assert.equal(Surface.issues(),4);
assert.equal(State.mode,'face');
assert.equal(Surface.issues('duplicate'),2);
assert.deepEqual(Surface.clean(),{removed:2,reversed:0});
assert.equal(Surface.analyse().triangles,2);
assert.equal(Surface.analyse().boundary,4);
assert.equal(Surface.analyse().nonManifold,0);
assert.deepEqual(State.selectedFaces,new Set([0]));
const collapsed = new THREE.BufferGeometry();
collapsed.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(9),3));
prepare(collapsed);
assert.equal(Surface.clean(),null);
assert.equal(State.selection.geometry,collapsed);
// Clip offset cubes in both directions, covering every reflection axis.
for (const axis of ['x','y','z']) for (const sign of [-1,1]) {
  status.value=axis;
  const geo=box(1);
  const offset=new THREE.Vector3();
  offset[axis]=.25;
  geo.translate(...offset.toArray());
  const object=prepare(geo);
  const op=Tools.symmetrize(sign);
  assert.ok(op,status.textContent);
  assert.equal(op.cuts,8);
  const health=Surface.analyse();
  assert.equal(health.issues,0);
  approx(health.volume,(2+.5*sign)*4);
  approx(health.area,(2+.5*sign)*8+8);
  assert.equal(State.selectedFaces.size,0);
  const bounds=object.geometry.boundingBox;
  approx(bounds.max[axis],1+.25*sign);
  approx(bounds.min[axis],-1-.25*sign);
  const again=Tools.symmetrize(sign);
  assert.equal(again.triangles,op.triangles);
  assert.equal(again.cuts,0);
  assert.equal(Surface.analyse().issues,0);
}
status.value='x';
prepare(box(4));
assert.equal(Tools.symmetrize(1).cuts,0);
validBox();
prepare(box(2).translate(1,0,0));
assert.equal(Tools.symmetrize(1).removedCaps,8);
assert.equal(Surface.analyse().issues,0);
approx(Surface.analyse().volume,16);

for (const primitive of [
  new THREE.SphereGeometry(1.35,32,20),
  new THREE.CylinderGeometry(1,1,2.2,24,8),
  new THREE.ConeGeometry(1.2,2.4,24,8),
  new THREE.TorusGeometry(1,.32,18,54),
  new THREE.CapsuleGeometry(.8,1,12,24),
  new THREE.IcosahedronGeometry(1,3)
]) for (const axis of ['x','y','z']) {
  status.value=axis;
  prepare(primitive.index?primitive.toNonIndexed():primitive.clone());
  assert.ok(Tools.symmetrize(),status.textContent);
  assert.equal(Surface.analyse().issues,0,primitive.type+' on '+axis);
}
status.value='x';
const mixed=box(1), original=mixed.attributes.position.array;
const detached=new THREE.BufferGeometry();
detached.setAttribute('position',new THREE.Float32BufferAttribute([
  ...original, 0,3,0, 0,4,0, 0,3,1
],3));
prepare(detached);
assert.equal(Tools.symmetrize().planar,1);
const isolated=Surface.analyse();
assert.equal(isolated.boundary,3);
approx(isolated.area,24.5);

const oblique=box(1).rotateY(.42).rotateX(.2);
prepare(oblique);
assert.ok(Tools.symmetrize(-1).cuts>0);
assert.equal(Surface.analyse().issues,0);
approx(Surface.analyse().volume,8);
const face=new THREE.BufferGeometry();
face.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,0, 3,0,0, 3,2,0],3));
face.setAttribute('uv',new THREE.Float32BufferAttribute([0,0, 1,0, 1,1],2));
face.setAttribute('color',new THREE.Uint8BufferAttribute([0,0,0, 200,0,0, 200,120,0],3,true));
face.setAttribute('aMask',new THREE.Float32BufferAttribute([0,1,1],1));
const clipped=prepare(face);
assert.equal(Tools.symmetrize(1).triangles,4);
const attrs=clipped.geometry.attributes;
for (let i=0;i<attrs.position.count;i++) {
  const x=Math.abs(attrs.position.getX(i)), y=attrs.position.getY(i);
  approx(attrs.uv.getX(i),(x+1)/4);
  approx(attrs.uv.getY(i),y/2);
  approx(attrs.aMask.getX(i),(x+1)/4);
  assert.equal(attrs.color.array[3*i],50*(x+1));
  assert.equal(attrs.color.array[3*i+1],60*y);
}
const onPlane=prepare(new THREE.PlaneGeometry(2,2).rotateY(Math.PI/2).toNonIndexed());
const untouched=onPlane.geometry, marker=edits.length;
assert.equal(Tools.symmetrize(),null);
assert.equal(onPlane.geometry,untouched);
const opposite=prepare(box(1).translate(-2,0,0));
assert.equal(Tools.symmetrize(),null);
assert.equal(opposite.geometry.attributes.position.count,36);
ProjectLimits.maxCornersPerMesh=36;
assert.equal(Tools.symmetrize(-1),null);
assert.equal(opposite.geometry.attributes.position.count,36);
ProjectLimits.maxCornersPerMesh=limit;
assert.equal(edits.length,marker);
console.log('Surface checks passed · region insets, attribute interpolation, world metrics, defect selection and cleanup, edit limits, 4095 mixed subdivision cases, six signed-axis cuts, oblique cuts, seam caps and interpolated attributes.');
