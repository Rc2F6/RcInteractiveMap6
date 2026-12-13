// Interactive foreground extraction. A small graph handles region boundaries;
// full-resolution colour samples estimate coverage at mixed pixels.
const clamp = (v,lo=0,hi=1) => Math.max(lo,Math.min(hi,v))
function distanceRGB(d,i,j) {
  return Math.hypot(d[i]-d[j],d[i+1]-d[j+1],d[i+2]-d[j+2])
}
function distance(d,i,j) {
  return Math.hypot(d[i]-d[j],d[i+1]-d[j+1],d[i+2]-d[j+2],d[i+3]-d[j+3])
}

// Dinic max flow. The remaining source component is the object.
function graph(count) {
  const source=count, sink=count+1, n=count+2
  const head=new Int32Array(n).fill(-1), next=new Int32Array(count*8)
  const to=new Int32Array(next.length), cap=new Float64Array(next.length)
  const level=new Int32Array(n), cursor=new Int32Array(n), queue=new Int32Array(n)
  let length=0
  function arc(u,v,w) {
    next[length]=head[u]; to[length]=v; cap[length]=w; head[u]=length++
  }
  function link(u,v,w,back=w) { arc(u,v,w); arc(v,u,back) }
  function levels() {
    level.fill(-1); level[source]=0; queue[0]=source
    let end=1
    for(let i=0;i<end;i++){
      const u=queue[i]
      for(let e=head[u];e!==-1;e=next[e]){
        const v=to[e]
        if(cap[e]>1e-6 && level[v]===-1){level[v]=level[u]+1;queue[end++]=v}
      }
    }
    return level[sink]!==-1
  }
  function send(u,max) {
    if(u===sink) return max
    for(let e=cursor[u];e!==-1;cursor[u]=e=next[e]){
      if(cap[e]<=1e-6 || level[to[e]]!==level[u]+1) continue
      const f=send(to[e],Math.min(max,cap[e]))
      if(f>0){cap[e]-=f; cap[e^1]+=f;return f}
    }
    return 0
  }
  return {source,sink,link,solve(){
    while(levels()){cursor.set(head);while(send(source,1e8)>0){}}
    return level
  }}
}

// Multi-source distance transform for nearby pure foreground/background samples.
function samples(labels,w,h,kind) {
  const n=w*h, near=new Int32Array(n).fill(-1), q=new Int32Array(n)
  let end=0
  for(let i=0;i<n;i++) if(labels[i]===kind){near[i]=i;q[end++]=i}
  function add(i,j){if(near[j]<0){near[j]=near[i];q[end++]=j}}
  for(let i=0;i<end;i++){
    const p=q[i]
    if(p%w) add(p,p-1)
    if(p%w!==w-1) add(p,p+1)
    if(p>=w) add(p,p-w)
    if(p+w<n) add(p,p+w)
  }
  return near
}

function palette(d,labels,kind) {
  const colors=new Map()
  for(let p=0;p<labels.length;p++) if(labels[p]===kind) {
    const i=p*4, key=(d[i]>>5)*64+(d[i+1]>>5)*8+(d[i+2]>>5)+(d[i+3]>>6)*512
    const c=colors.get(key)
    if(c) c.count++
    else colors.set(key,{i,count:1})
  }
  const list=[...colors.values()].sort((a,b)=>b.count-a.count).slice(0,48)
  return i=>{
    let best=512
    for(const {i:j} of list){
      const r=d[i]-d[j],g=d[i+1]-d[j+1],b=d[i+2]-d[j+2],a=d[i+3]-d[j+3]
      best=Math.min(best,Math.sqrt(r*r+g*g+b*b+a*a))
    }
    return best
  }
}

