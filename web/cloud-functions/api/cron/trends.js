import { handler } from '../../_lib/http.js';
import { refresh } from '../../_lib/feed.js';

export const onRequestPost = handler(async ({ env }) => {
  const { fetched_at, retry_after } = await refresh(env, true);
  return { fetched_at, retry_after };
});
