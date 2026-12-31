"""End-to-end checks for the standalone WebMaya HTML.

Run npm run build, install Python Playwright and Chromium, then run npm run test:browser.
Pass an alternative standalone file with python tests/check.py /path/to/file.html.
No HTTP server, persisted browser profile or external network is used.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import traceback

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent.parent
READY = """() => !document.body.classList.contains('loading') &&
    !!window.WebMaya?.App.renderer && !!WebMaya.App.renderer.info.render.calls"""
PRELUDE = """
    const {App, State, THREE, Editor, Tools, History, Anim, Selection, Record, Sculpt,
           Display, Topo, Helpers, ProjectLimits, Palette} = window.WebMaya;
    const $=id=>document.getElementById(id);
    const check=(ok,reason)=>{ if(!ok) throw Error(reason+' · '+$('status-msg').textContent); };
    const near=(a,b,msg,eps=1e-5)=>check(Math.abs(a-b)<=eps,msg+' ('+a+' vs '+b+')');
    const fresh=(type='cube')=>{
      Anim.stop();
      Editor.newScene();
      Editor.setMode('object');
      check(App.objects.length===0,'Empty document');
      Editor.addPrimitive(type);
      const o=State.selection;
      check(o && App.objects.length===1 && !o.geometry.index,'Editable '+type);
      return o;
    };
