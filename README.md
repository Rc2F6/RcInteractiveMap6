# Леонида · Атлас GTA VI

Интерактивная карта **Grand Theft Auto VI** (мир **Леонида**). Карта рисуется на HTML5 **canvas**, данные и метки берутся из статических JSON, высокая детализация — тайловые подложки. Работает двумя способами: как **статический сайт** (GitHub Pages) и как **десктоп-приложение Electron**.

> Сайт на GitHub Pages: `https://rc2f6.github.io/RcInteractiveMap6/`
> Источник репозитория: `https://github.com/Rc2F6/RcInteractiveMap6`

---

## Что это за программа

«Леонида · Атлас GTA VI» — атлас/интерактивная карта для исследования мира Grand Theft Auto VI. Можно панорамировать и масштабировать карту, смотреть тысячи точек интереса по категориям, отмечать найденное, искать места, ставить свои метки, менять подложку карты, настраивать иконки, сохранять и восстанавливать прогресс, связывать карту с PS5 (PS Remote Play и авто-трекинг позиции персонажа) и запускать всё как веб-страницу или как приложение Electron.

---

## Как запустить

### Как сайт (GitHub Pages)

Сайт статический, сборка не нужна. Содержимое папки `public/` раздаётся как сайт (workflow `.github/workflows/deploy-pages.yml`, `actions/upload-pages-artifact` + `actions/deploy-pages`, папка `public/`). Откройте `https://rc2f6.github.io/RcInteractiveMap6/`.

### Как десктоп-приложение (Electron)

```sh
npm install
npm start
```

или запустите `start.cmd`. Приложение `electron .`, точка входа `desktop.mjs`, `preload.cjs`.

### Локальный статический сервер

Любой сервер, отдающий `public/` (например `python -m http.server 8000` в папке `public/`). Пути сделаны относительными, поэтому работает и на корне, и в подпапке.

---

## Возможности и функции

### Карта

- **Интерактивная canvas-карта Леониды (GTA VI)**: панорамирование, масштаб (`+`/`−`, «Сбросить вид»), зум колесом/кнопками, подсветка под курсором, `imageSmoothingQuality='high'`, кроссхейр.
- **Тайловые подложки** `reference-map` (`reference-map/1..16`), `gtabase-in-game` (высокая детализация `gtabase-in-game/<4-7>`, масштаб `minScale=6`, `remoteZ`), `reference-map/gtab-jpg`, спрайт `icons.png`.
- **Высокая детализация при увеличении** (`gtabase-in-game`, `findBestBaseCrop`, `overlayActive = scale >= minScale`); в Electron недостающие тайлы докачиваются с `www.gtabase.com` через бэкенд (`readMissingDetailTile`, кэш `detail-tiles`, `RIFF/WEBP`-проверка, таймаут); на статическом хостинге работают залитые тайлы.
- **Подложка карты**: `reference-map` («Карта Леониды»), `rockstar` («Постер Rockstar»), своя подложка «Загрузить подложку» (JPEG/PNG/WebP, до 32 МБ; в Electron `map:select`, `map:remember`, `/maps/<sha256>`, `leonida://atlas/maps/...`).
- **Сворачиваемая боковая панель**.

### Локации и метки

- **Точки интереса** из `reference-map/atlas.json`: свойства, иконки, категории/подкатегории, цвета, `filterGroup`, поиск (`Поиск метки…`), фильтры.
- **Категории**: «Показать»/«Скрыть» всё, дерево подразделов, «Добавить подраздел», «Добавить метку в подраздел»/в центре карты, перетаскивание, удаление.
- **Найденное**: отметка «найдено», «Скрыть найденные», «Сбросить найденные», прогресс «Найдено / Всего», сохранение в `localStorage`.
- **Мои метки (custom markers)**: добавить/переместить/удалить, типы `pin` и `character`, свои изображения метки (`images`, data-URL, до 15 МБ), попапы, сохранение; в Electron `__custom_pins`, `/reference-map/media/custom-*`, `backup-media`, `custom-pins.json`.
- **Персонаж**: `◎ Персонаж`, маркер позиции игрока, `player`, `player:position`.
- **Попапы меток**: картинка-подсказка, заголовок, описание, источники/ссылки, «Открыть фото места», «Показать на карте», навигация по найденным, `filterGroup`, редактирование, удаление.
- **Смена языка**: RU / EN (`lang-switch`), переводы `name`/`name_en`, `labelRu`, `label`, локализация интерфейса.

