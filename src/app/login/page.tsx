'use client';

import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { FormEvent, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import Link from 'next/link';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';

const labels = {
  en: {
    brand: 'Elbaraka Epices',
    title: 'Sign in to operations',
    intro: 'Use the account invitation sent by your administrator.',
    email: 'Work email',
    password: 'Password',
    submit: 'Sign in',
    missing: 'Supabase is not configured. Set the public project URL and key in .env.local, then restart the app.',
    invalid: 'We could not sign you in. Check your email, password, and invitation status.',
    noAccess: 'This account has no active Elbaraka workspace membership. Ask the manager to invite you.',
    back: 'Back to preview',
    locale: 'العربية',
  },
  ar: {
    brand: 'البركة للتوابل',
    title: 'تسجيل الدخول إلى العمليات',
    intro: 'استخدم الحساب الذي أرسلت دعوته من طرف المسؤول.',
    email: 'البريد الإلكتروني للعمل',
    password: 'كلمة المرور',
    submit: 'تسجيل الدخول',
    missing: 'لم يتم إعداد Supabase. أضف رابط المشروع والمفتاح العام إلى .env.local ثم أعد تشغيل التطبيق.',
    invalid: 'تعذر تسجيل الدخول. تحقق من البريد الإلكتروني وكلمة المرور وحالة الدعوة.',
    noAccess: 'لا توجد صلاحية نشطة لهذا الحساب في مساحة عمل البركة. اطلب من المدير إرسال دعوة.',
    back: 'العودة إلى المعاينة',
    locale: 'English',
  },
} as const;

function safeNextPath() {
  const candidate = new URLSearchParams(window.location.search).get('next');
  return candidate?.startsWith('/') && !candidate.startsWith('//') ? candidate : '/staff';
}

export default function LoginPage() {
  const [locale, setLocale] = useState<'en' | 'ar'>(() => {
    if (typeof window === 'undefined') return 'en';
    return window.localStorage.getItem('elbaraka-locale-v1') === 'ar' ? 'ar' : 'en';
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const configured = Boolean(getSupabasePublicConfig());
  const text = labels[locale];
  const queryError = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get('error');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!configured || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) {
        setError(text.invalid);
        return;
      }
      window.location.assign(safeNextPath());
    } catch {
      setError(text.invalid);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen flex-col px-5 text-foreground" lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <header className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4">
        <Link href={configured ? '/login' : '/'} className="rounded-lg text-[15px] font-semibold tracking-[0.3em] text-foreground no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={text.brand}>
          ELBARAKA ERP
        </Link>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" type="button" onClick={() => { const next = locale === 'en' ? 'ar' : 'en'; setLocale(next); window.localStorage.setItem('elbaraka-locale-v1', next); }}>{text.locale}</Button>
          <ThemeToggle className="size-9 border-0" />
        </div>
      </header>
      <section className="mx-auto grid w-full max-w-[360px] flex-1 content-center gap-8 pb-24">
        <div className="grid gap-3 text-center">
          <h1 className="m-0 text-[2rem] font-medium leading-tight tracking-[-0.02em] min-[761px]:text-[2.5rem]">{text.title}</h1>
          <p className="m-0 text-[15px] leading-relaxed text-subtle">{text.intro}</p>
        </div>
        <div className="grid gap-4">
          {queryError === 'no-workspace-access' && <p className="m-0 rounded-lg bg-destructive-soft p-3 text-sm leading-relaxed text-destructive" role="alert">{text.noAccess}</p>}
          {!configured && <p className="m-0 rounded-lg bg-accent p-3 text-sm leading-relaxed text-accent-foreground" role="status">{text.missing}</p>}
          {error && <p className="m-0 rounded-lg bg-destructive-soft p-3 text-sm leading-relaxed text-destructive" role="alert">{error}</p>}
          <form className="grid gap-4" onSubmit={submit}>
            <Label className="grid gap-2 text-sm text-subtle">{text.email}<Input name="email" type="email" autoComplete="username" inputMode="email" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} required /></Label>
            <Label className="grid gap-2 text-sm text-subtle">{text.password}<Input name="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></Label>
            <Button variant="primary" size="lg" className="mt-2 w-full" type="submit" disabled={!configured || submitting}>{submitting ? `${text.submit}…` : text.submit}</Button>
          </form>
          {!configured && <Link className="inline-flex items-center justify-center gap-2 rounded-lg text-sm text-subtle transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/"><ArrowLeft size={15} />{text.back}</Link>}
        </div>
      </section>
    </main>
  );
}