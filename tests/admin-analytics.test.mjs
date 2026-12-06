import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'https://analytics.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
process.env.SUPABASE_ANON_KEY = 'anon';
const { default: handler } = await import('../api/admin-analytics.js');

async function request(token) {
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  await handler({ method: 'GET', headers: { authorization: token && 'Bearer ' + token } }, res);
  return res;
}

test('analytics rejects anonymous and school accounts', async t => {
  assert.equal((await request()).code, 401);
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/auth/v1/user')) return Response.json({ id: 'school' });
    if (url.includes('id=eq.school')) return Response.json(url.includes('/admins?') ? [] : [{ role: 'school_admin' }]);
    assert.fail('Restricted data requested');
  });
  assert.equal((await request('school')).code, 403);
});

test('global administrator sees paginated totals and daily activity', async t => {
  const now = new Date().toISOString();
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url);
    if (path.pathname === '/auth/v1/user') return Response.json({ id: 'admin' });
    if (path.pathname.endsWith('/admins')) return Response.json([{ user_id: 'admin' }]);
    if (path.pathname.endsWith('/users')) return Response.json({ users: [{ id: 'a', created_at: now }] });
    if (path.pathname.endsWith('/profiles')) return Response.json([]);
    const offset = Number(path.searchParams.get('offset'));
    assert.equal(path.pathname, '/rest/v1/products');
    const length = offset === 0 ? 1000 : offset === 1000 ? 1 : 0;
    return Response.json(Array.from({ length }, () => ({ user_id: 'a', created_at: now, status: 'sold' })));
  });
  const res = await request('admin');
  assert.equal(res.code, 200);
  assert.equal(res.body.metrics.total_products, 1001);
  assert.equal(res.body.recent_products.length, 100);
  assert.equal(res.body.activity.length, 30);
  assert.deepEqual(res.body.activity.at(-1), { date: res.body.activity.at(-1).date, users: 1, products: 1001 });
});
