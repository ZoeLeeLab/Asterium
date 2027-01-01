/* global document, window, parent, ResizeObserver */
// Loaded as raw source in the dedicated card origin. Establish a private port
// before parsing partner content. No generic message forwarding or IPC.
window.addEventListener('message', event => {
  if (event.source !== parent || !event.ports[0] || event.data?.type !== 'render') return;
  const {source, saved} = event.data;
  const port = event.ports[0];
  const send = MessagePort.prototype.postMessage.bind(port);
  const pending = new Map();
  let seq = 0, activated = false;
  port.onmessage = ({data}) => {
    if (data.type === 'theme') {
      for (const key of ['fontFamily','fontSize','lineHeight','color']) {
        document.documentElement.style.setProperty('--chat-' + key, data[key]);
      }
      return;
    }
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    if (data.error) entry.reject(new Error(data.error));
    else entry.resolve(data.value);
  };
  function invoke(action, target, content) {
    if (!activated) return Promise.reject(new Error('请点击卡片中的按钮再访问文件或网络'));
    activated = false;
    if (typeof target !== 'string' || target.length > 2048 || pending.size) return Promise.reject(new Error('请求无效或上一个请求仍在进行'));
    if (action === 'writeText' && (typeof content !== 'string' || content.length > 131072)) return Promise.reject(new Error('写入内容无效或过长'));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, {resolve, reject});
      send({ type:'io', id, input: action === 'writeText' ? {action,target,content} : {action,target} });
    });
  }
  const defer = window.setTimeout.bind(window);
  let saving = false, latest;
  function publish() {
    if (latest === undefined) { saving = false; return; }
    send({type:'save', state:latest});
    latest = undefined;
    saving = true;
    defer(publish, 120);
  }
  function flush() {
    if (latest === undefined) return;
    send({type:'save', state:latest});
    latest = undefined;
  }
  const api = Object.freeze({
    state: typeof saved === 'string' ? JSON.parse(saved) : null,
    save(value) {
      const state = JSON.stringify(value);
      if (typeof state !== 'string' || state.length > 32768) throw new Error('存档过大或格式无效');
      latest = state;
      if (!saving) publish();
    },
    readText: path => invoke('readText', path),
    readImage: path => invoke('readImage', path),
    list: (path = '.') => invoke('list', path).then(JSON.parse),
    writeText: (path, content) => invoke('writeText', path, content),
    get: url => invoke('get', url),
  });
  Object.defineProperty(window, 'asterium', { value: api });
  for (const key of ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel','WebTransport','open','showOpenFilePicker','showSaveFilePicker','showDirectoryPicker']) {
    Object.defineProperty(window, key, { value: undefined });
  }
  const stop = e => e.preventDefault();
  for (const type of ['drop','dragover','submit','auxclick']) window.addEventListener(type, stop, true);
  window.addEventListener('click', e => {
    if (e.target?.closest?.('a,input[type=file]')) e.preventDefault();
    if (!e.isTrusted) return;
    activated = true;
    defer(() => { activated = false; flush(); }, 0);
  }, true);
  const input = window.HTMLInputElement.prototype;
  Object.defineProperty(input, 'showPicker', { value: undefined });
  let last = 0;
  const observer = new ResizeObserver(() => {
    const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (height > 0 && height !== last) send({type:'size', height:last=height});
  });
  setInterval(() => send({type:'alive'}), 1500);
  document.documentElement.innerHTML = '<meta charset="utf-8"><meta name="referrer" content="no-referrer"><style>body{margin:0;display:flow-root;overflow-wrap:anywhere;font-family:var(--chat-fontFamily,system-ui);font-size:var(--chat-fontSize,14px);line-height:var(--chat-lineHeight,1.55);color:var(--chat-color,#303747);background:transparent}*{box-sizing:border-box}button,input,select,textarea{font:inherit}button{cursor:pointer}canvas,svg,img{max-width:100%}</style>' + source;
  // The fixed shell has already loaded. Execute only inline scripts in document
  // order without reopening the document or resetting the isolated world.
  for (const script of Array.from(document.scripts)) {
    if (script.hasAttribute('src')) continue;
    const active = document.createElement('script');
    active.type = script.type;
    active.textContent = script.textContent;
    script.replaceWith(active);
  }
  document.dispatchEvent(new window.Event('DOMContentLoaded'));
  window.dispatchEvent(new window.Event('load'));
  observer.observe(document.documentElement);
  send({type:'ready'});
}, {once:true});
