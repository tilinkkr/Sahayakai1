import React, { Suspense, lazy, startTransition, useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import './App.css';

import { AuthProvider } from './contexts/AuthContext';
import Header from './components/Header';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';
import ConnectionBanner from './components/ConnectionBanner';
import ExperienceLoader from './components/ExperienceLoader';
import { ensureApiBaseUrl } from './utils/api';
import { ensureAiLanguageBundle } from './utils/uiTranslations';
import { readCachedUiBundle } from './utils/uiTranslationCache';

const HomePage = lazy(() => import('./pages/HomePage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const AboutPage = lazy(() => import('./pages/AboutPage'));
const BookDetailPage = lazy(() => import('./pages/BookDetailPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

function App() {
  const { i18n, t } = useTranslation();
  const [isBooting, setIsBooting] = useState(true);
  const [isPreparingLanguage, setIsPreparingLanguage] = useState(false);
  const [bundleRevision, setBundleRevision] = useState(0);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      startTransition(() => {
        setIsBooting(false);
      });
    }, 700);

    return () => window.clearTimeout(timeoutId);
  }, []);

  useEffect(() => {
    ensureApiBaseUrl().catch((error) => {
      console.warn('Unable to confirm backend API reachability during app boot.', error);
    });
  }, []);

  useEffect(() => {
    const activeLanguage = i18n.resolvedLanguage || i18n.language;
    if (!activeLanguage || activeLanguage === 'en') {
      setIsPreparingLanguage(false);
      return;
    }

    const hasCachedBundle = Boolean(readCachedUiBundle(activeLanguage));
    if (!hasCachedBundle) {
      setIsPreparingLanguage(true);
    }

    ensureAiLanguageBundle(activeLanguage, i18n)
      .then((bundle) => {
        if (bundle) {
          startTransition(() => {
            setBundleRevision((current) => current + 1);
          });
        }
      })
      .finally(() => {
        setIsPreparingLanguage(false);
      });
  }, [i18n, i18n.language, i18n.resolvedLanguage]);

  if (isBooting || isPreparingLanguage) {
    return (
      <ExperienceLoader
        fullscreen
        stage={isPreparingLanguage
          ? t('appShell.preparingTranslation', 'Preparing the full translated workspace')
          : t('appShell.booting', 'Getting the teacher dashboard ready for today\'s work')}
      />
    );
  }

  return (
    <Router>
      <AuthProvider>
        <div className="App flex min-h-screen flex-col" data-bundle-revision={bundleRevision}>
          <Header />
          <ConnectionBanner />
          <main className="flex-1 pb-12">
            <Suspense fallback={<ExperienceLoader stage={t('appShell.loadingWorkspace', 'Opening the workspace and restoring saved progress')} />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route
                  path="/library"
                  element={(
                    <ProtectedRoute>
                      <LibraryPage />
                    </ProtectedRoute>
                  )}
                />
                <Route
                  path="/book/:id"
                  element={(
                    <ProtectedRoute>
                      <BookDetailPage />
                    </ProtectedRoute>
                  )}
                />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </main>
          <Footer />
        </div>
      </AuthProvider>
    </Router>
  );
}

export default App;
