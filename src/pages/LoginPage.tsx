import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, Mail, Sparkles, Users, ShoppingBag, Eye, EyeOff, ArrowRight, Home } from 'lucide-react';
import { signIn, signUp, useAuth } from '@/data/auth';
import { useToast } from '@/components/ui/Toast';
import type { Role } from '@/types';

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Only an internal store path is accepted, so this cannot be used to bounce
  // users to an external site.
  const rawNext = params.get('next') || '';
  const next = rawNext.startsWith('/store/') ? rawNext : '/store';
  const auth = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmSent, setConfirmSent] = useState(false);

  const destination = (role?: string) => {
    if (next !== '/store') return next;
    return role === 'admin' ? '/admin' : role === 'sales' ? '/sales' : '/store';
  };

  const doLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    const res = await signIn(email, password);
    setBusy(false);
    if (!res.ok) { setError(res.error || 'خطأ في تسجيل الدخول'); return; }
    toast.show('أهلاً بك!', 'success');
    navigate(destination(res.role), { replace: true });
  };

  const doRegister = async () => {
    if (busy) return;
    if (!name.trim() || !email.trim() || !password) { setError('أكمل الاسم والبريد وكلمة المرور'); return; }
    if (password.length < 6) { setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل'); return; }
    setError('');
    setBusy(true);
    const res = await signUp(name, email, password);
    setBusy(false);
    if (!res.ok) { setError(res.error || 'تعذّر إنشاء الحساب'); return; }
    if (res.needsConfirm) {
      setConfirmSent(true);
      toast.show('تم إنشاء الحساب — يرجى تأكيد البريد الإلكتروني', 'success');
      return;
    }
    // New customers start as pending approval for wholesale pricing.
    toast.show('تم إنشاء الحساب بنجاح — بانتظار موافقة فريق المبيعات', 'success');
    navigate(next, { replace: true });
  };

  // Already signed in: route by the profile's role (never during render).
  const signedInRole: Role | null = auth.ready && auth.user && mode === 'login' && !busy ? auth.user.role : null;
  useEffect(() => {
    if (signedInRole) navigate(destination(signedInRole), { replace: true });
    // destination is derived from the same inputs; navigate is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedInRole, navigate]);

  return (
    <div className="login-page">
      <Link to="/store" className="login-home"><Home size={16} /> العودة إلى المتجر</Link>
      <div className="login-shell">
        <aside className="login-aside">
          <div className="login-aside-brand">
            <div className="login-aside-logo">ل</div>
            <div>
              <strong>لمسة</strong>
              <span>WHOLESALE</span>
            </div>
          </div>
          <h2>بوابة التجار</h2>
          <p>اطلب بالجملة، تابع أسعارك الخاصة، وأدر طلباتك من مكان واحد.</p>
          <ul className="login-aside-list">
            <li><Sparkles size={16} /> أسعار جملة حسب الكمية ونوع الحساب</li>
            <li><ShoppingBag size={16} /> طلب سريع بالكميات وأكواد المنتجات</li>
            <li><Users size={16} /> متابعة الطلبات مع فريق المبيعات</li>
          </ul>
          <div className="login-aside-foot">حسابك محمي بتسجيل الدخول عبر Supabase Auth.</div>
        </aside>

        <div className="login-card">
          <div className="center" style={{ marginBottom: 24 }}>
            <div className="login-mark">ل</div>
            <h1 style={{ fontSize: 23 }}>مرحباً بك في لمسة</h1>
            <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              {mode === 'login' ? 'سجّل الدخول للمتابعة' : 'أنشئ حسابك لمتابعة طلباتك'}
            </p>
          </div>

          {confirmSent ? (
            <div style={{ textAlign: 'center', padding: '8px 4px 16px' }}>
              <p style={{ fontSize: 14, lineHeight: 1.9, marginBottom: 16 }}>
                أرسلنا رابط تأكيد إلى <strong dir="ltr">{email}</strong>. افتح الرابط لتأكيد حسابك ثم سجّل الدخول.
              </p>
              <button className="btn btn-outline btn-block" onClick={() => { setConfirmSent(false); setMode('login'); }}>
                العودة لتسجيل الدخول
              </button>
            </div>
          ) : (
            <form onSubmit={mode === 'login' ? doLogin : (e) => { e.preventDefault(); void doRegister(); }}>
              {mode === 'register' && (
                <div className="field" style={{ marginBottom: 14 }}>
                  <label>الاسم الكامل</label>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="اسمك أو اسم النشاط التجاري" required />
                </div>
              )}
              <div className="field" style={{ marginBottom: 14 }}>
                <label>البريد الإلكتروني</label>
                <div style={{ position: 'relative' }}>
                  <Mail size={17} style={{ position: 'absolute', right: 13, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-300)' }} />
                  <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" style={{ paddingRight: 40 }} required />
                </div>
              </div>
              <div className="field" style={{ marginBottom: 8 }}>
                <label>كلمة المرور</label>
                <div style={{ position: 'relative' }}>
                  <Lock size={17} style={{ position: 'absolute', right: 13, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-300)' }} />
                  <input className="input" type={showPass ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" style={{ paddingRight: 40, paddingLeft: 40 }} required />
                  <button type="button" className="btn-icon" style={{ position: 'absolute', left: 6, top: '50%', transform: 'translateY(-50%)' }} onClick={() => setShowPass(!showPass)} aria-label={showPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}>{showPass ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                </div>
              </div>
              {error && <p style={{ color: 'var(--danger)', fontSize: 12, marginBottom: 10 }}>{error}</p>}
              <button type="submit" className="btn btn-primary btn-lg btn-block" style={{ marginTop: 8 }} disabled={busy}>
                {busy ? 'جاري التنفيذ...' : mode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب'}
              </button>
            </form>
          )}

          {!confirmSent && (
            <button
              className="btn btn-ghost btn-block"
              style={{ marginTop: 6, fontSize: 13 }}
              onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login'); }}
            >
              {mode === 'login' ? 'ليس لديك حساب؟ أنشئ حساباً جديداً' : 'لديك حساب؟ سجّل الدخول'}
            </button>
          )}

          <Link to="/store" className="login-back-store">
            متابعة التصفح كزائر <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </div>
  );
}
