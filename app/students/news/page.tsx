'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, BookOpen, FileText, Newspaper, RefreshCw, Users } from 'lucide-react';
import ThemeToggle from '../../../components/theme-toggle';
import styles from '../students.module.css';

export default function StudentNewsPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [error, setError] = useState('');

  async function checkAccount() {
    setError('');
    setSignedIn(null);
    try {
      const response = await fetch('/api/students', { cache: 'no-store' });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : 'Unable to load Student Block.');
      setSignedIn(Boolean(body && typeof body === 'object' && 'user' in body && body.user));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load Student Block.');
      setSignedIn(null);
    }
  }

  useEffect(() => { void checkAccount(); }, []);

  if (signedIn === false) {
    return <main className={styles.page}><section className={styles.join}><div className={styles.joinIcon}><Users size={28}/></div><h1>Sign in to Student Block</h1><p>Sign in to view student news and campus updates.</p><Link href="/students" className={styles.primary}>Go to Student Block</Link></section></main>;
  }

  if (signedIn === null) {
    return <main className={styles.page}><section className={styles.join}><Newspaper size={28}/><h1>News Feed</h1>{error ? <p role="alert">{error}</p> : <p>Checking your account…</p>}<button type="button" className={styles.primary} onClick={() => void checkAccount()} disabled={!error && !signedIn}>{error ? 'Try again' : 'Loading…'}</button></section></main>;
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
    {error && <div className={styles.notice} role="alert">{error}</div>}
    <section className={styles.newsFeed} aria-live="polite">
      <article className={styles.newsEmpty}>
        <span className={styles.newsIcon}><Newspaper size={30}/></span>
        <h2>No news updates yet</h2>
        <p>Announcements published for students will appear here.</p>
        <button type="button" className={styles.secondary} onClick={() => void checkAccount()}><RefreshCw size={15}/> Refresh</button>
      </article>
    </section>
  </main>;
}
