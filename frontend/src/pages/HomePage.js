import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import RuralClassroomIllustration from '../components/RuralClassroomIllustration';
import { SUPPORTED_LANGUAGES } from '../utils/languages';
import { ensureAiLanguageBundle } from '../utils/uiTranslations';

const HOME_WORKFLOW_FALLBACK = [
  {
    title: 'Upload one textbook',
    description: 'Bring a chapter book, workbook, or guide into one safe digital shelf for your class.',
    accent: 'bg-emerald-50 text-emerald-800'
  },
  {
    title: 'Mark the table of contents',
    description: 'Select the TOC pages once and let the system create usable chapters from the same book.',
    accent: 'bg-sky-50 text-sky-800'
  },
  {
    title: 'Generate classroom tools',
    description: 'Create summaries, worksheets, lesson plans, quizzes, translations, and chapter Q&A without leaving the book.',
    accent: 'bg-amber-50 text-amber-800'
  },
  {
    title: 'Teach in the local language',
    description: 'Use local-language translations and voice-supported reading checks for multilingual classrooms.',
    accent: 'bg-orange-50 text-orange-800'
  }
];

const HOME_FEATURES_FALLBACK = [
  {
    title: 'Chapter-ready teaching flow',
    description: 'The product is shaped around your backend flow: textbook upload, TOC extraction, chapter detection, chapter creation, and chapter-level tools.',
    points: ['Upload and manage PDFs', 'Auto-create chapter records', 'Keep chapter status visible']
  },
  {
    title: 'Tools for real classroom prep',
    description: 'Each chapter becomes a working unit for planning, practice, revision, and student support.',
    points: ['Summary and key concepts', 'Worksheet and quiz generation', 'Lesson plan support']
  },
  {
    title: 'Local language support',
    description: 'Teachers can translate prepared material and respond to multilingual classroom needs faster.',
    points: ['Summary or chapter translation', 'Voice transcription support', 'Reading evaluation flow']
  },
  {
    title: 'Rural-friendly usage',
    description: 'The interface is mobile-friendly, low-clutter, and focused on quick decisions rather than dashboard noise.',
    points: ['Saved offline copies', 'Large touch targets', 'Clear progress and status feedback']
  }
];

const TEACHER_ACTIONS_FALLBACK = [
  'Generate chapter summaries for quick revision',
  'Prepare worksheets and quizzes from the same chapter',
  'Translate teaching material into local classroom languages',
  'Create study schedules for chapter coverage',
  'Use voice transcription and reading evaluation for student support'
];

