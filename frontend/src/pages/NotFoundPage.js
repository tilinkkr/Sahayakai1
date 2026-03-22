import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';

const NotFoundPage = () => {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();

  return (
    <div className="px-4 py-10">
      <div className="page-shell">
        <section className="teacher-panel overflow-hidden px-6 py-10 text-center sm:px-10">
          <p className="teacher-eyebrow justify-center">{t('appShell.notFound.eyebrow', 'Page not found')}</p>
          <h1 className="teacher-section-title font-semibold text-slate-700">
            {t('appShell.notFound.title', 'This page does not exist in the workspace')}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-slate-600">
            {t(
              'appShell.notFound.description',
              'The link may be incorrect, outdated, or no longer available. Use one of the safe navigation options below to get back into Sahayak.'
            )}
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link to="/" className="teacher-btn-primary">
              {t('appShell.notFound.actions.home', 'Go to home')}
            </Link>
            <Link to={isAuthenticated ? '/library' : '/login'} className="teacher-btn-secondary">
              {isAuthenticated
                ? t('appShell.notFound.actions.library', 'Open textbook library')
                : t('appShell.notFound.actions.login', 'Sign in as teacher')}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
};

export default NotFoundPage;
