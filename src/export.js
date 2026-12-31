// One timestamped encode per frame. Does not depend on interactive display speed.
// Keep copies of camera and object transforms so scene and
// playhead remain unchanged even if the encoder fails or the user cancels.
import {Muxer,ArrayBufferTarget} from 'webm-muxer';
const Movie={
  active:false, cancel:false,
  async export(){
    if(this.active||Record.active||App.sculpting||App.transform.dragging)return status('Finish the active operation first.');
    if(!window.VideoEncoder||!window.VideoFrame)return status('Frame export needs WebCodecs. Use Playblast for live recording.');
    const fps=Anim.fps(),frames=Anim.maxFrame+1,canvas=App.renderer.domElement;
    if(frames/fps>360) return status('For videos over six minutes use Playblast or reduce the frame range.');
    const width=canvas.width-canvas.width%2,height=canvas.height-canvas.height%2;
    const opts={codec:'vp8',width,height,framerate:fps,bitrate:Math.min(16000000,Math.max(1000000,width*height*fps*.34)),latencyMode:'quality'};
    const config=await VideoEncoder.isConfigSupported(opts).catch(()=>null);
    if(!config?.supported)return status('VP8 encoding unavailable. Try a smaller viewport or use Playblast.');
    if(this.active)return;
    const mux=new Muxer({target:new ArrayBufferTarget(),video:{codec:'V_VP8',width,height,frameRate:fps}});
    const screen=document.createElement('canvas');screen.width=width;screen.height=height;
    const ctx=screen.getContext('2d',{alpha:false});
    const state={camera:App.camera.clone(),target:App.orbit.target.clone(),turntable:Turntable.on,playing:Anim.playing,
      transforms:App.objects.map(o=>[o,o.position.clone(),o.quaternion.clone(),o.scale.clone()])};
    const ui=Studio.sheet('Render animation');
    const readout=el('p','','Starting video encoder…'),progress=el('progress');progress.max=frames;progress.value=0;
    const abort=()=>{this.cancel=true};
    ui.append(readout,progress,button('x','Cancel export',abort,'btn',true));$('sheet').onclose=abort;
    let encoder,failure,count=0;
    Anim.stop();Turntable.set(false);this.active=true;this.cancel=false;
    try{
      encoder=new VideoEncoder({
        output:(chunk,metadata)=>{try{mux.addVideoChunk(chunk,metadata);count++}catch(err){failure=err}},
        error:e=>{failure=e}
      });
      encoder.configure(opts);
      const t=state.target;
      for(let i=0;i<frames;i++){
        if(this.cancel||!$('sheet').open)break;
        if(failure)throw failure;
        if(canvas.width-width>1 || canvas.height-height>1 || canvas.width<width||canvas.height<height)throw Error('Viewport resized. Please restart export.');
        for(const o of App.objects)Anim.evaluate(o,i);
        Anim.evaluateCam(i);
        if(!Object.keys(Anim.camTrack).length && state.turntable){
          const angle=THREE.MathUtils.degToRad(-Turntable.speed*i/fps);
          App.camera.position.copy(state.camera.position).sub(t).applyAxisAngle(new THREE.Vector3(0,1,0),angle).add(t);
        }
        App.camera.lookAt(App.orbit.target);
        Record.draw(()=>Stage.render(),true);
        ctx.drawImage(canvas,0,0,width,height);
        const frame=new VideoFrame(screen,{timestamp:Math.round(1e6*i/fps),duration:Math.round(1e6/fps)});
        try{encoder.encode(frame,{keyFrame:i%Math.ceil(fps*2)===0})}finally{frame.close()}
        progress.value=i+1;readout.textContent='Frame '+(i+1)+' of '+frames+' · '+width+' × '+height+' · '+fps+' fps';
        if(encoder.encodeQueueSize>6)await encoder.flush();
        if(i%3===0)await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(!this.cancel)await encoder.flush();
      if(this.cancel||!$('sheet').open)return status('Video export cancelled.');
      if(failure)throw failure;
      if(count!==frames)throw Error('Encoded '+count+' of '+frames+' frames.');
      mux.finalize();
      download(new Blob([mux.target.buffer],{type:'video/webm'}),Studio.filename()+'-animation.webm');
      status('Rendered '+frames+' frames to WebM.');
    }catch(e){status('Animation export failed. '+e.message)}
    finally{
      if(encoder && encoder.state!=='closed')encoder.close();
      for(const [o,p,q,s] of state.transforms){o.position.copy(p);o.quaternion.copy(q);o.scale.copy(s);o.updateMatrixWorld(true)}
      App.camera.copy(state.camera);App.orbit.target.copy(state.target);
      Turntable.on=state.turntable;$('turntable').checked=state.turntable;
      $('sheet').onclose=null;$('sheet').close();this.active=false;
      App.clock.getDelta();if(state.playing)Anim.toggle();Stage.paint();Editor.syncUI();
    }
  }
};
window.Movie=Movie;
