// An original, multipart instant camera. Build each part in assembly coordinates,
// then re-centre its vertices so its own pivot works for modelling and animation.
function buildCameraModel() {
  const result = [], parts = [];
  const tau = Math.PI * 2, half = Math.PI / 2;
  const pearl = 0xfff2d5, graphite = 0x262934, soot = 0x101320, black = 0x070811;
  const silver = 0xc1c5c5, edge = 0x5e6470, vermilion = 0xff4922;
  const add = (geometry, colour, x, y, z) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.translate(x,y,z);
    if (colour !== null) {
      const rgb = new THREE.Color(colour);
      const c = new Uint16Array(g.attributes.position.count * 3);
      const packed = rgb.toArray().map(v=>Math.round(v*65535));
      for (let i=0; i<c.length; i+=3) c.set(packed,i);
      g.setAttribute('color',new THREE.BufferAttribute(c,3,true));
    }
    parts.push(g);
  };
  const finish = (name, colour, roughness=.44, metalness=.07, extras={}) => {
    const painted = colour === null;
    const g = BufferGeometryUtils.mergeGeometries(parts,false);
    parts.forEach(p=>p.dispose()); parts.length = 0;
    const pivot = new THREE.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new THREE.Vector3());
    g.translate(-pivot.x,-pivot.y,-pivot.z);
    const material = new THREE.MeshStandardMaterial({
      color: painted?0xffffff:colour, vertexColors:painted, roughness, metalness, ...extras
    });
    const mesh = new THREE.Mesh(g,material);
    mesh.position.copy(pivot); mesh.name = name;
    result.push(mesh);
  };
  const box = (c,x,y,z,w,h,d,r=0,n=1,rz=0,rx=0) => {
    const g = r ? new RoundedBoxGeometry(w,h,d,n,r) : new THREE.BoxGeometry(w,h,d);
    if (rz) g.rotateZ(rz);
    if (rx) g.rotateX(rx);
    add(g,c,x,y,z);
  };
  const disk = (c,x,y,z,r,d,n=40,axis='z') => {
    const g = new THREE.CylinderGeometry(r,r,d,n,1);
    if (axis==='z') g.rotateX(half);
    if (axis==='x') g.rotateZ(half);
    add(g,c,x,y,z);
  };
  // Closed revolved profile. Radius and depth pairs run around the cross-section.
  const ring = (c,x,y,profile,n=52) => {
    const points = [...profile,profile[0]].map(([r,z])=>new THREE.Vector2(r,z));
    add(new THREE.LatheGeometry(points,n).rotateX(half),c,x,y,0);
  };
  const rim = (c,x,y,z,r,thick,n=48) =>
    add(new THREE.TorusGeometry(r,thick,5,n),c,x,y,z);
  const bead = (c,x,y,z,w,h,d,n=16) =>
    add(new THREE.SphereGeometry(1,n,8).scale(w,h,d),c,x,y,z);

  // Moulded ivory housing and separate wraparound film back.
  box(null,0,2.525,-.27,5.24,2.99,2.10,.32,3);
  finish('Ivory housing',pearl,.38);
  box(graphite,0,2.46,-1.245,5.15,2.96,.53,.235,2);
  box(soot,0,2.48,-1.495,4.82,2.58,.13,.06);
  box(0x393b45,0,2.48,-1.555,4.53,2.31,.08,.035);
  box(black,-1.72,3.34,-1.63,.92,.64,.23,.105);
  box(0x293449,-1.72,3.34,-1.75,.63,.41,.056,.026);
  box(soot,0,1.115,-.18,5.20,.21,2.32,.1);
  finish('Film back',null,.57);

  // Rounded foot, front step and raised film exit surround.
  box(null,0,.595,.06,5.29,1.08,3.18,.22,3);
  box(null,0,.968,1.182,5.15,.368,.86,.145,2);
  for (const x of [-1.98,1.98]) for (const z of [-.98,1.1])
    box(null,x,.058,z,.62,.116,.46,.055);
  finish('Film chamber',0x292c35,.51);
  box(soot,0,.54,1.627,4.77,.65,.15,.073);
  box(0x383c47,0,.57,1.685,4.52,.395,.11,.05);
  box(black,0,.58,1.741,4.30,.195,.046,.022);
  box(0x151826,0,.545,1.766,4.22,.088,.014);
  box(0x878b8c,0,.493,1.766,4.20,.026,.012);
  box(soot,0,.903,1.631,4.75,.048,.045);
  for (const x of [-2.445,2.445]) disk(edge,x,.58,1.651,.04,.028,12);
  finish('Eject slot',null,.43,.35);

  // A continuous coloured inlay, following the front step over its lip.
  [0xe7382c,0xff7921,0xffc329,0x24b98d,0x2184cb].forEach((c,i)=>{
    const x=1.68+(i-2)*.142;
    box(c,x,2.017,.778,.142,1.61,.015);
    box(c,x,1.21,.862,.142,.023,.17,0,1,0,.32);
    box(c,x,1.167,1.193,.142,.016,.509);
    box(c,x,1.144,1.511,.142,.017,.14,0,1,0,.37);
    box(c,x,1.092,1.606,.142,.018,.102,0,1,0,.92);
    box(c,x,1.013,1.644,.142,.10,.026);
  });
  finish('Spectrum inlay',null,.38);

  // Flash reflector with a ribbed diffuser, gasket and individual cells.
  const flashX=-1.74, flashY=3.38;
  box(0xb2aa96,flashX,flashY,.779,1.47,.746,.118,.056);
  box(graphite,flashX,flashY,.828,1.413,.707,.137,.066,2);
  box(black,flashX,flashY,.887,1.31,.60,.083,.04);
  box(0xd2d7dc,flashX,flashY,.918,1.201,.499,.071,.035);
  box(0xffefd0,flashX,flashY,.957,1.15,.27,.033,.015);
  for(let i=0;i<19;i++)
    box(i%3===0?0xffffff:0xedeff3,flashX+(i-9)*.060,flashY,.968,.031,.458,.038);
  for(let i of [-1,1])
    box(0xb0b3b9,flashX,flashY+i*.197,.991,1.144,.013,.009);
  finish('Flash unit',null,.32,.20);

  // Optical finder and light meter, with a recessed blue-black glass face.
  box(0xb6ad99,1.68,3.34,.787,1.103,.845,.115,.056,2);
  box(soot,1.68,3.34,.833,1.044,.80,.208,.101,2);
  box(edge,1.68,3.34,.934,.835,.606,.049,.023);
  box(black,1.68,3.34,.957,.787,.564,.055,.026);
  box(0x1b3248,1.68,3.34,.982,.67,.458,.035,.017);
  box(0x0b1424,1.68,3.34,1,.492,.35,.014);
  box(0x6789a1,1.52,3.476,1.011,.25,.032,.011);
  box(0x2c505d,1.825,3.19,1.012,.225,.023,.01);
  disk(soot,.835,3.471,.806,.15,.092,28);
  disk(0x414b53,.835,3.471,.854,.103,.028,24);
  disk(black,.835,3.471,.873,.068,.018,20);
  bead(0x60bfd0,.815,3.505,.886,.023,.02,.009);
  disk(graphite,.89,3.136,.795,.07,.073,16);
  disk(0xef542f,.89,3.136,.836,.043,.019,16);
  finish('Viewfinder',null,.24,.28);

  // Recessed, convex red release with a dark retaining bezel.
  const bx=-1.85, by=2.11;
  disk(0xe2d2b3,bx,by,.775,.494,.127);
  disk(soot,bx,by,.849,.444,.137);
  rim(graphite,bx,by,.921,.4,.053,40);
  disk(black,bx,by,.925,.369,.04);
  finish('Button collar',null,.39,.28);
  disk(null,bx,by,.985,.325,.172);
  bead(null,bx,by,1.044,.326,.326,.105,36);
  finish('Shutter release',vermilion,.29,.03);

  // Projecting lens assembly. The outer lip, rubber sleeve and optics are
  // independently selectable. Thin raised fins form a knurled focus grip.
  const X=-.105,Y=2.412;
  disk(0xe5d7b9,X,Y,.793,1.145,.148,64);
  disk(0x111319,X,Y,.901,1.086,.203,64);
  ring(0x414650,X,Y,[[.96,.969],[1.071,.969],[1.07,1.021],[1.033,1.07],[.954,1.08]]);
  disk(soot,X,Y,1.093,.976,.132,64);
  disk(silver,X,Y,1.167,.978,.097,64);
  disk(0x181b23,X,Y,1.23,.96,.057,64);
  rim(0x808891,X,Y,1.212,.955,.019);
  finish('Lens mount',null,.27,.54);

  ring(0x171b22,X,Y,[[.73,1.23],[.945,1.23],[.982,1.275],[.982,1.607],[.945,1.66],[.765,1.66]]);
  for(let i=0;i<84;i++){
    const a=i*tau/84;
    box(0x2c3038,X+.983*Math.sin(a),Y+.983*Math.cos(a),1.455,.038,.052,.334,0,1,-a);
  }
  ring(0x282b34,X,Y,[[.71,1.62],[.946,1.62],[.948,1.684],[.923,1.725],[.74,1.725],[.71,1.706]]);
  rim(0x0d1018,X,Y,1.71,.925,.016);
  rim(0x7a8085,X,Y,1.724,.74,.016);
  rim(soot,X,Y,1.699,.699,.04);
  ring(black,X,Y,[[.501,1.518],[.71,1.517],[.71,1.683],[.65,1.679],[.538,1.584]]);
  rim(0x353a47,X,Y,1.651,.637,.017);
  rim(0x1a202f,X,Y,1.62,.60,.016);
  rim(0x414653,X,Y,1.59,.557,.015);
  finish('Focus ring',null,.47,.21);

  // Engraved focus divisions and orange witness mark.
  for(let i=-11;i<=11;i++){
    const a=i*.094;
    const long = i%5===0;
    box(i===0?vermilion:0xd3d4d0,X+.836*Math.sin(a),Y+.836*Math.cos(a),1.728,
        i===0?.035:.015,long?.086:.045,.013,0,1,-a);
  }
  for(let i=-2;i<=2;i++) {
    const a=i*.109;
    disk(i===0?vermilion:0xc9c8c5,X+.835*Math.sin(a),Y-.835*Math.cos(a),1.728,i===0?.028:.015,.015,10);
  }
  finish('Focus scale',null,.46);

  // A curved front element with blue–violet thin-film tint. Gradient and the
  // two softbox reflections are vertex colours, so no external images are needed.
  const lens = new THREE.SphereGeometry(1,36,18).rotateX(half);
  const positions=lens.attributes.position, tint=[];
  for(let i=0;i<positions.count;i++){
    const x=positions.getX(i),y=positions.getY(i),r=Math.hypot(x,y);
    const c = new THREE.Color(0x071020);
    const stripe = (v,mean,sd)=>Math.exp(-.5*((v-mean)/sd)**2);
    c.lerp(new THREE.Color(0x49329c),stripe(r,.735,.093)*(.19+.27*Math.max(0,-y)));
    c.lerp(new THREE.Color(0x216e9d),stripe(r,.85,.119)*(.15+.55*Math.max(0,y-x)));
    c.lerp(new THREE.Color(0x193969),stripe(r,.43,.055)*.71);
    c.lerp(new THREE.Color(0x5784a9),stripe(x,-.38,.233)*stripe(y,.56,.127)*.86);
    c.lerp(new THREE.Color(0x405e9c),stripe(x,.46,.194)*stripe(y,-.5,.107)*.65);
    tint.push(c.r,c.g,c.b);
  }
  lens.setAttribute('color',new THREE.Float32BufferAttribute(tint,3));
  add(lens.scale(.559,.559,.143),null,X,Y,1.582);
  finish('Front element',null,.16,.53,{envMapIntensity:.39});

  // A stepped top plate and knurled selector. Small details are fused into
  // their surrounding component to keep the outliner useful on a small screen.
  disk(soot,1.64,4.037,-.323,.453,.092,36,'y');
  disk(edge,1.64,4.117,-.323,.411,.134,36,'y');
  for(let i=0;i<36;i++){
    const a=i*tau/36;
    box(silver,1.64+.402*Math.cos(a),4.126,-.323+.402*Math.sin(a),.032,.114,.032);
  }
  disk(silver,1.64,4.191,-.323,.413,.033,36,'y');
  disk(graphite,1.64,4.212,-.323,.342,.023,32,'y');
  box(pearl,1.64,4.226,-.102,.038,.013,.18);
  box(vermilion,1.64,4.027,.207,.053,.02,.109);
  finish('Mode dial',null,.35,.45);

  // Carry strap mounts and rear grip ridges.
  for (const sign of [-1,1]) {
    disk(graphite,sign*2.623,3.017,-.56,.154,.087,24,'x');
    disk(silver,sign*2.685,3.017,-.56,.099,.082,20,'x');
    disk(edge,sign*2.737,3.017,-.56,.127,.044,20,'x');
    add(new THREE.TorusGeometry(.168,.032,5,20).rotateY(.45),silver,sign*2.684,2.876,-.56);
    for(let i=0;i<5;i++) box(0xb7ad99,sign*2.617,1.61+i*.115,-.641,.022,.041,.592);
    box(soot,sign*2.655,.738,.373,.108,.37,.864,.051);
    box(0x545763,sign*2.701,.737,.391,.069,.235,.65,.034);
    for(let j=0;j<6;j++) box(graphite,sign*2.739,.737,.32+j*.062,.018,.193,.027);
  }
  finish('Strap fittings',null,.34,.49);
  return result;
}
