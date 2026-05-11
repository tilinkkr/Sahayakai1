import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  FileUp,
  Languages,
  ListChecks,
  MessageCircleQuestion,
  Mic,
  PenTool,
  PlaySquare,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SUPPORTED_LANGUAGES } from '../utils/languages';
import { ensureAiLanguageBundle } from '../utils/uiTranslations';
import LessonCard from '../components/teaching/LessonCard';
import TeachingTimeline from '../components/teaching/TeachingTimeline';

const RURAL_CLASSROOM_IMAGE =
  'url("https://commons.wikimedia.org/wiki/Special:Redirect/file/Children%20at%20a%20rural%20school%20provided%20with%20lunch%20Uttar%20Pradesh%20India.jpg")';

const TEACHER_STORY_IMAGE =
  'https://commons.wikimedia.org/wiki/Special:Redirect/file/5th%20grade%20Indian%20students.jpg';

const BOOKS_IMAGE =
  'https://commons.wikimedia.org/wiki/Special:Redirect/file/Children%20at%20school%2C%20India.jpg';

const FEATURE_STORIES = [
  {
    title: 'One textbook becomes a class kit',
    description: 'Upload one book. Prepare the class from one place.',
    image: BOOKS_IMAGE,
    icon: BookOpen,
    tone: 'sun',
    points: ['Upload PDF', 'Set TOC', 'Open chapters']
  },
  {
    title: 'Teach faster with ready tools',
    description: 'Make summaries, quizzes, worksheets, and plans quickly.',
    image: TEACHER_STORY_IMAGE,
    icon: PenTool,
    tone: 'sage',
    points: ['Summary', 'Quiz', 'Worksheet']
  },
  {
    title: 'Practice without extra setup',
    description: 'Use quick questions and worksheets right from the chapter.',
    image: TEACHER_STORY_IMAGE,
    icon: MessageCircleQuestion,
    tone: 'river',
    points: ['Quick quiz', 'Worksheet', 'Oral recap']
  },
  {
    title: 'Works gently with weak internet',
    description: 'Saved work stays open. Tools fail softly.',
    image: RURAL_CLASSROOM_IMAGE.replace('url("', '').replace('")', ''),
    icon: CheckCircle2,
    tone: 'leaf',
    points: ['Saved work', 'Fallback tools', 'Simple status']
  }
];

const TEACHER_ACTIONS_FALLBACK = [
  'Summaries',
  'Worksheets',
  'Quizzes',
  'Translations',
  'Study plans',
  'Reading checks'
];

const QUICK_ACTIONS = [
  { label: 'Books', icon: FileUp, tint: 'sun' },
  { label: 'TOC', icon: ListChecks, tint: 'leaf' },
  { label: 'Summary', icon: BookOpen, tint: 'sage' },
  { label: 'Plan', icon: CalendarDays, tint: 'paper' },
  { label: 'Quiz', icon: MessageCircleQuestion, tint: 'sun' },
  { label: 'Translate', icon: Languages, tint: 'sage' },
  { label: 'Ask', icon: MessageCircleQuestion, tint: 'sun' },
  { label: 'Read', icon: Mic, tint: 'leaf' }
];

