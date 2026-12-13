// Preserve distinct illustrations, pairing each thumbnail with its full-size file.
export function photoList(images){
  const photos=[]
  for(let i=0;i<images.length;i++){
    const preview=images[i]
    let full=preview
    if(/\/reference-map\/media\/[^/]+-320\.webp$/i.test(preview)){
      const sibling=preview.replace(/-320\.webp$/i,'.webp')
      const next=images[i+1]
      if(next===sibling || (preview.includes('/media/site-') && next && !next.endsWith('-320.webp'))){
        full=next
        i++
      }else if(images.length===1)full=sibling
    }
    photos.push({preview,full})
  }
  return photos
}

export function viewPhoto(images,current,alt,english){
  const photos=photoList(images)
  let index=Math.max(0,photos.findIndex(p=>p.preview===current||p.full===current))
  const viewer=document.createElement('dialog')
  viewer.className='photo-viewer'
  viewer.setAttribute('aria-label',alt)
  viewer.innerHTML='<div class="photo-stage"></div><button type="button" class="photo-close">×</button>'
  const stage=viewer.firstChild, close=viewer.lastChild
  close.setAttribute('aria-label',english?'Close':'Закрыть')
  close.onclick=()=>viewer.close()
  viewer.onclick=e=>{if(e.target===viewer)viewer.close()}
  viewer.onclose=()=>viewer.remove()
  const count=document.createElement('output')
  function show(delta){
    index=(index+delta+photos.length)%photos.length
    const {preview,full}=photos[index]
    count.textContent=(index+1)+' / '+photos.length
    const img=new Image()
    img.alt=alt
    img.title=english?'Click to zoom':'Нажмите для изменения масштаба'
    img.onerror=()=>{
      img.onerror=null
      if(full!==preview)img.src=preview
    }
    stage.classList.remove('zoomed')
    stage.replaceChildren(img)
    img.src=full
    img.onclick=e=>{
      const x=e.offsetX/img.clientWidth, y=e.offsetY/img.clientHeight
      const zoom=stage.classList.toggle('zoomed')
      stage.scrollTo(zoom?x*img.clientWidth-stage.clientWidth/2:0,zoom?y*img.clientHeight-stage.clientHeight/2:0)
    }
  }
  if(photos.length>1){
    for(const step of [-1,1]){
      const b=document.createElement('button')
      b.type='button'
      b.className=step<0?'photo-prev':'photo-next'
      b.textContent=step<0?'‹':'›'
      b.setAttribute('aria-label',step<0?(english?'Previous':'Предыдущее'):(english?'Next':'Следующее'))
      b.onclick=()=>show(step)
      viewer.append(b)
    }
    viewer.append(count)
    viewer.onkeydown=e=>{
      if(['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault()
        show(e.key==='ArrowLeft'?-1:1)
      }
    }
  }
  document.body.append(viewer)
  show(0)
  viewer.showModal()
}
