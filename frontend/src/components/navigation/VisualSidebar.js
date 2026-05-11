import React from 'react';
import {
  BookOpenCheck,
  Home,
  LibraryBig,
  LogIn,
  LogOut,
  PlaySquare,
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';

const VisualSidebar = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isAuthenticated, logout } = useAuth();

  const navItems = [
    { path: '/', label: t('dock.home', 'Home'), icon: Home },
    { path: '/library', label: t('dock.books', 'Books'), icon: LibraryBig },
    { path: '/library', label: t('dock.teach', 'Teach'), icon: PlaySquare },
  ];

  return (
    <aside className="visual-sidebar" aria-label={t('dock.label', 'Teacher navigation')}>
      <button type="button" onClick={() => navigate('/')} className="visual-sidebar-logo">
        <BookOpenCheck className="h-7 w-7" />
      </button>

      <nav className="visual-sidebar-nav">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={`${item.label}-${item.path}`}
              to={item.path}
              className={({ isActive }) => `visual-nav-item ${isActive ? 'is-active' : ''}`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={isAuthenticated ? logout : () => navigate('/login')}
        className="visual-nav-item visual-nav-auth"
      >
        {isAuthenticated ? <LogOut className="h-5 w-5" /> : <LogIn className="h-5 w-5" />}
        <span>{isAuthenticated ? t('header.logout', 'Logout') : t('header.loginShort', 'Login')}</span>
      </button>
    </aside>
  );
};

export default VisualSidebar;
