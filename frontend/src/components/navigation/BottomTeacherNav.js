import React from 'react';
import { Home, LibraryBig, PlaySquare } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

const BottomTeacherNav = () => {
  const { t } = useTranslation();
  const items = [
    { path: '/', label: t('dock.home', 'Home'), icon: Home },
    { path: '/library', label: t('dock.books', 'Books'), icon: LibraryBig },
    { path: '/library', label: t('dock.teach', 'Teach'), icon: PlaySquare },
  ];

  return (
    <nav className="bottom-teacher-nav" aria-label={t('dock.mobileLabel', 'Teacher quick navigation')}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={`${item.label}-${item.path}`}
            to={item.path}
            className={({ isActive }) => `bottom-nav-item ${isActive ? 'is-active' : ''}`}
          >
            <Icon className="h-5 w-5" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
};

export default BottomTeacherNav;
