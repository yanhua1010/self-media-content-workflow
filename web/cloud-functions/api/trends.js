import { handler } from '../_lib/http.js';
import { cached, refresh } from '../_lib/feed.js';

export const onRequestGet = handler(({ env }) => cached(env));
export const onRequestPost = handler(({ env }) => refresh(env));
