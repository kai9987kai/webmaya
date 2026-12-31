window.Studio=Studio;window.Stage=Stage;Object.assign(window.WebMaya,{Studio,Stage,GeometryStore});
if (/^https?:$/.test(location.protocol))for(const id of ['og-image','twitter-image'])$(id).content=new URL('og.png',location.href).href;
Palette.init();
Editor.init().then(()=>{window.WebMaya.ready=true}).catch(err=>{
  console.error(err);
  $('boot').textContent='WebMaya could not initialise. Enable hardware acceleration or try a WebGL-capable browser. '+err.message;
  status('Unable to start 3D viewport.');
});
