import React, { Suspense, lazy, startTransition, useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import './App.css';

import { AuthProvider } from './contexts/AuthContext';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';
import ConnectionBanner from './components/ConnectionBanner';
import ExperienceLoader from './components/ExperienceLoader';
import TeacherShell from './components/TeacherShell';
import { ensureApiBaseUrl } from './utils/api';
import { ensureAiLanguageBundle } from './utils/uiTranslations';

const HomePage = lazy(() => import('./pages/HomePage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const AboutPage = lazy(() => import('./pages/AboutPage'));
const BookDetailPage = lazy(() => import('./pages/BookDetailPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

const isChunkLoadError = (error) => {
  const message = String(error?.message || error || '');
  return error?.name === 'ChunkLoadError' || /Loading chunk .* failed|ChunkLoadError/i.test(message);
};

class ChunkLoadBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    if (!isChunkLoadError(error)) {
      return;
    }

    const reloadKey = `sahayak-chunk-reload:${window.location.pathname}`;
    if (window.sessionStorage.getItem(reloadKey) === 'done') {
      return;
    }

    window.sessionStorage.setItem(reloadKey, 'done');
    window.location.reload();
  }

  render() {
    if (this.state.error) {
      if (isChunkLoadError(this.state.error)) {
        return (
          <ExperienceLoader
            stage={this.props.fallbackStage}
          />
        );
      }

      throw this.state.error;
    }

    return this.props.children;
  }
}

function App() {
  const { i18n, t } = useTranslation();
  const [isBooting, setIsBooting] = useState(true);
  const [isLanguagePreparing, setIsLanguagePreparing] = useState(false);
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
      setIsLanguagePreparing(false);
      return;
    }

    let cancelled = false;
    setIsLanguagePreparing(true);
    ensureAiLanguageBundle(activeLanguage, i18n)
      .then((bundle) => {
        if (bundle && !cancelled) {
          startTransition(() => {
            setBundleRevision((current) => current + 1);
          });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLanguagePreparing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [i18n, i18n.language, i18n.resolvedLanguage]);

  if (isBooting || isLanguagePreparing) {
    return (
      <ExperienceLoader
        fullscreen
        stage={
          isLanguagePreparing
            ? t('appShell.preparingLanguage', 'Preparing the classroom language')
            : t('appShell.booting', 'Getting the teacher dashboard ready for today\'s work')
        }
      />
    );
  }

  return (
    <Router>
      <AuthProvider>
        <div className="App flex min-h-screen flex-col" data-bundle-revision={bundleRevision}>
          <TeacherShell>
            <ConnectionBanner />
            <main className="flex-1 pb-20 lg:pb-10">
              <ChunkLoadBoundary fallbackStage={t('appShell.refreshingWorkspace', 'Refreshing the workspace after an update')}>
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
              </ChunkLoadBoundary>
            </main>
            <Footer />
          </TeacherShell>
        </div>
      </AuthProvider>
    </Router>
  );
}

export default App;
