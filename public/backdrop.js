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
  g.drawImage(img,x,y,img.width*k,img.height*k)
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
  let saved=defaults(), custom, display=trees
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
      const bmp=await createImageBitmap(data.picture)
      custom=canvas(bmp.width,bmp.height)
      custom.getContext('2d').drawImage(bmp,0,0)
      bmp.close()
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
      <label><input type="checkbox" id="bg-erase"> Удалить фон по щелчку</label>
      <label>Допуск <output></output><input name="tolerance" type="range" min="0" max="150" value="38"></label>
      <button id="bg-center">По центру</button>
      <button id="bg-reset">Сбросить правки</button>
      <small>Перетащите картинку в окне слева. Для удаления щёлкните по цвету фона.</small>
      <span role="alert"></span>
    </div></div><footer><button id="bg-cancel">Отмена</button><button id="bg-apply">Применить</button></footer>`
    document.body.append(dialog)
    const q=s=>dialog.querySelector(s), preview=canvas(600,layer.height)
    q('.bg-stage').append(preview)
    const file=q('[type=file]'), erase=q('#bg-erase'), error=q('[role=alert]')
    let o={...saved}, original=custom, base, processed, frame, drag
    function paint(){
      preview.dataset.art=o.kind
      preview.style.opacity=erase.checked?1:o.opacity/100
      preview.style.cursor=erase.checked?'crosshair':'move'
      frame=render(preview,processed,o)
    }
    function rebuild(){
      processed=processImage(base,o.style)
      paint()
    }
    function reset(){
      const source=o.kind==='custom'?original:trees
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
      if(!name) return paint()
      if(el.type==='range') el.previousElementSibling.value=el.value+(name==='tolerance'?'':'%')
      if(name==='kind'){
        o={...defaults(),kind:el.value}
        reset()
        return
      }
      o[name]=el.type==='checkbox'?el.checked:el.type==='range'?+el.value:el.value
      if(name==='style') rebuild()
      else paint()
    }
    q('#bg-upload').onclick=()=>file.click()
    file.onchange=async()=>{
      if(!file.files[0]) return
      try{
        const bmp=await createImageBitmap(file.files[0])
        const k=Math.min(1,1600/Math.max(bmp.width,bmp.height))
        original=canvas(Math.max(1,Math.round(bmp.width*k)),Math.max(1,Math.round(bmp.height*k)))
        original.getContext('2d').drawImage(bmp,0,0,original.width,original.height)
        bmp.close()
        o={...defaults(),kind:'custom',opacity:35}
        error.textContent=''
        reset()
      }catch{error.textContent='Не удалось открыть изображение.'}
      file.value=''
    }
    preview.onpointerdown=e=>{
      if(!frame) return
      const r=preview.getBoundingClientRect()
      if(erase.checked){
        removeColor(base,Math.floor(((e.clientX-r.left)*preview.width/r.width-frame.x)/frame.k),
          Math.floor(((e.clientY-r.top)*preview.height/r.height-frame.y)/frame.k),+q('[name=tolerance]').value)
        rebuild()
        return
      }
      preview.setPointerCapture(e.pointerId)
      drag={x:e.clientX,y:e.clientY,left:o.x,top:o.y,r}
    }
    preview.onpointermove=e=>{
      if(!drag) return
      o.x=Math.max(0,Math.min(1,drag.left+(e.clientX-drag.x)/drag.r.width))
      o.y=Math.max(0,Math.min(1,drag.top+(e.clientY-drag.y)/drag.r.height))
      paint()
    }
    preview.onlostpointercapture=()=>{drag=null}
    q('#bg-center').onclick=()=>{o.x=o.y=.5;paint()}
    q('#bg-reset').onclick=()=>{o={...defaults(),kind:o.kind};reset()}
    q('#bg-cancel').onclick=()=>dialog.close()
    dialog.onclose=()=>dialog.remove()
    q('#bg-apply').onclick=async()=>{
      dialog.inert=true
      dialog.oncancel=e=>e.preventDefault()
      try{
        const image=o.kind==='custom'?base:original
        const picture=image?await new Promise(resolve=>image.toBlob(resolve)):null
        if(image&&!picture) throw Error()
        await db('progress','readwrite',store=>store.put({options:o,picture},key))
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
