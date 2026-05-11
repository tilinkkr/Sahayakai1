import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

const ExperienceLoader = ({
  fullscreen = false,
  stage = '',
  label = 'Sahayak AI'
}) => {
  const { t } = useTranslation();
  const [messageIndex, setMessageIndex] = useState(0);
  const messages = useMemo(() => ([
    t('loader.messages.0', 'Preparing today\'s classroom workspace'),
    t('loader.messages.1', 'Organizing textbooks and chapter tools'),
    t('loader.messages.2', 'Getting lesson, quiz, and language features ready')
  ]), [t]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setMessageIndex((current) => (current + 1) % messages.length);
    }, 1800);

    return () => window.clearInterval(intervalId);
  }, [messages.length]);

  const activeMessage = stage || messages[messageIndex];

  return (
    <div className={`${fullscreen ? 'min-h-screen' : 'min-h-[420px]'} relative overflow-hidden bg-[linear-gradient(180deg,#fbf6ea_0%,#f4efe1_42%,#eef7f2_100%)]`}>
      <div className="absolute inset-0">
        <div className="absolute left-[-4rem] top-[-2rem] h-40 w-40 rounded-full bg-amber-200/70 blur-3xl" />
        <div className="absolute right-[-5rem] top-12 h-52 w-52 rounded-full bg-teal-200/70 blur-3xl" />
        <div className="absolute bottom-[-3rem] left-1/3 h-44 w-44 rounded-full bg-emerald-200/60 blur-3xl" />
      </div>

      <div className="relative mx-auto flex h-full max-w-5xl flex-col items-center justify-center gap-10 px-6 py-14 text-center">
        <div className="teacher-loader-illustration">
          <div className="teacher-loader-sun" />
          <div className="teacher-loader-hut" />
          <div className="teacher-loader-books">
            <span />
            <span />
            <span />
          </div>
        </div>

        <div className="max-w-2xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-amber-200 bg-white/85 px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-amber-700 shadow-sm">
            {label}
          </div>
          <h2 className="mb-3 text-3xl font-semibold text-slate-700 sm:text-4xl">
            {t('loader.title', 'Building a calm teacher-first workspace')}
          </h2>
          <p className="mx-auto max-w-xl text-base leading-7 text-slate-600 sm:text-lg">
            {activeMessage}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="teacher-loader-dot" />
          <span className="teacher-loader-dot teacher-loader-dot-delay-1" />
          <span className="teacher-loader-dot teacher-loader-dot-delay-2" />
        </div>
      </div>
    </div>
  );
};

export default ExperienceLoader;
