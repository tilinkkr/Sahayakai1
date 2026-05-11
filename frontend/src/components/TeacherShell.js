import React from 'react';
import { BookOpenCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import BottomTeacherNav from './navigation/BottomTeacherNav';
import VisualSidebar from './navigation/VisualSidebar';
import LanguageSelector from './LanguageSelector';

const TeacherShell = ({ children }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const isHome = location.pathname === '/';

  return (
    <div className="teacher-shell">
      <VisualSidebar />
      <div className="teacher-shell-content">
        <div className="teacher-top-strip">
          <div className="flex min-w-0 items-center gap-3">
            <span className="teacher-brand-mark">
              <BookOpenCheck className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-black uppercase tracking-[0.18em] text-[#1B475D]">
                {t('header.title', 'Sahayak AI')}
              </p>
              <p className="truncate text-sm font-semibold text-slate-500">
                {isHome
                  ? t('teacherShell.homeHint', 'Daily teaching desk')
                  : t('teacherShell.workspaceHint', 'Classroom workspace')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSelector scrolled />
          </div>
        </div>
        {children}
      </div>
      <BottomTeacherNav />
    </div>
  );
};

export default TeacherShell;