const HomePage = () => {
  const { i18n, t } = useTranslation();
  const navigate = useNavigate();
  const [showLanguageModal, setShowLanguageModal] = useState(false);

  useEffect(() => {
    const preferredLanguage = localStorage.getItem('preferredLanguage');
    const hasSeenLanguagePrompt = localStorage.getItem('hasSeenLanguagePrompt');

    if (!preferredLanguage && !hasSeenLanguagePrompt) {
      setShowLanguageModal(true);
      localStorage.setItem('hasSeenLanguagePrompt', 'true');
    }
  }, []);

  const workflowSteps = useMemo(() => {
    const translated = t('homePage.workflowSteps', { returnObjects: true });
    return Array.isArray(translated) ? translated : HOME_WORKFLOW_FALLBACK;
  }, [t]);

  const featureCards = useMemo(() => {
    const translated = t('homePage.featureCards', { returnObjects: true });
    return Array.isArray(translated) ? translated : HOME_FEATURES_FALLBACK;
  }, [t]);

  const teacherActions = useMemo(() => {
    const translated = t('homePage.conditions.teacherActions', { returnObjects: true });
    return Array.isArray(translated) ? translated : TEACHER_ACTIONS_FALLBACK;
  }, [t]);

  const handleLanguageSelect = async (languageCode) => {
    try {
      await ensureAiLanguageBundle(languageCode, i18n);
    } catch (error) {
      console.error('Unable to preload AI-assisted language bundle:', error);
    }

    await i18n.changeLanguage(languageCode);
    localStorage.setItem('preferredLanguage', languageCode);
    setShowLanguageModal(false);
  };

  return (
    <div className="pt-6">
      {showLanguageModal && (
        <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center px-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface teacher-modal-shell max-w-3xl p-6 sm:p-8">
            <div className="mb-6 text-center">
              <p className="teacher-eyebrow justify-center">{t('homePage.languageModal.eyebrow', 'Choose your language')}</p>
              <h2 className="text-3xl font-semibold text-slate-700">{t('homePage.languageModal.title', 'Set the classroom language you want to see first')}</h2>
              <p className="mt-3 text-base leading-7 text-slate-600">
                {t(
                  'homePage.languageModal.description',
                  'You can change this any time from the top navigation. The app will remember your preference on this device.'
                )}
              </p>
            </div>

            <div className="teacher-modal-scroll pr-1">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {SUPPORTED_LANGUAGES.map((language) => (
                  <button
                    key={language.code}
                    type="button"
                    onClick={() => handleLanguageSelect(language.code)}
                    className="teacher-panel-soft flex items-center gap-4 p-4 text-left transition-transform hover:-translate-y-1"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-sm font-bold text-amber-700">
                      {language.shortLabel}
                    </span>
                    <span>
                      <span className="block text-base font-semibold text-slate-700">{language.nativeName}</span>
                      <span className="block text-sm text-slate-500">{language.name}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <section className="page-shell">
        <div className="teacher-panel overflow-hidden px-6 py-10 sm:px-8 lg:px-10 lg:py-12">
          <div className="grid items-center gap-10 lg:grid-cols-[1.05fr,0.95fr]">
            <div>
              <p className="teacher-eyebrow">
                <span className="teacher-chip">{t('homePage.hero.badge', 'Built for rural teachers')}</span>
              </p>
              <h1 className="teacher-section-title max-w-3xl font-semibold">
                {t('homePage.hero.title', 'A calm teaching workspace for turning one textbook into many classroom-ready resources.')}
              </h1>
              <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">
                {t(
                  'homePage.hero.description',
                  'Sahayak AI helps teachers upload a textbook, organize chapters, prepare local-language teaching material, and guide students with summaries, worksheets, schedules, and reading support from one place.'
                )}
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <span className="teacher-chip">{t('homePage.hero.chips.0', 'Textbook upload')}</span>
                <span className="teacher-chip">{t('homePage.hero.chips.1', 'TOC-based chapter creation')}</span>
                <span className="teacher-chip">{t('homePage.hero.chips.2', 'Lesson, quiz, and translation tools')}</span>
              </div>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <button type="button" onClick={() => navigate('/library')} className="teacher-btn-primary">
                  {t('homePage.hero.buttons.library', 'Open textbook library')}
                </button>
                <button type="button" onClick={() => navigate('/login')} className="teacher-btn-secondary">
                  {t('homePage.hero.buttons.login', 'Teacher login')}
                </button>
              </div>

              <div className="mt-8 grid gap-4 sm:grid-cols-3">
                <div className="teacher-panel-soft p-4">
                  <p className="text-sm font-semibold text-amber-700">{t('homePage.hero.stats.languages.title', '9 languages')}</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{t('homePage.hero.stats.languages.description', 'Ready for multilingual classroom preparation.')}</p>
                </div>
                <div className="teacher-panel-soft p-4">
                  <p className="text-sm font-semibold text-amber-700">{t('homePage.hero.stats.voice.title', 'Voice tools')}</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{t('homePage.hero.stats.voice.description', 'Transcription and reading evaluation built into chapter work.')}</p>
                </div>
                <div className="teacher-panel-soft p-4">
                  <p className="text-sm font-semibold text-amber-700">{t('homePage.hero.stats.offline.title', 'Offline-safe reuse')}</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{t('homePage.hero.stats.offline.description', 'Saved copies help teachers return to earlier work quickly.')}</p>
                </div>
              </div>
            </div>

            <div className="relative">
              <div className="absolute -left-6 top-8 h-24 w-24 rounded-full bg-amber-200/65 blur-3xl" />
              <div className="absolute -right-4 bottom-8 h-28 w-28 rounded-full bg-sky-200/70 blur-3xl" />
              <div className="teacher-panel-soft relative overflow-hidden p-5">
                <div className="mb-4 flex flex-wrap gap-2">
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">{t('homePage.hero.illustrationBadges.0', 'Teacher-first workflow')}</span>
                  <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">{t('homePage.hero.illustrationBadges.1', 'Mobile-friendly')}</span>
                  <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">{t('homePage.hero.illustrationBadges.2', 'Classroom planning')}</span>
                </div>
                <RuralClassroomIllustration className="w-full" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="page-shell mt-8">
        <div className="grid gap-4 md:grid-cols-4">
          {workflowSteps.map((step, index) => (
            <div key={`${step.title}-${index}`} className="teacher-panel-soft p-5">
              <div className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${step.accent || HOME_WORKFLOW_FALLBACK[index]?.accent || 'bg-emerald-50 text-emerald-800'}`}>
                {t('homePage.workflowStepLabel', 'Step')} {index + 1}
              </div>
              <h3 className="mt-4 text-xl font-semibold text-slate-700">{step.title}</h3>
              <p className="mt-3 text-sm leading-6 text-slate-600">{step.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="page-shell mt-12">
        <div className="grid gap-6 lg:grid-cols-[0.9fr,1.1fr]">
          <div className="teacher-panel p-6 sm:p-8">
            <p className="teacher-eyebrow">{t('homePage.why.eyebrow', 'Why this workflow works')}</p>
            <h2 className="text-3xl font-semibold text-slate-700">
              {t('homePage.why.title', 'Keep every teaching task close to the same chapter source.')}
            </h2>
            <p className="mt-4 text-base leading-7 text-slate-600">
              {t(
                'homePage.why.description',
                'Instead of hopping between unrelated tools, the system keeps the chapter as the center of the product. That means less searching, fewer repeated steps, and better trust in what the generated content is based on.'
              )}
            </p>

            <div className="mt-6 space-y-4">
              <div className="teacher-panel-soft p-4">
                <p className="text-sm font-semibold text-sky-700">{t('homePage.why.cards.progress.title', 'Visible progress')}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {t(
                    'homePage.why.cards.progress.description',
                    'Teachers can see whether a chapter already has PDF pages, extracted text, summary, worksheet, or other outputs.'
                  )}
                </p>
              </div>
              <div className="teacher-panel-soft p-4">
                <p className="text-sm font-semibold text-sky-700">{t('homePage.why.cards.focus.title', 'Less cognitive load')}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {t(
                    'homePage.why.cards.focus.description',
                    'One screen answers one question at a time: find a book, prepare a chapter, or generate a teaching tool.'
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {featureCards.map((feature, index) => (
              <div key={`${feature.title}-${index}`} className="teacher-panel-soft p-5">
                <h3 className="text-xl font-semibold text-slate-700">{feature.title}</h3>
                <p className="mt-3 text-sm leading-6 text-slate-600">{feature.description}</p>
                <ul className="mt-4 space-y-2 text-sm text-slate-600">
                  {feature.points.map((point, pointIndex) => (
                    <li key={`${point}-${pointIndex}`} className="flex items-start gap-2">
                      <span className="mt-2 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="page-shell mt-12">
        <div className="teacher-panel overflow-hidden p-6 sm:p-8">
          <div className="grid gap-8 lg:grid-cols-[1fr,0.8fr]">
            <div>
              <p className="teacher-eyebrow">{t('homePage.conditions.eyebrow', 'Designed for real school conditions')}</p>
              <h2 className="text-3xl font-semibold text-slate-700">{t('homePage.conditions.title', 'Friendly on mobile, clear on desktop, and useful even when connectivity is uneven.')}</h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                {t(
                  'homePage.conditions.description',
                  'The UI is intentionally large-touch, low-noise, and status-rich so a teacher can work quickly during preparation time, on a school computer, or from a phone before class.'
                )}
              </p>
            </div>
            <div className="teacher-panel-soft p-5">
              <h3 className="text-lg font-semibold text-slate-700">{t('homePage.conditions.teacherActionsTitle', 'What teachers can do today')}</h3>
              <div className="mt-4 grid gap-3">
                {teacherActions.map((item, index) => (
                  <div key={`${item}-${index}`} className="rounded-2xl border border-emerald-100 bg-white/85 px-4 py-3 text-sm text-slate-600">
                    {item}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="page-shell mb-10 mt-12">
        <div className="teacher-panel overflow-hidden bg-[linear-gradient(135deg,rgba(77,113,87,0.97),rgba(58,109,139,0.95),rgba(194,150,56,0.92))] px-6 py-8 text-white sm:px-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-amber-50/85">{t('homePage.cta.eyebrow', 'Ready for the classroom')}</p>
              <h2 className="mt-3 text-3xl font-semibold">{t('homePage.cta.title', 'Move from textbook to teaching material without breaking your flow.')}</h2>
              <p className="mt-4 text-base leading-7 text-amber-50/90">
                {t('homePage.cta.description', 'Open the library, upload a PDF, mark the TOC once, and start working chapter by chapter.')}
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={() => navigate('/library')} className="rounded-full bg-white px-5 py-3 text-sm font-semibold text-slate-700">
                {t('homePage.cta.buttons.library', 'Go to library')}
              </button>
              <button type="button" onClick={() => navigate('/about')} className="rounded-full border border-white/30 px-5 py-3 text-sm font-semibold text-white">
                {t('homePage.cta.buttons.about', 'Learn more')}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default HomePage;
