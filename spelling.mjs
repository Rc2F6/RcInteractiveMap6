// Electron supplies the word and its range when the context menu is requested.
// Keep the range in Chromium so duplicate words and undo work like native edits.
export function spellingItems(contents, params) {
  const items = []
  if (params.misspelledWord) {
    const suggestions = [...new Set(params.dictionarySuggestions || [])].slice(0, 8)
    for (const word of suggestions) {
      items.push({label:word.replaceAll('&','&&'), click:()=>{
        if (!contents.isDestroyed()) contents.replaceMisspelling(word)
      }})
    }
    if (!suggestions.length) items.push({label:'Нет вариантов исправления', enabled:false})
    items.push({type:'separator'}, {label:'Добавить в словарь', click:()=>{
      if (!contents.isDestroyed()) contents.session.addWordToSpellCheckerDictionary(params.misspelledWord)
    }}, {type:'separator'})
  }
  const flags = params.editFlags
  const add = (role,label,enabled) => items.push({role,label,enabled})
  add('undo','Отменить',flags.canUndo)
  add('redo','Повторить',flags.canRedo)
  items.push({type:'separator'})
  add('cut','Вырезать',flags.canCut)
  add('copy','Копировать',flags.canCopy)
  add('paste','Вставить',flags.canPaste)
  add('selectAll','Выделить всё',flags.canSelectAll)
  return items
}

export function installSpelling(win,Menu) {
  const contents = win.webContents
  const session = contents.session
  if (process.platform !== 'darwin') {
    const available = new Set(session.availableSpellCheckerLanguages)
    const languages = [...new Set(['ru','en-US',...session.getSpellCheckerLanguages()])].filter(id=>available.has(id))
    if (languages.length) session.setSpellCheckerLanguages(languages)
  }
  contents.on('context-menu', (event,params)=>{
    if (!params.isEditable || win.isDestroyed()) return
    event.preventDefault()
    Menu.buildFromTemplate(spellingItems(contents,params)).popup({window:win})
  })
}
