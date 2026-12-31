// Surface tools operate on v6's non-indexed triangle data. Keep per-corner
// attributes distinct along UV seams even when their positions are welded.
const Surface = (() => {
  const vector = () => new THREE.Vector3();
  const stopped = message => { throw new Error(message); };
  function current(requireFaces = false) {
    const mesh = Tools.ensureMesh();
    if (!mesh || !mesh.geometry.attributes.position.count) stopped('Select a non-empty mesh first.');
    if (mesh.geometry.index) stopped('This operation needs an editable triangle mesh.');
    if (App.sculpting || App.transform.dragging || Tools.componentDrag || State.marqueeArmed)
      stopped('Finish the active edit first.');
    if (requireFaces && (State.mode !== 'face' || !State.selectedFaces.size))
      stopped('Select one or more faces in Face mode.');
    return mesh;
  }
  function safe(fn) {
    try { return fn(); }
    catch (error) { status(error.message); return null; }
  }
  function meshEdit(fn) {
    return safe(() => {
      const mesh = current(true);
      if (Object.values(mesh.geometry.morphAttributes || {}).some(a => a?.length))
        stopped('Bake morph targets before changing mesh topology.');
      const selection = Tools.selectedFaces();
      if (!selection.size) stopped('Select a valid face first.');
      const topo = Topo.get(mesh.geometry);
      return fn(mesh, selection, topo);
    });
  }
  function faceNormal(position, face, target, v, w) {
    const i = face * 3;
    target.fromBufferAttribute(position,i);
    v.fromBufferAttribute(position,i+1).sub(target);
    w.fromBufferAttribute(position,i+2).sub(target);
    return target.crossVectors(v,w);
  }
  // Test every candidate against its seed normal. Neighbour-to-neighbour
  // thresholds would drift around a curved cylinder until it was all selected.
  function patch(degrees = 1) {
    return safe(() => {
      const mesh = current(true);
      if (!Number.isFinite(+degrees) || +degrees < 0 || +degrees > 180)
        stopped('Enter a patch angle from 0 to 180 degrees.');
      const topo = Topo.get(mesh.geometry), pos = mesh.geometry.attributes.position;
      const threshold = Math.cos(THREE.MathUtils.degToRad(+degrees)) - 1e-10;
      const region = Tools.selectedFaces();
      if (!region.size) stopped('Select a valid face first.');
      const seed = region.has(State.faceIndex) ? State.faceIndex : region.values().next().value;
      const v=vector(), w=vector(), n=vector();
      const reference = faceNormal(pos,seed,vector(),v,w).normalize();
      if (!reference.lengthSq()) stopped('The active triangle has zero area. Pick a different seed.');
      const visited = new Set([seed]), queue = [seed];
      for (let i=0; i<queue.length; i++) {
        topo.faceNeighbors[queue[i]].forEach(other => {
          if (visited.has(other)) return;
          visited.add(other);
          faceNormal(pos,other,n,v,w).normalize();
          if (n.lengthSq() && n.dot(reference) >= threshold) {
            queue.push(other);
            region.add(other);
          }
        });
      }
      State.selectedFaces=region;
      State.faceIndex=seed;
      Selection.refresh(region.size+' faces selected within '+Number(degrees)+'° of the active face, including prior selection.');
      return region;
    });
  }

  const weldKey = p => Math.round(p.x*1e4)+'_'+Math.round(p.y*1e4)+'_'+Math.round(p.z*1e4);
  function packed(p) {
    p.set(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z));
    if (!p.toArray().every(n=>Number.isFinite(n) && Math.abs(n)<=ProjectLimits.maxCoordinate))
      stopped('The edit would exceed the project coordinate limit.');
    return p;
  }
  function assertTriangle(a,b,c,normal) {
    const cross = vector().crossVectors(vector().subVectors(b,a),vector().subVectors(c,a));
    if (!(cross.dot(normal)>0) || weldKey(a)===weldKey(b) || weldKey(b)===weldKey(c) || weldKey(c)===weldKey(a))
      stopped('The edit would collapse or reverse a triangle. Adjust the amount or enlarge the mesh first.');
  }
  // Homothetic inset. Each connected patch scales around its own surface
  // centroid. Only the outer contour gets a rim, never internal triangle edges.
  function inset(percent = 20) {
    return meshEdit((mesh,selected,topo) => {
      const t = Number(percent)/100;
      if (!Number.isFinite(t) || t<=0 || t>.95) stopped('Enter a region inset greater than 0 and at most 95%.');
      const pos = mesh.geometry.attributes.position;
      const parts=[], owner=new Map();
      for (const seed of selected) {
        if (owner.has(seed)) continue;
        const part={faces:[seed],rim:[],edgeCount:0};
        parts.push(part);
        owner.set(seed,part);
        for (let i=0; i<part.faces.length; i++) {
          topo.faceNeighbors[part.faces[i]].forEach(f=>{
            if (selected.has(f) && !owner.has(f)) { owner.set(f,part); part.faces.push(f); }
          });
        }
      }
      let totalRim=0;
      for (const edge of topo.edges.values()) {
        const halves=edge.halfEdges.filter(h=>selected.has(h.face));
        if (!halves.length) continue;
        if (edge.faces.length>2 || edge.a===edge.b) stopped('Inset needs a manifold patch. Inspect the mesh for problem edges.');
        const part=owner.get(halves[0].face);
        part.edgeCount++;
        if (halves.length===1) { part.rim.push(halves[0]); totalRim++; }
        else if (halves[0].from===halves[1].from) stopped('Fix inconsistent triangle winding before insetting.');
      }
      ProjectLimits.assertGeometry(pos.count+6*totalRim,mesh);
      const {triangles,sources}=MeshOps.allRecords(mesh,selected), caps=[];
      const v=vector(), w=vector(), cross=vector();
      for (const part of parts) {
        const {faces,rim}=part;
        if (rim.length<3) stopped('Select a planar region with an open perimeter.');
        const vertices=new Map(), outgoing=new Map(), bounds=new THREE.Box3();
        const normal=faceNormal(pos,faces[0],vector(),v,w).normalize();
        const center=vector(), origin=vector().fromBufferAttribute(pos,faces[0]*3);
        let area2=0;
        for (const f of faces) {
          const n=faceNormal(pos,f,cross,v,w);
          const area=n.length();
          if (!area || n.dot(normal)<area*(1-1e-7)) stopped('Inset needs consistently oriented planar faces. Try Select planar first.');
          area2+=area;
          for (let i=0;i<3;i++) {
            const id=topo.faceVerts[f][i];
            if (!vertices.has(id)) {
              const point=vector().fromBufferAttribute(pos,topo.groups[id][0]);
              vertices.set(id,point);
              bounds.expandByPoint(point);
            }
            center.addScaledVector(v.subVectors(vertices.get(id),origin),area/3);
          }
        }
        center.divideScalar(area2).add(origin);
        if (vertices.size-part.edgeCount+faces.length!==1) stopped('Select a planar patch without holes.');
        const span=bounds.getSize(v).length();
        for (const p of vertices.values()) {
          if (Math.abs(v.subVectors(p,origin).dot(normal))>span*1e-5) stopped('The selected patch is not planar.');
        }
        for (const h of rim) {
          if (outgoing.has(h.from)) stopped('The inset perimeter branches. Select a simple convex patch.');
          outgoing.set(h.from,h);
        }
        let edge=rim[0], turns=0;
        for (let i=0;i<rim.length;i++) {
          const next=outgoing.get(edge.to);
          if (!next || (next===rim[0] && i!==rim.length-1)) stopped('Select a single closed perimeter per region.');
          const a=vertices.get(edge.from), b=vertices.get(edge.to), c=vertices.get(next.to);
          v.subVectors(b,a).normalize(); w.subVectors(c,b).normalize();
          const turn=Math.atan2(cross.crossVectors(v,w).dot(normal),v.dot(w));
          if (turn < -1e-5) stopped('Inset requires a convex patch. Reduce the selection or use Inset Each.');
          turns+=turn;
          edge=next;
        }
        if (edge!==rim[0] || Math.abs(turns-Math.PI*2)>1e-3) stopped('The inset perimeter overlaps itself.');
        // Find a source triangle under the centroid. A weighted descriptor
        // interpolates UVs, vertex colours and masks independently per corner.
        let support=null;
        for (const f of faces) {
          const [a,b,c]=topo.faceVerts[f].map(id=>vertices.get(id));
          const weights=THREE.Triangle.getBarycoord(center,a,b,c,v);
          if (!weights || weights.x < -1e-6 || weights.y < -1e-6 || weights.z < -1e-6) continue;
          const values=weights.toArray().map(x=>Math.max(x,0));
          const sum=values[0]+values[1]+values[2];
          support=values.map((x,i)=>[f*3+i, t*x/sum]);
          break;
        }
        if (!support) stopped('Cannot locate a valid centre for the selected patch.');
        const source=i=>[[i,1-t],...support];
        const inner=new Map(), packedKeys=new Set();
        for (const [id,p] of vertices) {
          const point=packed(p.clone().lerp(center,t)), key=weldKey(point);
          if (packedKeys.has(key)) stopped('The inset would merge vertices. Choose a smaller amount.');
          packedKeys.add(key);
          inner.set(id,point);
        }
        for (const f of faces) {
          const tri=topo.faceVerts[f].map(id=>inner.get(id));
          assertTriangle(...tri,normal);
          caps.push(triangles.length);
          triangles.push(tri);
          sources.push(MeshOps.getSources(f).map(source));
        }
        for (const h of rim) {
          const a=vertices.get(h.from), b=vertices.get(h.to), ia=inner.get(h.from), ib=inner.get(h.to);
          const i=h.fromIndex, j=h.toIndex;
          assertTriangle(a,b,ib,normal);
          assertTriangle(a,ib,ia,normal);
          triangles.push([a,b,ib],[a,ib,ia]);
          sources.push([i,j,source(j)],[i,source(j),source(i)]);
        }
      }
      MeshOps.rebuild(mesh,triangles,sources);
      Selection.setFaces(caps);
      History.push('inset region');
      status('Inset '+parts.length+' region'+(parts.length===1?'':'s')+' by '+Number(percent)+'% · '+totalRim+' rim edges.');
      return {regions:parts.length,boundary:totalRim,caps};
    });
  }

  // Red-green refinement. Split all three edges of each selected triangle,
  // transitioning neighbours on exactly those edges for a conforming boundary.
  function subdivide() {
    return meshEdit((mesh,selected,topo) => {
      const pos=mesh.geometry.attributes.position;
      const flags=new Uint8Array(pos.count/3);
      let corners=pos.count;
      for (const edge of topo.edges.values()) {
        if (!edge.faces.some(f=>selected.has(f))) continue;
        if (edge.a===edge.b) stopped('Remove collapsed edges before subdividing.');
        for (const h of edge.halfEdges) {
          flags[h.face]|=1<<(h.fromIndex%3);
          corners+=3;
        }
      }
      ProjectLimits.assertGeometry(corners,mesh);
      const triangles=[], sources=[];
      const children=[];
      let transitions=0;
      const normal=vector(), v=vector(), w=vector();
      for (let f=0;f<flags.length;f++) {
        const mask=flags[f];
        const points=MeshOps.getTri(mesh,f), src=MeshOps.getSources(f);
        if (!mask) { triangles.push(points); sources.push(src); continue; }
        const chosen=selected.has(f);
        if (!chosen) transitions++;
        faceNormal(pos,f,normal,v,w);
        const groups=topo.faceVerts[f];
        for (let i=0;i<3;i++) {
          if (!(mask & (1<<i))) continue;
          const j=(i+1)%3;
          const a=vector().fromBufferAttribute(pos,topo.groups[groups[i]][0]);
          const b=vector().fromBufferAttribute(pos,topo.groups[groups[j]][0]);
          points[3+i]=packed(a.add(b).multiplyScalar(.5));
          src[3+i]=[[src[i],.5],[src[j],.5]];
        }
        function emit(i,j,k) {
          assertTriangle(points[i],points[j],points[k],normal);
          if (chosen) children.push(triangles.length);
          triangles.push([points[i],points[j],points[k]]);
          sources.push([src[i],src[j],src[k]]);
        }
        if (mask===7) { emit(0,3,5); emit(3,1,4); emit(5,4,2); emit(3,4,5); }
        else {
          const i=mask===1||mask===3?0:mask===2||mask===6?1:2;
          const j=(i+1)%3, k=(i+2)%3;
          emit(i,3+i,k);
          if (mask & (1<<j)) { emit(3+i,j,3+j); emit(3+i,3+j,k); }
          else emit(3+i,j,k);
        }
      }
      if (triangles.length*3!==corners) stopped('Unexpected split layout. No mesh change was made.');
      MeshOps.rebuild(mesh,triangles,sources);
      Selection.setFaces(children);
      History.push('conforming subdivision');
      status(selected.size+' selected faces split into '+children.length+' · '+transitions+' adjacent faces stitched.');
      return {children,transitions};
    });
  }

  // Inspect current positions without constructing adjacency sets. A linked
  // list per undirected edge also handles pathological high-valence edges in
  // linear time. Both metrics are in world units, including nonuniform scales.
  function inspect(mesh, filter=null, repair=false) {
    const pos=mesh.geometry.attributes.position;
    const stride=pos.count+1;
    const ids=new Int32Array(pos.count), links=new Int32Array(pos.count);
    const across=repair?new Int32Array(pos.count).fill(-1):null;
    const remove=repair?new Set():null;
    const lookup=new Map(), last=new Map(), faces=new Map();
    const suspect=new Uint8Array(pos.count/3), picks=new Set();
    const result={vertices:0,triangles:pos.count/3,boundary:0,nonManifold:0,degenerate:0,flipped:0,duplicate:0,area:0,volume:null,issues:0};
    const flag=(kind,f)=>{
      if (!suspect[f]) { suspect[f]=1; result.issues++; }
      if (filter==='all' || filter===kind) picks.add(f);
    };
    mesh.updateWorldMatrix(true,false);
    const transform=new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld);
    const origin=vector().fromBufferAttribute(pos,0);
    const a=vector(), b=vector(), c=vector(), cross=vector();
    let volume6=0;
    for (let i=0;i<pos.count;i++) {
      const key=weldKey(a.fromBufferAttribute(pos,i));
      if (!lookup.has(key)) lookup.set(key,lookup.size);
      ids[i]=lookup.get(key);
    }
    result.vertices=lookup.size;
    lookup.clear();
    const next=i=>i%3===2?i-2:i+1;
    for (let f=0; f<result.triangles; f++) {
      const i=3*f;
      a.fromBufferAttribute(pos,i);
      b.fromBufferAttribute(pos,i+1).sub(a).applyMatrix3(transform);
      c.fromBufferAttribute(pos,i+2).sub(a).applyMatrix3(transform);
      a.sub(origin).applyMatrix3(transform);
      cross.crossVectors(b,c);
      result.area+=cross.length()*.5;
      volume6+=a.dot(cross);
      const x=ids[i], y=ids[i+1], z=ids[i+2];
      if (x===y || y===z || x===z || !cross.lengthSq()) {
        result.degenerate++;
        flag('degenerate',f);
        remove?.add(f);
        continue;
      }
      const faceKey=[x,y,z].sort((a,b)=>a-b).join('_');
      if (faces.has(faceKey)) {
        result.duplicate++;
        flag('duplicate',f); flag('duplicate',faces.get(faceKey));
        if (repair) { remove.add(f); continue; }
      } else faces.set(faceKey,f);
      for (let j=i;j<i+3;j++) {
        const u=ids[j], v=ids[next(j)];
        const code=Math.min(u,v)*stride+Math.max(u,v);
        links[j]=last.get(code)??-1;
        last.set(code,j);
      }
    }
    for (const end of last.values()) {
      const prev=links[end];
      if (repair && prev!==-1 && links[prev]===-1) {
        across[end]=prev;
        across[prev]=end;
      }
      let kind;
      if (prev===-1) kind='boundary';
      else if (links[prev]!==-1) kind='nonManifold';
      else if (ids[prev]===ids[end]) kind='flipped';
      if (kind) {
        result[kind]++;
        for (let j=end;j!==-1;j=links[j]) flag(kind,Math.floor(j/3));
      }
    }
    // Estimate only. This edge test cannot detect self-intersections or
    // determine whether a separately closed inner shell represents a void.
    if (!result.issues) result.volume=Math.abs(volume6/6);
    return repair ? {result, ids, across, remove} : {result,picks};
  }
  function analyse() { return safe(()=>inspect(current()).result); }
  function issues(kind='all') {
    return safe(()=>{
      const {picks}=inspect(current(),kind);
      if (!picks.size) { status('No matching mesh issues detected.'); return 0; }
      if (State.mode!=='face') Editor.setMode('face');
      if (Display.mode!=='solid') Display.set('solid');
      Selection.setFaces(picks,picks.size+' suspect faces selected.');
      return picks.size;
    });
  }
  // Retain the first copy of coincident triangles. Propagate winding parity
  // across two-sided edges only, minimising reversals per connected patch.
  // Never guess that every shell faces outward (e.g. an inner cavity).
  function clean() {
    return safe(()=>{
      const mesh=current();
      if (Object.values(mesh.geometry.morphAttributes || {}).some(a=>a?.length))
        stopped('Bake morph targets before changing mesh topology.');
      const {result,ids,across,remove}=inspect(mesh,null,true);
      if (remove.size===result.triangles) stopped('All triangles are collapsed. The mesh was left unchanged.');
      const flip=new Int8Array(result.triangles).fill(-1);
      let reversed=0;
      for (let seed=0;seed<result.triangles;seed++) {
        if (remove.has(seed) || flip[seed]!==-1) continue;
        const queue=[seed];
        flip[seed]=0;
        let count=0;
        for (let i=0;i<queue.length;i++) {
          const f=queue[i];
          count+=flip[f];
          for (let j=f*3;j<f*3+3;j++) {
            const pair=across[j];
            if (pair===-1) continue;
            const other=Math.floor(pair/3);
            const parity=flip[f] ^ Number(ids[j]===ids[pair]);
            if (flip[other]===-1) { flip[other]=parity; queue.push(other); }
            else if (flip[other]!==parity) stopped('Winding conflicts cannot be resolved consistently. The mesh was left unchanged.');
          }
        }
        if (count>queue.length/2) {
          for (const f of queue) flip[f]^=1;
          count=queue.length-count;
        }
        reversed+=count;
      }
      if (!remove.size && !reversed) {
        status('No duplicate, collapsed or inconsistently wound faces to clean.');
        return {removed:0,reversed:0};
      }
      const {triangles,sources}=MeshOps.allRecords(mesh,remove);
      const retained=[];
      let ti=0;
      for (let f=0;f<result.triangles;f++) {
        if (remove.has(f)) continue;
        if (State.selectedFaces.has(f)) retained.push(ti);
        if (flip[f]) {
          const points=triangles[ti], corners=sources[ti];
          [points[1],points[2]]=[points[2],points[1]];
          [corners[1],corners[2]]=[corners[2],corners[1]];
        }
        ti++;
      }
      MeshOps.rebuild(mesh,triangles,sources);
      if (State.mode==='face') Selection.setFaces(retained);
      else if (State.mode==='vertex') Selection.clear(true);
      else if (State.mode==='sculpt') Helpers.showMask(mesh);
      History.push('clean mesh');
      status('Mesh cleaned · '+remove.size+' faces removed · '+reversed+' reversed. Inspect remaining open or non-manifold edges.');
      return {removed:remove.size,reversed};
    });
  }
  // Clip in local space, with one canonical intersection per welded edge.
  // Interpolate from the face's own corners to preserve discontinuous UVs.
  function symmetrize(sign=1) {
    return safe(()=>{
      const mesh=current(), axis=$('deform-axis').value;
      if (!['x','y','z'].includes(axis) || ![1,-1].includes(sign))
        stopped('Choose a reflection axis and the side to retain.');
      if (Object.values(mesh.geometry.morphAttributes || {}).some(a=>a?.length))
        stopped('Bake morph targets before changing mesh topology.');
      const pos=mesh.geometry.attributes.position;
      const budget=Math.min(ProjectLimits.maxCornersPerMesh,ProjectLimits.maxCornersTotal-ProjectLimits.sceneCorners(mesh))/3;
      const triangles=[], sources=[], planar=[], seam=new Set(), cuts=new Map();
      const key=(a,b)=>a<b?a+'|'+b:b+'|'+a;
      const corner=(p,source)=>({p,source,d:p[axis]*sign,id:weldKey(p)});
      const crossing=(a,b)=>{
        if (a.d<0) [a,b]=[b,a];
        const t=a.d/(a.d-b.d), id=key(a.id,b.id);
        if (!cuts.has(id)) {
          const p=a.p.clone().lerp(b.p,t);
          p[axis]=0;
          cuts.set(id,packed(p));
        }
        return corner(cuts.get(id),[[a.source,1-t],[b.source,t]]);
      };
      const u=vector(), v=vector();
      function emit(a,b,c) {
        if (a.id===b.id || b.id===c.id || a.id===c.id) return;
        if (!u.subVectors(b.p,a.p).cross(v.subVectors(c.p,a.p)).lengthSq()) return;
        const corners=[a,b,c];
        if (!a.d && !b.d && !c.d) { planar.push(corners); return; }
        if ((triangles.length+1)*2>budget) stopped('Symmetry would exceed the project geometry limit.');
        for (let i=0;i<3;i++) {
          const p=corners[i], q=corners[(i+1)%3];
          if (!p.d && !q.d) seam.add(key(p.id,q.id));
        }
        triangles.push([a.p,b.p,c.p]);
        sources.push([a.source,b.source,c.source]);
      }
      for (let i=0;i<pos.count;i+=3) {
        const tri=[];
        for (let j=i;j<i+3;j++) {
          const p=vector().fromBufferAttribute(pos,j);
          // Match the position welding precision used by Topo.build.
          if (Math.abs(p[axis])<=.00005) p[axis]=0;
          tri.push(corner(p,j));
        }
        const polygon=[];
        for (let j=0;j<3;j++) {
          const a=tri[j], b=tri[(j+1)%3];
          if (a.d>=0) polygon.push(a);
          if (a.d*b.d<0) polygon.push(crossing(a,b));
        }
        for (let j=2;j<polygon.length;j++) emit(polygon[0],polygon[j-1],polygon[j]);
      }
      if (!triangles.length) stopped(planar.length*3===pos.count
        ? 'Mesh already lies in the reflection plane. No changes made.'
        : 'No surface on the chosen side to mirror. Try the opposite sign.');
      const half=triangles.length;
      for (let i=0;i<half;i++) {
        const mirrored=[0,2,1].map(j=>{
          const p=triangles[i][j].clone();
          if (p[axis]!==0) p[axis]*=-1;
          return p;
        });
        triangles.push(mirrored);
        sources.push([sources[i][0],sources[i][2],sources[i][1]]);
      }
      // Remove coplanar caps attached to the cut: they would become internal
      // walls. Preserve independent surfaces on the plane exactly once.
      const incident=new Map(), queue=[], caps=new Set(), seen=new Set();
      const contours=planar.map((tri,f)=>{
        const edges=tri.map((p,i)=>key(p.id,tri[(i+1)%3].id));
        for (const edge of edges) {
          if (!incident.has(edge)) incident.set(edge,[]);
          incident.get(edge).push(f);
        }
        if (edges.some(edge=>seam.has(edge))) { queue.push(f); caps.add(f); }
        return edges;
      });
      for (let i=0;i<queue.length;i++) for (const edge of contours[queue[i]]) {
        for (const f of incident.get(edge)||[]) if (!caps.has(f)) { caps.add(f); queue.push(f); }
        incident.delete(edge);
      }
      planar.forEach((tri,f)=>{
        if (caps.has(f)) return;
        const faceKey=tri.map(p=>p.id).sort().join('|');
        if (seen.has(faceKey)) return;
        seen.add(faceKey);
        triangles.push(tri.map(p=>p.p));
        sources.push(tri.map(p=>p.source));
      });
      ProjectLimits.assertGeometry(triangles.length*3,mesh);
      MeshOps.rebuild(mesh,triangles,sources);
      if (State.mode==='face' || State.mode==='vertex') Selection.clear(true);
      else if (State.mode==='sculpt') Helpers.showMask(mesh);
      History.push('symmetrize');
      status('Mirrored '+(sign>0?'+':'−')+axis.toUpperCase()+' · '+cuts.size+' edge cuts · '+triangles.length+' triangles.');
      return {triangles:triangles.length,cuts:cuts.size,removedCaps:caps.size,planar:seen.size};
    });
  }
  return {patch,inset,subdivide,analyse,issues,clean,symmetrize};
})();
window.Surface = Surface;
if (window.WebMaya) window.WebMaya.Surface=Surface;
