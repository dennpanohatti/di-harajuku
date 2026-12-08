'use strict';

const byId = id => document.getElementById(id);
const stage = byId('stage');
const screen = byId('screen');
const photo = byId('photo');
const exit = byId('exit');
const dialog = byId('capture');
const video = byId('video');
const indexes = [0, 1, 2];
const layers = ['paper', 'season', 'bubble0', 'bubble1', 'bubble2'];
const fontChoices = [
  ['auto','おまかせ'], ['maru','Zen丸ゴシック'], ['klee','Klee One（手書き風）'], ['zenmincho','Zenオールド明朝'], ['mincho','端末の明朝'],
  ['gothic','ゴシック'], ['biz','UDゴシック'], ['bold','太ゴシック'],
  ['clean','すっきりゴシック']
];
const defaults = {
  image: null, zoom: 1, panX: 50, panY: 50, enhance: true,
  menu: '', menuSize: 28, menuColor: '#473325', menuAngle: 0,
  showSeason: true, animate: true, seasonSize: 17, seasonStart: 70, seasonEnd: 130,
  commentType0: 'cloud', commentType1: 'cloud', commentType2: 'cloud',
  text0: '', text1: '', text2: '', visible0: false, visible1: false, visible2: false,
  bubbleSize0: 24, bubbleSize1: 24, bubbleSize2: 24,
  bubbleColor0: '#49362b', bubbleColor1: '#49362b', bubbleColor2: '#49362b',
  bubbleAngle0: 0, bubbleAngle1: 0, bubbleAngle2: 0,
  positions: {paper:[26,74],season:[82,63],bubble0:[73,22],bubble1:[28,24],bubble2:[60,63]}
};
for (const [prefix,index] of [['menu',''], ...indexes.map(i => ['bubble',i])]) {
  defaults[prefix+'Font'+index] = 'auto';
  defaults[prefix+'Outline'+index] = false;
  defaults[prefix+'OutlineColor'+index] = '#fff6e5';
}
const state = {...defaults, positions: {...defaults.positions}};
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
let db, photoURL, mediaStream, wakeLock, wakePending, holdTimer, holdPointer, noticeTimer;
let imageReady = false;
let cameraRequest = 0;
let imageRequest = 0;

function textSettings(prefix, index = '') {
  const id = field => prefix + field + index;
  const defaultSize = defaults[id('Size')];
  const fonts = fontChoices.map(([value,name]) => '<option value="'+value+'">'+name+'</option>').join('');
  return '<div class="type-grid"><label class="wide-setting">書体<select id="'+id('Font')+'">'+fonts+'</select></label><label>文字サイズ <output id="' + id('Size') + 'Value"></output>' +
    '<input type="range" id="' + id('Size') + '" min="12" max="44" value="' + defaultSize + '"></label>' +
    '<label>文字色<input type="color" id="' + id('Color') + '" value="' + defaults[id('Color')] + '"></label>' +
    '<label>角度 <output id="' + id('Angle') + 'Value"></output>' +
    '<input type="range" id="' + id('Angle') + '" min="-30" max="30" value="0"></label>' +
    '<label class="check"><input type="checkbox" id="'+id('Outline')+'"> 文字の縁取り</label>' +
    '<label>縁色<input type="color" id="'+id('OutlineColor')+'" value="#fff6e5"></label></div>';
}
byId('menuStyle').innerHTML = textSettings('menu');
byId('bubbleSettings').innerHTML = indexes.map(i =>
  '<fieldset class="bubble-fields"><legend>コメント ' + (i + 1) + '</legend>' +
  '<label class="check"><input type="checkbox" id="visible' + i + '"> 上映に表示</label>' +
  '<label>文章<textarea id="text' + i + '" rows="2" maxlength="120"></textarea></label>' +
  '<label>表示形式<select id="commentType' + i + '"><option value="cloud">雲の吹き出し</option><option value="paper">紙のカード</option><option value="ribbon">半透明の帯</option><option value="plain">文字のみ</option></select></label>' +
  textSettings('bubble', i) + '</fieldset>'
).join('');

