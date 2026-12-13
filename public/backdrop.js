import {smartCutout} from './smart-cutout.js'
const canvas = (w,h) => Object.assign(document.createElement('canvas'),{width:w,height:h})
const defaults = () => ({kind:'palms', x:.5,y:.5,scale:100,opacity:16,style:'original',top:true})
function palms() {
  const c = canvas(600,1100), g = c.getContext('2d')
  g.fillStyle = '#15102b'
  function tree(x,y,size) {
    g.save()
    g.translate(x,y)
    g.scale(size,Math.abs(size))
    g.fill(new Path2D('M-5 0 Q-32 285 135 880 L198 880 Q-21 280 6 0Z'))
    for (const side of [-1,1]) for(let j=0;j<5;j++) {
      g.save()
      g.scale(side,1)
      g.rotate(-1.36+j*.54+side*.12)
      const n=220+j*19
      for(let i=0;i<n;i+=4){
        const t=i/n, y=200*t*t-134*t, l=60*Math.sin(Math.PI*t)**.6
        g.beginPath()
        g.moveTo(i,y-4)
        g.quadraticCurveTo(i+l*.6,y+l*.2,i+l*.66,y+l*(.82+.18*Math.cos(i)))
        g.lineTo(i+7,y+2)
        g.lineTo(i+15,y-l*.23)
        g.fill()
      }
      g.restore()
    }
    g.restore()
  }
  tree(535,370,1.12)
  tree(58,660,-.73)
  return c
}
function processImage(base,style) {
  if(style==='original') return base
  const c=canvas(base.width,base.height), g=c.getContext('2d')
  g.filter='grayscale(1)'
  g.drawImage(base,0,0)
  if(style==='mono') return c
  const image=g.getImageData(0,0,c.width,c.height), d=image.data, src=d.slice()
  const stride=c.width*4
  for(let i=stride+4;i<d.length-stride-4;i+=4){
    let edge=0
    for(const j of [i-4,i+4,i-stride,i+stride]){
      edge=Math.max(edge,Math.abs(src[i+3]-src[j+3]),Math.abs(src[i]-src[j]))
    }
    d[i]=d[i+1]=d[i+2]=20
    d[i+3]=Math.min(255,Math.max(0,edge-10)*5)*src[i+3]/255
  }
  g.putImageData(image,0,0)
  return c
}

// Remove only the connected region around the sampled background.
function removeColor(c,x,y,tolerance){
  const w=c.width,h=c.height,g=c.getContext('2d')
  if(x<0||y<0||x>=w||y>=h) return
  const image=g.getImageData(0,0,w,h), d=image.data, start=y*w+x
  const [r,b,v]=d.slice(start*4,start*4+3)
  const queue=new Uint32Array(w*h)
  let head=0,tail=0
  function visit(p){
    const i=p*4
    if(!d[i+3]||Math.max(Math.abs(d[i]-r),Math.abs(d[i+1]-b),Math.abs(d[i+2]-v))>tolerance) return
    d[i+3]=0
    queue[tail++]=p
  }
  visit(start)
  while(head<tail){
    const p=queue[head++]
    if(p%w) visit(p-1)
    if(p%w<w-1) visit(p+1)
    if(p>=w) visit(p-w)
    if(p<w*(h-1)) visit(p+w)
  }
  g.putImageData(image,0,0)
}

function render(c,img,o) {
  const w=c.width,h=c.height,g=c.getContext('2d')
  g.clearRect(0,0,w,h)
  if(!img||o.kind==='none') return
  const k=Math.min(w/img.width,h/img.height)*o.scale/100
  const x=w*o.x-img.width*k/2,y=h*o.y-img.height*k/2
  g.save()
  g.save()
  g.translate(x + (o.flipX ? img.width*k : 0),y + (o.flipY ? img.height*k : 0))
  g.scale(o.flipX ? -1 : 1,o.flipY ? -1 : 1)
  g.drawImage(img,0,0,img.width*k,img.height*k)
  g.restore()
  g.globalCompositeOperation='destination-in'
  for(const [side,a,b,u,v] of [['top',0,0,0,h/4],['bottom',0,h,0,h*.75],['left',0,0,w/4,0],['right',w,0,w*.75,0]]){
    if(!o[side]) continue
    const fade=g.createLinearGradient(a,b,u,v)
    fade.addColorStop(0,'transparent')
    fade.addColorStop(1,'black')
    g.fillStyle=fade
    g.fillRect(0,0,w,h)
  }
  g.restore()
  return {x,y,k}
}

