const $ = id => document.getElementById(id);
const palette = {
  'epidermis':'#60badc','exodermis':'#ebd369','cortex':'#80ce87','endodermis':'#f2a160',
  'pericycle':'#b597e7','stele':'#64d4bb','xylem':'#f58283','phloem':'#e7ecf0',
  'root cap':'#ec8abe','unassigned':'#9ca9ab'
};
let project, image, raw, pixels, ids, selected, labels, original;
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const colorFor = name => palette[name.toLowerCase().replaceAll('_',' ')] || palette.unassigned;
const visibleName = name => name.replaceAll('_',' ');
const quote = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
function status(message, error=false) {
  $('status').textContent = message;
  $('status').classList.toggle('error',error);
}
function download(name, text) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
}
function validate(data) {
  const {width,height,runs,annotations,image} = data;
  if (data.format !== 'rootscope-review-v1' || !Number.isInteger(width) || !Number.isInteger(height) ||
      width < 1 || height < 1 || width*height > 12000000 || !Array.isArray(runs) || runs.length % 2 ||
      typeof image !== 'string' || !image.startsWith('data:image/png;base64,') || !Array.isArray(annotations)) {
    throw Error('Choose a supported RootScope project JSON.');
  }
  const result = new Uint32Array(width*height);
  const seen = new Set();
  let at = 0;
  for (let index=0; index<runs.length; index+=2) {
    const id = runs[index], length = runs[index+1];
    if (!Number.isInteger(id) || id<0 || id>4294967295 ||
        !Number.isInteger(length) || length<1 || at+length>result.length) throw Error('Invalid mask run.');
    result.fill(id,at,at+length);
    if (id) seen.add(id);
    at += length;
  }
  if (at!==result.length || !seen.size) throw Error('Mask size does not match the project or has no cells.');
  const byId = new Map();
  for (const item of annotations) {
    if (!seen.has(item.id) || byId.has(item.id) || typeof item.type!=='string') {
      throw Error('Mask and prediction IDs do not match.');
    }
    byId.set(item.id,item.type.trim() || 'unassigned');
  }
  if (byId.size!==seen.size) throw Error('Some mask IDs are missing their predictions.');
  return {result,seen,byId};
}
async function open(data) {
  const {result,seen,byId} = validate(data);
  const nextImage = new Image();
  nextImage.src = data.image;
  await nextImage.decode();
  if (nextImage.naturalWidth!==data.width || nextImage.naturalHeight!==data.height) {
    throw Error('Raw image and mask dimensions do not match.');
  }
  project=data; image=nextImage; pixels=result; ids=seen; original=byId;
  labels=new Map(original); selected=0;
  canvas.width=data.width; canvas.height=data.height;
  $('empty').hidden=true; canvas.style.display='block';
  ctx.drawImage(image,0,0);
  raw=ctx.getImageData(0,0,data.width,data.height);
  $('sample').textContent=data.name || 'Root section';
  $('source').textContent=data.source || 'Imported mask and cell predictions';
  $('count').textContent=ids.size;
  $('dimensions').textContent=data.width+' × '+data.height+' px';
  $('export').disabled=false;
  $('cell').value='';
  const names = [...new Set([...Object.keys(palette),...original.values()])];
  $('kind').replaceChildren(...names.map(name => new Option(visibleName(name),name)));
  choose(0);
  status('Project opened.');
}
function draw() {
  if (!project) return;
  const width = project.width;
  const mode = $('view').value;
  const alpha = Number($('opacity').value)/100;
  $('opacity').disabled = mode!=='overlay';
  const frame = ctx.createImageData(width,project.height);
  const colors = new Map([...labels].map(([id,name]) => {
    const h=colorFor(name).slice(1);
    return [id,[0,2,4].map(i => Number.parseInt(h.slice(i,i+2),16))];
  }));
  for (let i=0; i<pixels.length; i++) {
    const id=pixels[i], j=i*4, rgb=colors.get(id);
    const edge = id && (i%width===0 || i%width===width-1 || pixels[i-1]!==id ||
        pixels[i+1]!==id || pixels[i-width]!==id || pixels[i+width]!==id);
    for (let c=0;c<3;c++) {
      let base=raw.data[j+c];
      if (mode==='mask') base=rgb ? (edge ? rgb[c] : .65*rgb[c]) : 12;
      if (mode==='overlay' && rgb) {
        const mix=edge ? Math.min(1,alpha*1.6) : alpha*.55;
        base=base*(1-mix)+rgb[c]*mix;
      }
      frame.data[j+c]=(selected && id===selected && edge) ? (c===2 ? 101 : 255) : base;
    }
    frame.data[j+3]=255;
  }
  ctx.putImageData(frame,0,0);
}
function choose(id) {
  selected=id;
  if (id) $('cell').value=id;
  $('selection').textContent=id ? 'Cell '+id : 'Select a cell in the image.';
  $('original').textContent=id ? visibleName(original.get(id)) : '—';
  $('kind').disabled=$('apply').disabled=$('revert').disabled=!id;
  if (id) $('kind').value=labels.get(id);
  $('edited').textContent=[...labels].filter(([key,value]) => value!==original.get(key)).length;
  draw();
}
for (const [name,color] of Object.entries(palette)) {
  const key=document.createElement('div'), swatch=document.createElement('i');
  key.className='key'; swatch.style.background=color;
  key.append(swatch,name); $('legend').append(key);
}
$('file').addEventListener('change',async e=>{
  const file=e.target.files[0];
  if (!file) return;
  try { await open(JSON.parse(await file.text())); }
  catch (error) { status(error.message,true); }
  e.target.value='';
});
$('demo').onclick=async ()=>{
  try {
    const res=await fetch('./demo.json');
    if (!res.ok) throw Error('Could not load the demo.');
    await open(await res.json());
  } catch (error) { status(error.message,true); }
};
canvas.addEventListener('click',e=>{
  const box=canvas.getBoundingClientRect();
  const x=Math.floor((e.clientX-box.left)*canvas.width/box.width);
  const y=Math.floor((e.clientY-box.top)*canvas.height/box.height);
  choose(pixels[y*canvas.width+x] || 0);
});
$('jump').onsubmit=e=>{
  e.preventDefault();
  const id=Number($('cell').value);
  if (ids?.has(id)) { choose(id); status(''); }
  else status('This cell ID is not in the open mask.',true);
};
$('apply').onclick=()=>{
  labels.set(selected,$('kind').value);
  choose(selected); status('Label applied to cell '+selected+'.');
};
$('revert').onclick=()=>{
  labels.set(selected,original.get(selected));
  choose(selected); status('Original label restored for cell '+selected+'.');
};
$('view').onchange=draw;
$('opacity').oninput=draw;
$('export').onclick=()=>{
  const rows = [['cell_id','original_cell_type','reviewed_cell_type','edited']];
  for (const [id,before] of [...original].sort(([a],[b])=>a-b)) {
    const after=labels.get(id);
    rows.push([id,before,after,before!==after]);
  }
  const basename=(project.name || 'rootscope').replace(/[^a-zA-Z0-9_-]+/g,'_');
  download(basename+'_reviewed_annotations.csv',rows.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n');
  status('Annotations downloaded.');
};
$('demo').click();
