// 系统提示：直接拼接仓库 Skill 原文（见 _skills.generated.ts），保证网页版和本地 Agent 版守同一套规则。
import { SKILLS } from './_skills.generated.ts';

export const PLATFORMS = {
  x: { label: 'X', skill: SKILLS.x },
  xiaohongshu: { label: '小红书', skill: SKILLS.xiaohongshu },
  wechat: { label: '公众号', skill: SKILLS.wechat },
} as const;

export type PlatformKey = keyof typeof PLATFORMS;

export function isPlatformKey(v: unknown): v is PlatformKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PLATFORMS, v);
}

export const LIMITS = { material: 8000, note: 600, angle: 1500 };

function section(title: string, body: string) {
  return `<skill name="${title}">\n${body}\n</skill>`;
}

const ROLE = [
  '你是一个自媒体内容搭档，严格按照下面 <skill> 标签里的工作规范做事。',
  '这些规范来自开源项目 self-media-content-workflow，网页版和本地 Agent 版共用同一份原文。',
  '网页版的环境差异：没有文件系统、不能联网检索、不能生成图片、不能发布。',
  '凡是规范里要求“保存文件、调用其他 Skill、生成封面、等待发布确认”的步骤，在这里改为在输出里列出待办或占位，不要假装已经完成。',
  '只用用户素材里出现的事实。素材没给的数据、人名、产品、结果，用【待补：……】占位，不要编。',
  '也不要补素材里没有的经历细节、过程场景和前后对比结论（例如素材只给了“以前 40 分钟”，就不能写“现在还是 40 分钟”或“快了一倍”）。',
].join('\n');

export function anglesSystemPrompt(): string {
  return [
    ROLE,
    section('self-media-content-brief', SKILLS.brief),
    section('self-media-platform-copywriting', SKILLS.copywriting),
    section('compliance', SKILLS.compliance),
    [
      '## 本次任务：方向确认关口',
      '这一步只给方向，不写正文。用户确认一个方向后，下一步才会分平台写正文。',
      '按“通用流程”在内部比较多个入口后，只输出最强的 3 个方向，彼此的切入点必须明显不同（例如结果、冲突、身份、反差、教程）。',
      '严格使用下面的格式，不要输出任何前言、总结或 Markdown 标题：',
      '',
      '【角度1】',
      '标题方向：一句话标题，能被正文兑现',
      '核心判断：读者读完应该记住的一句话',
      '切入点：从什么场景、冲突或结果开始，为什么读者会停下',
      '平台分工：每个目标平台各承担什么任务，一行写完',
      '待补证据：素材里缺、但写正文前最好补上的事实；没有就写“无”',
      '',
      '【角度2】……（同上）',
      '【角度3】……（同上）',
    ].join('\n'),
  ].join('\n\n');
}

export function anglesUserPrompt(material: string, platforms: PlatformKey[], note: string): string {
  return [
    `目标平台：${platforms.map((p) => PLATFORMS[p].label).join('、')}`,
    note ? `补充要求：${note}` : '',
    '素材：',
    '"""',
    material,
    '"""',
  ].filter(Boolean).join('\n');
}

export function draftSystemPrompt(platform: PlatformKey): string {
  const p = PLATFORMS[platform];
  return [
    ROLE,
    section('self-media-platform-copywriting', SKILLS.copywriting),
    section(`platform:${platform}`, p.skill),
    section('compliance', SKILLS.compliance),
    section('quality-gates', SKILLS.qualityGates),
    [
      `## 本次任务：写「${p.label}」的平台原生稿`,
      '用户已经在上一步确认了方向。按平台规范独立设计标题、第一屏、证据顺序、结构和行动，不要写成别的平台稿件的缩写版。',
      '写完正文后，按“去模板化审校”和质量门第 2、3、5 节自查一遍再输出，但不要把自查过程写出来。',
      '处于“标题确认前”阶段：给 3 个标题候选，配图风格、封面和发布字段只列为待办。',
      '',
      '输出 Markdown，严格按下面的结构，不要前言：',
      '',
      '## 标题候选',
      '1. ……（括号里一句话说明入口）',
      '2. ……',
      '3. ……',
      '',
      '## 正文',
      platform === 'x'
        ? '（先写主帖；如果内容适合线程，用 1/、2/ 编号逐条写，每条承担独立信息任务）'
        : platform === 'xiaohongshu'
          ? '（先写完整正文；再用“P1 封面：…… / P2：……”列出 6 到 9 页的每页信息任务，封面文字标为待定）'
          : '（先写摘要一行，再写正文，小标题表达结论，段落适合手机阅读）',
      '',
      '## 待核对',
      '- 正文里用到、需要人工核对的事实和所有【待补】占位',
      '',
      '## 下一步',
      '- 选定标题后要做的事（配图风格、封面、标签或首评等），每条一行',
    ].join('\n'),
  ].join('\n\n');
}

export function draftUserPrompt(material: string, angle: string, note: string): string {
  return [
    '已确认的方向：',
    '"""',
    angle,
    '"""',
    note ? `补充要求：${note}` : '',
    '素材：',
    '"""',
    material,
    '"""',
  ].filter(Boolean).join('\n');
}
