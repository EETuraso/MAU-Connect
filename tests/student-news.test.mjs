import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../app/api/students/news/route.ts', import.meta.url), 'utf8')
  .replace("import { sameOrigin, session, supabase, supabaseKey, supabaseUrl } from '../../../../lib/server-session';", 'const { sameOrigin, session, supabase, supabaseKey, supabaseUrl } = globalThis.__newsDeps;');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const student = { id: '11111111-1111-4111-8111-111111111111' };
let user = null;
let profile = { id: student.id, role: 'seller', suspended: false };
let rows = [];
const calls = [];
globalThis.__newsDeps = {
  sameOrigin: request => request.headers.get('origin') === new URL(request.url).origin,
  session: async () => user ? { user, token: 'verified-session' } : { user: null, token: undefined },
  supabaseKey: () => 'anon-key',
  supabaseUrl: () => 'https://supabase.test',
  supabase: async (...args) => {
    calls.push(args);
    if (args[0].includes('/profiles?')) return profile ? [profile] : [];
    if (args[0] === '/rest/v1/student_news?select=id,title,body,created_at&order=created_at.desc') return rows;
    if (args[0] === '/rest/v1/rpc/manage_student_news') return { ok: true };
    throw new Error('Unexpected Supabase request');
  },
};
const { GET, POST } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const request = (body, origin = 'https://site.test') => new Request('https://site.test/api/students/news', {
  method: 'POST',
  headers: { origin, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

test('student news requires an active authenticated profile', async () => {
  user = null;
  calls.length = 0;
  assert.equal((await GET()).status, 401);
  assert.equal(calls.length, 0);

  user = student;
  profile = { ...profile, suspended: true };
  assert.equal((await GET()).status, 403);
  assert.equal(calls.some(([path]) => path.includes('student_news?')), false);
});

test('all active student accounts can read published news', async () => {
  user = student;
  profile = { ...profile, role: 'seller', suspended: false };
  rows = [{ id: 'news-1', title: 'Campus update', body: 'Classes begin Monday.', created_at: '2026-12-01T10:00:00Z' }];
  calls.length = 0;
  const response = await GET();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.user.id, student.id);
  assert.deepEqual(result.news, rows);
  assert.equal(calls.at(-1)[1], 'verified-session');
});

test('only active admins can publish news and input is normalized', async () => {
  user = student;
  calls.length = 0;
  assert.equal((await POST(request({ action: 'publish', title: 'Good news', body: 'Update' }, 'https://evil.test'))).status, 403);
  assert.equal((await POST(request({ action: 'publish', title: 'Good news', body: 'Update' }))).status, 403);
  assert.equal(calls.some(([path]) => path.includes('manage_student_news')), false);

  profile = { ...profile, role: 'admin' };
  assert.equal((await POST(request({ action: 'publish', title: '  Hi ', body: 'Update' }))).status, 400);
  assert.equal((await POST(request({ action: 'publish', title: ' Announcement ', body: '  Classes begin Monday.  ' }))).status, 200);
  const rpc = calls.find(([path]) => path.includes('manage_student_news'));
  assert.deepEqual(JSON.parse(rpc[2].body), { action: 'publish', payload: { title: 'Announcement', body: 'Classes begin Monday.' } });
  assert.equal(rpc[1], 'verified-session');
});

test('admin news deletion validates its ID before calling the management RPC', async () => {
  user = student;
  profile = { ...profile, role: 'admin', suspended: false };
  calls.length = 0;
  assert.equal((await POST(request({ action: 'delete', id: 'bad-id' }))).status, 400);
  assert.equal(calls.some(([path]) => path.includes('manage_student_news')), false);
  assert.equal((await POST(request({ action: 'delete', id: '11111111-1111-4111-8111-111111111111' }))).status, 200);
  assert.deepEqual(JSON.parse(calls.find(([path]) => path.includes('manage_student_news'))[2].body), {
    action: 'delete',
    payload: { id: '11111111-1111-4111-8111-111111111111' },
  });
});
