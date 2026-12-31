// Geometry in undo/autosave uses little-endian typed bytes. Attribute versions are
// Three's dirty flags, so transform, lighting and animation edits reuse the strings.
// An exported .webmaya can still use ordinary Three numerical arrays via portable().
const GeometryStore = (() => {
  const cache = new WeakMap(), encoding = 'wm7-le-base64';
  const types = { Float32Array, Float64Array, Uint32Array, Int32Array, Uint16Array, Int16Array, Uint8Array, Uint8ClampedArray, Int8Array };
  const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  const limit = () => typeof ProjectLimits === 'undefined' ? 1200000 : ProjectLimits.maxCornersPerMesh;
  const check = (ok,detail) => { if (!ok) throw new Error('Invalid geometry ' + detail + '.'); };
  const nameOK = name => typeof name==='string' && name.length>0 && name.length<=256 &&
    name!=='prototype' && !Object.hasOwn(Object.prototype,name) && !/[\x00-\x1f]/.test(name);
  const getType = key => {
    check(typeof key==='string' && Object.hasOwn(types,key),'array type');
    return types[key];
  };
  const checkLayout = (count,size) => {
    check(Number.isInteger(count) && count>=0 && count<=limit(),'attribute length');
    check(Number.isInteger(size) && size>=1 && size<=16,'attribute size');
  };
  function swap(bytes,width) {
    if (!littleEndian && width>1) {
      bytes = bytes.slice();
      for (let i=0; i<bytes.length; i+=width) bytes.subarray(i,i+width).reverse();
    }
    return bytes;
  }
  function encode(array) {
    const bytes = swap(new Uint8Array(array.buffer,array.byteOffset,array.byteLength),array.BYTES_PER_ELEMENT);
    if (bytes.toBase64) return bytes.toBase64();
    // The chunk length is divisible by 3. Only the last chunk can need padding.
    const parts = [], chunk = 24576;
    for (let i=0; i<bytes.length; i+=chunk)
      parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+chunk))));
    return parts.join('');
  }
  function decode(a) {
    const Type = getType(a.type);
    checkLayout(a.count,a.itemSize);
    const expected = a.count*a.itemSize*Type.BYTES_PER_ELEMENT, s=a.array;
    check(typeof s==='string' && s.length===4*Math.ceil(expected/3),'packed byte length');
    let bytes;
    if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(s,{lastChunkHandling:'strict'});
    else {
      bytes=new Uint8Array(expected);
      let cursor=0;
      for (let i=0; i<s.length; i+=32768) {
        const raw = atob(s.slice(i,i+32768));
        for (let j=0; j<raw.length; j++) bytes[cursor++]=raw.charCodeAt(j);
      }
      check(cursor===expected,'decoded byte length');
    }
    check(bytes.length===expected,'decoded byte length');
    bytes=swap(bytes,Type.BYTES_PER_ELEMENT);
    return new Type(bytes.buffer,bytes.byteOffset,a.count*a.itemSize);
  }
  function packAttribute(a) {
    const source = a.isInterleavedBufferAttribute ? a.data : a;
    const {array, version}=source, {itemSize,count,normalized}=a;
    checkLayout(count,itemSize);
    const type=array.constructor.name, Type=getType(type);
    const stride=source.stride??itemSize, offset=a.offset??0;
    check(Number.isInteger(stride) && Number.isInteger(offset) && offset>=0 &&
      offset+itemSize<=stride && count*stride===array.length,'attribute stride');
    const last=cache.get(a);
    let payload;
    if (last && last.array===array && last.version===version && last.stride===stride &&
        last.offset===offset && last.size===itemSize) {
      payload=last.payload;
    } else {
      // Convert interleaved attributes to standalone storage. Preserve raw integer
      // components, including the signed normalized minimum and unused UV seams.
      let contiguous=array;
      if (stride!==itemSize) {
        contiguous = new Type(count*itemSize);
        for (let i=0; i<count; i++) for (let c=0; c<itemSize; c++)
          contiguous[i*itemSize+c]=array[i*stride+offset+c];
      }
      payload=encode(contiguous);
      cache.set(a,{array,version,stride,offset,size:itemSize,payload});
    }
    const record={type,itemSize,count,normalized:!!normalized,array:payload};
    if (a.name) record.name=a.name;
    if (source.usage!==undefined && source.usage!==THREE.StaticDrawUsage) record.usage=source.usage;
    if (a.gpuType===THREE.IntType) record.gpuType=a.gpuType;
    if (a.isFloat16BufferAttribute) record.halfFloat=true;
    if (a.isInstancedBufferAttribute) Object.assign(record,{isInstancedBufferAttribute:true,meshPerAttribute:a.meshPerAttribute});
    return record;
  }
  function pack(g) {
    const data={attributes:{}}, json={type:'BufferGeometry',encoding,uuid:g.uuid,data};
    if (g.name) json.name=g.name;
    if (g.userData && Object.keys(g.userData).length) json.userData=g.userData;
    if (g.index) data.index=packAttribute(g.index);
    for (const [name,a] of Object.entries(g.attributes)) {
      check(nameOK(name),'attribute name');
      data.attributes[name]=packAttribute(a);
    }
    for (const [name,list] of Object.entries(g.morphAttributes||{})) {
      check(nameOK(name),'morph name');
      data.morphAttributes??={};
      data.morphAttributes[name]=list.map(packAttribute);
      data.morphTargetsRelative=!!g.morphTargetsRelative;
    }
    if (g.groups?.length) data.groups=g.groups.map(({start,count,materialIndex})=>({start,count,materialIndex}));
    if (g.drawRange.start!==0 || g.drawRange.count!==Infinity)
      data.drawRange={start:g.drawRange.start,count:g.drawRange.count===Infinity ? null : g.drawRange.count};
    return json;
  }

  function unpack(json,loader) {
    // Legacy THREE.IcosahedronGeometry was already non-indexed, so v6 could
    // write construction parameters instead of the usual BufferGeometry data.
    if (!json?.data && json?.type==='IcosahedronGeometry') {
      const radius=json.radius??1,detail=json.detail??0;
      check(Number.isFinite(radius) && Number.isInteger(detail) && detail>=0 &&
        60*(detail+1)**2<=limit(),'icosahedron');
      return new THREE.IcosahedronGeometry(radius,detail);
    }
    const data=json?.data, packed=json?.encoding===encoding;
    check((packed || json?.encoding===undefined) && data?.attributes?.position,'header');
    const g=new THREE.BufferGeometry(), shared=new Map();
    let n;
    function attribute(a,index=false) {
      check(a && typeof a==='object','attribute');
      const size=a.itemSize??(index?1:undefined);
      let array, stride=size, offset=0;
      if (packed) {
        array=decode(a);
      } else if (a.isInterleavedBufferAttribute) {
        // Legacy Three JSON stores interleaved buffers as arrays of Uint32 words.
        check(nameOK(a.data) && Object.hasOwn(data.interleavedBuffers||{},a.data),'interleaved reference');
        const b=data.interleavedBuffers[a.data];
        check(nameOK(b?.buffer) && Object.hasOwn(data.arrayBuffers||{},b.buffer),'buffer reference');
        const Type=getType(b.type), words=data.arrayBuffers[b.buffer];
        stride=b.stride; offset=a.offset;
        check(Number.isInteger(stride) && Number.isInteger(offset) && offset>=0 && offset+size<=stride && stride<=256,'interleaved stride');
        check(Array.isArray(words),'interleaved words');
        checkLayout(words.length*4/(stride*Type.BYTES_PER_ELEMENT),size);
        if (!shared.has(b.buffer)) {
          check(words.every(x=>Number.isInteger(x) && x>=0 && x<=4294967295),'interleaved words');
          shared.set(b.buffer,new Uint32Array(words).buffer);
        }
        const interleaved=new Type(shared.get(b.buffer));
        array=new Type(interleaved.length/stride*size);
        for (let i=0,j=0; i<interleaved.length; i+=stride)
          for (let c=0; c<size; c++) array[j++]=interleaved[i+offset+c];
      } else {
        const Type=getType(a.type);
        check(Array.isArray(a.array),'attribute array');
        checkLayout(a.array.length/size,size);
        array=new Type(a.array.length);
        const integral = Type!==Float32Array && Type!==Float64Array;
        for (let i=0;i<array.length;i++) {
          const value=a.array[i];
          array[i]=value;
          check(Number.isFinite(value) && Number.isFinite(array[i]) && (!integral || array[i]===value),'attribute value');
        }
      }
      checkLayout(array.length/size,size);
      check(a.normalized===undefined || typeof a.normalized==='boolean','normalization flag');
      if (index) {
        check(size===1 && !a.normalized && (array instanceof Uint8Array || array instanceof Uint16Array ||
          array instanceof Uint32Array) && array.length%3===0,'index layout');
        for (let i=0;i<array.length;i++) check(array[i]<n,'index reference');
      } else if (n!==undefined) check(array.length===n*size,'attribute count');
      let attr;
      if (a.halfFloat) {
        check(array instanceof Uint16Array,'half-float storage');
        attr=new THREE.Float16BufferAttribute(array,size,!!a.normalized);
      } else if (a.isInstancedBufferAttribute) {
        check(Number.isSafeInteger(a.meshPerAttribute??1) && (a.meshPerAttribute??1)>0,'instance stride');
        attr=new THREE.InstancedBufferAttribute(array,size,!!a.normalized,a.meshPerAttribute??1);
      } else attr=new THREE.BufferAttribute(array,size,!!a.normalized);
      if (typeof a.name==='string') attr.name=a.name;
      if (Number.isInteger(a.usage)) attr.setUsage(a.usage);
      if (a.gpuType===THREE.IntType) attr.gpuType=a.gpuType;
      return attr;
    }
    check(data.attributes.position.itemSize===3,'position width');
    const pos=attribute(data.attributes.position);
    n=pos.count;
    g.setAttribute('position',pos);
    if (data.index!==undefined) g.setIndex(attribute(data.index,true));
    else check(n%3===0,'triangle count');
    for (const [name,a] of Object.entries(data.attributes)) {
      check(nameOK(name),'attribute name');
      if (name!=='position') g.setAttribute(name,attribute(a));
    }
    for (const [name,list] of Object.entries(data.morphAttributes||{})) {
      check(nameOK(name) && Array.isArray(list),'morph attribute');
      g.morphAttributes[name]=list.map(a=>attribute(a));
    }
    g.morphTargetsRelative=!!data.morphTargetsRelative;
    const groups=data.groups || data.drawcalls || data.offsets || [];
    check(Array.isArray(groups),'groups');
    for (const group of groups) {
      const {start,count,materialIndex=0}=group;
      check([start,count,materialIndex].every(x=>Number.isSafeInteger(x)&&x>=0),'group range');
      g.addGroup(start,count,materialIndex);
    }
    if (data.drawRange) {
      const {start,count}=data.drawRange;
      check(Number.isSafeInteger(start) && start>=0 && (count===null || (Number.isSafeInteger(count)&&count>=0)),'draw range');
      g.setDrawRange(start,count??Infinity);
    }
    if (typeof json.uuid==='string' && json.uuid.length<=64) g.uuid=json.uuid;
    if (typeof json.name==='string') g.name=json.name;
    if (json.userData && typeof json.userData==='object') g.userData=json.userData;
    return g; // Editor validates all attribute values, then recomputes bounds.
  }

  function portable(snapshot) {
    const project=JSON.parse(snapshot);
    for (const {geo} of (Array.isArray(project)?project:project.objects)) {
      if (geo?.encoding!==encoding) continue;
      const data=geo.data;
      function expand(a) {
        const typed=decode(a);
        a.array=Array.from(typed);
        delete a.count;
      }
      if (data.index) expand(data.index);
      Object.values(data.attributes).forEach(expand);
      Object.values(data.morphAttributes||{}).forEach(list=>list.forEach(expand));
      delete geo.encoding;
    }
    return JSON.stringify(project);
  }
  return {pack,unpack,portable};
})();
