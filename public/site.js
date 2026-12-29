'use strict';
const { document, location, history, fetch, FormData, confirm, alert, TextEncoder } = globalThis;
const login = '/auth/login';
const notice = document.querySelector('#notice');
function report(message) {
  notice.textContent = message;
  notice.hidden = false;
}
const menu = document.querySelector('.menu');
const nav = document.querySelector('#nav');
// 讓選單的可見狀態與輔助技術讀取的展開狀態一致。
function expand(open) {
  menu.setAttribute('aria-expanded', String(open));
  nav.classList.toggle('open', open);
}
menu.onclick = () => expand(!nav.classList.contains('open'));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    expand(false);
    menu.focus();
  }
});
// 同時處理快取與稍後發生的載入失敗，先解除事件再顯示本機替代圖。
for (const image of document.querySelectorAll('.photo img')) {
  image.onerror = () => {
    image.onerror = null;
    const frame = image.parentElement;
    if (frame) frame.textContent = '圖片不存在';
  };
  if (image.complete && !image.naturalWidth) image.onerror();
}

let refreshing;
let ending = false;
// 並行請求共用一次刷新，完成後才允許建立下一次刷新請求。
function refresh(finalRequest = false) {
  if (ending && !finalRequest) return Promise.resolve(false);
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then(response => response.ok).catch(() => false).finally(() => { refreshing = undefined; });
  return refreshing;
}

// 利用瀏覽紀錄標記本頁已嘗試恢復登入，避免 Cookie 無法寫入時反覆重載。
const restore = document.body.dataset.restore;
if (restore && !history.state?.restored) {
  history.replaceState({ restored: true }, '');
  refresh().then(ok => {
    if (ok) location.reload();
    else if (restore === 'private') location.replace(login);
  });
} else if (restore === 'private') location.replace(login);
else if (!restore && history.state?.restored) history.replaceState(null, '');

// 只針對可恢復的登入錯誤刷新一次，避免重送已執行過的操作或將密碼錯誤當成過期。
async function api(path, method, body, retry = true, finalRequest = false) {
  const response = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (response.status === 204) return;
  const data = await response.json();
  if (response.ok) return data;
  if (data.code === 'RELOGIN_REQUIRED') {
    alert('操作衝突，即將登出該裝置');
    location.replace(login);
  }
  if (response.status === 401 && ['AUTH_REQUIRED', 'INVALID_ACCESS_TOKEN', 'ACCESS_TOKEN_EXPIRED'].includes(data.code)) {
    if (ending && !finalRequest) throw new Error('登入狀態已變更');
    if (retry && await refresh(finalRequest)) return api(path, method, body, false, finalRequest);
    location.replace(login);
  }
  throw Object.assign(new Error(data.message || '操作失敗，請稍後再試'), { code: data.code });
}

// 操作期間停用觸發按鈕，並將失敗訊息顯示在頁面的提示區。
async function run(button, task) {
  if (button.disabled || ending) return;
  button.disabled = true;
  notice.hidden = true;
  try { await task(); }
  catch (error) {
    report(error instanceof TypeError ? '連線失敗，請稍後再試' : error.message);
  } finally { button.disabled = false; }
}
// 登出或變更憑證前先等既有刷新結束，避免較晚抵達的刷新回應覆蓋清除 Cookie 的結果。
async function finish(path, method, data) {
  ending = true;
  if (refreshing) await refreshing;
  try { await api(path, method, data, path !== '/auth/logout', true); }
  catch (error) {
    if (path !== '/auth/logout' || error.code !== 'INVALID_REFRESH_TOKEN') {
      ending = false;
      throw error;
    }
  }
  location.replace(login);
}
// 由表單用途決定請求路徑及方法，空白圖片網址轉成 API 接受的 null。
for (const form of document.querySelectorAll('[data-form]')) {
  form.onsubmit = event => {
    event.preventDefault();
    run(form.querySelector('button'), async () => {
      const fields = Object.fromEntries(new FormData(form));
      for (const [name, value] of Object.entries(fields)) {
        if (/password/i.test(name) && new TextEncoder().encode(value).length > 72)
          throw new Error('密碼不可超過 72 個 UTF-8 位元組');
      }
      const { form: action, id } = form.dataset;
      if (action === 'password') return finish('/users/me/password', 'PATCH', fields);
      if (action === 'recipe') {
        fields.imageUrl = fields.imageUrl.trim() || null;
        const saved = await api(id ? '/recipes/' + id : '/recipes', id ? 'PUT' : 'POST', fields);
        location.assign('/recipes/' + saved.id);
      } else {
        await api('/auth/' + action, 'POST', fields, false);
        location.assign(action === 'register' ? login : '/');
      }
    });
  };
}
// 收藏成功後才更新當前按鈕，永久刪除食譜或帳號則先請使用者確認。
for (const button of document.querySelectorAll('[data-action]')) {
  button.onclick = () => run(button, async () => {
    const { action, id } = button.dataset;
    if (action === 'favorite') {
      const enabled = button.getAttribute('aria-pressed') === 'true';
      const state = await api('/favorites/' + id, enabled ? 'DELETE' : 'PUT');
      button.setAttribute('aria-pressed', String(state.isFavorited));
      button.textContent = state.isFavorited ? '♥ 已收藏' : '♡ 收藏';
    } else if (action === 'remove') {
      if (!confirm('確定刪除這道食譜？此操作無法復原。')) return;
      await api('/recipes/' + id, 'DELETE');
      location.assign('/recipes/mine');
    } else if (action === 'delete') {
      if (confirm('確定永久刪除帳號與收藏？已建立的食譜會保留。')) await finish('/users/me', 'DELETE');
    } else await finish('/auth/' + action, 'POST');
  });
}