export async function initBackdrop(db,get,set) {
  const mode=document.querySelector('#brightness')
  mode.value=get('atlas.brightness')||'classic'
  mode.onchange=()=>{
    document.documentElement.dataset.mode=mode.value
    set('atlas.brightness',mode.value)
  }
  mode.onchange()
  const sidebar=document.querySelector('#atlas-sidebar'), layer=canvas(600,1100)
  layer.id='filter-background'
  layer.setAttribute('aria-hidden','true')
  sidebar.prepend(layer)
  const key='atlas.sidebar.background', trees=palms()
  let saved=defaults(), custom, pristine, display=trees
  async function fromBlob(blob) {
    const bmp=await createImageBitmap(blob)
    const image=canvas(bmp.width,bmp.height)
    image.getContext('2d').drawImage(bmp,0,0)
    bmp.close()
    return image
  }
  function refresh(){
    layer.height=Math.round(600*sidebar.clientHeight/(sidebar.clientWidth||390))||1100
    layer.dataset.art=saved.kind
    layer.style.opacity=saved.opacity/100
    render(layer,display,saved)
  }
  new ResizeObserver(refresh).observe(sidebar)
  try {
    const data=await db('progress','readonly',store=>store.get(key))
    if(data?.picture){
      custom=await fromBlob(data.picture)
      pristine=data.original ? await fromBlob(data.original) : custom
    }
    if(data) saved=data.options
    display=processImage(saved.kind==='custom'?custom:trees,saved.style)
  } catch { saved=defaults() }
  refresh()
  document.querySelector('#backdrop-open').onclick=()=>{
    const dialog=document.createElement('dialog')
    dialog.id='backdrop-editor'
    dialog.innerHTML=`<h2>Фон фильтра</h2><div class="bg-columns"><div class="bg-stage"></div>
    <div class="bg-options">
      <select name="kind" aria-label="Фон"><option value="palms">Пальмы</option><option value="none">Без изображения</option><option value="custom">Своё изображение</option></select>
      <button id="bg-upload">Загрузить изображение…</button><input hidden type="file" accept="image/png,image/webp,image/jpeg">
      <select name="style" aria-label="Стиль"><option value="original">Оригинал</option><option value="mono">Чёрно-белый</option><option value="outline">Только контур</option></select>
      <label>Размер <output></output><input name="scale" type="range" min="10" max="400"></label>
      <label>Непрозрачность <output></output><input name="opacity" type="range" min="0" max="100"></label>
      <fieldset><legend>Затухание</legend><label><input type="checkbox" name="top">Сверху</label><label><input type="checkbox" name="bottom">Снизу</label><label><input type="checkbox" name="left">Слева</label><label><input type="checkbox" name="right">Справа</label></fieldset>
      <div class="bg-flips"><button id="bg-flip-x" title="Отразить по горизонтали">↔ Гориз.</button><button id="bg-flip-y" title="Отразить по вертикали">↕ Верт.</button></div>
      <div class="bg-brush"><select id="bg-tool" aria-label="Инструмент"><option value="move">Перемещение</option><option value="erase">Ластик</option><option value="restore">Кисть восстановления</option></select>
      <label>Размер кисти <output>20</output><input id="bg-diameter" type="range" min="1" max="100" value="20"></label></div>
      <button id="bg-smart">Умное удаление фона</button><label><input type="checkbox" id="bg-erase"> Удалить фон по щелчку</label>
      <label>Допуск <output></output><input name="tolerance" type="range" min="0" max="150" value="38"></label>
      <button id="bg-center">По центру</button>
      <button id="bg-reset">Сбросить правки</button>
      <small>Края притягиваются к рамке. Удерживайте Alt для точного перемещения.</small>
      <span role="alert"></span>
    </div></div><footer><button id="bg-cancel">Отмена</button><button id="bg-apply">Применить</button></footer>`
    document.body.append(dialog)
    const q=s=>dialog.querySelector(s), preview=canvas(600,layer.height)
    q('.bg-stage').append(preview)
    const file=q('[type=file]'), erase=q('#bg-erase'), error=q('[role=alert]')
    const tool=q('#bg-tool'), diameter=q('#bg-diameter')
    const cursor=document.createElement('i')
    cursor.className='brush-cursor'
    cursor.hidden=true
    q('.bg-stage').append(cursor)
    let o={...saved}, original=pristine, edited=custom, base, processed, frame, drag, dirty=false
    const brushing=()=>tool.value!=='move'
    function flip(axis){
      o[axis]=!o[axis]
      paint()
    }
    q('#bg-flip-x').onclick=()=>flip('flipX')
    q('#bg-flip-y').onclick=()=>flip('flipY')
    function paint(){
      preview.dataset.art=o.kind
      preview.style.opacity=erase.checked||brushing()?1:o.opacity/100
      preview.style.cursor=erase.checked||brushing()?'crosshair':'move'
      diameter.disabled=!brushing()
      diameter.previousElementSibling.value=diameter.value
      q('#bg-flip-x').setAttribute('aria-pressed',String(!!o.flipX))
      q('#bg-flip-y').setAttribute('aria-pressed',String(!!o.flipY))
      frame=render(preview,brushing() || erase.checked ? base : processed,
        brushing() || erase.checked ? {...o,left:false,right:false,top:false,bottom:false} : o)
    }
    function rebuild(){
      processed=processImage(base,o.style)
      paint()
    }
    function reset(){
      const source=o.kind==='custom'?edited:trees
      dirty=false
      tool.value='move'
      q('#bg-smart').disabled=tool.disabled=o.kind!=='custom'
      cursor.hidden=true
      base=canvas(source.width,source.height)
      base.getContext('2d').drawImage(source,0,0)
      erase.checked=false
      erase.disabled=o.kind!=='custom'
      q('[value=custom]').disabled=!original
      for(const el of dialog.querySelectorAll('[name]')){
        if(el.type==='checkbox') el.checked=!!o[el.name]
        else el.value=o[el.name]??38
        if(el.type==='range') el.previousElementSibling.value=el.value+(el.name==='tolerance'?'':'%')
      }
      rebuild()
    }
    reset()
    dialog.oninput=e=>{
      const el=e.target, name=el.name
      if(el===tool) erase.checked=false
      if(el===erase) tool.value='move'
      if(!name) return paint()
      if(el.type==='range') el.previousElementSibling.value=el.value+(name==='tolerance'?'':'%')
      if(name==='kind'){
        if(o.kind==='custom' && dirty) edited=base
        o={...defaults(),kind:el.value}
        reset()
        return
      }
      o[name]=el.type==='checkbox'?el.checked:el.type==='range'?+el.value:el.value
      if(name==='style') rebuild()
      else paint()
    }
    q('#bg-upload').onclick=()=>file.click()
    q('#bg-smart').onclick=async()=>{
      const cut=await smartCutout(base)
      if(!cut || !dialog.open)return
      base=cut;dirty=true;erase.checked=false;tool.value='move';cursor.hidden=true
      rebuild()
    }
    file.onchange=()=>loadImage(file.files[0])
    dialog.addEventListener('paste',e=>{
      const picture=[...e.clipboardData.files].find(f=>f.type.startsWith('image/'))
      if(picture){e.preventDefault();void loadImage(picture)}
    })
    async function loadImage(picture){
      if(!picture)return
      try{
        const bmp=await createImageBitmap(picture)
        const k=Math.min(1,1600/Math.max(bmp.width,bmp.height))
        original=canvas(Math.max(1,Math.round(bmp.width*k)),Math.max(1,Math.round(bmp.height*k)))
        original.getContext('2d').drawImage(bmp,0,0,original.width,original.height)
        edited=original
        bmp.close()
        o={...defaults(),kind:'custom',opacity:35}
        error.textContent=''
        reset()
      }catch{error.textContent='Не удалось открыть изображение.'}
      file.value=''
    }
    function sourcePoint(e,r){
      const x=((e.clientX-r.left)*preview.width/r.width-frame.x)/frame.k
      const y=((e.clientY-r.top)*preview.height/r.height-frame.y)/frame.k
      return [o.flipX ? base.width-x : x,o.flipY ? base.height-y : y]
    }
    function stroke(e){
      const [x,y]=sourcePoint(e,drag.r)
      const radius=Number(diameter.value)*preview.width/(2*drag.r.width*frame.k)
      const g=base.getContext('2d')
      const [a,b]=drag.last || [x,y]
      const length=Math.hypot(x-a,y-b)
      g.save()
      g.beginPath()
      if(length){
        const dx=radius*(y-b)/length,dy=radius*(a-x)/length
        g.moveTo(a+dx,b+dy);g.lineTo(x+dx,y+dy);g.lineTo(x-dx,y-dy);g.lineTo(a-dx,b-dy);g.closePath()
      }
      g.moveTo(x+radius,y)
      g.arc(x,y,radius,0,Math.PI*2)
      g.clip()
      g.clearRect(0,0,base.width,base.height)
      if(tool.value==='restore') g.drawImage(original,0,0)
      g.restore()
      drag.last=[x,y]
      dirty=true
      paint()
    }
    function snap(value,extent,pixels,free){
      const edges=[extent/2,1-extent/2]
      const closest=edges.sort((a,b)=>Math.abs(value-a)-Math.abs(value-b))[0]
      if(!free && Math.abs(value-closest)*pixels<=9) return closest
      return Math.max(Math.min(0,1-extent/2),Math.min(Math.max(1,extent/2),value))
    }
    preview.onpointerdown=e=>{
      if(!frame || e.button!==0) return
      const r=preview.getBoundingClientRect()
      if(erase.checked){
        const [x,y]=sourcePoint(e,r)
        removeColor(base,Math.floor(x),Math.floor(y),+q('[name=tolerance]').value)
        dirty=true
        rebuild()
        return
      }
      preview.setPointerCapture(e.pointerId)
      drag={x:e.clientX,y:e.clientY,left:o.x,top:o.y,r}
      if(brushing()) stroke(e)
    }
    preview.onpointermove=e=>{
      if(brushing()){
        const r=preview.getBoundingClientRect()
        cursor.hidden=false
        cursor.style.cssText='width:'+diameter.value+'px;height:'+diameter.value+'px;left:'+(e.clientX-r.left)+'px;top:'+(e.clientY-r.top)+'px'
      }
      if(!drag) return
      if(brushing()) return stroke(e)
      o.x=snap(drag.left+(e.clientX-drag.x)/drag.r.width,base.width*frame.k/preview.width,drag.r.width,e.altKey)
      o.y=snap(drag.top+(e.clientY-drag.y)/drag.r.height,base.height*frame.k/preview.height,drag.r.height,e.altKey)
      paint()
    }
    preview.onpointerleave=()=>{cursor.hidden=true}
    preview.onlostpointercapture=()=>{drag=null;if(brushing()) rebuild()}
    q('#bg-center').onclick=()=>{o.x=o.y=.5;paint()}
    q('#bg-reset').onclick=()=>{if(o.kind==='custom') edited=original;o={...defaults(),kind:o.kind};reset()}
    q('#bg-cancel').onclick=()=>dialog.close()
    dialog.onclose=()=>dialog.remove()
    q('#bg-apply').onclick=async()=>{
      dialog.inert=true
      dialog.oncancel=e=>e.preventDefault()
      try{
        const image=o.kind==='custom'&&dirty?base:edited
        const encode=source=>source ? new Promise((resolve,reject)=>source.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG')))) : null
        const [raw,picture]=await Promise.all([encode(original!==image?original:null),encode(image)])
        await db('progress','readwrite',store=>store.put({options:o,picture,original:raw},key))
        pristine=original
        saved=o
        custom=image
        display=processed
        refresh()
        dialog.close()
      }catch{
        dialog.inert=false
        dialog.oncancel=null
        error.textContent='Не удалось сохранить фон. Проверьте свободное место.'
      }
    }
    dialog.showModal()
  }
}
