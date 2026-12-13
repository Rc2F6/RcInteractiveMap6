const sections = [
  ['icons','Иконки','Tabler Icons · MIT'],
  ['gif','GIF','Animated Noto Emoji · Google · CC BY 4.0'],
  ['photos','Картинки','Wikimedia Commons'],
  ['stickers','Стикеры','OpenMoji · CC BY-SA 4.0'],
  ['emoji','Смайлы','Twemoji · Twitter и авторы проекта · CC BY 4.0'],
]

function surface(w,h) {
  return Object.assign(document.createElement('canvas'),{width:w,height:h})
}

async function stillImage(src) {
  const image=new Image()
  image.src=src
  await image.decode()
  const vector=src.endsWith('.svg')
  const c=surface(vector?512:image.naturalWidth,vector?512:image.naturalHeight)
  c.getContext('2d').drawImage(image,0,0,c.width,c.height)
  return c
}

const normalize = text => text.toLowerCase().replaceAll('ё','е').replaceAll('-',' ')

export function openMediaLibrary({sets,current,resolveAsset,cropImage,accept}) {
  const modal=document.createElement('dialog')
  modal.className='media-browser theme-window'
  modal.setAttribute('aria-labelledby','media-heading')
  modal.innerHTML=`<header><h2 id="media-heading">Библиотека ресурсов</h2><button type="button" aria-label="Закрыть" data-exit>×</button></header>
    <div class="media-tabs" aria-label="Тип ресурса"></div>
    <div class="media-search"><input type="search" aria-label="Поиск ресурсов" placeholder="Поиск по названию" autocomplete="off"><output></output></div>
    <div class="media-results">
      <div class="media-scroll" tabindex="0" aria-label="Миниатюры"><div class="media-tiles"></div><p role="status"></p></div>
      <aside><div class="media-preview"></div><strong>Выберите изображение</strong>
      <label class="media-frame" hidden>Кадр <output></output><input type="range" min="1" value="1"></label>
      <small class="media-note"></small></aside>
    </div>
    <small class="media-credit"></small>
    <footer><label>Набор<select aria-label="Набор для новой иконки"></select></label>
    <button type="button" data-add disabled>Добавить иконку в набор</button></footer>`
  const q=s=>modal.querySelector(s)
  const select=q('select'), add=q('[data-add]'), search=q('[type=search]'), grid=q('.media-tiles')
  const preview=q('.media-preview'), range=q('[type=range]'), scroll=q('.media-scroll')
  const note=q('.media-note'), caption=q('strong'), status=q('[role=status]')
  for(const [id,name] of sets)select.add(new Option(name,id))
  if(!sets.length)select.add(new Option('Мои иконки',''))
  if(sets.some(([id])=>id===current))select.value=current
  let catalog={}, active='icons', entries=[], selected=null, cursor=0, token=0
  let decoder=null, image=null, frameTicket=0, busy=false
  const observer=new IntersectionObserver(changes=>{
    for(const {target,isIntersecting} of changes){
      if(isIntersecting) target.src=target.dataset.url
      else target.removeAttribute('src')
    }
  },{root:scroll,rootMargin:'80px'})
  function clearChoice(){
    token++
    decoder?.close();decoder=null
    image=selected=null
    preview.replaceChildren()
    caption.textContent='Выберите изображение'
    note.textContent=active==='gif'?'В набор добавляется один кадр GIF.':''
    q('.media-frame').hidden=true
    add.disabled=true
  }
  async function frame(){
    const ticket=++frameTicket, source=decoder, n=Number(range.value)
    q('.media-frame output').textContent=n+' / '+range.max
    add.disabled=true
    try{
      const {image:bitmap}=await source.decode({frameIndex:n-1})
      try{
        if(source!==decoder || ticket!==frameTicket)return
        image=surface(bitmap.displayWidth,bitmap.displayHeight)
        image.getContext('2d').drawImage(bitmap,0,0)
        preview.replaceChildren(image)
        add.disabled=false
      }finally{bitmap.close()}
    }catch{
      if(source===decoder && ticket===frameTicket)note.textContent='Кадр недоступен. Выберите другой.'
    }
  }
  range.oninput=()=>{if(decoder)void frame()}
  async function choose(item,button){
    if(busy)return
    clearChoice()
    const version=token
    selected=item
    grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false')
    button.setAttribute('aria-pressed','true')
    caption.textContent=item.name
    if(active==='photos')note.textContent=item.author+' · '+item.license
    try{
      if(active==='gif' && typeof ImageDecoder!=='undefined'){
        try{
          const response=await fetch(item.url)
          if(!response.ok)throw Error()
          const data=await response.arrayBuffer()
          if(version!==token)return
          const source=decoder=new ImageDecoder({data,type:'image/gif'})
          await source.tracks.ready
          if(version!==token)return
          range.max=source.tracks.selectedTrack.frameCount
          range.value=1
          q('.media-frame').hidden=false
          return await frame()
        }catch{
          if(version!==token)return
          decoder?.close();decoder=null
        }
      }
      const result=await stillImage(item.url)
      if(version!==token)return
      if(active==='gif')note.textContent='В этом браузере доступен только первый кадр GIF.'
      image=result
      preview.replaceChildren(result)
      add.disabled=false
    }catch{
      if(version===token)note.textContent='Не удалось открыть изображение. Выберите другое.'
    }
  }
  function append(){
    const limit=Math.min(cursor+60,entries.length)
    const fragment=document.createDocumentFragment()
    while(cursor<limit){
      const item=entries[cursor++]
      const button=document.createElement('button')
      button.type='button'
      button.title=item.title || item.name
      button.setAttribute('aria-pressed','false')
      const img=new Image()
      img.alt=item.name;img.draggable=false;img.dataset.url=item.url
      if(active==='gif')observer.observe(img)
      else {img.loading='lazy';img.src=item.url}
      const label=document.createElement('span')
      label.textContent=item.name
      button.append(img,label)
      button.onclick=()=>void choose(item,button)
      fragment.append(button)
    }
    grid.append(fragment)
  }
  scroll.onscroll=()=>{if(scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<230)append()}
  function render(){
    clearChoice()
    observer.disconnect()
    grid.replaceChildren()
    scroll.scrollTop=0
    cursor=0
    const needle=normalize(search.value.trim())
    entries=(catalog[active]||[]).filter(item=>normalize(item.name+' '+(item.title||'')+' '+(item.keywords||item.file||'')).includes(needle))
    q('.media-search output').textContent=String(entries.length)
    status.textContent=entries.length?'':!catalog[active]?'Загрузка…':needle?'Ничего не найдено. Измените запрос.':'Нет доступных изображений.'
    append()
  }
  function activate(id){
    active=id;modal.dataset.section=id
    for(const b of q('.media-tabs').children)b.setAttribute('aria-pressed',String(b.dataset.kind===id))
    q('.media-credit').textContent=sections.find(row=>row[0]===id)[2]
    search.value=''
    render()
  }
  for(const [id,label] of sections){
    const b=document.createElement('button')
    b.type='button'; b.textContent=label; b.dataset.kind=id
    b.onclick=()=>activate(id)
    q('.media-tabs').append(b)
  }
  search.oninput=render
  q('[data-exit]').onclick=()=>modal.close()
  modal.onclose=()=>{clearChoice();observer.disconnect();modal.remove()}
  add.onclick=async()=>{
    if(!image||!selected||busy)return
    busy=true
    try{
      const source=await cropImage(image,false)
      if(!source || !modal.open)return
      if(await accept(selected.name,source,select.value))modal.close()
    }finally{busy=false}
  }
  document.body.append(modal)
  modal.showModal()
  activate(active)
  fetch(resolveAsset('media-library/index.json')).then(r=>{
    if(!r.ok)throw Error()
    return r.json()
  }).then(data=>{
    if(!modal.open)return
    for(const [id,items] of Object.entries(data)){
      catalog[id]=items.map(item=>({...item,url:resolveAsset('media-library/'+item.file)}))
    }
    render()
  }).catch(()=>{if(modal.open)status.textContent='Библиотека недоступна. Проверьте файлы карты.'})
}
