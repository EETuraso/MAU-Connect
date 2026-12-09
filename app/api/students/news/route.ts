import { sameOrigin, session, supabase, supabaseKey, supabaseUrl } from '../../../../lib/server-session';

type NewsAction = { action: 'publish'; title: string; body: string } | { action: 'delete'; id: string };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function activeProfile(userId: string, token: string) {
  const profiles = await supabase<Array<{ id: string; role: string; suspended: boolean }>>(`/rest/v1/profiles?id=eq.${userId}&select=id,role,suspended`, token);
  const profile = profiles[0];
  if (!profile || profile.suspended) return null;
  return profile as { id: string; role: string; suspended: boolean };
}

export async function GET() {
  if (!supabaseUrl() || !supabaseKey()) return Response.json({ error: 'Student Block is not configured.' }, { status: 503 });
  try {
    const { user, token } = await session();
    if (!user || !token) return Response.json({ error: 'Sign in to view student news.' }, { status: 401 });
    const profile = await activeProfile(user.id, token);
    if (!profile) return Response.json({ error: 'An active student account is required.' }, { status: 403 });
    const news = await supabase<Array<{ id: string; title: string; body: string; created_at: string }>>('/rest/v1/student_news?select=id,title,body,created_at&order=created_at.desc', token);
    return Response.json({ user: { id: profile.id, role: profile.role }, news }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ error: 'Student news could not load. Please try again.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!supabaseUrl() || !supabaseKey()) return Response.json({ error: 'Student Block is not configured.' }, { status: 503 });
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid origin.' }, { status: 403 });
  try {
    const { user, token } = await session();
    if (!user || !token) return Response.json({ error: 'Sign in to manage student news.' }, { status: 401 });
    const profile = await activeProfile(user.id, token);
    if (!profile || profile.role !== 'admin') return Response.json({ error: 'Active administrator access is required.' }, { status: 403 });

    const input: unknown = await request.json();
    if (!isRecord(input)) return Response.json({ error: 'Invalid request.' }, { status: 400 });

    let payload: NewsAction;
    if (input.action === 'publish') {
      if (typeof input.title !== 'string' || input.title.trim().length < 3 || input.title.trim().length > 160) {
        return Response.json({ error: 'News titles must be between 3 and 160 characters.' }, { status: 400 });
      }
      if (typeof input.body !== 'string' || input.body.trim().length < 1 || input.body.trim().length > 10000) {
        return Response.json({ error: 'News content must be between 1 and 10,000 characters.' }, { status: 400 });
      }
      payload = { action: 'publish', title: input.title.trim(), body: input.body.trim() };
    } else if (input.action === 'delete' && typeof input.id === 'string' && uuidPattern.test(input.id)) {
      payload = { action: 'delete', id: input.id };
    } else {
      return Response.json({ error: 'Provide a valid news action.' }, { status: 400 });
    }

    const result = await supabase('/rest/v1/rpc/manage_student_news', token, {
      method: 'POST',
      body: JSON.stringify({ action: payload.action, payload: payload.action === 'publish' ? { title: payload.title, body: payload.body } : { id: payload.id } }),
    });
    return Response.json(result || { ok: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Unable to manage student news.' }, { status: 400 });
  }
}
