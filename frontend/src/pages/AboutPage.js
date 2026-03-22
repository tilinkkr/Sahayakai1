import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

const ABOUT_QUICK_STATS_FALLBACK = [
  { value: '9', label: 'Teaching languages supported' },
  { value: '1', label: 'Textbook-centered workflow' },
  { value: '6+', label: 'Chapter teaching tools' },
  { value: 'Mobile', label: 'Ready for field use' }
];

const ABOUT_WORKFLOW_FALLBACK = [
  {
    step: '01',
    title: 'Bring one textbook into the system',
    description: 'Upload the PDF once and keep it as the single source for every later teaching action.'
  },
  {
    step: '02',
    title: 'Mark the table of contents',
    description: 'Teachers select TOC pages and the system turns that structure into usable chapter records.'
  },
  {
    step: '03',
    title: 'Work chapter by chapter',
    description: 'Each chapter becomes a clean workspace for summary, worksheet, quiz, translation, chat, and reading tools.'
  },
  {
    step: '04',
    title: 'Prepare for the classroom faster',
    description: 'Use schedules, local-language support, and voice tools to get class-ready without juggling multiple apps.'
  }
];

const ABOUT_FLIP_CARDS_FALLBACK = [
  {
    id: 'textbooks',
    frontLabel: 'Textbook flow',
    frontTitle: 'Book to chapter workflow',
    frontText: 'Tap to see how Sahayak turns a textbook into a structured teaching workspace.',
    backTitle: 'Aligned to the backend textbook flow',
    bullets: [
      'PDF upload and storage',
      'TOC extraction and saving',
      'Chapter detection and batch creation',
      'Book detail workspace for navigation'
    ]
  },
  {
    id: 'tools',
    frontLabel: 'Teaching tools',
    frontTitle: 'Chapter-ready classroom outputs',
    frontText: 'Tap to see the outputs teachers can generate from each prepared chapter.',
    backTitle: 'Tools available in the chapter workflow',
    bullets: [
      'Summary and key concepts',
      'Worksheet and quiz generation',
      'Lesson plan creation',
      'Q&A support from chapter context'
    ]
  },
  {
    id: 'languages',
    frontLabel: 'Local language support',
    frontTitle: 'Built for multilingual classrooms',
    frontText: 'Tap to see how local-language content fits naturally inside the same flow.',
    backTitle: 'Language-first features',
    bullets: [
      'Translate chapter summary or text',
      'Generate local-language teaching content',
      'Voice transcription support',
      'Lower friction for teachers serving mixed-language students'
    ]
  },
  {
    id: 'students',
    frontLabel: 'Student support',
    frontTitle: 'More than content generation',
    frontText: 'Tap to see how Sahayak helps with reading practice and study planning too.',
    backTitle: 'Follow-through for classroom use',
    bullets: [
      'Voice-based reading evaluation',
      'Study schedule generation',
      'Visible chapter readiness and progress',
      'Mobile-friendly access for quick classroom prep'
    ]
  }
];

const ABOUT_MISSION_FALLBACK = [
  'We want teachers to spend less time repeating setup work and more time teaching clearly, locally, and confidently.',
  'The interface is deliberately structured around one dominant task at a time so busy educators can move forward without confusion.',
  'The product is designed around rural teaching realities: shorter prep windows, mixed language classrooms, uneven connectivity, and the need for practical outcomes.'
];

const ABOUT_BENEFITS_FALLBACK = [
  'Textbook upload and chapter organization in one place',
  'Summary, worksheet, quiz, and lesson plan generation from the same chapter',
  'Local-language translation, chapter chat, and voice support',
  'Reading evaluation and study schedule planning',
  'Mobile-friendly navigation with clear status visibility'
];

const AboutPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const workflowRef = useRef(null);
  const [flippedCardIds, setFlippedCardIds] = useState({});

  const quickStats = useMemo(() => {
    const translated = t('aboutPage.quickStats', { returnObjects: true });
    return Array.isArray(translated) ? translated : ABOUT_QUICK_STATS_FALLBACK;
  }, [t]);

  const missionPoints = useMemo(() => {
    const translated = t('aboutPage.mission.points', { returnObjects: true });
    return Array.isArray(translated) ? translated : ABOUT_MISSION_FALLBACK;
  }, [t]);

  const teacherBenefits = useMemo(() => {
    const translated = t('aboutPage.benefits.items', { returnObjects: true });
    return Array.isArray(translated) ? translated : ABOUT_BENEFITS_FALLBACK;
  }, [t]);

  const workflowCards = useMemo(() => {
    const translated = t('aboutPage.workflow.cards', { returnObjects: true });
    return Array.isArray(translated) ? translated : ABOUT_WORKFLOW_FALLBACK;
  }, [t]);

  const flipCards = useMemo(() => {
    const translated = t('aboutPage.flipCards.cards', { returnObjects: true });
    return Array.isArray(translated) ? translated : ABOUT_FLIP_CARDS_FALLBACK;
  }, [t]);

  const toggleFlip = (cardId) => {
    setFlippedCardIds((current) => ({
      ...current,
      [cardId]: !current[cardId]
    }));
  };

  return (
    <div className="px-4 py-8">
      <div className="page-shell space-y-8">
        <section className="teacher-panel relative overflow-hidden px-6 py-8 sm:px-8">
          <div className="absolute -left-8 top-8 h-28 w-28 rounded-full bg-amber-200/55 blur-3xl" />
          <div className="absolute right-0 top-0 h-40 w-40 rounded-full bg-sky-200/45 blur-3xl" />

          <div className="relative grid gap-8 lg:grid-cols-[1.15fr,0.85fr]">
            <div>
              <p className="teacher-eyebrow">{t('aboutPage.hero.eyebrow', 'About Sahayak')}</p>
              <h1 className="teacher-section-title max-w-4xl font-semibold">
                {t('aboutPage.hero.title', 'A rural-teacher-focused platform built to convert textbook content into useful classroom action.')}
              </h1>
              <p className="mt-5 max-w-3xl text-lg leading-8 text-slate-600">
                {t(
                  'aboutPage.hero.description',
                  'Sahayak AI supports teachers by making textbook content easier to organize, understand, and convert into classroom-ready material.'
                )}
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => navigate('/library')}
                  className="teacher-btn-primary"
                >
                  {t('aboutPage.hero.buttons.library', 'Open textbook library')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="teacher-btn-secondary"
                >
                  {t('aboutPage.hero.buttons.login', 'Teacher login')}
                </button>
                <button
                  type="button"
                  onClick={() => workflowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="glass-button rounded-full px-5 py-3 text-sm font-semibold text-slate-700 transition-transform hover:-translate-y-0.5"
                >
                  {t('aboutPage.hero.buttons.workflow', 'See product workflow')}
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
              {quickStats.map((stat, index) => (
                <div
                  key={`${stat.label}-${index}`}
                  className="glass-education-card rounded-[24px] p-5"
                >
                  <p className="text-4xl font-semibold text-slate-700">{stat.value}</p>
                  <p className="mt-3 text-sm leading-6 text-slate-600">{stat.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-[0.95fr,1.05fr]">
          <div className="glass-education-card rounded-[28px] p-6 sm:p-8">
            <p className="teacher-eyebrow">{t('aboutPage.mission.eyebrow', 'Mission')}</p>
            <h2 className="text-2xl font-semibold text-slate-700">{t('aboutPage.mission.title', 'Our mission')}</h2>
            <div className="mt-5 space-y-4">
              {missionPoints.map((point, index) => (
                <div key={`${point}-${index}`} className="glass-education-soft rounded-[20px] px-4 py-4 text-sm leading-7 text-slate-600">
                  {point}
                </div>
              ))}
            </div>
          </div>

          <div className="glass-education-card rounded-[28px] p-6 sm:p-8">
            <p className="teacher-eyebrow">{t('aboutPage.benefits.eyebrow', 'What teachers receive')}</p>
            <h2 className="text-2xl font-semibold text-slate-700">{t('aboutPage.benefits.title', 'What teachers receive')}</h2>
            <div className="mt-5 grid gap-3">
              {teacherBenefits.map((item, index) => (
                <div key={`${item}-${index}`} className="glass-education-soft rounded-[20px] px-4 py-4 text-sm leading-6 text-slate-600">
                  {item}
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => navigate('/library')}
                className="teacher-btn-primary"
              >
                {t('aboutPage.benefits.buttons.explore', 'Explore workflows')}
              </button>
              <button
                type="button"
                onClick={() => navigate('/book/1')}
                className="glass-button rounded-full px-5 py-3 text-sm font-semibold text-slate-700 transition-transform hover:-translate-y-0.5"
              >
                {t('aboutPage.benefits.buttons.sample', 'Open sample textbook space')}
              </button>
            </div>
          </div>
        </section>

        <section ref={workflowRef} className="teacher-panel overflow-hidden px-6 py-8 sm:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="teacher-eyebrow">{t('aboutPage.workflow.eyebrow', 'System workflow')}</p>
              <h2 className="text-3xl font-semibold text-slate-700">
                {t('aboutPage.workflow.title', 'A clear four-step journey from textbook upload to classroom delivery.')}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/library')}
              className="glass-button rounded-full px-5 py-3 text-sm font-semibold text-slate-700 transition-transform hover:-translate-y-0.5"
            >
              {t('aboutPage.workflow.button', 'Start from the library')}
            </button>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {workflowCards.map((card, index) => (
              <div key={`${card.step}-${index}`} className="glass-education-card rounded-[24px] p-5">
                <div className="inline-flex rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                  {t('aboutPage.workflow.stepLabel', 'Step')} {card.step}
                </div>
                <h3 className="mt-4 text-xl font-semibold text-slate-700">{card.title}</h3>
                <p className="mt-3 text-sm leading-6 text-slate-600">{card.description}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="teacher-panel overflow-hidden px-6 py-8 sm:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="teacher-eyebrow">{t('aboutPage.flipCards.eyebrow', 'Interactive feature cards')}</p>
              <h2 className="text-3xl font-semibold text-slate-700">
                {t('aboutPage.flipCards.title', 'Tap or click a card to flip it and see what Sahayak does behind the scenes.')}
              </h2>
            </div>
            <div className="glass-button rounded-full px-4 py-2 text-sm font-semibold text-slate-600">
              {t('aboutPage.flipCards.mobileHint', 'Mobile friendly: tap to flip')}
            </div>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-2">
            {flipCards.map((card) => {
              const isFlipped = Boolean(flippedCardIds[card.id]);

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => toggleFlip(card.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      toggleFlip(card.id);
                    }
                  }}
                  className="flip-card-scene block text-left"
                >
                  <div className={`flip-card-shell ${isFlipped ? 'is-flipped' : ''}`}>
                    <div className="flip-card-face glass-education-card p-6">
                      <div className="inline-flex rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
                        {card.frontLabel}
                      </div>
                      <h3 className="mt-5 text-2xl font-semibold text-slate-700">{card.frontTitle}</h3>
                      <p className="mt-4 text-sm leading-7 text-slate-600">{card.frontText}</p>
                      <div className="mt-8 inline-flex rounded-full bg-white/70 px-4 py-2 text-sm font-semibold text-slate-600">
                        {isFlipped ? t('aboutPage.flipCards.tapToReturn', 'Tap to return') : t('aboutPage.flipCards.tapToFlip', 'Tap to flip')}
                      </div>
                    </div>

                    <div className="flip-card-face flip-card-back glass-education-card p-6">
                      <div className="inline-flex rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                        {t('aboutPage.flipCards.detailLabel', 'Feature detail')}
                      </div>
                      <h3 className="mt-5 text-2xl font-semibold text-slate-700">{card.backTitle}</h3>
                      <ul className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
                        {card.bullets.map((bullet, index) => (
                          <li key={`${bullet}-${index}`} className="glass-education-soft rounded-[18px] px-4 py-3">
                            {bullet}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="glass-education-card rounded-[30px] px-6 py-8 sm:px-8">
          <div className="grid gap-6 lg:grid-cols-[1.15fr,0.85fr] lg:items-center">
            <div>
              <p className="teacher-eyebrow">{t('aboutPage.final.eyebrow', 'Why this matters')}</p>
              <h2 className="text-3xl font-semibold text-slate-700">
                {t('aboutPage.final.title', 'Sahayak is not presented as a generic AI website. It is a practical teaching system with a specific classroom rhythm.')}
              </h2>
              <p className="mt-5 text-base leading-7 text-slate-600">
                {t(
                  'aboutPage.final.description',
                  'The product design now reflects that logic more clearly: one main task at a time, softer glassmorphic surfaces for focus, and stronger calls to action so teachers can move naturally into the real workflow.'
                )}
              </p>
            </div>

            <div className="grid gap-3">
              <button
                type="button"
                onClick={() => navigate('/library')}
                className="teacher-btn-primary w-full"
              >
                {t('aboutPage.final.buttons.library', 'Go to textbook library')}
              </button>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="teacher-btn-secondary w-full"
              >
                {t('aboutPage.final.buttons.login', 'Sign in as teacher')}
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="glass-button w-full rounded-full px-5 py-3 text-sm font-semibold text-slate-700 transition-transform hover:-translate-y-0.5"
              >
                {t('aboutPage.final.buttons.home', 'Return to home')}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default AboutPage;
