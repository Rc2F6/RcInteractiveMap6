// Alternate views for unavailable originals. Keep the user’s preview as a separate slide.
const locationPhotos = {
  "gta-6-los-santos-corkers-card-franklin-turner-card-los-santo-fd37b4cd-320.webp": "location-card-los-santos-corkers-018.webp",
  "gta-6-cocaine-flamingo-fence-cocaine-flamingo-a2052dac-320.webp": "location-cocaine-flamingo-013.webp",
  "gta-6-vice-city-manatees-card-georgie-macklerath-gold-card-v-aa957975-320.webp": "location-card-vice-city-manatees-008.webp",
  "gta-6-vice-city-flamingos-card-angel-cienfuegos-silver-card-5115f5ef-320.webp": "location-card-vice-city-flamingos-020.jpg",
  "gta-6-yellow-box-yellow-loot-box-66ceae82-320.webp": "location-yellow-loot-box-210.webp",
  "gta-6-atm-safe-82321bd2-320.webp": "location-atm-196.webp",
  "gta-6-yellow-loot-box-roof-by-the-ac-yellow-loot-box-9e9a9c93-320.webp": "location-yellow-loot-box-504.webp",
  "gta-6-meteorite-fragment-frampton-islands-meteorite-45056b40-320.webp": "location-meteorite-129.webp",
  "gta-6-under-the-bridge-leith-river-north-under-the-bridge-678c5015-320.webp": "4d9eec84-19bc-479d-8fb1-2009dfa4e146.png",
  "gta-6-under-the-bridge-mariposa-avenue-under-the-bridge-bb7ddccf-320.webp": "f04718da-9943-493f-95ea-b1930811c206.png",
  "gta-6-under-the-bridge-washington-beach-west-under-the-bridg-03f62ffe-320.webp": "1a43edc1-8f11-4d0d-8ba0-88adc86c732e.png",
  "gta-6-under-the-bridge-pelican-river-under-the-bridge-472c5c21-320.webp": "5aae3b7b-dc52-4137-a4cd-1650bad9ad05.png",
  "gta-6-under-the-bridge-south-isla-maldia-under-the-bridge-adf76fd8-320.webp": "0ebfb093-9659-4b2a-bdc3-8fdea9964c1c.png"
}

// Preserve distinct illustrations, pairing each thumbnail with its full-size file.
export function photoList(images){
  const photos=[]
  for(let i=0;i<images.length;i++){
    const preview=images[i]
    let full=preview
    if(/\/reference-map\/media\/[^/]+-320\.webp$/i.test(preview)){
      const alternate=locationPhotos[preview.split('/').pop()]
      if(alternate){
        const url=preview.slice(0,preview.lastIndexOf('/')+1)+alternate
        if(!images.includes(url))photos.push({preview,full:url})
        photos.push({preview,full:preview})
        continue
      }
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
