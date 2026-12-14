import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { sameOrigin, session, supabase } from '../../../../lib/server-session';

export const runtime = 'nodejs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type CallType = 'audio' | 'video';
type CallMetadata = { callId: string; callerId: string; callType: CallType };

function liveKitConfig() {
  const rawUrl = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!rawUrl || !apiKey || !apiSecret) {
    return { error: 'Calls are not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET.' } as const;
  }

  try {
    const parsedUrl = new URL(rawUrl);
    if (
      !['https:', 'http:', 'wss:', 'ws:'].includes(parsedUrl.protocol) ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.pathname !== '/' ||
      parsedUrl.search ||
      parsedUrl.hash
    ) {
      return { error: 'The LiveKit server URL is invalid.' } as const;
    }
    const secure = parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'wss:';
    if (process.env.NODE_ENV === 'production' && !secure) {
      return { error: 'LiveKit must use a secure HTTPS or WSS URL in production.' } as const;
    }
    const serverUrl = `${secure ? 'wss:' : 'ws:'}//${parsedUrl.host}${parsedUrl.pathname.replace(/\/$/, '')}`;
    const serviceUrl = `${secure ? 'https:' : 'http:'}//${parsedUrl.host}${parsedUrl.pathname.replace(/\/$/, '')}`;
    return { apiKey, apiSecret, serverUrl, serviceUrl } as const;
  } catch {
    return { error: 'The LiveKit server URL is invalid.' } as const;
  }
}

async function canAccessChat(token: string, chatId: string) {
  try {
    await supabase('/rest/v1/rpc/student_chat_info', token, {
      method: 'POST',
      body: JSON.stringify({ target_chat_id: chatId }),
    });
    return true;
  } catch (error) {
    if (error instanceof Error && ['Chat not found', 'Not authorized'].includes(error.message)) return false;
    throw error;
  }
}

function parseCallMetadata(value?: string): CallMetadata | null {
  if (!value) return null;
  try {
    const metadata: unknown = JSON.parse(value);
    if (
      metadata &&
      typeof metadata === 'object' &&
      'callId' in metadata &&
      typeof metadata.callId === 'string' &&
      'callerId' in metadata &&
      typeof metadata.callerId === 'string' &&
      'callType' in metadata &&
      (metadata.callType === 'audio' || metadata.callType === 'video')
    ) {
      return { callId: metadata.callId, callerId: metadata.callerId, callType: metadata.callType };
    }
  } catch {
    return null;
  }
  return null;
}

async function findActiveCall(roomService: RoomServiceClient, roomName: string) {
  const rooms = await roomService.listRooms([roomName]);
  if (!rooms.some(room => room.numParticipants > 0)) return null;

  const participants = await roomService.listParticipants(roomName);
  const firstParticipant = participants[0];
  if (!firstParticipant) return null;
  const metadata = participants.map(participant => parseCallMetadata(participant.metadata)).find(Boolean);
  return {
    callId: metadata?.callId || roomName,
    callerId: metadata?.callerId || firstParticipant.identity,
    callType: metadata?.callType || 'audio',
    participantCount: participants.length,
  } satisfies CallMetadata & { participantCount: number };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export async function GET(request: Request) {
  try {
    const { user, token } = await session();
    if (!user || !token) return Response.json({ error: 'Sign in to check calls.' }, { status: 401 });

    const chatId = new URL(request.url).searchParams.get('chat_id') || '';
    if (!uuid.test(chatId)) return Response.json({ error: 'Invalid chat.' }, { status: 400 });
    if (!(await canAccessChat(token, chatId))) return Response.json({ error: 'You cannot access this chat.' }, { status: 403 });

    const config = liveKitConfig();
    if ('error' in config) return Response.json({ error: config.error }, { status: 503 });

    const roomService = new RoomServiceClient(config.serviceUrl, config.apiKey, config.apiSecret);
    const call = await findActiveCall(roomService, `student-chat-${chatId}`);
    return Response.json({ call }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[student-calls] Unable to check call status.', error);
    return Response.json({ error: 'Call status is temporarily unavailable.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid origin.' }, { status: 403 });

  try {
    const { user, token } = await session();
    if (!user || !token) return Response.json({ error: 'Sign in to make a call.' }, { status: 401 });

    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return Response.json({ error: 'Invalid request body.' }, { status: 400 });
    }
    if (!isRecord(input)) return Response.json({ error: 'Invalid request.' }, { status: 400 });
    const chatId = typeof input.chat_id === 'string' ? input.chat_id : '';
    const action = input.action;
    const callType = input.call_type;
    const requestedCallType = callType === 'audio' || callType === 'video' ? callType : null;
    if (!uuid.test(chatId) || (action !== 'start' && action !== 'join')) {
      return Response.json({ error: 'Invalid call request.' }, { status: 400 });
    }
    if (action === 'start' && !requestedCallType) {
      return Response.json({ error: 'Choose an audio or video call.' }, { status: 400 });
    }
    if (!(await canAccessChat(token, chatId))) return Response.json({ error: 'You cannot access this chat.' }, { status: 403 });

    const config = liveKitConfig();
    if ('error' in config) return Response.json({ error: config.error }, { status: 503 });

    const roomName = `student-chat-${chatId}`;
    const roomService = new RoomServiceClient(config.serviceUrl, config.apiKey, config.apiSecret);
    const activeCall = await findActiveCall(roomService, roomName);
    if (action === 'start' && activeCall) {
      return Response.json({ error: 'A call is already in progress. Join the active call instead.' }, { status: 409 });
    }
    if (action === 'join' && !activeCall) {
      return Response.json({ error: 'This call has ended.' }, { status: 409 });
    }

    let call: CallMetadata;
    if (action === 'start' && requestedCallType) {
      call = { callId: crypto.randomUUID(), callerId: user.id, callType: requestedCallType };
    } else if (action === 'join' && activeCall) {
      call = { callId: activeCall.callId, callerId: activeCall.callerId, callType: activeCall.callType };
    } else {
      return Response.json({ error: 'This call has ended.' }, { status: 409 });
    }
    const accessToken = new AccessToken(config.apiKey, config.apiSecret, {
      identity: user.id,
      ttl: '2h',
      metadata: JSON.stringify(call),
    });
    accessToken.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
    });

    return Response.json({
      serverUrl: config.serverUrl,
      token: await accessToken.toJwt(),
      ...call,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[student-calls] Unable to start or join call.', error);
    return Response.json({ error: 'The call service is temporarily unavailable.' }, { status: 503 });
  }
}
