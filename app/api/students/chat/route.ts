import { sameOrigin, session, supabase, supabaseKey, supabaseUrl } from '../../../../lib/server-session';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function configured() {
  return Boolean(supabaseUrl() && supabaseKey());
}

export async function GET(request: Request) {
  if (!configured()) return Response.json({ error: 'Student Block is not configured.' }, { status: 503 });
  try {
    const { user, token } = await session();
    if (!user || !token) return Response.json({ user: null, chats: [], contacts: [] }, { headers: { 'Cache-Control': 'private, no-store' } });
    const query = new URL(request.url).searchParams;
    const chatId = query.get('messages') || '';
    const infoChatId = query.get('info') || '';
    if (infoChatId && !uuid.test(infoChatId)) return Response.json({ error: 'Invalid chat.' }, { status: 400 });
    const payload = infoChatId
      ? await supabase('/rest/v1/rpc/student_chat_info', token, { method: 'POST', body: JSON.stringify({ target_chat_id: infoChatId }) })
      : chatId
        ? await supabase('/rest/v1/rpc/student_chat_messages', token, { method: 'POST', body: JSON.stringify({ target_chat_id: chatId }) })
        : await supabase('/rest/v1/rpc/student_chat_bootstrap', token, { method: 'POST', body: '{}' });
    return Response.json(infoChatId ? { info: payload } : chatId ? { messages: payload } : payload, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Student chat could not load.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!configured()) return Response.json({ error: 'Student Block is not configured.' }, { status: 503 });
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid origin.' }, { status: 403 });
  try {
    const { user, token } = await session();
    if (!user || !token) return Response.json({ error: 'Sign in to join Student Block.' }, { status: 401 });
    const input: unknown = await request.json();
    if (!input || typeof input !== 'object' || Array.isArray(input)) return Response.json({ error: 'Invalid request.' }, { status: 400 });
    const body = input as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';

    if (action === 'send') {
      const chatId = typeof body.chat_id === 'string' ? body.chat_id : '';
      const message = typeof body.body === 'string' ? body.body.trim() : '';
      if (!uuid.test(chatId) || !message || message.length > 1000) return Response.json({ error: 'Invalid message.' }, { status: 400 });
      const id = await supabase('/rest/v1/rpc/student_chat_send', token, {
        method: 'POST',
        body: JSON.stringify({ target_chat_id: chatId, message_body: message }),
      });
      return Response.json({ ok: true, id: typeof id === 'string' ? id : undefined });
    }

    if (action === 'direct') {
      const contactId = typeof body.user_id === 'string' ? body.user_id : '';
      if (!uuid.test(contactId)) return Response.json({ error: 'Invalid contact.' }, { status: 400 });
      const chatId = await supabase('/rest/v1/rpc/student_chat_get_or_create_direct', token, {
        method: 'POST',
        body: JSON.stringify({ other_user_id: contactId }),
      });
      return Response.json({ ok: true, chat_id: chatId });
    }

    if (action === 'poll-vote') {
      const messageId = typeof body.message_id === 'string' ? body.message_id : '';
      const optionIndex = typeof body.option_index === 'number' ? body.option_index : -1;
      if (!uuid.test(messageId) || !Number.isInteger(optionIndex) || optionIndex < 0) return Response.json({ error: 'Invalid poll vote.' }, { status: 400 });
      const poll = await supabase('/rest/v1/rpc/student_chat_poll_vote', token, {
        method: 'POST',
        body: JSON.stringify({ target_message_id: messageId, target_option_index: optionIndex }),
      });
      return Response.json({ ok: true, poll });
    }

    if (action === 'read') {
      const chatId = typeof body.chat_id === 'string' ? body.chat_id : '';
      if (!uuid.test(chatId)) return Response.json({ error: 'Invalid chat.' }, { status: 400 });
      await supabase('/rest/v1/rpc/student_chat_mark_read', token, {
        method: 'POST',
        body: JSON.stringify({ target_chat_id: chatId }),
      });
      return Response.json({ ok: true });
    }

    if (action === 'delete') {
      const messageId = typeof body.id === 'string' ? body.id : '';
      const deleteFor = body.delete_for === 'everyone' ? 'everyone' : body.delete_for === 'me' ? 'me' : '';
      if (!uuid.test(messageId) || !deleteFor) return Response.json({ error: 'Invalid delete option.' }, { status: 400 });
      const message = await supabase<{ user_id?: string; body?: string }>('/rest/v1/rpc/student_chat_message', token, {
        method: 'POST',
        body: JSON.stringify({ target_message_id: messageId }),
      });
      await supabase('/rest/v1/rpc/student_chat_delete', token, {
        method: 'POST',
        body: JSON.stringify({ target_message_id: messageId, delete_for: deleteFor }),
      });
      if (deleteFor === 'everyone' && message?.user_id === user.id && typeof message.body === 'string') {
        const media = /^\[(voice|image|video|document)\]([0-9a-f-]{36}\/[^/]+\.(?:webm|ogg|mp4|mov|jpg|png|webp|pdf))$/i.exec(message.body);
        if (media && media[2].startsWith(`${user.id}/`)) {
          const bucket = media[1] === 'voice' ? 'student-voice' : media[1] === 'image' ? 'student-chat-images' : media[1] === 'document' ? 'student-chat-documents' : 'student-chat-videos';
          await supabase(`/storage/v1/object/${bucket}/${media[2]}`, token, { method: 'DELETE' }).catch(() => {});
        }
      }
      return Response.json({ ok: true });
    }

    return Response.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Unable to complete the request.' }, { status: 400 });
  }
}
