import { presets, localModel, modelHeaders } from '../models.js';
import { getCode } from '../api.js';
import { $, toast } from '../ui.js';

export function renderModel(panel, ctx) {
  const saved = localModel();
  panel.innerHTML = `<div class="panel-title">模型</div>
    <label class="settings-row"><span><b>服务商</b><p>支持 OpenAI 兼容接口。保存后优先使用本机配置。</p></span>
      <select aria-label="服务商">${Object.keys(presets).map(p => `<option>${p}</option>`).join('')}</select></label>
    <label class="settings-row"><span>API Base URL<p>只填写可信的 HTTPS 地址，不含 /chat/completions。</p></span>
      <input name="base" type="url" placeholder="https://…/v1"></label>
    <label class="settings-row"><span>API Key<p>仅保存在本浏览器 localStorage。随模型请求头发送到后端转发，不落库、不写日志。</p></span>
      <input name="key" type="password" autocomplete="new-password" placeholder="填入自己的 API Key"></label>
    <label class="settings-row"><span>模型名<p>可选预设，也可直接输入。</p></span>
      <div class="ctl"><input name="model" list="models" autocomplete="off"><datalist id="models"></datalist>
      <span class="kv" role="status"></span></div></label>
    <div class="panel-foot inline"><button class="btn sm ghost danger" data-clear>清除 Key</button>
    <button class="btn sm" data-test>测试连接</button><button class="btn sm primary" data-apply>保存模型</button></div>`;
  const provider = $('select', panel);
  const base = $('[name=base]', panel);
  const key = $('[name=key]', panel);
  const model = $('[name=model]', panel);
  const result = $('[role=status]', panel);
  const test = $('[data-test]', panel);
  const read = () => ({ base: base.value.trim(), key: key.value.trim(), model: model.value.trim() });
  function preset() {
    const [url, ...models] = presets[provider.value];
    base.value = url;
    key.value = '';
    model.value = models[0];
    $('datalist', panel).innerHTML = models.map(m => `<option value="${m}"></option>`).join('');
    result.textContent = '';
  }
  provider.value = saved ? Object.keys(presets).find(p => presets[p][0] === saved.base) || '自定义' : 'DeepSeek';
  preset();
  if (saved) { base.value = saved.base; key.value = saved.key; model.value = saved.model; }
  provider.onchange = preset;
  base.oninput = () => { key.value = ''; };
  panel.oninput = () => { result.textContent = ''; };
  $('[data-clear]', panel).onclick = () => {
    localStorage.removeItem('wren_model');
    key.value = '';
    result.textContent = '已清除本机配置，使用服务端默认模型';
    ctx.refreshModel();
  };
  $('[data-apply]', panel).onclick = () => {
    try {
      const config = read();
      modelHeaders(config);
      localStorage.setItem('wren_model', JSON.stringify(config));
      ctx.refreshModel();
      toast('已保存到本机');
    } catch (err) { result.textContent = err.message; }
  };
  test.onclick = async () => {
    test.disabled = true;
    result.textContent = '连接中…';
    const config = read();
    let name = config.model;
    try {
      const response = await fetch('/model-test', {
        method: 'POST', headers: { 'x-access-code': getCode(), 'makers-conversation-id': crypto.randomUUID(),
          'Content-Type': 'application/json', ...modelHeaders(config) }, body: '{}',
      });
      const data = await response.json();
      name = data.model || name;
      if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
      result.textContent = `${name} 连接成功`;
    } catch (err) {
      if (!ctx.onAuthError(err)) result.textContent = `${name} 连接失败 · ${err.message}`;
    } finally { test.disabled = false; }
  };
}
