import { sameOrigin, session, supabase, supabaseKey, supabaseUrl } from '../../../../lib/server-session';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pathPattern = /^[0-9a-f-]{36}\/([0-9a-f-]{36})\.pdf$/i;

export async function POST(request: Request) {
  if (!supabaseUrl() || !supabaseKey()) return Response.json({ error: 'Document sharing is not configured.' }, { status: 503 });
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid origin.' }, { status: 403 });
  const { user, token } = await session();
  if (!user || !token) return Response.json({ error: 'Sign in to share a document.' }, { status: 401 });
  let path = '';
  try {
    const form = await request.formData();
    const file = form.get('file');
    const chatId = typeof form.get('chat_id') === 'string' ? String(form.get('chat_id')) : '';
    if (!uuid.test(chatId)) return Response.json({ error: 'Invalid chat.' }, { status: 400 });
    if (!(file instanceof File) || file.type !== 'application/pdf' || file.size === 0 || file.size > 10 * 1024 * 1024) {
      return Response.json({ error: 'Choose a PDF document under 10 MB.' }, { status: 400 });
    }
    path = `${user.id}/${crypto.randomUUID()}.pdf`;
    await supabase(`/storage/v1/object/student-chat-documents/${path}`, token, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file });
    try {
      await supabase('/rest/v1/rpc/student_chat_send', token, {
        method: 'POST',
        body: JSON.stringify({ target_chat_id: chatId, message_body: `[document]${path}` }),
      });
    } catch (error) {
      await supabase(`/storage/v1/object/student-chat-documents/${path}`, token, { method: 'DELETE' }).catch(() => {});
      throw error;
    }
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Could not share this document.' }, { status: 400 });
  }
}

export async function GET(request: Request) {
  if (!supabaseUrl() || !supabaseKey()) return new Response(null, { status: 503 });
  const { user, token } = await session();
  if (!user || !token) return new Response(null, { status: 401 });
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response(null, { status: 400 });
  try {
    const message = await supabase<{ user_id?: string; body?: string }>('/rest/v1/rpc/student_chat_message', token, {
      method: 'POST',
      body: JSON.stringify({ target_message_id: id }),
    });
    const match = typeof message?.body === 'string' ? /^\[document\]([0-9a-f-]{36}\/([0-9a-f-]{36})\.pdf)$/i.exec(message.body) : null;
    if (!match || !match[1].startsWith(`${message.user_id}/`) || !pathPattern.test(match[1])) return new Response(null, { status: 404 });
    const result = await supabase<{ signedURL: string }>(`/storage/v1/object/sign/student-chat-documents/${match[1]}`, token, {
      method: 'POST',
      body: JSON.stringify({ expiresIn: 60, download: `${id}.pdf` }),
    });
    return Response.redirect(`${supabaseUrl()}/storage/v1${result.signedURL}`, 302);
  } catch {
    return new Response(null, { status: 404 });
  }
}