### Иконки

- Встроенные наборы иконок (`ui.json`): спрайт `icons.png`, `collectpinIcons`, `editorIcons`, `iconMap`, `collectpin-icons`, `editor-icons`, `categoryIconOverrides`, «Сменить иконки категории».
- **Мастерская иконок («Редактировать иконки»)**: наборы, переименование, скрытие, свои иконки, загрузка своей 32×32, загрузка изображения с обрезкой (`cropImportedIcon`), SVG/спрайт, экспорт.
- `editor-icons` (Ferreira / GTABase / CollectPin / MapGenie и др.), `collectpin-icons`; **лицензии источников** сохраняются (`public/reference-map/editor-icons/*LICENSE*`, `SOURCES.txt`, `APACHE-2.0.txt`, `FERREIRA-LICENSE.txt`).

### Сохранение / бэкап

- **`localStorage`**: прогресс «найденное», свои метки, настройки, иконки, язык.
- **Electron-бэкап** (`atlas-backup.mjs`, `registerBackupHandlers`, `__backup`): сохранить/загрузить отдельный файл, автосохранение каждые 10 минут, `backup-media`, `custom-pins.json`, `dataDir`.
- **Импорт/экспорт**.

### PS5 / PS Remote Play и авто-трекинг (Electron)

- **`PS5`-вкладка**: PS Remote Play, PSN, 8-значный код, поиск PS5 в локальной сети, «Запустить PS Remote Play», «Запустить/остановить авто-трекинг».
- **Запуск `RemotePlay.exe`** (Sony PS Remote Play, `ProgramFiles`, `ProgramFiles(x86)`, `__ps5`), внешние ссылки `playstation.com`, `rockstargames.com`.
- **Авто-трекинг позиции персонажа**: `remote_play_tracker.py` (запуск `python -X utf8`, `PYTHONIOENCODING`, `PYTHONUTF8`), `remote-play.mjs`, `intercept_site.py`, `discovery.mjs` (PS5 LAN discovery), локальный мост `127.0.0.1:47821` (`POST /player`, `x`/`y` 0..1), события `tracker:status`, `player:position`.

---

## Структура репозитория

- `public/index.html` — страница сайта.
- `public/app.js` — основная логика карты, меток, иконок, бэкапа, PS5-вызовы, `resolveAsset`/`markerImageSrc`.
- `public/reference-map.js` — тайлы `reference-map`, `gtabase-in-game`, `tileUrl`.
- `public/style.css` — стили.
- `public/reference-map/` — `atlas.json`, `ui.json`, `heatmaps.json`, тайлы `1-16`, `gtabase-in-game`, `gtab-jpg`, `media`, `editor-icons`, `collectpin-icons`, `icons.png`.
- `public/leonida.jpg`, `public/leonida-icon.ico`.
- `desktop.mjs` — Electron main, `leonida://atlas`, `__custom_pins`, `__client_log`, `readMissingDetailTile`, `www.gtabase.com`, PS5, IPC `map:*`, `ps5:*`, `registerBackupHandlers`, отладочные логи.
- `atlas-backup.mjs` — бэкап.
- `discovery.mjs`, `remote-play.mjs`, `remote_play_tracker.py`, `intercept_site.py`.
- `preload.cjs` — безопасный мост Electron (`contextIsolation`, `sandbox`, `nodeIntegration=false`).
- `package.json` — `leonida-desktop`, `electron`, `npm start`.
- `.github/workflows/deploy-pages.yml` — GitHub Pages.
- `download-gtabase.mjs` — выкачивание полного `gtabase-in-game`.
- `.gitignore`, `.gitattributes`.

