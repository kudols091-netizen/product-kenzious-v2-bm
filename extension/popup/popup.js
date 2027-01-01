document.addEventListener('DOMContentLoaded', () => {
  const fbStatus = document.getElementById('fb-status');
  const fbUid = document.getElementById('fb-uid');
  const fbToken = document.getElementById('fb-token');
  const igStatus = document.getElementById('ig-status');
  const openBtn = document.getElementById('open-webapp');

  chrome.runtime.sendMessage({ method: 'GET_SESSION', params: { forceRefresh: true } }, (res) => {
    if (!res || !res.ok) {
      fbStatus.textContent = 'Lỗi kết nối';
      return;
    }
    const fb = res.data.facebook;
    const ig = res.data.instagram;
    fbStatus.textContent = fb.connected ? 'Đã kết nối' : 'Chưa đăng nhập';
    fbStatus.className = fb.connected ? 'ok' : 'warn';
    fbUid.textContent = fb.uid ? `${fb.uid}` : '—';
    fbToken.textContent = fb.hasToken ? 'OK (Graph)' : fb.hasDtsg ? 'Cookie/DTSG' : 'Chưa có';
    igStatus.textContent = ig.connected ? `Live (${ig.ds_user_id})` : 'Chưa đăng nhập';
    igStatus.className = ig.connected ? 'ok' : 'warn';
  });

  openBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://v2.kenzious.com' });
  });
});