"""


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def evaluate(page, body):
    return page.evaluate("() => {" + PRELUDE + body + "}")


def boot(page):
    page.wait_for_function(READY, timeout=60_000)
    page.evaluate("document.fonts.ready.then(()=>true)")


def desktop(page):
    return evaluate(page, """
        check(App.objects.length>4 && App.objects.every(o=>o.isMesh), 'Editable starter model');
        const l=$('left-panel').getBoundingClientRect(), r=$('right-panel').getBoundingClientRect();
        const vp=$('viewport').getBoundingClientRect(), cv=App.renderer.domElement.getBoundingClientRect();
        check(l.width>100 && r.width>100 && l.right<=vp.left+1 && r.left>=vp.right-1,'Desktop panels');
        check(cv.width>450 && cv.height>200 && Math.abs(cv.width-vp.width)<2,'Viewport dimensions');
        check(!$('left-panel').inert && !$('right-panel').inert,'Panel accessibility');
        check(!App.renderer.getContext().isContextLost(),'Live WebGL context');
        const c=document.createElement('canvas'); c.width=96; c.height=64;
        const ctx=c.getContext('2d'); ctx.drawImage(App.renderer.domElement,0,0,c.width,c.height);
        const colors=new Set(new Uint32Array(ctx.getImageData(0,0,c.width,c.height).data.buffer));
        check(colors.size>50,'Non-blank rendered model');
        return {modelParts:App.objects.length, sampledColors:colors.size, viewport:[cv.width,cv.height]};
    """)


def click_through(page):
    page.locator('#menubar button').first.click()
    page.locator('#menu').get_by_text('New scene',exact=True).click()
    page.get_by_role('button',name='Cube',exact=True).click()
    page.locator('#m-face').click()
    vp=page.locator('#viewport').bounding_box()
    page.mouse.click(vp['x']+vp['width']/2,vp['y']+vp['height']/2)
    evaluate(page,"check(State.selectedFaces.size===1,'Physical surface pick')")
    page.get_by_role('button',name='Select planar',exact=True).click()
    page.get_by_role('button',name='Inset region',exact=True).click()
    page.get_by_text('Extrude Region',exact=True).click()
    result=evaluate(page,"""
        const r=Surface.analyse();
        check(r.triangles===256 && r.issues===0,'UI region operation');
        near(r.volume,9.152,'UI volume');
        return {triangles:r.triangles,volume:r.volume};
    """)
    page.keyboard.press('Control+z')
    evaluate(page,"check(Surface.analyse()?.triangles===224,'Undo extrusion with selection retained')")
    page.locator('#m-object').click()
    page.locator('[data-tab=render]').click()
    page.locator('#grid-toggle').click()
    evaluate(page,"check(!App.grid.visible,'Grid off')")
    page.locator('#grid-toggle').click()
    page.locator('[data-tab=object]').click()
    return result


def history(page):
    return evaluate(page, """
        const o=fresh();
        $('obj-name').value='Fixture <em>plain text</em>'; Editor.renameSelection();
        check(!$('outliner').querySelector('em'),'Object name must be rendered as text');
        $('px').value='2.75'; $('rz').value='30'; $('sy').value='1.5'; Editor.applyTransformUI();
        near(o.position.x,2.75,'Inspector position'); near(o.rotation.z,Math.PI/6,'Degrees to radians');
        near(o.scale.y,1.5,'Inspector scale');
        $('sy').value='0'; Editor.applyTransformUI(); near(o.scale.y,1.5,'Reject zero scale');
        Editor.syncUI();
        $('mat-col').value='#aa2233'; Editor.updateMat(); Editor.commitMaterial(); Editor.materialPreset('metal');
        check(o.material.color.getHexString()==='aa2233' && o.material.metalness===1,'Material editor');
        Editor.duplicate();
        check(App.objects.length===2 && o.geometry!==State.selection.geometry,'Independent duplicate');
        Editor.undo(); check(App.objects.length===1,'Undo');
        Editor.redo(); check(App.objects.length===2,'Redo');
        const snapshot=History.snapshot();
        Editor.restoreState(snapshot);
        const restored=App.objects[0];
        check(restored.uuid===o.uuid && restored.material.color.getHexString()==='aa2233','Material round trip');
        near(restored.position.x,2.75,'Transform round trip');
        const legacy=JSON.parse(snapshot); legacy.version=4;
        legacy.objects.forEach((d,i)=>{ d.geo=App.objects[i].geometry.toJSON(); });
        Editor.restoreState(legacy);
        check(App.objects.length===2 && App.objects[0].name===o.name,'Legacy v6 object format');
        const live=App.objects[0];
        let refused=0;
        for (const change of [d=>d.scl[0]=0, d=>d.pos[2]=Infinity, d=>d.geo.data.attributes.position.array[0]=1e30]){
          const bad=structuredClone(legacy);
          change(bad.objects[1]);
          try { Editor.restoreState(bad); } catch { refused++; }
          check(App.objects.length===2 && App.objects[0]===live,'Reject invalid file before scene replacement');
        }
        check(refused===3 && !State.suppressHistory,'Transactional restore');
        return {invalidProjectsRejected:refused, snapshotBytes:new Blob([snapshot]).size};
    """)


def surfaces(page):
    return evaluate(page, """
        const o=fresh();
        Editor.setMode('face'); Selection.selectFace(o,0);
        check(Surface.patch(1)?.size===32,'Select one coplanar side');
        check(Surface.inset(20)?.boundary===16,'Single rim for a connected patch');
        Tools.extrudeFace(.5);
        const report=Surface.analyse();
        check(report.issues===0 && report.triangles===256,'Closed face extrusion');
        near(report.volume,9.28,'Extrusion volume');
        check(State.selectedFaces.size===32 && o.geometry.attributes.uv.count===768,'Retained caps and UVs');
        Selection.selectFace(o,0);
        check(Tools.subdivideFace()?.children.length===4 && Surface.analyse().issues===0,'Conforming subdivision');
        Editor.setMode('vertex'); Tools.selectNextVertex();
        const p=o.geometry.attributes.position, t=Topo.get(o.geometry);
        const ids=t.groups[t.groupOf[State.vertexIndex]], x=p.getX(ids[0]);
        check(App.transform.object===App.vertexHandle,'Shared vertex pivot attached');
        Tools.beginComponentDrag(); App.vertexHandle.position.x+=.25; Tools.commitComponentHandle();
        for(const id of ids) near(p.getX(id),x+.25,'Moved duplicate corners');
        Tools.cancelComponentDrag();
        for(const id of ids) near(p.getX(id),x,'Cancelled vertex drag');
        Tools.beginComponentDrag(); App.vertexHandle.position.x+=.125;
        Tools.commitComponentHandle(); Tools.endComponentDrag(); near(p.getX(ids[0]),x+.125,'Commit vertex');
        Editor.setMode('object'); check(App.transform.object!==App.vertexHandle,'Vertex pivot detached');
        return {volume:report.volume, triangles:report.triangles, sharedCorners:ids.length};
    """)


def sculpt(page):
    return evaluate(page, """
        const o=fresh('sphere'); Editor.setMode('sculpt');
        const geom=o.geometry, p=geom.attributes.position, t=Topo.get(geom);
        const center=new THREE.Vector3(1.35,0,0), radius=.43, axis=new THREE.Vector3(1,0,0);
        const original=t.groups.map(ids=>new THREE.Vector3().fromBufferAttribute(p,ids[0]));
        const expected=new Map();
        original.forEach((v,i)=>{const d=v.distanceTo(center); if(d<=radius) expected.set(i,d);});
        const actual=Sculpt.collect(o,center,radius);
        check(expected.size>3 && expected.size===actual.size,'BVH brush radius count');
        for(const [id,d] of expected) near(actual.get(id),d,'BVH group distance');
        const opts={mode:'draw', rLocal:radius, falloff:'linear', power:.1, hardExp:1, invert:false};
        check(Sculpt.applyAt(o,center,axis,opts),'Draw stroke');
        let moved=0;
        original.forEach((v,i)=>{
            const distance=v.distanceTo(new THREE.Vector3().fromBufferAttribute(p,t.groups[i][0]));
            near(distance,expected.has(i) ? .1*(1-expected.get(i)/radius):0,'Brush falloff and locality');
            if(distance>1e-6) moved++;
        });
        const closest=Array.from(expected).sort((a,b)=>a[1]-b[1])[0][0];
        const id=t.groups[closest][0], protectedPoint=new THREE.Vector3().fromBufferAttribute(p,id);
        Sculpt.paintMask(o,protectedPoint,opts); Sculpt.paintMask(o,protectedPoint,opts);
        Sculpt.applyAt(o,protectedPoint,axis,opts);
        near(new THREE.Vector3().fromBufferAttribute(p,id).distanceTo(protectedPoint),0,'Mask protects centre');
        Sculpt.endStroke(); App.dirtySinceStroke=false;
        Editor.restoreState(History.snapshot());
        near(App.objects[0].geometry.attributes.aMask.getX(id),1,'Mask persisted');
        check(moved===expected.size,'Moved exactly the brush footprint');
        return {weldedVertices:t.groups.length,moved};
    """)


def modifiers(page):
    return evaluate(page, """
        const o=fresh();
        Tools.addWireOverlay(); check(o.getObjectByName('wire_overlay'),'Wire overlay');
        const old=o.geometry.attributes.position.count;
        Tools.subdivideMesh();
        check(o.geometry.attributes.position.count>old,'Loop subdivision');
        $('deform-amt').value='45'; Tools.deform('twist'); Tools.noiseDisplace();
        ProjectLimits.validateGeometry(o.geometry);
        check(o.getObjectByName('wire_overlay'),'Wire overlay survived modifiers');
        const a=fresh(); Editor.addPrimitive('sphere');
        const b=State.selection; b.position.set(1.1,1.1,.12); Editor.select(a);
        Tools.startBoolean('subtract'); Tools.runBoolean(b);
        check(App.objects.length===1 && App.objects[0]===a,'CSG subtraction');
        const tris=ProjectLimits.validateGeometry(a.geometry)/3;
        check(tris>0 && tris!==192,'CSG changed the mesh');
        Editor.undo(); check(App.objects.length===2,'Undo CSG');
        Editor.redo(); check(App.objects.length===1,'Redo CSG');
        return {booleanTriangles:tris};
    """)


def viewport(page):
    return evaluate(page, """
        const o=fresh(); Editor.view('front'); Stage.frame(); App.camera.updateMatrixWorld();
        const h=Stage.height(); Stage.projection(true);
        check(App.camera.isOrthographicCamera && App.transform.camera===App.camera &&
            App.orbit.object===App.camera && App.composer.passes[0].camera===App.camera,'Orthographic camera handoff');
        near(Stage.height(),h,'Framing plane');
        Stage.bookmark(); Stage.projection(false); near(Stage.height(),h,'Back to perspective');
        const bounds=App.renderer.domElement.getBoundingClientRect();
        function screen(x) {
            const p=new THREE.Vector3(x,1,1).project(App.camera);
            return {clientX:bounds.x+(p.x+1)*bounds.width/2,clientY:bounds.y+(1-p.y)*bounds.height/2};
        }
        App.camera.updateMatrixWorld(); Stage.measure();
        Stage.measurePoint(screen(-.5)); Stage.measurePoint(screen(.5));
        check(Stage.points.length===2,'Pick two surface points');
        near(Stage.points[0].distanceTo(Stage.points[1]),1,'Measured world distance');
        Stage.stopMeasure();
        const original=o.material;
        for(const mode of ['wireframe','normals','matcap','xray','solid']){
            Display.set(mode); Stage.render();
            check(Display.mode===mode && o.material===original,'Non-destructive shading '+mode);
            check((mode==='solid')===!App.scene.overrideMaterial,'Override material '+mode);
        }
        Editor.setMode('face');
        const box={bounds,start:{x:0,y:0},current:{x:bounds.width,y:bounds.height},operation:'replace'};
        $('select-through').checked=false; Selection.applyMarquee(box);
        const front=State.selectedFaces.size;
        $('select-through').checked=true; Selection.applyMarquee(box);
        const through=State.selectedFaces.size;
        check(front>0 && front<through && through===192,'Visible and through selection: '+front+'/'+through);
        $('select-through').checked=false;
        Editor.setMode('object');
        return {visibleFaces:front,allFaces:through};
    """)


def animation(page):
    evaluate(page, """
        const o=fresh();
        Anim.setRange(100); Anim.goto(0); Anim.setEase('easeIn');
        Anim.recordKey(); App.camera.fov=40; Anim.recordCamKey();
        Anim.goto(24); o.position.x=8; o.rotation.y=Math.PI/2;
        Anim.recordKey(); App.camera.fov=80; Anim.recordCamKey();
        Anim.goto(12);
        near(o.position.x,1,'Cubic interpolation');
        near(o.rotation.y,Math.PI/16,'Spherical rotation interpolation');
        near(App.camera.fov,45,'Camera interpolation');
        Anim.jump('prev'); check(Anim.frame===0,'Previous key');
        Anim.jump('next'); check(Anim.frame===24,'Next key');
        Anim.selectKey(24,'camera'); Anim.copyKey(); Anim.goto(36); Anim.pasteKey();
        check(Anim.camTrack[36].fov===80,'Copy camera key');
        Anim.moveKey(36,24,'camera'); check(!!Anim.camTrack[36],'Occupied frame protection');
        Anim.goto(0); Anim.toggle();
        for(let n=0;n<60;n++) Anim.update(1/60);
        Anim.stop(); check(Anim.frame===24,'24 fps on 60 Hz clock');
        check($('key-container').children.length===5,'Two object keys and three camera keys');
    """)
    track = page.locator('#scrub-track').bounding_box()
    marker = page.locator('.keyframe.cam[data-frame="36"]').bounding_box()
    require(track and marker, 'Visible timeline with camera key')
    x, y = marker['x'] + marker['width']/2, marker['y'] + marker['height']/2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + track['width']*.12, y, steps=3)
    page.mouse.up()
    evaluate(page, """
        check(Anim.frame===48 && !!Anim.camTrack[48] && !Anim.camTrack[36],'Pointer-retimed camera key');
        Anim.goto(0);
        App.renderer.domElement.focus();
    """)
    page.keyboard.press("Control+k")
    page.locator("#cmdk-input").fill("Add Sphere")
    page.keyboard.press("Enter")
    return evaluate(page, """
        check(App.objects.length===2 && !$('cmdk').classList.contains('open'),'Command palette');
        Editor.undo(); Editor.select(App.objects[0]);
        check(!!Anim.camTrack[48] && !!State.selection.userData.anim[24],'Track round trip after undo');
        return {cameraKeys:Object.keys(Anim.camTrack), objectKeys:Object.keys(State.selection.userData.anim)};
    """)


def capture(page, command, directory, ext):
    with page.expect_download(timeout=60_000) as event:
        evaluate(page, command)
    item = event.value
    require(item.suggested_filename.lower().endswith('.'+ext), 'Download extension '+ext)
    path = directory / ('scene.'+ext)
    item.save_as(path)
    require(path.stat().st_size>32, 'Non-empty download '+ext)
    return path


def exports(page):
    evaluate(page, """
        const o=fresh(); o.name='Roundtrip';
        $('project').value='WebMaya test'; Anim.setEase('linear'); Anim.recordKey();
        Anim.goto(24); o.position.x=1; Anim.recordKey(); Anim.goto(8);
        Stage.bookmark();
    """)
    with tempfile.TemporaryDirectory() as td:
        downloads = {}
        for ext, command in {
            'webmaya':'Editor.saveProjectFile()', 'png':'Stage.png()', 'obj':'Editor.exportOBJ()',
            'stl':'Editor.exportSTL()', 'glb':'Editor.exportGLTF(true)', 'gltf':'Editor.exportGLTF(false)',
        }.items():
            downloads[ext] = capture(page, command, Path(td), ext)
        data = json.loads(downloads['webmaya'].read_text(encoding='utf-8'))
        require(len(data['objects'])==1 and data['settings']['frame']==8, 'Saved scene and playhead')
        require(downloads['png'].read_bytes().startswith(b'\x89PNG\r\n\x1a\n'), 'PNG signature')
        require(downloads['obj'].read_text(encoding='utf-8').count('\nf ')==192, 'OBJ face count')
        stl = downloads['stl'].read_bytes()
        require(struct.unpack_from('<I', stl, 80)[0]==192 and len(stl)==84+50*192, 'Binary STL records')
        glb = downloads['glb'].read_bytes()
        require(struct.unpack_from('<4sII',glb)==(b'glTF',2,len(glb)), 'Binary glTF header')
        gltf = json.loads(downloads['gltf'].read_text(encoding='utf-8'))
        require(gltf['meshes'] and len(gltf['animations'][0]['channels'])>=3, 'glTF mesh and animation channels')
        evaluate(page, 'Editor.newScene()')
        page.locator('#project-open').set_input_files(downloads['webmaya'])
        page.wait_for_function('() => WebMaya.App.objects.length===1')
        evaluate(page, """
            check(Anim.frame===8 && Stage.bookmarks.length===1,'Loaded playhead and bookmark');
            near(App.objects[0].position.x,1/3,'Loaded animated transform');
        """)
        for ext in ('obj','stl','glb','gltf'):
            evaluate(page,'Editor.newScene()')
            page.locator('#file-imp').set_input_files(downloads[ext])
            page.wait_for_function('() => WebMaya.App.objects.length>0')
            evaluate(page, """
                check(ProjectLimits.sceneCorners()===576,'Imported triangle count');
                ProjectLimits.validateGeometry(App.objects[0].geometry);
            """)
        return {ext:path.stat().st_size for ext,path in downloads.items()}


def video(page):
    enabled = evaluate(page, """
        fresh(); Anim.setRange(5); Turntable.set(true);
        return Record.supported() && MediaRecorder.isTypeSupported('video/webm');
    """)
    if not enabled:
        return 'SKIPPED · WebM unavailable'
    with tempfile.TemporaryDirectory() as td:
        movie = capture(page, 'Record.playblast()', Path(td), 'webm')
        require(movie.read_bytes().startswith(b'\x1aE\xdf\xa3'), 'WebM container signature')
        evaluate(page, """
           check(!Record.active && !Record.session,'Recorder finished');
           Record.playblast(); const tracks=Record.session.stream.getTracks();
           Record.cancel();
           check(tracks.every(t=>t.readyState==='ended'),'Recorder releases capture tracks');
           Turntable.set(false); Anim.setRange(100);
        """)
        return {'webmBytes':movie.stat().st_size}


def render_video(page):
    enabled=evaluate(page, """
        const o=fresh(); Anim.setRange(5);Anim.recordKey();
        Anim.goto(5);o.position.x=1.5;Anim.recordKey();Anim.goto(2);
        return !!window.VideoEncoder;
    """)
    if not enabled:
        return 'SKIPPED · WebCodecs unavailable'
    with tempfile.TemporaryDirectory() as td:
        movie = capture(page, 'Movie.export()', Path(td), 'webm')
        require(movie.read_bytes().startswith(b'\x1aE\xdf\xa3'),'Encoded movie container')
        result={'webmBytes':movie.stat().st_size}
        if shutil.which('ffprobe'):
            count=subprocess.check_output(['ffprobe','-v','error','-count_frames','-select_streams','v:0','-show_entries','stream=nb_read_frames','-of','csv=p=0',str(movie)],text=True)
            require(int(count.strip())==6,'Exported frame count')
            result['verifiedFrames']=int(count.strip())
        evaluate(page,"""
            check(Anim.frame===2 && !Movie.active,'Original frame restored');
            near(State.selection.position.x,.6,'Original mesh position restored');
        """)
        return result


def reload_autosave(page):
    evaluate(page, """
        const o=fresh('round'); o.name='Autosave fixture'; History.push('rename');
    """)
    page.wait_for_function("() => document.getElementById('autosave-msg').textContent.startsWith('Autosaved')")
    page.reload(wait_until='load',timeout=60_000)
    boot(page)
    return evaluate(page, """
        check(App.objects.length===1 && App.objects[0].name==='Autosave fixture','IndexedDB restoration');
        return {restored:App.objects[0].name};
    """)


def narrow(page):
    page.set_viewport_size({'width':390,'height':844})
    page.wait_for_function("() => document.getElementById('left-panel').inert && document.getElementById('right-panel').inert")
    for side, button in [('left', 'show-tools-btn'), ('right','show-inspector-btn')]:
        page.locator('#'+button).click()
        page.wait_for_function("""side => {
            const panel=document.getElementById(side+'-panel'),box=panel.getBoundingClientRect();
            return !panel.inert && box.left>=-1 && box.right<=innerWidth+1 && box.width>200;
        }""", arg=side)
        require(page.locator('#'+button).get_attribute('aria-expanded')=='true', side+' expanded state')
        page.evaluate('side=>Editor.togglePanel(side)',side)
        page.wait_for_function("side => document.getElementById(side+'-panel').inert",arg=side)
    return evaluate(page, """
        const r=App.renderer.domElement.getBoundingClientRect();
        check(r.left>=-1 && r.right<=innerWidth+1 && r.width>=270 && r.height>=160,'Narrow canvas bounds');
        return {viewport:[r.width,r.height]};
    """)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html',nargs='?',type=Path,default=ROOT/'index.html')
    parser.add_argument('--browser',default=os.getenv('CHROMIUM_PATH'))
    parser.add_argument('--skip-video',action='store_true')
    args = parser.parse_args()
    html = args.html.resolve(strict=True)
    print('Testing',html.name,'SHA256',hashlib.sha256(html.read_bytes()).hexdigest(),flush=True)
    tests = [desktop,click_through,history,surfaces,sculpt,modifiers,viewport,animation,exports]
    if not args.skip_video:
        tests.extend([video,render_video])
    tests.extend([reload_autosave,narrow])
    failed, errors, requests, skipped = [], [], [], []
    with sync_playwright() as pw:
        executable = args.browser or (pw.chromium.executable_path if Path(pw.chromium.executable_path).is_file() else shutil.which('chromium') or shutil.which('google-chrome'))
        browser = pw.chromium.launch(executable_path=executable, headless=True, args=[
            '--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader',
            '--disable-dev-shm-usage','--ignore-gpu-blocklist',
        ])
        try:
            print('Offline Chromium',browser.version,flush=True)
            context = browser.new_context(offline=True, accept_downloads=True, viewport={'width':1440,'height':900})
            page = context.new_page()
            page.set_default_timeout(45_000)
            page.on('dialog',lambda d: d.accept() if d.type=='confirm' else d.dismiss())
            page.on('pageerror',lambda e: errors.append(e.stack or str(e)))
            page.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
            page.on('request',lambda r: requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
            page.goto(html.as_uri(),wait_until='load',timeout=60_000)
            boot(page)
            for test in tests:
                try:
                    detail=test(page)
                    skip=str(detail).startswith('SKIPPED')
                    if skip:
                        skipped.append(test.__name__)
                    print('SKIP' if skip else 'PASS',test.__name__,json.dumps(detail,ensure_ascii=False),flush=True)
                except Exception:
                    failed.append(test.__name__)
                    print('FAIL',test.__name__,flush=True)
                    traceback.print_exc(limit=3)
                    try:
                        print('Status:',page.locator('#status-msg').text_content(timeout=2000),flush=True)
                    except Exception:
                        print('No status available',flush=True)
        finally:
            browser.close()
            for err in dict.fromkeys(errors):
                print('Browser error:',err[:1400],flush=True)
            if requests:
                print('Unexpected network requests:',requests,flush=True)
    print(f'{len(tests)-len(failed)-len(skipped)}/{len(tests)} suites passed, {len(skipped)} skipped, '
          f'{len(errors)} browser errors, {len(requests)} network requests')
    if failed or errors or requests:
        raise SystemExit(1)


if __name__=='__main__':
    main()
