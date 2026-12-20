// 纯函数：解析方向卡片、渲染 Markdown、读取 SSE。浏览器和 node --test 共用。

export const PLATFORMS = {
  x: { label: 'X' },
  xiaohongshu: { label: '小红书' },
  wechat: { label: '公众号' },
};

const ANGLE_FIELDS = ['标题方向', '核心判断', '切入点', '平台分工', '待补证据'];

// 把流式到达的 “【角度1】 标题方向：…” 文本切成卡片。未写完的卡片也会返回，方便边流边渲染。
export function parseAngles(text) {
  const parts = String(text || '').split(/【\s*角度\s*(\d+)\s*】/);
  const out = [];
  for (let i = 1; i < parts.length; i += 2) {
    const raw = parts[i + 1] || '';
    const fields = {};
    let current = null;
    for (const line of raw.split(/\r?\n/)) {
      const clean = line.replace(/\*\*/g, '').replace(/^\s*[-*]\s*/, '');
      const m = clean.match(/^\s*([^：:]{2,6})[：:]\s*(.*)$/);
      if (m && ANGLE_FIELDS.includes(m[1].trim())) {
        current = m[1].trim();
        fields[current] = m[2].trim();
      } else if (current && clean.trim()) {
        fields[current] += (fields[current] ? '\n' : '') + clean.trim();
      }
    }
    out.push({ no: Number(parts[i]), fields, raw: `【角度${parts[i]}】\n${raw.trim()}` });
  }
  return out;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function inline(s) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/【(待补|待定)([^】]*)】/g, '<span class="todo">【$1$2】</span>');
}

// 极简 Markdown：标题、列表、分割线、段落、粗体、行内代码。足够展示模型输出，不引入依赖。
export function renderMarkdown(md) {
  const lines = String(md || '').split(/\r?\n/);
  const html = [];
  let list = null;
  let para = [];
  const flushPara = () => { if (para.length) { html.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const flushList = () => { if (list) { html.push(`</${list}>`); list = null; } };
  for (const line of lines) {
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = line.match(/^#{1,2}\s+(.*)/))) { flushPara(); flushList(); html.push(`<h3>${inline(m[1])}</h3>`); continue; }
    if ((m = line.match(/^#{3,6}\s+(.*)/))) { flushPara(); flushList(); html.push(`<h4>${inline(m[1])}</h4>`); continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushPara(); flushList(); html.push('<hr>'); continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
      flushPara();
      if (list !== 'ul') { flushList(); html.push('<ul>'); list = 'ul'; }
      html.push(`<li>${inline(m[1])}</li>`);
      continue;
    }
    if ((m = line.match(/^\s*(\d+)[.、]\s+(.*)/))) {
      flushPara();
      if (list !== 'ol') { flushList(); html.push('<ol>'); list = 'ol'; }
      html.push(`<li>${inline(m[2])}</li>`);
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return html.join('');
}

// 取出 “## 正文” 一节，给“只复制正文”用。找不到就返回全文。
export function extractSection(md, title = '正文') {
  const text = String(md || '');
  const re = new RegExp(`^#{1,3}\\s*${title}\\s*$`, 'm');
  const m = re.exec(text);
  if (!m) return text.trim();
  const rest = text.slice(m.index + m[0].length);
  const next = rest.search(/^#{1,2}\s+\S/m);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

// 读取 Makers 约定的 SSE：data: <json>，以 data: [DONE] 结束。返回是否正常收到 [DONE]。
export async function readSSE(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let sawDone = false;
  try {
    while (!sawDone) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') { sawDone = true; break; }
        if (!payload) continue;
        let event;
        try { event = JSON.parse(payload); } catch { continue; /* 忽略坏行 */ }
        onEvent(event); // 回调抛错（例如 error_message）要冒泡给调用方
      }
    }
  } catch (err) {
    reader.cancel().catch(() => {});
    throw err;
  }
  if (sawDone) reader.cancel().catch(() => {});
  return sawDone;
}

// 历史记录：只存在浏览器 localStorage。按 id 去重，新记录置顶，最多保留 max 条。
export function upsertHistory(list, record, max = 30) {
  const rest = (Array.isArray(list) ? list : []).filter((r) => r && r.id !== record.id);
  return [record, ...rest].slice(0, max);
}

export function formatTime(ts, now = Date.now()) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return `今天 ${hm}`;
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${hm}`;
}
