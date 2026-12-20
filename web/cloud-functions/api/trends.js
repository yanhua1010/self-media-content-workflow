import { handler } from '../_lib/http.js';
import { cached, displayFeed, refresh } from '../_lib/feed.js';

export const onRequestGet = handler(async ({ db }) => displayFeed(db, await cached(db)));
export const onRequestPost = handler(async ctx => displayFeed(ctx.db, await refresh(ctx)));
