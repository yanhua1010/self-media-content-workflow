// 本机数据 sample —— POST 填充示例数据，DELETE 清除全部示例数据（只删 is_sample=true 的行）。

import { seedSample, clearSample } from './examples.js';

export const post = async ({ db }) => ({ seeded: await seedSample(db) });
export const remove = async ({ db }) => clearSample(db);
