// /api/sample —— POST 填充示例数据，DELETE 清除全部示例数据（只删 is_sample=true 的行）。
import { handler } from '../_lib/http.js';
import { seedSample, clearSample } from '../_lib/sample.js';

export const onRequestPost = handler(async ({ db }) => ({ seeded: await seedSample(db) }));
export const onRequestDelete = handler(async ({ db }) => clearSample(db));
