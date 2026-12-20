import { handler } from '../_lib/http.js';
import { syncAccount } from '../_lib/x.js';

export const onRequestPost = handler(async ({ request }) => {
  const { handle } = await request.json();
  return syncAccount(request.headers.get('x-bearer-token'), String(handle || '').trim().replace(/^@/, ''));
});
