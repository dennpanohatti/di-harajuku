(function () {
  'use strict';
  var get = function (id) { return document.getElementById(id); };
  var photoKey = 'di-harajuku-ios8-photo';
  var textKey = 'di-harajuku-ios8-text';
  var photo = '';
  var busy = false;
  var menu = get('menu');
  var memo = get('memo');
  var preview = get('preview');
  var screenPhoto = get('photo');
  var screen = get('screen');

  function status(message) { get('status').textContent = message; }
  function saveText() {
    try {
      localStorage.setItem(textKey, JSON.stringify({menu:menu.value,memo:memo.value}));
    } catch (error) {
      status('文章を保存できませんでした。Safariの保存設定を確認してください。');
    }
  }

  function fillImage(image) {
    var parent = image.parentNode;
    var width = parent.clientWidth;
    var height = parent.clientHeight;
    if (!width || !height || !image.naturalWidth || !image.naturalHeight) return;
    var scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    image.style.width = Math.ceil(image.naturalWidth * scale) + 'px';
    image.style.height = Math.ceil(image.naturalHeight * scale) + 'px';
  }

  function refreshImages() {
    fillImage(preview);
    fillImage(screenPhoto);
  }
  preview.onload = screenPhoto.onload = refreshImages;
  window.addEventListener('resize', refreshImages, false);
  window.addEventListener('orientationchange', function () {
    setTimeout(refreshImages, 250);
  }, false);

  function showPreview(url) {
    photo = url;
    preview.src = url;
    get('empty').hidden = true;
    get('play').disabled = busy;
  }

  function finishImport(message) {
    busy = false;
    get('play').disabled = !photo;
    status(message);
  }

  get('file').addEventListener('change', function () {
    var file = this.files && this.files[0];
    if (!file || busy) return;
    busy = true;
    get('play').disabled = true;
    status('写真を読み込み中…');
    var reader = new FileReader();
    reader.onerror = function () { finishImport('写真を読めませんでした。'); };
    reader.onload = function () {
      var image = new Image();
      image.onerror = function () {
        finishImport('この写真を開けません。標準カメラの写真かJPEGを選んでください。');
      };
      image.onload = function () {
        try {
          var canvas = document.createElement('canvas');
          var scale = Math.min(1, 1024 / Math.max(image.width, image.height));
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          var context = canvas.getContext('2d');
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          var jpeg = canvas.toDataURL('image/jpeg', 0.78);
          if (jpeg.indexOf('data:image/jpeg') !== 0) throw new Error('JPEG');
          showPreview(jpeg);
          try {
            localStorage.setItem(photoKey, jpeg);
            finishImport('この端末に写真を保存しました。');
          } catch (error) {
            finishImport('上映できますが、写真を端末に保存できませんでした。');
          }
        } catch (error) {
          finishImport('写真を加工できませんでした。別の写真を選んでください。');
        }
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
    this.value = '';
  }, false);

  menu.addEventListener('input', saveText, false);
  memo.addEventListener('input', saveText, false);
  get('play').addEventListener('click', function () {
    if (!photo || busy) return;
    var list = get('dishes');
    var lines = menu.value.split(/\r?\n/);
    var count = 0;
    list.innerHTML = '';
    for (var index = 0; index < lines.length && count < 6; index++) {
      var line = lines[index].trim();
      if (!line) continue;
      var item = document.createElement('li');
      item.textContent = line;
      list.appendChild(item);
      count++;
    }
    list.hidden = !count;
    get('note').textContent = memo.value.trim();
    get('note').hidden = !memo.value.trim();
    screen.hidden = false;
    get('editor').hidden = true;
    document.body.style.overflow = 'hidden';
    screenPhoto.src = photo;
    refreshImages();
  }, false);

  var exit = get('exit');
  function returnToEditor() {
    screen.hidden = true;
    get('editor').hidden = false;
    document.body.style.overflow = '';
    refreshImages();
  }
  exit.addEventListener('click', returnToEditor, false);
  exit.addEventListener('contextmenu', function (event) { event.preventDefault(); }, false);

  try {
    var saved = JSON.parse(localStorage.getItem(textKey) || '{}');
    menu.value = saved.menu || '';
    memo.value = saved.memo || '';
    var savedPhoto = localStorage.getItem(photoKey);
    if (savedPhoto) showPreview(savedPhoto);
  } catch (error) {
    status('Safariの保存領域を読み込めませんでした。');
  }

  var cache = window.applicationCache;
  var cacheLabel = get('cache');
  function cacheReady() { cacheLabel.textContent = 'オフライン準備完了。通信を切って再起動を確認してください。'; }
  if (!cache) {
    cacheLabel.textContent = 'このブラウザーは旧版のオフライン保存方式に対応していません。';
  } else {
    cache.addEventListener('cached', cacheReady, false);
    cache.addEventListener('noupdate', cacheReady, false);
    cache.addEventListener('updateready', cacheReady, false);
    cache.addEventListener('error', function () {
      if (cache.status === 1 || cache.status === 4) cacheReady();
      else cacheLabel.textContent = 'オフライン準備を確認できません。初回はPCの配信を起動してください。';
    }, false);
    if (cache.status === 1 || cache.status === 4) cacheReady();
  }
}());