export function segment(d,w,h,seeds,tolerance) {
  const n=w*h, net=graph(n), bg=palette(d,seeds,1), fg=palette(d,seeds,2)
  const user=seeds.includes(2)
  function pair(p,q){
    const diff=distance(d,p*4,q*4)
    net.link(p,q,0.025+2.5/(1+(diff/26)**2))
  }
  for(let p=0;p<n;p++){
    if(p%w) pair(p,p-1)
    if(p>=w) pair(p,p-w)
    const i=p*4
    if(seeds[p]===1 || seeds[p]===3 || !d[i+3]) net.link(p,net.sink,1000,0)
    else if(seeds[p]===2) net.link(net.source,p,1000,0)
    else {
      const b=bg(i)
      const score=user ? (b-fg(i)*.82-tolerance*.35)/40 : (b-tolerance)/30
      if(score>0) net.link(net.source,p,Math.min(2,score),0)
      else net.link(p,net.sink,Math.min(2,-score),0)
    }
  }
  const level=net.solve()
  return Uint8Array.from(seeds,(_,i)=>level[i]>=0 ? 2 : 1)
}

export function matte(data,w,h,mask,marks,softness) {
  const out=new Uint8ClampedArray(data), n=w*h
  const sure=mask.slice()
  // Exclude mixed colours from the reference samples on both sides.
  for(let i=0;i<n;i++){
    if(marks[i]) {sure[i]=marks[i];continue}
    for(let step=1;step<=softness;step++){
      if((i%w>=step && mask[i-step]!==mask[i]) || (i%w+step<w && mask[i+step]!==mask[i]) ||
         (i>=w*step && mask[i-w*step]!==mask[i]) || (i+w*step<n && mask[i+w*step]!==mask[i])){
        sure[i]=0;break
      }
    }
  }
  const fore=samples(sure.includes(2)?sure:mask,w,h,2)
  const back=samples(sure,w,h,1)
  for(let p=0;p<n;p++){
    const i=p*4
    if(!data[i+3] || marks[p]===2) continue
    if(mask[p]===1) out[i+3]=0
    if(!softness || marks[p]===1 || fore[p]<0 || back[p]<0) continue
    const f=fore[p]*4, b=back[p]*4
    // A remote foreground sample must not turn an unrelated colour edge into a halo.
    if (!sure[p] && Math.abs(fore[p]%w-p%w)+Math.abs(Math.floor(fore[p]/w)-Math.floor(p/w))>softness*3+2) {
      out[i+3]=0
      continue
    }
    if(!data[b+3] || data[i+3]<250) {
      // Keep the source coverage of translucent details next to opaque ink.
      if(!sure[p] && data[i+3] && distanceRGB(data,i,f)<distanceRGB(data,i,b)) out[i+3]=data[i+3]
      continue
    }
    if(sure[p]===1) continue
    const r=data[f]-data[b],g=data[f+1]-data[b+1],blue=data[f+2]-data[b+2]
    const norm=r*r+g*g+blue*blue
    if(norm<225) continue
    const a=clamp(((data[i]-data[b])*r+(data[i+1]-data[b+1])*g+(data[i+2]-data[b+2])*blue)/norm)
    const error=Math.hypot(data[i]-data[b]-a*r,data[i+1]-data[b+1]-a*g,data[i+2]-data[b+2]-a*blue)
    if(error>24 || (sure[p]===2 && a<.08)) continue
    out[i+3]=data[i+3]*a
    // Remove the original background tint instead of leaving a pale/dark rim.
    if(a>.01 && a<1) for(let c=0;c<3;c++)
      out[i+c]=a<.12 ? data[f+c] : data[b+c]+(data[i+c]-data[b+c])/a
  }
  return out
}

function surface(w,h) {
  return Object.assign(document.createElement('canvas'),{width:w,height:h})
}

