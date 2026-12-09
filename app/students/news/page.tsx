'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, BookOpen, FileText, Newspaper, RefreshCw, Users } from 'lucide-react';
import ThemeToggle from '../../../components/theme-toggle';
import styles from '../students.module.css';

type NewsItem = { id: string; title: string; body: string; created_at: string };
type NewsResponse = { user: { id: string; role: string }; news: NewsItem[] };

function isNewsItem(value: unknown): value is NewsItem {
  return typeof value === 'object' && value !== null
    && 'id' in value && typeof value.id === 'string'
    && 'title' in value && typeof value.title === 'string'
    && 'body' in value && typeof value.body === 'string'
    && 'created_at' in value && typeof value.created_at === 'string';
}

function errorMessage(value: unknown) {
  return value && typeof value === 'object' && 'error' in value && typeof value.error === 'string'
    ? value.error
    : 'Unable to load Student Block.';
}

async function fetchStudentNews(signal?: AbortSignal) {
  const response = await fetch('/api/students/news', { cache: 'no-store', signal });
  return { response, result: await response.json() as unknown };
}

function parseNews(response: Response, result: unknown): NewsResponse | null {
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(errorMessage(result));
  if (typeof result !== 'object' || result === null || !('user' in result) || !('news' in result)
    || typeof result.user !== 'object' || result.user === null
    || !('id' in result.user) || typeof result.user.id !== 'string'
    || !('role' in result.user) || typeof result.user.role !== 'string'
    || !Array.isArray(result.news) || !result.news.every(isNewsItem)) {
    throw new Error('Student news returned an invalid response.');
  }
  return result as NewsResponse;
}

export default function StudentNewsPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  async function loadNews() {
    try {
      const { response, result } = await fetchStudentNews();
      const data = parseNews(response, result);
      setSignedIn(Boolean(data));
      setIsAdmin(data?.user.role === 'admin');
      setNews(data?.news || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load student news.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void fetchStudentNews(controller.signal).then(({ response, result }) => {
      if (controller.signal.aborted) return;
      const data = parseNews(response, result);
      setSignedIn(Boolean(data));
      setIsAdmin(data?.user.role === 'admin');
      setNews(data?.news || []);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load student news.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  if (signedIn === null) {
    return <main className={styles.page}><section className={styles.join}><Newspaper size={28}/><h1>News Feed</h1>{error ? <p role="alert">{error}</p> : <p>Loading student news…</p>}<button type="button" className={styles.primary} onClick={() => { setError(''); setLoading(true); void loadNews(); }} disabled={loading}>{error ? 'Try again' : 'Loading…'}</button></section></main>;
  }

  if (signedIn === false) {
    return <main className={styles.page}><section className={styles.join}><div className={styles.joinIcon}><Users size={28}/></div><h1>Sign in to Student Block</h1><p>Sign in to view student news and campus updates.</p><Link href="/students" className={styles.primary}>Go to Student Block</Link></section></main>;
  }

  return <main className={styles.page}>
    <header className={styles.header}>
      <Link href="/students" className={styles.back}><ArrowLeft size={16}/> Student Block</Link>
      <div><span className={styles.eyebrow}>MAU CONNECT STUDENT COMMUNITY</span><h1>News Feed</h1><p>Campus announcements and updates for students.</p></div>
      <div className={styles.headerActions}><ThemeToggle/></div>
    </header>
    <nav className={styles.tabs} aria-label="Student Block sections">
      <Link href="/students">Student chat</Link>
      <Link className={styles.active} href="/students/news"><Newspaper size={16}/> News Feed</Link>
      <Link href="/students/past-q"><FileText size={16}/> Past Q</Link>
      <Link href="/students/handouts"><BookOpen size={16}/> Handouts</Link>
    </nav>
    {isAdmin && <div className={styles.newsAdminLink}><span>Administrator</span><Link href="/admin">Manage announcements</Link></div>}
    {error && <div className={styles.notice} role="alert">{error}<button type="button" onClick={() => { setError(''); setRefreshing(true); void loadNews(); }}>Try again</button></div>}
    <section className={styles.newsFeed} aria-live="polite">
      {news.length ? news.map(item => <article className={styles.newsCard} key={item.id}>
        <div className={styles.newsCardHeading}><span className={styles.newsIcon}><Newspaper size={21}/></span><div><h2>{item.title}</h2><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time></div></div>
        <p>{item.body}</p>
      </article>) : <article className={styles.newsEmpty}>
        <span className={styles.newsIcon}><Newspaper size={30}/></span>
        <h2>No news updates yet</h2>
        <p>Announcements published for students will appear here.</p>
        <button type="button" className={styles.secondary} disabled={refreshing} onClick={() => { setError(''); setRefreshing(true); void loadNews(); }}><RefreshCw size={15}/> {refreshing ? 'Refreshing…' : 'Refresh'}</button>
      </article>}
    </section>
  </main>;
}