---

## Качество карты и высокая детализация (важно)

Карта рисуется на canvas из `reference-map/1-16` + `gtabase-in-game`. Высокое разрешение `gtabase-in-game/<4-7>` активируется `scale >= minScale(6)`.

- **Electron** (`leonida://atlas`): недостающие `gtabase-in-game` тайлы **докачиваются с `www.gtabase.com`** (`readMissingDetailTile`, same-origin прокси, кэш, `RIFF/WEBP`, таймаут, `pendingDetail`). Полное качество + PS5 + `__custom_pins` + `__client_log` + `leonida://` + `/maps`.
- **Статический GitHub Pages**: нет серверного прокси; работают залитые тайлы. Для полной детализации залейте полные `public/reference-map/gtabase-in-game` + `reference-map/1-16`. **`download-gtabase.mjs`** выкачивает всё с `www.gtabase.com`. Cross-origin с `www.gtabase.com` + canvas `drawImage` + `getImageData` без прокси недоступно (canvas taint/CORS).

---

## Десктоп-функции (только Electron)

Один экземпляр (`requestSingleInstanceLock`), `second-instance`, `autoHideMenuBar`, `F12`/`Ctrl+Shift+I` DevTools, `will-navigate`, `setWindowOpenHandler`, `leonida://atlas`, локальный мост трекера, `shell.openExternal`, `contextIsolation`, `sandbox`, `nodeIntegration=false`, отладочные логи `app_runtime.log`, `startup_debug.log`, `remote_play_debug.log`, `readMissingDetailTile`, `www.gtabase.com`, `python`, `PYTHONIOENCODING`, `PYTHONUTF8`, `net.fetch`, `app.getPath('userData')`, `custom-pins`, `backup-media`, `detail-tiles`, `map.txt`, `/maps`, `__custom_pins`, `__client_log`, `ps5`, `remote play`, `registerBackupHandlers`, `ipcMain`, `ipcRenderer` через `preload.cjs`.

---

## Релизы

Полная упаковка проекта выкладывается в **GitHub Releases** (исходный файл `GTA 6 Map.7z`, `F:\Programing\GTA 6 Map.7z`).

**Релиз `v1.0.0`.** GitHub Releases — лимит **2 ГиБ на файл**; исходный `GTA 6 Map.7z` (~2.153 ГБ, 2 153 466 875 байт) загружен **двумя частями** (пробелы в имени GitHub заменит на `.`):
- `GTA.6.Map.7z.001`
- `GTA.6.Map.7z.002`

Скачайте **оба** файла в одну папку и восстановите `.7z`:

```bat
copy /b GTA.6.Map.7z.001+GTA.6.Map.7z.002 "GTA 6 Map.7z"
```

```sh
cat GTA.6.Map.7z.001 GTA.6.Map.7z.002 > "GTA 6 Map.7z"
```

Затем распакуйте `GTA 6 Map.7z`. Скрипт `split-file.mjs` режет любой файл на части для таких лимитов.

---

## Лицензии

Используются иконки/данные сторонних источников; сохраняйте сопровождающие лицензии (`public/reference-map/editor-icons/APACHE-2.0.txt`, `FERREIRA-LICENSE.txt`, `SOURCES.txt`, `LICENSE*`, `www.gtabase.com`, `rockstargames`, `playstation`, `Ferreira`, `GTABase`, `CollectPin`, `MapGenie`). Grand Theft Auto VI, Rockstar Games, PlayStation, PSN, PS5, PS Remote Play — товарные знаки соответствующих правообладателей.