const controls = [...document.querySelectorAll('#editor input:not([type=file]), #editor textarea, #editor select')];
function report(message) { byId('message').textContent = message; }
function save() {
  if (!db) return;
  try {
    const tx = db.transaction('draft', 'readwrite');
    tx.objectStore('draft').put(state, 'latest');
    tx.oncomplete = () => { byId('saveStatus').textContent = state.image ? '端末に保存済み' : ''; };
    tx.onabort = () => { byId('saveStatus').textContent = '端末への保存に失敗しました'; };
  } catch {
    byId('saveStatus').textContent = '端末への保存に失敗しました';
  }
}
function restore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('lunch-display', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('draft');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('storage blocked'));
    request.onsuccess = () => {
      db = request.result;
      const read = db.transaction('draft').objectStore('draft').get('latest');
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    };
  });
}
function syncControls() {
  for (const control of controls) {
    if (control.type === 'checkbox') control.checked = state[control.id];
    else control.value = state[control.id];
  }
}
function place(layerId) {
  const layer = byId(layerId);
  if (layer.hidden) return;
  const stageBounds = stage.getBoundingClientRect();
  if (!stageBounds.width || !stageBounds.height) return;
  const bounds = layer.getBoundingClientRect();
  const marginX = Math.min(50, bounds.width / stageBounds.width * 50 + 1.3);
  const marginY = Math.min(50, bounds.height / stageBounds.height * 50 + 1.7);
  const [x, y] = state.positions[layerId];
  const leftMargin = layerId === 'season' ? bounds.width / stageBounds.width * 18 + .7 : marginX;
  layer.style.left = clamp(x, leftMargin, 100 - marginX) + '%';
  layer.style.top = clamp(y, marginY, 100 - marginY) + '%';
}
function fit() {
  if (!imageReady) return;
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (!width || !height) return;
  const scale = Math.max(width / photo.naturalWidth, height / photo.naturalHeight) * state.zoom;
  const imageWidth = photo.naturalWidth * scale;
  const imageHeight = photo.naturalHeight * scale;
  Object.assign(photo.style, {
    width: imageWidth + 'px', height: imageHeight + 'px',
    left: (width - imageWidth) * state.panX / 100 + 'px',
    top: (height - imageHeight) * state.panY / 100 + 'px',
    filter: state.enhance ? 'brightness(1.06) saturate(1.17) contrast(1.045) sepia(.075)' : 'none'
  });
}
function layout() { fit(); layers.forEach(place); }
function styleText(id, prefix, index = '') {
  const el = byId(id);
  const size = state[prefix + 'Size' + index];
  const angle = state[prefix + 'Angle' + index];
  el.style.setProperty('--font-size', (size / 13.66) + 'cqw');
  el.style.setProperty('--text-color', state[prefix + 'Color' + index]);
  el.style.setProperty('--angle', angle + 'deg');
  el.dataset.font = state[prefix + 'Font' + index];
  el.classList.toggle('outlined', state[prefix + 'Outline' + index]);
  el.style.setProperty('--outline-color', state[prefix + 'OutlineColor' + index]);
  byId(prefix + 'Size' + index + 'Value').value = size;
  byId(prefix + 'Angle' + index + 'Value').value = angle + '°';
}
function drawLayers() {
  const dishes = [];
  for (const line of state.menu.split('\n')) {
    const dish = line.trim();
    if (!dish) continue;
    if (/^\s/.test(line) && dishes.length) dishes[dishes.length - 1] += '\n' + dish;
    else if (dishes.length < 6) dishes.push(dish);
    else break;
  }
  const paper = byId('paper');
  paper.replaceChildren(...dishes.map(dish => {
    const item = document.createElement('li');
    item.textContent = dish;
    return item;
  }));
  paper.hidden = dishes.length === 0;
  styleText('paper', 'menu');
  const season = byId('season');
  season.hidden = !state.showSeason;
  season.style.width = state.seasonSize + '%';
  season.classList.toggle('animated', state.animate);
  season.style.setProperty('--start-angle', state.seasonStart + 'deg');
  season.style.setProperty('--end-angle', state.seasonEnd + 'deg');
  const tilt = state.seasonEnd;
  const radians = tilt * Math.PI / 180;
  const mouthX = 48 + 48 * Math.sin(radians);
  const mouthY = 50 - 48 * Math.cos(radians);
  byId('grainOrigin').setAttribute('transform', 'translate(' + (mouthX - 50).toFixed(2) + ' ' + (mouthY - 64).toFixed(2) + ')');
  season.classList.toggle('pouring', tilt > 90);
  byId('seasonSizeValue').value = state.seasonSize + '%';
  byId('seasonStartValue').value = state.seasonStart + '°';
  byId('seasonEndValue').value = state.seasonEnd + '°';
  for (const i of indexes) {
    const bubble = byId('bubble' + i);
    bubble.textContent = state['text' + i];
    bubble.dataset.format = state['commentType' + i];
    bubble.hidden = !state['visible' + i] || !bubble.textContent.trim();
    styleText('bubble' + i, 'bubble', i);
  }
  layout();
}
function setPhoto(blob) {
  imageReady = false;
  byId('play').disabled = byId('adjust').disabled = true;
  byId('empty').hidden = false;
  byId('empty').textContent = blob ? '写真を読み込み中' : '撮影した写真をここに表示します';
  if (photoURL) URL.revokeObjectURL(photoURL);
  photoURL = blob ? URL.createObjectURL(blob) : null;
  if (photoURL) photo.src = photoURL;
  else photo.removeAttribute('src');
}
photo.addEventListener('load', () => {
  if (photo.src !== photoURL || !photo.naturalWidth) return;
  imageReady = true;
  byId('empty').hidden = true;
  byId('play').disabled = byId('adjust').disabled = false;
  byId('camera').textContent = '撮り直す';
  layout();
});
photo.addEventListener('error', () => {
  if (!photoURL) return;
  setPhoto(null);
  report('保存された写真を開けませんでした。撮り直すか、別の写真を選んでください。');
});
function resetCrop() {
  Object.assign(state, {zoom:1, panX:50, panY:50});
  for (const id of ['zoom','panX','panY']) byId(id).value = state[id];
  fit();
}
function usePhoto(blob) {
  state.image = blob;
  state.enhance = byId('enhance').checked = true;
  resetCrop();
  setPhoto(blob);
  report('');
  save();
}
function makeJpeg(source, width, height) {
  if (!width || !height) return Promise.reject(new Error('empty image'));
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 2600 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d', {alpha:false}).drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('image conversion')), 'image/jpeg', .94
  ));
}
async function importPhoto(file) {
  const request = ++imageRequest;
  const url = URL.createObjectURL(file);
  try {
    const source = new Image();
    await new Promise((resolve, reject) => {
      source.onload = resolve;
      source.onerror = reject;
      source.src = url;
    });
    const jpeg = await makeJpeg(source, source.naturalWidth, source.naturalHeight);
    if (request === imageRequest) usePhoto(jpeg);
  } catch {
    if (request === imageRequest) report('写真を開けませんでした。JPEGを選ぶか、カメラで撮り直してください。');
  } finally {
    URL.revokeObjectURL(url);
  }
}
function closeCamera() {
  cameraRequest++;
  mediaStream?.getTracks().forEach(track => track.stop());
  mediaStream = null;
  video.srcObject = null;
  byId('take').disabled = true;
  if (dialog.open) dialog.close();
}
function enableShutter() {
  byId('take').disabled = !dialog.open || !mediaStream || !video.videoWidth;
}
async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    byId('native').click();
    return;
  }
  dialog.showModal();
  const request = ++cameraRequest;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}, audio:false});
    if (request !== cameraRequest || !dialog.open) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    mediaStream = stream;
    video.srcObject = stream;
    await video.play();
    enableShutter();
  } catch {
    if (request !== cameraRequest) return;
    closeCamera();
    byId('nativeFallback').hidden = false;
    report('カメラを開けませんでした。「端末のカメラを使う」か、写真を選んでください。');
  }
}
async function capturePhoto() {
  const request = ++imageRequest;
  byId('take').disabled = true;
  try {
    const jpeg = await makeJpeg(video, video.videoWidth, video.videoHeight);
    if (request === imageRequest && dialog.open) usePhoto(jpeg);
  } catch {
    report('撮影できませんでした。もう一度お試しください。');
  } finally {
    closeCamera();
  }
}
function notifyScreen(message) {
  const notice = byId('screenNotice');
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 6500);
}
async function keepAwake() {
  if (screen.hidden || document.hidden || wakeLock || wakePending) return;
  wakePending = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (screen.hidden) { await lock.release(); return; }
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch {
    if (!screen.hidden) notifyScreen('画面が消える場合は、iPadの設定で自動ロックを調整してください。');
  } finally {
    wakePending = false;
  }
}
function beginShow() {
  if (!imageReady || !screen.hidden) return;
  screen.hidden = false;
  byId('screenSlot').append(stage);
  byId('editor').hidden = true;
  document.body.classList.add('showing');
  layout();
  requestAnimationFrame(layout);
  keepAwake();
}
function clearHold() {
  clearTimeout(holdTimer);
  holdTimer = null;
  holdPointer = null;
  exit.classList.remove('holding');
}
function endShow() {
  clearHold();
  if (screen.hidden) return;
  byId('editor').hidden = false;
  byId('previewSlot').append(stage);
  screen.hidden = true;
  document.body.classList.remove('showing');
  clearTimeout(noticeTimer);
  byId('screenNotice').hidden = true;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  layout();
  byId('play').focus({preventScroll:true});
}
function startHold(pointer) {
  if (screen.hidden || holdTimer) return;
  holdPointer = pointer;
  exit.classList.add('holding');
  holdTimer = setTimeout(endShow, 3000);
}
exit.addEventListener('pointerdown', event => {
  if (event.pointerType === 'touch' || !event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  startHold(event.pointerId);
  try { exit.setPointerCapture(event.pointerId); } catch {}
});
for (const type of ['pointerup','pointercancel','lostpointercapture']) {
  exit.addEventListener(type, event => { if (event.pointerId === holdPointer) clearHold(); });
}
exit.addEventListener('touchstart', event => {
  event.preventDefault();
  if (event.touches.length === 1) startHold('touch:' + event.changedTouches[0].identifier);
  else clearHold();
}, {passive:false});
exit.addEventListener('touchmove', event => {
  event.preventDefault();
  const bounds = exit.getBoundingClientRect();
  const touch = Array.from(event.touches).find(item => 'touch:' + item.identifier === holdPointer);
  if (touch && (touch.clientX < bounds.left - 12 || touch.clientX > bounds.right + 12 || touch.clientY < bounds.top - 12 || touch.clientY > bounds.bottom + 12)) clearHold();
}, {passive:false});
for (const type of ['touchend','touchcancel']) {
  exit.addEventListener(type, event => {
    event.preventDefault();
    if (Array.from(event.changedTouches).some(item => 'touch:' + item.identifier === holdPointer)) clearHold();
  }, {passive:false});
}
for (const type of ['contextmenu','selectstart','dragstart','click']) {
  exit.addEventListener(type, event => event.preventDefault());
}
exit.addEventListener('keydown', event => {
  if (!['Enter',' '].includes(event.key)) return;
  event.preventDefault();
  if (!event.repeat) startHold('keyboard');
});
exit.addEventListener('keyup', event => {
  if (['Enter',' '].includes(event.key) && holdPointer === 'keyboard') clearHold();
});
exit.addEventListener('blur', clearHold);
for (const type of ['selectstart','contextmenu','dragstart']) {
  screen.addEventListener(type, event => event.preventDefault());
}

for (const control of controls) {
  control.addEventListener(control.tagName === 'SELECT' ? 'change' : 'input', () => {
    const {id, type, value, checked} = control;
    if (id.startsWith('visible')) {
      const selected = indexes.filter(i => state['visible' + i]).length;
      if (checked && selected >= 2) {
        control.checked = false;
        byId('bubbleStatus').textContent = '先に表示中のコメントを1つ外してください。';
        return;
      }
      byId('bubbleStatus').textContent = '';
    }
    state[id] = type === 'checkbox' ? checked : type === 'range' ? Number(value) : value;
    if (['zoom','panX','panY','enhance'].includes(id)) fit();
    else drawLayers();
    save();
  });
}
for (const id of layers) {
  const layer = byId(id);
  let drag;
  layer.addEventListener('pointerdown', event => {
    if (!screen.hidden || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    const bounds = layer.getBoundingClientRect();
    drag = {id:event.pointerId, x:event.clientX-bounds.left-bounds.width/2, y:event.clientY-bounds.top-bounds.height/2};
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const bounds = stage.getBoundingClientRect();
    state.positions[id] = [
      clamp((event.clientX - bounds.left - drag.x) / bounds.width * 100, 0, 100),
      clamp((event.clientY - bounds.top - drag.y) / bounds.height * 100, 0, 100)
    ];
    place(id);
  });
  layer.addEventListener('lostpointercapture', () => { drag = null; save(); });
}
byId('camera').addEventListener('click', openCamera);
byId('closeCamera').addEventListener('click', closeCamera);
byId('systemCamera').addEventListener('click', () => { closeCamera(); byId('native').click(); });
byId('nativeFallback').addEventListener('click', () => byId('native').click());
dialog.addEventListener('cancel', closeCamera);
video.addEventListener('loadedmetadata', enableShutter);
byId('take').addEventListener('click', capturePhoto);
for (const id of ['file', 'native']) {
  byId(id).addEventListener('change', event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) importPhoto(file);
  });
}
byId('reset').addEventListener('click', () => { resetCrop(); save(); });
byId('play').addEventListener('click', beginShow);
new ResizeObserver(layout).observe(stage);
document.fonts?.addEventListener('loadingdone', layout);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearHold(); else keepAwake(); });
window.addEventListener('pagehide', () => { clearHold(); closeCamera(); });

