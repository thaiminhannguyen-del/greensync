/* GreenSync V2.0 navigation, desktop tab alerts, and local inbox. */
(() => {
  'use strict';
  const VALID_PAGES = new Set(['overview', 'control', 'monitor', 'history', 'settings']);
  const INBOX_KEY = 'agrinova.v2.notification-inbox.v1';
  const INBOX_LIMIT = 90;
  const DEFAULT_TITLE = 'GreenSync | Nhà kính xanh thông minh';
  const IS_PHONE = /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(navigator.userAgent) || (/Android/i.test(navigator.userAgent) && window.matchMedia('(max-width: 800px)').matches);
  let entries = readEntries();
  let drawerOpen = false;
  let lastFocus = null;

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    const requestedPage = location.hash.replace('#', '');
    navigate(VALID_PAGES.has(requestedPage) ? requestedPage : 'overview', false);
    document.querySelectorAll('[data-nav]').forEach((button) => {
      button.addEventListener('click', () => navigate(button.dataset.nav));
    });
    document.querySelectorAll('[data-go]').forEach((button) => {
      button.addEventListener('click', () => navigate(button.dataset.go));
    });
    window.addEventListener('agrinova:navigate', (event) => navigate(event.detail?.page || 'overview'));
    window.addEventListener('hashchange', () => {
      const next = location.hash.slice(1);
      if (VALID_PAGES.has(next)) navigate(next, false);
      if (next === 'notifications') openDrawer();
    });

    document.getElementById('openNotifications')?.addEventListener('click', openDrawer);
    document.getElementById('closeNotifications')?.addEventListener('click', closeDrawer);
    document.getElementById('notificationBackdrop')?.addEventListener('click', closeDrawer);
    document.getElementById('markAllRead')?.addEventListener('click', () => {
      entries.forEach((entry) => { entry.read = true; });
      persistEntries(); renderNotifications();
    });
    document.getElementById('goToAlertLog')?.addEventListener('click', () => { closeDrawer(); navigate('monitor'); document.querySelector('.alerts-panel')?.scrollIntoView({behavior:'smooth',block:'start'}); });
    document.getElementById('overviewAllAlerts')?.addEventListener('click', openDrawer);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && drawerOpen) closeDrawer();
    });
    window.addEventListener('agrinova:alert', (event) => {
      const alert = event.detail || {};
      if (!['info','warning','error','critical','danger'].includes(String(alert.level))) return;
      receive({
        id: String(alert.id || `local-${Date.now()}-${Math.random().toString(16).slice(2)}`),
        title: String(alert.title || 'Cảnh báo GreenSync'),
        body: String(alert.message || ''),
        level: alert.level === 'info' ? 'info' : alert.level === 'warning' ? 'warning' : 'error',
        t: alert.t || Date.now(),
        action: alert.action === 'relay1' ? 'relay1' : null,
        read: false,
      });
    });
    window.addEventListener('storage', (event) => {
      if (event.key !== INBOX_KEY) return;
      entries = readEntries(); renderNotifications();
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        const payload = event.data;
        if (payload?.type === 'agrinova:push' && payload.event) receive(normalizePush(payload.event));
        if (payload?.type === 'agrinova:push-backlog' && Array.isArray(payload.events)) {
          for (const item of payload.events) receive(normalizePush(item));
        }
      });
      window.addEventListener('load', () => navigator.serviceWorker.ready.then((registration) => {
        registration.active?.postMessage({ type: 'agrinova:sync-push' });
      }).catch(() => {}));
    }

    // Preserve the core script's DOM IDs: these are display-only mirror values.
    const mirror = [
      ['cropConditionValue','summaryCondition'],
      ['soilOneValue','summarySoilOne'],
      ['soilTwoValue','summarySoilTwo'],
      ['lastUpdatedValue','summaryUpdated'],
    ];
    mirror.forEach(([sourceId, targetId]) => {
      const source = document.getElementById(sourceId);
      const target = document.getElementById(targetId);
      if (!source || !target) return;
      const sync = () => { target.textContent = source.textContent; };
      new MutationObserver(sync).observe(source, {childList:true,characterData:true,subtree:true});
      sync();
    });

    if (location.hash === '#notifications') openDrawer();
    renderNotifications();
    initPushSettings();
  }

  function navigate(page, updateHash = true) {
    if (!VALID_PAGES.has(page)) return;
    document.querySelectorAll('[data-view]').forEach((view) => {
      const active = view.dataset.view === page;
      view.hidden = !active;
      view.classList.toggle('is-active', active);
    });
    document.querySelectorAll('[data-nav]').forEach((button) => {
      const active = button.dataset.nav === page;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (updateHash && location.hash !== `#${page}`) history.replaceState(null, '', `#${page}`);
    window.scrollTo({top:0,behavior:'instant'});
    window.dispatchEvent(new CustomEvent('greensync:view-changed',{detail:{page}}));
    // Canvas is inside hidden views; redraw when it becomes measurable.
    if (page === 'monitor') requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }

  function readEntries() {
    try {
      const value = JSON.parse(localStorage.getItem(INBOX_KEY) || '[]');
      return Array.isArray(value) ? value.filter((row) => row && row.id && row.title).slice(0, INBOX_LIMIT) : [];
    } catch (_) { return []; }
  }
  function persistEntries() { try { localStorage.setItem(INBOX_KEY, JSON.stringify(entries.slice(0, INBOX_LIMIT))); } catch (_) {} }
  function normalizePush(event) {
    return {
      id: String(event.id || `push-${Date.now()}-${Math.random().toString(16).slice(2)}`),
      title: String(event.title || 'Thông báo GreenSync').slice(0, 120),
      body: String(event.body || '').slice(0, 250),
      level: event.level === 'warning' ? 'warning' : event.level === 'error' || event.level === 'critical' ? 'error' : 'info',
      t: Number(event.t) || Date.now(),
      read: false,
    };
  }
  function receive(raw) {
    if (entries.some((entry) => entry.id === raw.id)) return;
    entries.unshift({...raw, title:String(raw.title).slice(0, 120),body:String(raw.body || '').slice(0, 250)});
    entries = entries.slice(0, INBOX_LIMIT);
    persistEntries(); renderNotifications();
  }
  function renderNotifications() {
    const unread = entries.filter((entry) => !entry.read).length;
    const badge = document.getElementById('notificationBadge');
    if (badge) { badge.hidden = unread === 0; badge.textContent = unread > 99 ? '99+' : String(unread); }
    const count = document.getElementById('notificationCount');
    if (count) count.textContent = String(unread);
    const button = document.getElementById('openNotifications');
    if (button) button.setAttribute('aria-label', unread ? `Mở thông báo, ${unread} chưa đọc` : 'Mở thông báo');
    const list = document.getElementById('notificationList');
    if (list) {
      list.replaceChildren();
      if (!entries.length) {
        const text = document.createElement('p'); text.className='v2-empty'; text.textContent='Chưa có thông báo.'; list.append(text);
      }
      for (const item of entries) {
        const control=document.createElement('button');
        control.type='button';
        control.className=`v2-notification is-${item.level === 'warning' ? 'warning' : item.level === 'error' ? 'error' : 'info'}${item.read ? '' : ' is-unread'}`;
        const icon=document.createElement('div');icon.className='v2-notification__icon';
        const iconTag=document.createElement('i');iconTag.className=`fa-solid ${item.level==='warning'?'fa-triangle-exclamation':item.level==='error'?'fa-circle-exclamation':'fa-circle-info'}`;icon.append(iconTag);
        const copy=document.createElement('div');copy.className='v2-notification__text';
        const title=document.createElement('strong');title.textContent=item.title;
        const body=document.createElement('span');body.textContent=item.body;
        const time=document.createElement('small');
        time.textContent=new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(item.t));
        copy.append(title,body,time);control.append(icon,copy);
        if(!item.read){const dot=document.createElement('span');dot.className='v2-unread-dot';control.append(dot);}
        control.addEventListener('click',()=>{item.read=true;persistEntries();renderNotifications();if(item.action==='relay1'){closeDrawer();const target=document.querySelector('.v2-view[data-view=\"control\"]');if(target){document.querySelectorAll('.v2-view[data-view]').forEach(view=>{view.hidden=view!==target;});window.location.hash='#control';window.dispatchEvent(new CustomEvent('greensync:view-changed',{detail:{page:'control'}}));requestAnimationFrame(()=>document.querySelector('[data-device=\"ricePump\"]')?.scrollIntoView({behavior:'smooth',block:'center'}));}}});
        list.append(control);
      }
    }
    const preview = document.getElementById('overviewAlerts');
    if(preview){
      preview.replaceChildren();
      const recent=entries.filter((v)=>!v.read).slice(0,2);
      if(!recent.length){const empty=document.createElement('p');empty.className='v2-empty';empty.textContent='Không có cảnh báo chưa đọc.';preview.append(empty);}
      for(const item of recent){const row=document.createElement('div');row.className='v2-overview-alert-item';const title=document.createElement('strong');title.textContent=item.title;const detail=document.createElement('span');detail.textContent=item.body;row.append(title,detail);preview.append(row);}
    }
    // Explicit desktop behavior: change favicon and tab title, not Windows notifications.
    const fav = document.querySelector('link[rel="icon"]');
    if(fav)fav.href=unread && !IS_PHONE ? 'icons/favicon-alert.png' : 'favicon.ico';
    document.title=unread && !IS_PHONE ? `(! ${unread}) ${DEFAULT_TITLE}` : DEFAULT_TITLE;
    if(IS_PHONE && 'setAppBadge' in navigator){
      try { if(unread)navigator.setAppBadge(unread).catch(()=>{});else navigator.clearAppBadge?.().catch(()=>{}); }catch(_){}
    }
  }
  function openDrawer() {
    if(drawerOpen)return;
    drawerOpen=true;
    lastFocus=document.activeElement;
    const backdrop=document.getElementById('notificationBackdrop');
    const drawer=document.getElementById('notificationDrawer');
    if(backdrop)backdrop.hidden=false;
    if(drawer)drawer.hidden=false;
    document.getElementById('openNotifications')?.setAttribute('aria-expanded','true');
    document.getElementById('closeNotifications')?.focus();
  }
  function closeDrawer(){
    if(!drawerOpen)return;
    drawerOpen=false;
    document.getElementById('notificationBackdrop').hidden=true;
    document.getElementById('notificationDrawer').hidden=true;
    document.getElementById('openNotifications')?.setAttribute('aria-expanded','false');
    lastFocus?.focus?.();
  }

  // One phone-only on/off switch. A Worker URL is configured at deploy time,
  // never as a public editable field in the app. The pairing code is requested
  // only the first time the user turns Push on, and is never saved.
  const PUSH_URL_KEY = 'agrinova.v2.push-api.v1'; // Legacy migration only.
  let pushBusy = false;

  function pushStatus(message) {
    const node = document.getElementById('pushStatus');
    if (node) node.textContent = message;
  }
  function normalizeApiBase(value) {
    try {
      const url = new URL(String(value || '').trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
          (url.pathname !== '/' && url.pathname !== '')) return null;
      return url.origin;
    } catch (_) { return null; }
  }
  function configuredPushApi() {
    // The public URL is supplied by push-config.js during Cloudflare deployment.
    const configured = normalizeApiBase((window.GREENSYNC_PUSH || window.AGRINOVA_PUSH)?.apiBase);
    if (configured) return configured;
    // Users already registered through the old V2.0 setup can still disable it.
    try { return normalizeApiBase(localStorage.getItem(PUSH_URL_KEY)); }
    catch (_) { return null; }
  }
  function decodeVapid(base64) {
    const padding = '='.repeat((4 - base64.length % 4) % 4);
    const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
  }
  async function fetchError(response, fallback) {
    try { return (await response.json())?.error || fallback; }
    catch (_) { return fallback; }
  }
  async function currentSubscription() {
    const registration = await navigator.serviceWorker.ready;
    return {registration, subscription: await registration.pushManager.getSubscription()};
  }
  function initPushSettings() {
    const panel = document.getElementById('mobilePushPanel');
    const input = document.getElementById('pushEnabled');
    if (!panel || !input) return;
    panel.hidden = false;
    if (!IS_PHONE) {input.disabled=true;pushStatus('Mở GreenSync trên điện thoại để bật hoặc tắt Web Push.');return;}
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || !window.isSecureContext) {
      input.disabled = true;
      pushStatus('Trình duyệt này chưa hỗ trợ Web Push. Hãy dùng GreenSync qua HTTPS trên điện thoại.');
      return;
    }
    const configured = configuredPushApi();
    if (!configured) {
      input.disabled = true;
      pushStatus('Web Push chưa được kết nối với Cloudflare Worker. Cần cấu hình push-config.js trên website.');
      return;
    }
    // Actual browser registration is the source of truth, not a saved checkbox value.
    currentSubscription().then(({subscription}) => {
      input.checked = Boolean(subscription);
      pushStatus(subscription ? 'Đang bật thông báo trên điện thoại này.' : 'Đang tắt thông báo đẩy.');
    }).catch(() => pushStatus('Chưa kiểm tra được trạng thái Web Push.'));

    input.addEventListener('change', async () => {
      if (pushBusy) return;
      pushBusy = true;
      input.disabled = true;
      const wanted = input.checked;
      const api = configuredPushApi();
      try {
        if (wanted) {
          if (!api) throw new Error('Chưa cấu hình địa chỉ máy chủ Web Push.');
          // iPhone requires an installed Home Screen web app for Push.
          if (/iPhone|iPod/i.test(navigator.userAgent) &&
              !window.matchMedia('(display-mode: standalone)').matches && navigator.standalone !== true) {
            throw new Error('Trên iPhone, hãy thêm GreenSync vào Màn hình chính rồi mở từ biểu tượng ứng dụng.');
          }
          // Request permission from this direct change interaction (iOS requirement).
          const permission = await Notification.requestPermission();
          if (permission !== 'granted') throw new Error('Cậu chưa cấp quyền thông báo. Hãy bật quyền trong cài đặt điện thoại.');
          const code = window.prompt('Nhập mã ghép nối GreenSync để bật thông báo trên thiết bị này:');
          if (code === null) throw new Error('Đã hủy đăng ký thông báo.');
          if (code.trim().length < 12) throw new Error('Mã ghép nối phải có ít nhất 12 ký tự.');

          pushStatus('Đang đăng ký điện thoại...');
          const vapidResponse = await fetch(`${api}/api/vapid`, {cache:'no-store'});
          if (!vapidResponse.ok) throw new Error(await fetchError(vapidResponse, 'Không kết nối được Push Worker.'));
          const vapid = await vapidResponse.json();
          if (typeof vapid.publicKey !== 'string') throw new Error('Máy chủ thiếu khóa VAPID.');
          const {registration, subscription: existing} = await currentSubscription();
          let sub = existing;
          let newlyCreated = false;
          try {
            if (!sub) {
              sub = await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeVapid(vapid.publicKey)});
              newlyCreated = true;
            }
            const saved = await fetch(`${api}/api/subscribe`, {
              method:'POST',
              headers:{'Content-Type':'application/json',Authorization:`Bearer ${code.trim()}`},
              body:JSON.stringify({subscription:sub.toJSON()}),
            });
            if (!saved.ok) throw new Error(await fetchError(saved, 'Máy chủ từ chối đăng ký điện thoại.'));
          } catch (error) {
            if (newlyCreated && sub) await sub.unsubscribe().catch(() => {});
            throw error;
          }
          try {
            localStorage.setItem(PUSH_URL_KEY, api);
          } catch (_) {}
          pushStatus('Đã bật thông báo. GreenSync sẽ nhận cảnh báo khi máy chủ gửi sự kiện.');
        } else {
          const {subscription} = await currentSubscription();
          if (subscription) {
            // Authenticate unsubscribe using the browser's subscription secret,
            // so the user does not need to type a pairing code to turn it off.
            if (api) {
              try {
                await fetch(`${api}/api/unsubscribe`, {
                  method:'POST', headers:{'Content-Type':'application/json'},
                  body:JSON.stringify({endpoint:subscription.endpoint,auth:subscription.toJSON()?.keys?.auth}),
                });
              } catch (_) { /* Browser unsubscription remains authoritative on this device. */ }
            }
            const ok = await subscription.unsubscribe();
            if (!ok) throw new Error('Chưa thể hủy thông báo trên thiết bị. Hãy thử lại.');
          }
          pushStatus('Đã tắt thông báo đẩy trên điện thoại này.');
        }
      } catch (error) {
        pushStatus(error?.message || 'Không thể thay đổi trạng thái thông báo.');
      } finally {
        try {
          input.checked = Boolean((await currentSubscription()).subscription);
        } catch (_) {
          input.checked = !wanted;
        }
        input.disabled = false;
        pushBusy = false;
      }
    });
  }
})();
