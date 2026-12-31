import {build} from 'esbuild';
import {readFileSync,writeFileSync} from 'node:fs';
import {icons} from 'lucide';
const read=file=>readFileSync('src/'+file,'utf8');
const required='menu undo-2 redo-2 file-box pencil search save upload chevron-down layers-3 ellipsis plus shapes import layers magnet grid-3x3 blend maximize minimize sliders-horizontal rotate-3d camera mouse mouse-pointer-2 box copy trash-2 rotate-ccw image-plus x scan-line diamond-plus video clapperboard cloud keyboard eye eye-off lightbulb box-select triangle right-triangle pentagon move move-3d rotate-3d rotate-cw scaling ruler focus frame crosshair brush vertices circle-dot git-fork square-dashed-mouse-pointer vector-square scan skip-back skip-forward step-forward step-back chevrons-left chevrons-right play pause square circle chevron-right check file-plus-2 folder-open download panel-left scissors clipboard refresh-ccw contrast palette move-diagonal axis-3d sun component file-image file-video file-code file-up file-down sliders-vertical blend combine circle-help cpu info axis-3d orbit scan-eye diamond-minus diamond plus-circle zoom-in waypoints undo redo globe settings-2 box icon pyramid triangle-right panels-top-left'.split(' ');
const svgs={};
for(const key of required){
 const name=key.replace(/(^|-)(.)/g,(s,_,ch)=>ch.toUpperCase());
 const node=icons[name];
 if(!node) continue;
 svgs[key]='<svg aria-hidden="true" class="svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+node[2].map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')+'</svg>';
}
const iconsCode='const sprites='+JSON.stringify(svgs)+'; function icon(key){return sprites[key]||sprites.box;}';
const core=read('editor.js').replace('// Expose the runtime',()=>read('animation.js')+'\n// Expose the runtime');
const code=[iconsCode,read('storage.js'),core,...['example.js','topology.js','stage.js','studio.js','export.js','startup.js'].map(read)].join('\n');
const js=await build({stdin:{contents:code,resolveDir:process.cwd(),sourcefile:'studio.js'},format:'iife',target:'es2022',minify:true,bundle:true,write:false,legalComments:'inline'});
const font=readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2').toString('base64');
const style=read('legacy.css')+read('studio.css').replace('INTER_FONT',font);
let html=read('interface.html');
for(const part of ['tools','render','palette']) html=html.replace('<!--'+part.toUpperCase()+'-->',()=>read(part+'.html'));
const notices=['webm-muxer','three','three-bvh-csg','three-mesh-bvh','three-subdivide','lucide','@fontsource-variable/inter'].map(n=>n+'\n'+readFileSync('node_modules/'+n+'/LICENSE','utf8')).join('\n\n');
html=html.replace('/*STYLES*/',()=>style).replace('/*CODE*/',()=>js.outputFiles[0].text.replace(/<\/script/ig,'<\\/script')).replace('</body>',()=>'<script type="text/plain" id="credits">'+notices+'</script>\n</body>');
writeFileSync('index.html',html);
console.log('Compiled single-file WebMaya,',Buffer.byteLength(html),'bytes.');
