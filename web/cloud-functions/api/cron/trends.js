import { handler } from '../../_lib/http.js';
import { refresh } from '../../_lib/feed.js';

export const onRequestPost = handler(async ctx => {
  const { fetched_at, retry_after } = await refresh(ctx, true);
  return { fetched_at, retry_after };
}, { auth: false });
