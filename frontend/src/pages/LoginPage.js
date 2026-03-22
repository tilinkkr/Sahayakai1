import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import RuralClassroomIllustration from '../components/RuralClassroomIllustration';

const STEP_FALLBACK = [
  { title: 'Step 1', text: 'Sign in with teacher access' },
  { title: 'Step 2', text: 'Go straight to the teacher workspace' },
  { title: 'Step 3', text: 'Continue textbooks, chapters, and teaching tools' }
];

const NOTES_FALLBACK = [
  'Use the demo access button if you want the fastest route into the workspace.',
  'You do not need to remember the route manually. The system opens the correct next screen.',
  'If login fails, the page keeps you here and shows the message clearly.'
];

const LoginPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isAuthenticated } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const from = location.state?.from?.pathname || '/library';
  const destinationLabel = useMemo(() => {
    if (!from || from === '/library') {
      return t('loginPage.destinations.library', 'Textbook library');
    }
    if (from.startsWith('/book/')) {
      return t('loginPage.destinations.book', 'textbook workspace');
    }
    if (from === '/') {
      return t('loginPage.destinations.home', 'home page');
    }
    return t('loginPage.destinations.workspace', 'teacher workspace');
  }, [from, t]);

  const steps = useMemo(() => {
    const translated = t('loginPage.steps', { returnObjects: true });
    return Array.isArray(translated) ? translated : STEP_FALLBACK;
  }, [t]);

  const notes = useMemo(() => {
    const translated = t('loginPage.notes.items', { returnObjects: true });
    return Array.isArray(translated) ? translated : NOTES_FALLBACK;
  }, [t]);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [from, isAuthenticated, navigate]);

  useEffect(() => {
    const rememberedName = localStorage.getItem('lastTeacherName');
    if (rememberedName) {
      setUsername(rememberedName);
    }
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (!username.trim()) {
      setError(t('login.errors.usernameRequired', 'Teacher name is required'));
      return;
    }

    if (!password) {
      setError(t('login.errors.passwordRequired', 'Password is required'));
      return;
    }

    setLoading(true);

    try {
      const result = await login(username, password);
      if (result.success) {
        navigate(from, { replace: true });
      } else {
        setError(t('login.errors.invalidCredentials', result.error || 'Invalid credentials'));
      }
    } catch (loginError) {
      setError(t('login.errors.loginFailed', 'Login failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleUseDemoCredentials = () => {
    setUsername('teacher');
    setPassword('password123');
    setError('');
  };

  const handleInstantDemoAccess = async () => {
    setUsername('teacher');
    setPassword('password123');
    setError('');
    setLoading(true);

    try {
      const result = await login('teacher', 'password123');
      if (result.success) {
        navigate(from, { replace: true });
      } else {
        setError(result.error || t('loginPage.demoFailed', 'Demo login failed. Please try again.'));
      }
    } catch (loginError) {
      setError(t('loginPage.demoFailed', 'Demo login failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="px-4 py-8">
      <div className="page-shell">
        <div className="grid gap-6 lg:grid-cols-[1.08fr,0.92fr]">
          <section className="teacher-panel overflow-hidden p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-3">
              <span className="teacher-chip">{t('loginPage.hero.badge', 'Teacher access')}</span>
              <span className="rounded-full bg-white/80 px-4 py-2 text-xs font-semibold text-slate-600">
                {t('loginPage.hero.afterSignIn', { destination: destinationLabel, defaultValue: 'After sign in: {{destination}}' })}
              </span>
            </div>

            <h1 className="mt-5 text-4xl font-semibold text-slate-700">
              {t('loginPage.hero.title', 'Log in once and continue from the exact teaching step you were working on.')}
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600">
              {t(
                'loginPage.hero.description',
                'This login flow is kept simple on purpose: clear fields, large buttons, remembered teacher name, and a direct path into the classroom workspace.'
              )}
            </p>

            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {steps.map((item, index) => (
                <div key={`${item.title}-${index}`} className="teacher-panel-soft p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-700">{item.title}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {index === 1
                      ? t('loginPage.steps.1.text', { destination: destinationLabel, defaultValue: 'Go straight to the {{destination}}' })
                      : item.text}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-6 rounded-[24px] border border-sky-100 bg-sky-50/70 p-5">
              <p className="text-sm font-semibold text-sky-800">{t('loginPage.simpleLogin.title', 'Why this login is simple')}</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl bg-white/85 px-4 py-3 text-sm leading-6 text-slate-600">
                  {t('loginPage.simpleLogin.items.0', 'The teacher name is remembered on this device for faster repeat access.')}
                </div>
                <div className="rounded-2xl bg-white/85 px-4 py-3 text-sm leading-6 text-slate-600">
                  {t('loginPage.simpleLogin.items.1', 'You return to the same protected page you tried to open before logging in.')}
                </div>
              </div>
            </div>

            <div className="mt-8 teacher-panel-soft p-5">
              <RuralClassroomIllustration className="mx-auto max-w-xl" />
            </div>
          </section>

          <section className="teacher-panel p-6 sm:p-8">
            <div className="mb-6">
              <p className="teacher-eyebrow">{t('loginPage.form.eyebrow', 'Welcome back')}</p>
              <h2 className="text-3xl font-semibold text-slate-700">{t('login.welcome', 'Teacher Login')}</h2>
              <p className="mt-2 text-base leading-7 text-slate-600">
                {t('login.instruction', 'Please enter your credentials to continue')}
              </p>
              <div className="mt-4 rounded-[20px] border border-emerald-100 bg-emerald-50/80 px-4 py-3 text-sm text-emerald-900">
                {t('loginPage.form.continueTo', 'You will continue to the {{destination}} after sign in.', {
                  destination: destinationLabel
                })}
              </div>
            </div>

            {error && (
              <div className="mb-5 rounded-[18px] border border-rose-200 bg-rose-50/90 px-4 py-3 text-sm text-rose-900">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="username" className="mb-2 block text-sm font-semibold text-slate-700">
                  {t('login.teacherName', 'Teacher Name')}
                </label>
                <input
                  id="username"
                  type="text"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="teacher-input"
                  placeholder={t('login.usernamePlaceholder', 'Enter your teacher name')}
                  autoComplete="username"
                  autoFocus
                  disabled={loading}
                />
                <p className="mt-2 text-xs text-slate-500">
                  {t('loginPage.form.lastTeacherHint', 'The last teacher name used on this device is filled automatically.')}
                </p>
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-700">
                  {t('login.password', 'Password')}
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="teacher-input pr-12"
                    placeholder={t('login.passwordPlaceholder', 'Enter your password')}
                    autoComplete="current-password"
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute inset-y-0 right-0 flex items-center px-4 text-slate-500"
                  >
                    {showPassword ? t('loginPage.form.hidePassword', 'Hide') : t('loginPage.form.showPassword', 'Show')}
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button type="submit" disabled={loading} className="teacher-btn-primary w-full">
                  {loading ? t('loginPage.form.signingIn', 'Signing in...') : t('login.loginButton', 'Sign In')}
                </button>
                <button
                  type="button"
                  onClick={handleInstantDemoAccess}
                  disabled={loading}
                  className="teacher-btn-secondary w-full"
                >
                  {t('loginPage.form.demoAccess', 'Use demo access')}
                </button>
              </div>

              <button
                type="button"
                onClick={handleUseDemoCredentials}
                disabled={loading}
                className="w-full rounded-full border border-dashed border-sky-200 bg-sky-50/70 px-4 py-3 text-sm font-semibold text-sky-800 transition-colors hover:bg-sky-100/80"
              >
                {t('loginPage.form.fillDemo', 'Fill demo username and password')}
              </button>
            </form>

            <div className="mt-6 rounded-[22px] border border-sky-200 bg-sky-50/90 p-5">
              <p className="text-sm font-semibold text-sky-800">{t('login.demoTitle', 'Demo Credentials')}</p>
              <div className="mt-3 space-y-2 text-sm text-sky-900">
                <p>{t('login.demoUsername', 'Username: teacher')}</p>
                <p>{t('login.demoPassword', 'Password: password123')}</p>
              </div>
            </div>

            <div className="mt-6 rounded-[22px] border border-amber-200 bg-amber-50/90 p-5">
              <p className="text-sm font-semibold text-amber-800">{t('loginPage.notes.title', 'Teacher-friendly sign-in notes')}</p>
              <ul className="mt-3 space-y-2 text-sm leading-6 text-amber-900">
                {notes.map((note, index) => (
                  <li key={`${note}-${index}`}>{note}</li>
                ))}
              </ul>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