export function smartCutout(source) {
  const width=source.naturalWidth || source.width, height=source.naturalHeight || source.height
  const k=Math.min(1,1800/Math.max(width,height))
  const w=Math.max(1,Math.round(width*k)),h=Math.max(1,Math.round(height*k))
  const original=surface(w,h), ctx=original.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(source,0,0,w,h)
  const pixels=ctx.getImageData(0,0,w,h)
  const dialog=document.createElement('dialog')
  dialog.className='cutout-window theme-window'
  dialog.innerHTML=`<header><h2>Умное удаление фона</h2><button aria-label="Закрыть" data-close>×</button></header>
    <p>Обведите объект рамкой с небольшим запасом. Для уточнения проведите кистью внутри объекта или по лишнему фону.</p>
    <div class="cut-tools"><button data-mode="box" aria-pressed="true">Рамка</button>
      <button data-mode="keep" aria-pressed="false">Оставить</button><button data-mode="remove" aria-pressed="false">Убрать</button>
      <button data-undo disabled>Отменить шаг</button></div>
    <div class="cut-pair"><figure><figcaption>Выделение</figcaption><canvas></canvas></figure>
      <figure><figcaption>Результат</figcaption><canvas></canvas></figure></div>
    <div class="cut-options"><label>Допуск <input type="range" min="3" max="125" value="34" data-limit></label>
      <label>Мягкость <input type="range" min="0" max="9" value="3" data-soft></label>
      <label>Кисть <input type="range" min="2" max="64" value="14" data-brush></label></div>
    <p role="status"></p><div class="cut-tools"><button data-reset>Сбросить</button>
    <button data-close>Отмена</button><button data-apply>Применить</button></div>`
  const get=s=>dialog.querySelector(s)
  const [view,result]=dialog.querySelectorAll('canvas')
  const scale=Math.min(800/w,740/h)
  view.width=Math.max(1,Math.round(w*scale));view.height=Math.max(1,Math.round(h*scale))
  result.width=w;result.height=h
  for(const canvas of [view,result]){
    canvas.style.width='min(100%, '+(h>w?48:54)*w/h+'dvh)'
    canvas.style.aspectRatio=w+'/'+h
    canvas.style.height='auto'
  }
  const g=view.getContext('2d'), message=get('[role=status]')
  const layer=surface(w,h), ink=layer.getContext('2d',{willReadFrequently:true})
  const buttons=dialog.querySelectorAll('[data-mode]')
  const actions=[]
  let mode='box',drawing=null,box,accepted=null,timer
  function choose(value){
    mode=value
    for(const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.mode===mode))
  }
  for(const button of buttons) button.onclick=()=>choose(button.dataset.mode)
  function draw(){
    ink.clearRect(0,0,w,h)
    box=null
    for(const action of actions){
      const {points,mode}=action
      if(mode==='box'){
        const [x,y]=points[0], [a,b]=points.at(-1)
        box=[Math.floor(Math.min(x,a)),Math.floor(Math.min(y,b)),Math.ceil(Math.max(x,a)),Math.ceil(Math.max(y,b))]
        ink.clearRect(0,0,w,h)
      }else{
        ink.lineWidth=action.size
        ink.lineCap=ink.lineJoin='round'
        ink.strokeStyle=mode==='keep'?'#00ff86':'#ff2056'
        ink.beginPath()
        ink.moveTo(...points[0])
        for(const [x,y] of points) ink.lineTo(x+.001,y)
        ink.stroke()
      }
    }
    g.clearRect(0,0,view.width,view.height)
    g.imageSmoothingEnabled=w>view.width
    g.drawImage(original,0,0,view.width,view.height)
    if(box){
      const [l,t,r,b]=box.map((v,i)=>v*(i%2?view.height/h:view.width/w))
      g.beginPath();g.rect(0,0,view.width,view.height);g.rect(l,t,r-l,b-t)
      g.fillStyle='#09061699';g.fill('evenodd')
      g.strokeStyle='#13111d';g.lineWidth=4;g.strokeRect(l,t,r-l,b-t)
      g.strokeStyle='#fff';g.lineWidth=2;g.strokeRect(l,t,r-l,b-t)
    }
    g.globalAlpha=.72;g.drawImage(layer,0,0,view.width,view.height);g.globalAlpha=1
    get('[data-undo]').disabled=!actions.length
  }
  function process(){
    const raw=ink.getImageData(0,0,w,h).data
    const marks=new Uint8Array(w*h)
    const [l,t,r,b]=box || [0,0,w,h]
    const factor=Math.min(1,196/Math.max(w,h))
    const sw=Math.max(1,Math.round(w*factor)),sh=Math.max(1,Math.round(h*factor))
    const small=surface(sw,sh).getContext('2d')
    small.drawImage(original,0,0,sw,sh)
    const seeds=new Uint8Array(sw*sh)
    const index=(x,y)=>Math.floor(x*sw/w)+Math.floor(y*sh/h)*sw
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const p=y*w+x, i=p*4
      const outside=x<l||x>=r||y<t||y>=b
      const edge=!x||!y||x===w-1||y===h-1
      const j=index(x,y)
      if(outside || !pixels.data[i+3]) marks[p]=1
      else if(raw[i+3]>50) marks[p]=raw[i+1]>raw[i]?2:1
      if(!outside && raw[i+3]>50 && marks[p]===1) seeds[j]=3
      else if(marks[p]===2) seeds[j]=2
      else if(!seeds[j] && (marks[p]===1||edge)) seeds[j]=1
    }
    const labels=segment(small.getImageData(0,0,sw,sh).data,sw,sh,seeds,+get('[data-limit]').value)
    const mask=new Uint8Array(w*h)
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const p=y*w+x
      mask[p]=marks[p] || labels[index(x,y)]
    }
    const soft=+get('[data-soft]').value
    const rgba=matte(pixels.data,w,h,mask,marks,soft?Math.max(1,Math.round(soft*Math.max(w,h)/600)):0)
    result.getContext('2d').putImageData(new ImageData(rgba,w,h),0,0)
    const empty=!mask.includes(2)
    get('[data-apply]').disabled=empty
    message.textContent=empty?'Объект не найден. Отметьте его кистью «Оставить» или уменьшите допуск.':''
  }
  function update(){
    clearTimeout(timer)
    get('[data-apply]').disabled=true
    message.textContent='Уточняем границы…'
    timer=setTimeout(()=>{
      try{process()}catch{message.textContent='Не удалось обработать изображение. Попробуйте меньшую область.'}
    },60)
  }
  function point(e){
    const rect=view.getBoundingClientRect()
    return [clamp((e.clientX-rect.left)/rect.width)*w,clamp((e.clientY-rect.top)/rect.height)*h]
  }
  view.onpointerdown=e=>{
    if(drawing||e.button!==0)return
    view.setPointerCapture(e.pointerId)
    drawing={mode,points:[point(e)],size:+get('[data-brush]').value*w/view.getBoundingClientRect().width,id:e.pointerId}
    actions.push(drawing)
    draw()
  }
  view.onpointermove=e=>{
    if(drawing?.id!==e.pointerId)return
    drawing.points.push(point(e)); draw()
  }
  view.onpointerup=view.onpointercancel=e=>{
    if(drawing?.id!==e.pointerId)return
    drawing.points.push(point(e)); draw()
    if(e.type==='pointercancel'||(drawing.mode==='box'&&(box[2]-box[0]<2||box[3]-box[1]<2))) actions.pop()
    drawing=null;draw();update()
  }
  get('[data-limit]').oninput=get('[data-soft]').oninput=update
  get('[data-undo]').onclick=()=>{actions.pop();draw();update()}
  get('[data-reset]').onclick=()=>{actions.length=0;choose('box');draw();update()}
  get('[data-apply]').onclick=()=>{accepted=result;dialog.close()}
  for(const btn of dialog.querySelectorAll('[data-close]')) btn.onclick=()=>dialog.close()
  document.body.append(dialog)
  dialog.showModal()
  draw();update()
  return new Promise(resolve=>{dialog.onclose=()=>{clearTimeout(timer);dialog.remove();resolve(accepted)}})
}