const CLASSROOM_STEPS = ['Grade', 'Book', 'Teach', 'Practice'];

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

  const featureCards = useMemo(() => {
    const translated = t('homePage.featureCards', { returnObjects: true });
    return Array.isArray(translated) ? translated : FEATURE_STORIES;
  }, [t]);

  const teacherActions = useMemo(() => {
    const translated = t('homePage.conditions.teacherActions', { returnObjects: true });
    return Array.isArray(translated) ? translated : TEACHER_ACTIONS_FALLBACK;
  }, [t]);

  const handleLanguageSelect = async (languageCode) => {
    await ensureAiLanguageBundle(languageCode, i18n);
    await i18n.changeLanguage(languageCode);
    localStorage.setItem('preferredLanguage', languageCode);
    setShowLanguageModal(false);
  };

  return (
    <div className="pt-2">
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

      <section className="page-shell home-command-hero">
        <div className="teacher-panel overflow-hidden px-4 py-5 sm:px-7 lg:px-8 lg:py-8">
          <div className="grid min-h-full items-stretch gap-6 lg:grid-cols-[1.15fr,0.85fr]">
            <div className="flex flex-col justify-between gap-5">
              <div>
              <p className="teacher-eyebrow">
                <span className="teacher-chip">
                  <Sparkles className="h-4 w-4" />
                  {t('homePage.hero.badge', 'Rural teacher desk')}
                </span>
              </p>
              <h1 className="teacher-section-title max-w-xl font-black">
                {t('homePage.hero.title', 'Teach with Sahayak AI.')}
              </h1>
              <p className="mt-2 max-w-lg text-base font-semibold leading-7 text-slate-600">
                {t(
                  'homePage.hero.description',
                  'Open a book, prepare the chapter, and project it clearly.'
                )}
              </p>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {QUICK_ACTIONS.map((action) => {
                  const Icon = action.icon;
                  return (
                    <LessonCard
                      key={action.label}
                      icon={Icon}
                      title={action.label}
                      detail={t('homePage.openBookFirst', 'Open book')}
                      tone={action.tint}
                      onClick={() => navigate('/library')}
                    />
                  );
                })}
              </div>

              <div className="grid gap-3">
                <button type="button" onClick={() => navigate('/library')} className="teacher-btn-primary inline-flex min-h-[56px] items-center justify-center gap-2">
                  <PlaySquare className="h-5 w-5" />
                  {t('homePage.hero.buttons.library', 'Start Teaching')}
                </button>
              </div>

              <div className="grid gap-3">
                <div className="teacher-panel-soft p-4">
                  <p className="text-sm font-black uppercase tracking-[0.16em] text-[#1B475D]">
                    {t('homePage.flow.title', 'Class Flow')}
                  </p>
                  <div className="mt-3">
                    <TeachingTimeline steps={CLASSROOM_STEPS} />
                  </div>
                </div>
              </div>
            </div>

            <div className="rural-photo-card" style={{ '--rural-photo-url': RURAL_CLASSROOM_IMAGE }}>
              <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
                <div className="max-w-md rounded-xl border border-white/20 bg-[#1B475D]/82 p-4 text-white backdrop-blur-sm">
                  <p className="text-sm font-bold uppercase tracking-[0.16em] text-[#FAD564]">
                    {t('homePage.hero.photoKicker', 'One book. Many grades.')}
                  </p>
                  <p className="mt-2 text-2xl font-semibold leading-tight text-white">
                    {t('homePage.hero.photoTitle', 'Plan faster for mixed classrooms.')}
                  </p>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs font-semibold">
                    <span className="rounded-lg bg-white/14 px-2 py-2">{t('homePage.hero.photoBadges.0', 'Simple')}</span>
                    <span className="rounded-lg bg-white/14 px-2 py-2">{t('homePage.hero.photoBadges.1', 'Local')}</span>
                    <span className="rounded-lg bg-white/14 px-2 py-2">{t('homePage.hero.photoBadges.2', 'Fast')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="page-shell mt-8">
        <div className="home-scroll-intro reveal-on-scroll">
          <div>
            <p className="teacher-eyebrow">{t('homePage.why.eyebrow', 'What Sahayak AI gives you')}</p>
            <h2>{t('homePage.why.title', 'From book to board in a few taps.')}</h2>
          </div>
              <p>
            {t(
              'homePage.why.description',
              'Plan, translate, quiz, read, and project from one simple workspace.'
            )}
          </p>
        </div>
      </section>

      <section className="page-shell mt-6">
        <div className="home-feature-story-grid">
          {featureCards.map((feature, index) => {
            const Icon = feature.icon || FEATURE_STORIES[index % FEATURE_STORIES.length].icon;
            const image = feature.image || FEATURE_STORIES[index % FEATURE_STORIES.length].image;
            const tone = feature.tone || FEATURE_STORIES[index % FEATURE_STORIES.length].tone;
            return (
              <article key={`${feature.title}-${index}`} className={`home-feature-story reveal-on-scroll tone-${tone}`} style={{ '--reveal-delay': `${index * 70}ms` }}>
                <div className="home-feature-image">
                  <img src={image} alt="" loading="lazy" />
                  <span className="home-feature-icon">
                    <Icon className="h-6 w-6" />
                  </span>
                </div>
                <div className="home-feature-copy">
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                  <div className="home-feature-pills">
                    {(feature.points || []).slice(0, 3).map((point) => (
                      <span key={point}>{point}</span>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="page-shell mt-10">
        <div className="home-classroom-band reveal-on-scroll">
          <div className="home-classroom-copy">
              <p className="teacher-eyebrow">{t('homePage.conditions.eyebrow', 'Designed for real school conditions')}</p>
              <h2>{t('homePage.conditions.title', 'Large buttons. Clear flow. Less reading.')}</h2>
              <p>
                {t(
                  'homePage.conditions.description',
                  'Built for teachers moving quickly between books, languages, and classroom activities.'
                )}
              </p>
              <button type="button" onClick={() => navigate('/library')} className="teacher-btn-primary mt-5 inline-flex min-h-[54px] items-center justify-center gap-2">
                <PlaySquare className="h-5 w-5" />
                {t('homePage.cta.buttons.library', 'Go to library')}
              </button>
          </div>
          <div className="home-action-board">
              <h3>{t('homePage.conditions.teacherActionsTitle', 'What teachers can do today')}</h3>
              <div className="home-action-list">
                {teacherActions.map((item, index) => (
                  <div key={`${item}-${index}`} style={{ '--reveal-delay': `${index * 45}ms` }}>
                    <CheckCircle2 className="h-4 w-4" />
                    {item}
                  </div>
                ))}
              </div>
          </div>
        </div>
      </section>

      <section className="page-shell mb-10 mt-12">
        <div className="home-final-cta reveal-on-scroll">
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
