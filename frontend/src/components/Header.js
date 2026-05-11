import React, { useEffect, useRef, useState } from 'react';
import { BookOpenCheck, Home, Info, LibraryBig, LogIn, LogOut, Menu, X } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import LanguageSelector from './LanguageSelector';
import { useAuth } from '../contexts/AuthContext';

const Header = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, teacherName, teacherGrade, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [headerVisible, setHeaderVisible] = useState(true);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      setScrolled(currentScrollY > 12);

      if (mobileMenuOpen || currentScrollY <= 24) {
        setHeaderVisible(true);
      } else if (currentScrollY < lastScrollYRef.current - 8) {
        setHeaderVisible(true);
      } else if (currentScrollY > lastScrollYRef.current + 8) {
        setHeaderVisible(false);
      }

      lastScrollYRef.current = currentScrollY;
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [mobileMenuOpen]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setHeaderVisible(true);
  }, [location.pathname]);

  const navigationItems = [
    { path: '/', label: t('header.home', 'Home'), icon: Home },
    { path: '/library', label: t('header.library', 'Library'), icon: LibraryBig },
    { path: '/about', label: t('header.about', 'About'), icon: Info }
  ];

  const isActive = (path) => (
    path === '/'
      ? location.pathname === path
      : location.pathname.startsWith(path)
  );

  return (
    <header className={`sticky top-0 z-40 transition-all duration-300 ${
      headerVisible ? 'translate-y-0' : '-translate-y-full'
    } ${
      scrolled
        ? 'border-b border-emerald-100 bg-[rgba(255,253,248,0.86)] shadow-[0_16px_38px_-30px_rgba(58,109,139,0.45)] backdrop-blur-xl'
        : 'bg-transparent'
    }`}>
      <div className="page-shell pt-4">
        <div className={`rounded-[28px] border px-4 py-3 sm:px-6 ${
          scrolled
            ? 'border-emerald-100 bg-transparent'
            : 'border-white/20 bg-[linear-gradient(135deg,rgba(77,113,87,0.95),rgba(58,109,139,0.92),rgba(194,150,56,0.88))] shadow-[0_30px_60px_-40px_rgba(58,109,139,0.55)]'
        }`}>
          <nav className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Link to="/" className="flex items-center gap-3">
                <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                  scrolled ? 'bg-amber-100 text-amber-700' : 'bg-white/16 text-white'
                }`}>
                  <BookOpenCheck className="h-7 w-7" />
                </div>
                <div>
                  <div className={`text-xl font-semibold ${scrolled ? 'text-slate-700' : 'text-white'}`}>{t('header.title', 'Sahayak AI')}</div>
                  <div className={`text-xs ${scrolled ? 'text-slate-500' : 'text-amber-50/80'}`}>
                    {t('header.tagline', 'Rural teaching companion')}
                  </div>
                </div>
              </Link>

              <div className={`hidden rounded-full px-3 py-1 text-xs font-semibold lg:inline-flex ${
                scrolled
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-white/14 text-amber-50'
              }`}>
                {t('header.workflowBadge', 'Built for textbook-first teaching workflows')}
              </div>
            </div>

            <div className="hidden items-center gap-5 md:flex">
              <div className={`flex items-center gap-1 rounded-full px-2 py-1 ${
                scrolled ? 'bg-stone-100/80' : 'bg-white/10'
              }`}>
                {navigationItems.map((item) => {
                  const Icon = item.icon;
                  return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all ${
                      isActive(item.path)
                        ? scrolled
                          ? 'bg-white text-emerald-800 shadow-sm'
                          : 'bg-white text-slate-700'
                        : scrolled
                          ? 'text-slate-600 hover:text-slate-700'
                          : 'text-white/88 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                  );
                })}
              </div>

              <LanguageSelector scrolled={scrolled} />

              {isAuthenticated ? (
                <div className="flex items-center gap-3">
                  <div className={`hidden items-center gap-3 rounded-full border px-3 py-2 lg:flex ${
                    scrolled ? 'border-emerald-100 bg-white/80' : 'border-white/18 bg-white/12'
                  }`}>
                    <span className={`flex h-9 w-9 items-center justify-center rounded-full ${
                      scrolled ? 'bg-emerald-50 text-emerald-700' : 'bg-white/18 text-white'
                    }`}>
                      {teacherName?.slice(0, 1)?.toUpperCase() || 'T'}
                    </span>
                    <div className="text-left">
                      <div className={`text-xs ${scrolled ? 'text-slate-500' : 'text-white/72'}`}>{teacherGrade || t('header.signedInAs', 'Signed in as')}</div>
                      <div className={`text-sm font-semibold ${scrolled ? 'text-slate-700' : 'text-white'}`}>{teacherName}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={logout}
                    className={`rounded-full px-4 py-2.5 text-sm font-semibold transition-colors ${
                      scrolled
                        ? 'border border-emerald-100 bg-white text-slate-700 hover:bg-stone-50'
                        : 'border border-white/18 bg-white/12 text-white hover:bg-white/18'
                    }`}
                  >
                    <LogOut className="mr-2 inline h-4 w-4" />
                    {t('header.logout', 'Logout')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className={`rounded-full px-5 py-2.5 text-sm font-semibold transition-all ${
                    scrolled
                      ? 'bg-gradient-to-r from-emerald-600 to-sky-600 text-white shadow-sm'
                      : 'bg-white text-slate-700'
                  }`}
                >
                  <LogIn className="mr-2 inline h-4 w-4" />
                  {t('header.login', 'Teacher Login')}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              className={`md:hidden rounded-2xl p-2 ${
                scrolled ? 'bg-stone-100 text-slate-700' : 'bg-white/12 text-white'
              }`}
            >
              {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </nav>

          {mobileMenuOpen && (
            <div className={`mt-4 rounded-[24px] border p-4 md:hidden ${
              scrolled
                ? 'border-emerald-100 bg-white/92'
                : 'border-white/16 bg-white/10 backdrop-blur-lg'
            }`}>
              <div className="grid gap-2">
                {navigationItems.map((item) => {
                  const Icon = item.icon;
                  return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`inline-flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold ${
                      isActive(item.path)
                        ? scrolled
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-white text-slate-700'
                        : scrolled
                          ? 'text-slate-700 hover:bg-stone-50'
                          : 'text-white hover:bg-white/10'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-col gap-3">
                <LanguageSelector scrolled={scrolled} />
                {isAuthenticated ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        logout();
                        setMobileMenuOpen(false);
                      }}
                      className={`rounded-full px-4 py-3 text-sm font-semibold ${
                        scrolled ? 'bg-stone-100 text-slate-700' : 'bg-white text-slate-700'
                      }`}
                    >
                      {t('header.logout', 'Logout')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      navigate('/login');
                      setMobileMenuOpen(false);
                    }}
                    className="rounded-full bg-white px-4 py-3 text-sm font-semibold text-slate-700"
                  >
                    {t('header.login', 'Teacher Login')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default Header;
