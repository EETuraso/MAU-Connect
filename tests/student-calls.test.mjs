import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source = fs.readFileSync(new URL('../app/api/students/calls/route.ts', import.meta.url), 'utf8')
  .replace("import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';", 'const { AccessToken, RoomServiceClient } = globalThis.__callDeps;')
  .replace("import { sameOrigin, session, supabase } from '../../../../lib/server-session';", 'const { sameOrigin, session, supabase } = globalThis.__callDeps;');
const code = stripTypeScriptTypes(source);

let user = null;
let originValid = true;
let denyChat = false;
let participants = [];
let lastToken = null;
let lastGrant = null;
let roomNames = [];

class MockAccessToken {
  constructor(apiKey, apiSecret, options) {
    lastToken = { apiKey, apiSecret, options, metadata: options.metadata };
  }
  addGrant(grant) { lastGrant = grant; }
  async toJwt() { return 'livekit-test-token'; }
}

class MockRoomServiceClient {
  constructor(url, apiKey, apiSecret) {
    this.url = url;
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
  }
  async listRooms(names) {
    roomNames.push(names[0]);
    return participants.length ? [{ numParticipants: participants.length }] : [];
  }
  async listParticipants() { return participants; }
}

globalThis.__callDeps = {
  AccessToken: MockAccessToken,
  RoomServiceClient: MockRoomServiceClient,
  sameOrigin: () => originValid,
  session: async () => user ? { user, token: 'verified-session' } : { user: null, token: undefined },
  supabase: async () => {
    if (denyChat) throw new Error('Chat not found');
    return {};
  },
};

const { GET, POST } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const chatId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const makePost = body => new Request('https://mau.example.test/api/students/calls', {
  method: 'POST',
  headers: { origin: 'https://mau.example.test', 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

beforeEach(() => {
  user = { id: userId };
  originValid = true;
  denyChat = false;
  participants = [];
  roomNames = [];
  lastToken = null;
  lastGrant = null;
  process.env.LIVEKIT_URL = 'wss://calls.example.test';
  process.env.LIVEKIT_API_KEY = 'test-key';
  process.env.LIVEKIT_API_SECRET = 'test-secret';
});

test('call status and token issuance require an authenticated same-origin chat member', async () => {
  user = null;
  assert.equal((await GET(new Request(`https://mau.example.test/api/students/calls?chat_id=${chatId}`))).status, 401);
  assert.equal((await POST(makePost({ action: 'start', chat_id: chatId, call_type: 'audio' }))).status, 401);

  user = { id: userId };
  originValid = false;
  assert.equal((await POST(makePost({ action: 'start', chat_id: chatId, call_type: 'audio' }))).status, 403);
  originValid = true;
  denyChat = true;
  assert.equal((await GET(new Request(`https://mau.example.test/api/students/calls?chat_id=${chatId}`))).status, 403);
  assert.equal((await POST(makePost({ action: 'start', chat_id: chatId, call_type: 'audio' }))).status, 403);
});

test('audio and video starts mint scoped room tokens; active calls can be discovered and joined', async () => {
  for (const callType of ['audio', 'video']) {
    const response = await POST(makePost({ action: 'start', chat_id: chatId, call_type: callType }));
    assert.equal(response.status, 200);
    const call = await response.json();
    assert.equal(call.callType, callType);
    assert.equal(call.callerId, userId);
    assert.equal(call.token, 'livekit-test-token');
    assert.equal(lastToken.options.identity, userId);
    assert.equal(lastGrant.room, `student-chat-${chatId}`);
    assert.equal(lastGrant.roomJoin, true);
    assert.equal(lastGrant.canPublishData, false);
  }

  const started = JSON.parse(lastToken.metadata);
  participants = [{ identity: userId, metadata: lastToken.metadata }];
  const status = await GET(new Request(`https://mau.example.test/api/students/calls?chat_id=${chatId}`));
  const activeCall = (await status.json()).call;
  assert.equal(activeCall.callId, started.callId);
  assert.equal(activeCall.callerId, started.callerId);
  assert.equal(activeCall.callType, started.callType);
  assert.equal(activeCall.participantCount, 1);

  const joined = await POST(makePost({ action: 'join', chat_id: chatId }));
  assert.equal(joined.status, 200);
  assert.deepEqual(JSON.parse(lastToken.metadata), started);
  assert.equal((await POST(makePost({ action: 'start', chat_id: chatId, call_type: 'audio' }))).status, 409);

  participants = [];
  assert.equal((await POST(makePost({ action: 'join', chat_id: chatId }))).status, 409);
});

test('missing LiveKit configuration is reported instead of issuing a token', async () => {
  delete process.env.LIVEKIT_API_SECRET;
  const response = await POST(makePost({ action: 'start', chat_id: chatId, call_type: 'audio' }));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /LIVEKIT_API_SECRET/);
  assert.equal(lastToken, null);
});
