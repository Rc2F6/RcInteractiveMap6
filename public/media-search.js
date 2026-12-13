const mirrors=['https://api.simplesvg.com','https://api.unisvg.com']
async function json(url,signal){
  const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(9000)]),credentials:'omit',referrerPolicy:'no-referrer'})
  if(!response.ok)throw Error('HTTP '+response.status)
  return response.json()
}

async function iconApi(path,signal){
  for(const host of mirrors){
    try{return await json(host+'/'+path,signal)}
    catch(error){if(signal.aborted||host===mirrors.at(-1))throw error}
  }
}

export function suggestions(text,errors){
  const options=new Set()
  for(const {pos,len,s} of errors){
    for(const word of (s||[]).slice(0,3)){
      options.add(text.slice(0,pos)+word+text.slice(pos+len))
    }
  }
  return [...options].slice(0,4)
}

export async function translate(text,signal,hint){
  if(!/[а-яё]/i.test(text))return text
  const query=encodeURIComponent(text)
  const spell=json('https://speller.yandex.net/services/spellservice.json/checkText?lang=ru&text='+query,signal)
    .then(errors=>hint(suggestions(text,errors))).catch(()=>{})
  const translation=json('https://translate.googleapis.com/translate_a/single?client=gtx&sl=ru&tl=en&dt=t&q='+query,signal)
    .then(data=>data[0].map(part=>part[0]).join('').trim()).catch(()=>'')
  const [english]=await Promise.all([translation,spell])
  return english||text
}

async function vectors(kind,term,start,signal){
  const prefixes={stickers:'openmoji,fluent-emoji-flat',emoji:'twemoji,noto,fluent-emoji',icons:'mdi,tabler,ph,solar,lucide,fa6-solid,game-icons,material-symbols'}
  const params=new URLSearchParams({query:term,prefixes:prefixes[kind],limit:128,start})
  const page=await iconApi('search?'+params,signal)
  // Iconify requires start < limit. Fetch artwork only for the visible batch.
  const next=start<96 && page.icons.length>48?start+48:null
  if(next!==null)page.icons=page.icons.slice(0,48)
  const groups=new Map(), results=new Map()
  for(const id of page.icons){
    if(!/^[a-z0-9-]+:[a-z0-9-]+$/.test(id))continue
    const [prefix,name]=id.split(':')
    if(!groups.has(prefix))groups.set(prefix,[])
    groups.get(prefix).push(name)
  }
  await Promise.all([...groups].map(async([prefix,names])=>{
    const pack=await iconApi(prefix+'.json?icons='+names.sort().join(','),signal)
    for(const name of names){
      const icon=pack.icons[name]||pack.icons[pack.aliases?.[name]?.parent]
      if(!icon?.body)continue
      const box=[icon.left??pack.left??0,icon.top??pack.top??0,icon.width??pack.width??16,icon.height??pack.height??16]
      // Only decode the SVG as an image, never insert provider markup into the page.
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="'+box.join(' ')+'">'+icon.body+'</svg>'
      const info=page.collections?.[prefix]
      results.set(prefix+':'+name,{name,title:prefix+' / '+name,credit:(info?.name||prefix)+' · '+(info?.license?.title||'Iconify'),url:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)})
    }
  }))
  return {items:page.icons.map(id=>results.get(id)).filter(Boolean),next}
}

async function commons(kind,term,start,signal){
  const gif=kind==='gif'
  const params=new URLSearchParams({action:'query',format:'json',origin:'*',generator:'search',gsrnamespace:6,gsroffset:start,gsrlimit:24,
    gsrsearch:(gif?'filemime:image/gif ':'filetype:bitmap ')+term,prop:'imageinfo',iiprop:'url|size|mime',iiurlwidth:250})
  const data=await json('https://commons.wikimedia.org/w/api.php?'+params,signal)
  if(data.error)throw Error(data.error.code)
  const items=[]
  for(const file of Object.values(data.query?.pages||{}).sort((a,b)=>a.index-b.index)){
    const info=file.imageinfo?.[0]
    if(!info||!/^image\/(jpeg|png|webp|gif)$/.test(info.mime))continue
    if(gif&&(info.mime!=='image/gif'||info.size>12000000||info.width*info.height>4000000))continue
    const thumb=(info.thumburl||info.url).split('?')[0]
    const url=gif?info.url.split('?')[0]:thumb
    if(![url,thumb].every(u=>/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(u)))continue
    items.push({name:file.title.slice(5).replace(/\.[^.]+$/,''),url,thumb,credit:'Wikimedia Commons · '+file.title,source:'https://commons.wikimedia.org/?curid='+file.pageid})
  }
  return {items,next:data.continue?.gsroffset??null}
}

export function searchPage(kind,term,start,signal){
  const defaults={icons:'map',stickers:'face',emoji:'face',photos:'landscape',gif:'animation'}
  return (kind==='photos'||kind==='gif'?commons:vectors)(kind,term||defaults[kind],start,signal)
}
