'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Download, FileText, Newspaper } from 'lucide-react';
import ThemeToggle from '../../components/theme-toggle';
import styles from './students.module.css';

type Resource = { id: string; title: string; course: string; level?: string; year?: number; description?: string; file_url: string };
type ResourcesResponse = { user?: unknown; error?: unknown; past_questions?: unknown; handouts?: unknown };
function isResource(value: unknown): value is Resource {
  return value !== null && typeof value === 'object' && 'id' in value && typeof value.id === 'string'
    && 'title' in value && typeof value.title === 'string' && 'course' in value && typeof value.course === 'string'
    && 'file_url' in value && typeof value.file_url === 'string';
}
export default function ResourcePage({ kind }: { kind: 'past' | 'handouts' }) {
  const [resources, setResources] = useState<Resource[]>([]); const [error, setError] = useState(''); const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => { fetch('/api/students?resources=1', { cache: 'no-store' }).then(async result => { const value: unknown = await result.json(); const body = value && typeof value === 'object' ? value as ResourcesResponse : {}; if (!result.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Unable to load resources.'); const items = kind === 'past' ? body.past_questions : body.handouts; if (body.user && (!Array.isArray(items) || !items.every(isResource))) throw new Error('Unable to load resources. Please try again.'); setSignedIn(Boolean(body.user)); if (body.user) setResources(items as Resource[]); }).catch(cause => setError(cause instanceof Error ? cause.message : 'Unable to load resources.')); }, [kind]);
  if (signedIn === false) return <main className={styles.page}><section className={styles.join}><h1>Sign in to Student Block</h1><p>Sign in to view student resources.</p><Link href="/students" className={styles.primary}>Go to Student Block</Link></section></main>;
  if (signedIn === null) return <main className={styles.page}><section className={styles.join}>{error ? <p role="alert">{error}</p> : <p>Checking your account…</p>}<Link href="/students">Back to Student Block</Link></section></main>;
  const past = kind === 'past'; const Icon = past ? FileText : BookOpen;
  return <main className={styles.page}><header className={styles.header}><Link href="/students" className={styles.back}><ArrowLeft size={16}/> Student Block</Link><div><span className={styles.eyebrow}>MAU CONNECT STUDENT COMMUNITY</span><h1>{past ? 'Past Question Papers' : 'Available Handouts'}</h1><p>{past ? 'Practice with papers uploaded by the administrator.' : 'Download course handouts uploaded by the administrator.'}</p></div><div className={styles.headerActions}><ThemeToggle/></div></header><nav className={styles.tabs}><Link href="/students">Student chat</Link><Link href="/students/news"><Newspaper size={16}/> News Feed</Link><Link className={past ? styles.active : ''} href="/students/past-q"><FileText size={16}/> Past Q</Link><Link className={!past ? styles.active : ''} href="/students/handouts"><BookOpen size={16}/> Handouts</Link></nav>{error&&<div className={styles.notice}>{error}</div>}<section className={styles.grid}>{resources.map(resource=><article className={styles.card} key={resource.id}><Icon size={23}/><strong>{resource.title}</strong><small>{resource.course}{past ? ` · ${resource.level} · ${resource.year}` : ''}</small>{!past&&resource.description&&<p>{resource.description}</p>}<a href={`/api/resources/${past ? 'past' : 'handout'}/${resource.id}`} target="_blank" rel="noreferrer" download><Download size={15}/> Download PDF</a></article>)}{!error&&!resources.length&&<div className={styles.empty}><Icon size={28}/><p>{past ? 'Past question papers will appear here when the administrator uploads them.' : 'Handouts will appear here when the administrator uploads them.'}</p></div>}</section></main>;
}
