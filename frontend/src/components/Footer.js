import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

const Footer = () => {
  const { t } = useTranslation();

  return (
    <footer className="mt-auto px-4 pb-6 pt-2">
      <div className="page-shell">
        <div className="teacher-panel overflow-hidden px-6 py-8 sm:px-8">
          <div className="grid gap-8 lg:grid-cols-[1.3fr,0.8fr,0.9fr]">
            <div>
              <p className="teacher-eyebrow">{t('footer.supportSystem', 'Teacher support system')}</p>
              <h3 className="text-2xl font-semibold text-slate-700">{t('header.title', 'Sahayak AI')}</h3>
              <p className="mt-3 max-w-xl text-base leading-7 text-slate-600">
                {t(
                  'footer.description',
                  'A practical teaching workspace for rural classrooms: upload a textbook, mark the table of contents, create chapters, and generate lesson tools in the language your students use every day.'
                )}
              </p>
            </div>

            <div>
              <h4 className="text-sm font-bold uppercase tracking-[0.14em] text-amber-700">{t('footer.workflowTitle', 'Core workflow')}</h4>
              <ul className="mt-4 space-y-3 text-sm text-slate-600">
                <li>{t('footer.workflowItems.0', 'Upload PDF textbooks and manage them in one library.')}</li>
                <li>{t('footer.workflowItems.1', 'Mark TOC pages and auto-create chapter records.')}</li>
                <li>{t('footer.workflowItems.2', 'Generate summaries, worksheets, quizzes, translations, and reading feedback.')}</li>
              </ul>
            </div>

            <div>
              <h4 className="text-sm font-bold uppercase tracking-[0.14em] text-amber-700">{t('footer.navigationTitle', 'Navigation')}</h4>
              <div className="mt-4 grid gap-2 text-sm font-semibold text-slate-700">
                <Link to="/" className="rounded-2xl px-3 py-2 hover:bg-stone-50">{t('header.home', 'Home')}</Link>
                <Link to="/library" className="rounded-2xl px-3 py-2 hover:bg-stone-50">{t('header.library', 'Library')}</Link>
                <Link to="/about" className="rounded-2xl px-3 py-2 hover:bg-stone-50">{t('header.about', 'About')}</Link>
                <Link to="/login" className="rounded-2xl px-3 py-2 hover:bg-stone-50">{t('header.login', 'Teacher Login')}</Link>
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-3 border-t border-emerald-100 pt-5 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <p>{t('footer.copyright', { year: new Date().getFullYear(), defaultValue: '(c) {{year}} Sahayak AI. Designed for dependable daily classroom use.' })}</p>
            <p>{t('footer.offlineMessage', 'Offline-safe saved copies are available for previously loaded content.')}</p>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
