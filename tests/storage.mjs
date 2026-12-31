import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const storage = fs.readFileSync(new URL('../src/storage.js', import.meta.url),'utf8');
const G=Function('THREE',storage+';return GeometryStore;')(THREE);
const loader=new THREE.BufferGeometryLoader();
const mesh = new THREE.BoxGeometry(1,1,1);
const count=mesh.attributes.position.count;
mesh.setAttribute('color',new THREE.Uint16BufferAttribute(Array.from({length:count*3},(_,i)=>i*676),3,true));
mesh.setAttribute('aMask',new THREE.Float32BufferAttribute(Array.from({length:count},(_,i)=>i/count),1));
mesh.setAttribute('custom',new THREE.Int16BufferAttribute(Array.from({length:count},(_,i)=>i%2?-32768:32767),1,true));
mesh.morphAttributes.position=[mesh.attributes.position.clone()];
mesh.morphTargetsRelative=true;
mesh.morphAttributes.position[0].name='Bend';
mesh.setDrawRange(3,24);
const check=(a,b) => {
  assert.deepEqual(a.index?.array,b.index?.array);
  assert.deepEqual(a.groups,b.groups);
  assert.equal(a.morphTargetsRelative,b.morphTargetsRelative);
  for(const [name,attr] of Object.entries(a.attributes)) {
    assert.deepEqual(attr.array,b.attributes[name].array);
    assert.equal(attr.itemSize,b.attributes[name].itemSize);
    assert.equal(attr.normalized,b.attributes[name].normalized);
  }
  for(const [name,list] of Object.entries(a.morphAttributes)) list.forEach((attr,i)=>{
    assert.deepEqual(attr.array,b.morphAttributes[name][i].array);
    assert.equal(attr.name,b.morphAttributes[name][i].name);
  });
};
const packed=G.pack(mesh);
const decoded=G.unpack(JSON.parse(JSON.stringify(packed)),loader);
check(mesh,decoded);
assert.deepEqual(mesh.drawRange,decoded.drawRange);
const file=G.portable(JSON.stringify({objects:[{geo:packed}]}));
const compatible=JSON.parse(file).objects[0].geo;
check(mesh,G.unpack(compatible,loader));
check(mesh,loader.parse(compatible));
const prev=packed.data.attributes.position.array;
mesh.attributes.position.setX(0,5); mesh.attributes.position.needsUpdate=true;
assert.notEqual(G.pack(mesh).data.attributes.position.array,prev);
assert.equal(G.unpack(packed).attributes.position.getX(0),.5);
const v6=new THREE.BufferGeometry();
const inter=new THREE.InterleavedBuffer(new Float32Array([0,0,0,1,1,0,0,0,0,1,0,1]),4);
v6.setAttribute('position',new THREE.InterleavedBufferAttribute(inter,3,0));
v6.setAttribute('aMask',new THREE.InterleavedBufferAttribute(inter,1,3));
const restored=G.unpack(v6.toJSON(),loader);
check(restored,G.unpack(G.pack(v6),loader));
assert.deepEqual([...restored.attributes.aMask.array],[1,0,1]);
assert.equal(G.unpack(new THREE.IcosahedronGeometry(1,3).toJSON()).attributes.position.count,960);
for (const mutate of [
  o=>o.data.attributes.position.count=10000000000,
  o=>o.data.attributes.position.array='AAA=',
  o=>o.data.attributes.position.type='constructor',
  o=>o.data.attributes.position.itemSize=-1,
  o=>o.data.attributes.constructor={},
  o=>o.data.index.array='fake'
]) {
  const record=structuredClone(packed); mutate(record);
  assert.throws(()=>G.unpack(record,loader));
}
const buildModel=Function('THREE','RoundedBoxGeometry','BufferGeometryUtils',fs.readFileSync(new URL('../src/example.js',import.meta.url),'utf8')+';return buildCameraModel;')(THREE,RoundedBoxGeometry,BufferGeometryUtils);
const scene=buildModel();
const raw=JSON.stringify(scene.map(m=>m.geometry.toJSON()));
const snap=JSON.stringify(scene.map(m=>G.pack(m.geometry)));
JSON.parse(snap).forEach((record,i)=>check(scene[i].geometry,G.unpack(record,loader)));
assert(snap.length<raw.length);
console.log('Geometry storage tests passed. Camera geometry JSON lengths',{raw:raw.length,packed:snap.length});
