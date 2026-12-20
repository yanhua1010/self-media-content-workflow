import { LS } from './api.js';
import { localDB, validateBackup } from './local/store.js';
import { $, toast } from './ui.js';

const defaultProfile = { name: '本地用户', avatar: '' };
export function currentUser() {
  return JSON.parse(localStorage.getItem(LS.profile) || 'null') || defaultProfile;
}

function setAvatar(el, user) {
  el.textContent = Array.from(user.name)[0];
  if (!user.avatar) return;
  const image = new Image();
  image.alt = '';
  image.src = user.avatar;
  el.replaceChildren(image);
}

export function showProfile(panel) {
  const user = currentUser();
  panel.innerHTML = `<div class="panel-title">个人资料</div>
    <div class="settings-row"><label for="nickname">昵称</label><input id="nickname" maxlength="32"></div>
    <div class="settings-row"><div>头像<p>仅保存在此浏览器，支持 512 KB 以内的 PNG、JPEG 和 WebP。</p></div>
      <div class="ctl"><span class="avatar"></span><input aria-label="头像" type="file" accept="image/png,image/jpeg,image/webp">
      <button class="btn sm" data-reset>移除头像</button></div></div>
    <div class="panel-foot"><button class="btn sm primary" data-profile>保存资料</button></div>`;
  const nickname = $('#nickname', panel);
  nickname.value = user.name;
  const file = $('input[type=file]', panel);
  const preview = $('.avatar', panel);
  let avatar = user.avatar;
  setAvatar(preview, user);
  file.onchange = async () => {
    const image = file.files[0];
    if (!image) return;
    if (!/^image\/(png|jpeg|webp)$/.test(image.type) || image.size > 524288) {
      file.value = '';
      return toast('请选择 512 KB 以内的 PNG、JPEG 或 WebP');
    }
    const reader = new FileReader();
    reader.onload = () => { avatar = reader.result; setAvatar(preview, { ...user, avatar }); };
    reader.readAsDataURL(image);
  };
  $('[data-reset]', panel).onclick = () => {
    avatar = '';
    file.value = '';
    setAvatar(preview, { name: nickname.value || user.name });
  };
  $('[data-profile]', panel).onclick = () => {
    const name = nickname.value.trim();
    if (!name) return toast('请输入昵称');
    try {
      localStorage.setItem(LS.profile, JSON.stringify({ name, avatar }));
      updateUser();
      setAvatar(preview, currentUser());
      toast('资料已保存到本机');
    } catch { toast('本机存储空间不足'); }
  };
}

function updateUser() {
  const user = currentUser();
  $('#user-name').textContent = user.name;
  setAvatar($('#user-menu .avatar'), user);
}

async function backup() {
  const tables = await (await localDB()).snapshot();
  const data = { version: 1, tables, profile: currentUser(), theme: localStorage.getItem(LS.theme) };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = 'wren-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('已导出资料与工作数据，不含密钥和写作过程记录');
}

async function restore(file) {
  if (!file) return;
  const data = JSON.parse(await file.text());
  const tables = validateBackup(data);
  const { name, avatar } = data.profile || {};
  if (typeof name !== 'string' || !name.trim() || name.length > 32 || typeof avatar !== 'string' ||
      (avatar && (!/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(avatar) || avatar.length > 700000))) {
    throw new Error('备份中的个人资料无效');
  }
  if (!confirm('导入将替换本机账号、看板、稿件、创意、关注设置和资料。建议先导出备份。继续吗？')) return;
  const db = await localDB();
  const old = localStorage.getItem(LS.profile);
  localStorage.setItem(LS.profile, JSON.stringify({ name, avatar }));
  try { await db.replace(tables); }
  catch (err) {
    if (old) localStorage.setItem(LS.profile, old); else localStorage.removeItem(LS.profile);
    throw err;
  }
  if (['light', 'dark', 'system'].includes(data.theme)) localStorage.setItem(LS.theme, data.theme);
  location.reload();
}

export function bindUserMenu() {
  const root = $('#user-menu');
  root.innerHTML = `<button class="user-toggle" aria-expanded="false"><span class="avatar"></span>
    <span><b id="user-name"></b><small>本地工作区</small></span><span aria-hidden="true">⌃</span></button>
    <div class="user-options panel" hidden>
      <a href="#/settings?profile">个人资料</a>
      <button data-export>导出数据（JSON）</button><button data-import>导入数据</button>
      <input type="file" hidden accept=".json,application/json">
      <button class="danger" data-clear-local>清空本地数据</button>
    </div>`;
  updateUser();
  const toggle = $('.user-toggle', root);
  const menu = $('.user-options', root);
  const file = $('input', root);
  function setOpen(open) { menu.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); }
  toggle.onclick = () => setOpen(menu.hidden);
  document.addEventListener('click', e => { if (!toggle.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
  const failed = err => toast(err instanceof SyntaxError ? '无法读取 JSON 备份' : err.message);
  $('[data-export]', root).onclick = () => backup().catch(failed);
  $('[data-import]', root).onclick = () => { file.value = ''; file.click(); };
  file.onchange = () => restore(file.files[0]).catch(failed);
  $('[data-clear-local]', root).onclick = async () => {
    if (!confirm('清空此浏览器中全部 Wren 数据，包括稿件、账号、资料、历史记录和密钥？此操作无法撤销。')) return;
    try {
      const db = await localDB();
      const snapshot = await db.snapshot();
      await db.replace(Object.fromEntries(Object.keys(snapshot).map(k => [k, []])));
      for (const key of Object.values(LS)) localStorage.removeItem(key);
      location.reload();
    } catch (err) { failed(err); }
  };
}
