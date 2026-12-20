#!/usr/bin/env node
// 把仓库里的 Skill 原文编译进 agents/_skills.generated.ts。
//
// 为什么要生成而不是运行时读文件：部署根目录是 web/，上传时不包含上一级的 skills/；
// agents/ 又会被 CLI 用 esbuild 打包，运行时没有可靠的相对路径。
// 所以把 Skill 文本作为字符串常量打进包里，并用 hash 校验它和 skills/ 原文一致。
//
// 用法：
//   node scripts/sync-skills.mjs          重新生成
//   node scripts/sync-skills.mjs --check  只校验，不一致时退出码 1

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_DIR = resolve(WEB_DIR, '..');
const OUT_FILE = join(WEB_DIR, 'agents', '_skills.generated.ts');

// key → 仓库内路径。skills/ 里已有的平台规范直接用原文；仓库暂缺的平台（微博、知乎、LinkedIn、Threads）
// 用 web/platform-specs/ 下的补充规范，不改动 skills/。
export const SOURCES = {
  brief: 'skills/self-media-content-brief/SKILL.md',
  copywriting: 'skills/self-media-platform-copywriting/SKILL.md',
  x: 'skills/self-media-platform-copywriting/references/x.md',
  xiaohongshu: 'skills/self-media-platform-copywriting/references/xiaohongshu.md',
  wechat: 'skills/self-media-platform-copywriting/references/wechat.md',
  youtube: 'skills/self-media-platform-copywriting/references/youtube.md',
  instagram: 'skills/self-media-platform-copywriting/references/instagram.md',
  englishAudience: 'skills/self-media-platform-copywriting/references/english-audience.md',
  shortVideoPlatforms: 'skills/self-media-platform-copywriting/references/short-video-platforms.md',
  shortVideo: 'skills/self-media-short-video/SKILL.md',
  compliance: 'skills/self-media-platform-copywriting/references/compliance.md',
  qualityGates: 'skills/self-media-content-workflow/references/quality-gates.md',
  weibo: 'web/platform-specs/weibo.md',
  zhihu: 'web/platform-specs/zhihu.md',
  linkedin: 'web/platform-specs/linkedin.md',
  threads: 'web/platform-specs/threads.md',
};

function stripFrontmatter(text) {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
}

export function render() {
  const hash = createHash('sha256');
  const entries = {};
  for (const [key, rel] of Object.entries(SOURCES)) {
    const raw = readFileSync(join(REPO_DIR, rel), 'utf8');
    hash.update(rel).update('\0').update(raw).update('\0');
    entries[key] = stripFrontmatter(raw);
  }
  const digest = hash.digest('hex').slice(0, 16);
  const body = Object.entries(entries)
    .map(([key, text]) => `  /** ${SOURCES[key]} */\n  ${key}: ${JSON.stringify(text)},`)
    .join('\n');
  return [
    '// 由 scripts/sync-skills.mjs 生成，请勿手改。修改 skills/ 后运行 `npm run sync-skills`。',
    `export const SKILLS_HASH = '${digest}';`,
    '',
    'export const SKILLS = {',
    body,
    '} as const;',
    '',
  ].join('\n');
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (!existsSync(join(REPO_DIR, 'skills'))) {
    console.error('找不到 ../skills，请在仓库内的 web/ 目录运行。');
    process.exit(1);
  }
  const next = render();
  if (process.argv.includes('--check')) {
    const current = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, 'utf8') : '';
    if (current !== next) {
      console.error('agents/_skills.generated.ts 与 skills/ 原文不一致，请运行 npm run sync-skills。');
      process.exit(1);
    }
    console.log('skills 已同步。');
  } else {
    writeFileSync(OUT_FILE, next);
    console.log(`已写入 ${OUT_FILE}`);
  }
}