async function checkOffline() {
  const status = byId('offline');
  if (!navigator.serviceWorker || location.protocol === 'file:') {
    status.textContent = location.protocol === 'file:' ? 'ローカル確認用' : 'このブラウザーではオフライン準備不可';
    return;
  }
  function verify() {
    const worker = navigator.serviceWorker.controller;
    if (!worker) return;
    const channel = new MessageChannel();
    const timeout = setTimeout(() => {
      channel.port1.close();
      status.textContent = 'オフライン準備を確認できません';
    }, 5000);
    channel.port1.onmessage = event => {
      clearTimeout(timeout);
      channel.port1.close();
      status.textContent = event.data === true ? 'オフライン準備完了' : 'オフライン準備が未完了';
    };
    worker.postMessage('verify-lunch-assets', [channel.port2]);
  }
  try {
    navigator.serviceWorker.addEventListener('controllerchange', verify);
    await navigator.serviceWorker.register('./sw.js');
    verify();
    setTimeout(() => {
      if (!navigator.serviceWorker.controller) status.textContent = 'オンラインのまま開き直してください';
    }, 12000);
  } catch {
    status.textContent = 'オフライン準備に失敗しました';
  }
}
async function initialize() {
  byId('editor').inert = true;
  checkOffline();
  try {
    const previous = await restore();
    if (previous) {
      Object.assign(state, previous);
      state.positions = {...defaults.positions, ...previous.positions};
      if (!Object.hasOwn(previous, 'visible0')) {
        indexes.filter(i => state['text' + i].trim()).slice(0, 2).forEach(i => { state['visible' + i] = true; });
      }
      if (state.image) byId('saveStatus').textContent = '端末に保存済み';
    }
  } catch {
    byId('saveStatus').textContent = 'この画面では端末に保存できません';
  } finally {
    syncControls();
    setPhoto(state.image);
    drawLayers();
    byId('editor').inert = false;
  }
}
const qrDialog = byId('qrDialog');
function showShareCode() {
  const status = byId('qrStatus');
  const canvas = byId('qrCanvas');
  const link = byId('qrLink');
  canvas.hidden = link.hidden = true;
  qrDialog.showModal();
  if (location.protocol !== 'https:' || ['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
    status.textContent = 'この確認版には公開URLがありません。最新版をHTTPSで公開すると、ここにQRコードが表示されます。';
    return;
  }
  try {
    const url = new URL('./', location.href).href;
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const count = qr.getModuleCount();
    const quietZone = 4;
    const cellSize = 8;
    canvas.width = canvas.height = (count + quietZone * 2) * cellSize;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle = '#000';
    for (let y=0; y<count; y++) {
      for (let x=0; x<count; x++) {
        if (qr.isDark(y,x)) ctx.fillRect((x+quietZone)*cellSize,(y+quietZone)*cellSize,cellSize,cellSize);
      }
    }
    status.textContent = '別のiPadのカメラで読み取ってください。';
    link.href = url;
    link.textContent = url;
    canvas.hidden = link.hidden = false;
  } catch {
    status.textContent = 'QRコードを表示できませんでした。';
  }
}
byId('showQR').addEventListener('click', showShareCode);
function sizePreviewForDevice() {
  const ratio = window.innerWidth / window.innerHeight;
  stage.style.setProperty('--preview-ratio', ratio > 1 ? String(ratio) : '4 / 3');
}
window.addEventListener('resize', sizePreviewForDevice, {passive:true});
sizePreviewForDevice();

initialize();
