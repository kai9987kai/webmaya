// Optional browser entry point. Bundle with esbuild and execute in a page with WebGL.
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
const primitives={cube:'Cube',sphere:'Sphere',cylinder:'Cylinder',cone:'Cone',torus:'Torus',plane:'Plane',ico:'Icosphere',capsule:'Capsule',knot:'Knot',round:'Rounded',ring:'Ring',light:'Light'};
function renderThumbnails(){
    const result={};
    const r=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
    r.outputColorSpace=THREE.SRGBColorSpace;
    r.toneMapping=THREE.ACESFilmicToneMapping;
    const cam=new THREE.OrthographicCamera(-1.5,1.5,1.5,-1.5,.01,20);cam.position.set(4,3,6);cam.lookAt(0,0,0);
    const scene=new THREE.Scene(),sun=new THREE.DirectionalLight(0xfffaff,3.2),edge=new THREE.DirectionalLight(0xccb9ff,2.2);
    sun.position.set(-2,5,3);edge.position.set(2,1,-4);scene.add(sun,edge,new THREE.HemisphereLight(0xe3e0ff,0x63589c,1));
    const mat=new THREE.MeshStandardMaterial({color:0xc7bef6,metalness:.14,roughness:.52,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),mat);scene.add(mesh);
    const shapes={cube:new THREE.BoxGeometry(1.72,1.72,1.72),sphere:new THREE.SphereGeometry(1.22,36,24),plane:new THREE.PlaneGeometry(2.2,2.2).rotateX(-Math.PI/2),cylinder:new THREE.CylinderGeometry(1,1,1.9,32),cone:new THREE.ConeGeometry(1.18,2.5,32),torus:new THREE.TorusGeometry(.94,.42,24,48).rotateX(-1.03),capsule:new THREE.CapsuleGeometry(.78,1.16,12,20).rotateZ(-.6),knot:new THREE.TorusKnotGeometry(.78,.28,90,14),ico:new THREE.IcosahedronGeometry(1.27,0),round:new RoundedBoxGeometry(1.86,1.86,1.86,3,.44),ring:new THREE.RingGeometry(.85,1.35,32).rotateX(-.85)};
    try{
      r.setPixelRatio(1);r.setSize(96,96,false);r.setClearColor(0,0);
      for(const [type,label] of Object.entries(primitives)){

        if(shapes[type]){
          mesh.geometry.dispose();
          mesh.geometry=shapes[type];
          r.render(scene,cam);
          result[label]=r.domElement.toDataURL();
        }
      }
      return result;
    }finally{
      mesh.geometry.dispose();
      mat.dispose();
      r.dispose();
    }
}
window.renderThumbnails=renderThumbnails;
