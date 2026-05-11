import React from 'react';

const ModalFrame = ({
  title,
  subtitle,
  onClose,
  children,
  footer,
  maxWidth = 'max-w-5xl'
}) => (
  <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
    <div
      role="dialog"
      aria-modal="true"
      className={`teacher-modal-surface teacher-modal-shell w-full ${maxWidth}`}
    >
      <div className="border-b border-emerald-100 bg-[linear-gradient(135deg,rgba(241,247,251,0.96),rgba(255,249,235,0.96))] px-6 py-5 sm:px-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="teacher-eyebrow mb-2">Chapter teaching tool</p>
            <h3 className="text-2xl font-semibold text-slate-700 sm:text-3xl">{title}</h3>
            {subtitle && <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="teacher-modal-close shrink-0 p-2">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
      <div className="teacher-modal-scroll px-6 py-6 sm:px-8">{children}</div>
      {footer && <div className="border-t border-emerald-100 bg-white/70 px-6 py-5 sm:px-8">{footer}</div>}
    </div>
  </div>
);

const Notice = ({ type = 'info', children }) => {
  const classes = {
    info: 'border-sky-200 bg-sky-50/90 text-sky-900',
    warning: 'border-amber-200 bg-amber-50/90 text-amber-900',
    error: 'border-rose-200 bg-rose-50/90 text-rose-900'
  };

  return (
    <div className={`mb-4 rounded-[20px] border px-4 py-3 text-sm leading-6 ${classes[type] || classes.info}`}>
      {children}
    </div>
  );
};

const SectionCard = ({ title, subtitle, children, tone = 'default' }) => {
  const toneClasses = {
    default: 'border-emerald-100 bg-white/90',
    soft: 'border-sky-100 bg-sky-50/60',
    warm: 'border-amber-100 bg-amber-50/60'
  };

  return (
    <div className={`rounded-[22px] border p-4 sm:p-5 ${toneClasses[tone] || toneClasses.default}`}>
      <div className="mb-4">
        <h4 className="text-lg font-semibold text-slate-700">{title}</h4>
        {subtitle && <p className="mt-1 text-sm leading-6 text-slate-500">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
};

const LanguageSelect = ({ value, onChange, options, label, allowDefault = true }) => (
  <div>
    <label className="mb-2 block text-sm font-semibold text-slate-700">{label}</label>
    <select value={value} onChange={(event) => onChange(event.target.value)} className="teacher-select">
      {allowDefault && <option value="">Same as chapter language</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  </div>
);

const EmptyState = ({ children }) => (
  <div className="rounded-[24px] border border-dashed border-emerald-200 bg-white/60 px-5 py-8 text-center text-sm leading-6 text-slate-500">
    {children}
  </div>
);

const formatQuestionTypeLabel = (value) => (
  String(value || 'question')
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
);

export const LessonPlanModal = ({
  state,
  settings,
  languageOptions,
  onSettingsChange,
  onGenerate,
  onClose
}) => {
  if (!state.show || !state.chapter) {
    return null;
  }

  const data = state.data;

  return (
    <ModalFrame
      title="Lesson planner"
      subtitle={`${state.chapter.title}${state.fromCache ? ' • showing saved copy' : ''}`}
      onClose={onClose}
      footer={(
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="teacher-btn-secondary">Close</button>
          <button type="button" onClick={onGenerate} disabled={state.loading} className="teacher-btn-primary">
            {state.loading ? 'Generating lesson plan...' : data ? 'Generate fresh lesson plan' : 'Generate lesson plan'}
          </button>
        </div>
      )}
    >
      {state.fromCache && (
        <Notice type="warning">You are viewing a saved copy. Reconnect and regenerate if you want a fresh result.</Notice>
      )}
      {state.error && <Notice type="error">{state.error}</Notice>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div>
          <label className="mb-2 block text-sm font-semibold text-slate-700">Duration (minutes)</label>
          <input
            type="number"
            min="15"
            max="180"
            step="5"
            value={settings.duration_minutes}
            onChange={(event) => onSettingsChange('duration_minutes', Number(event.target.value))}
            className="teacher-input"
          />
        </div>
        <div>
          <label className="mb-2 block text-sm font-semibold text-slate-700">Grade or class</label>
          <input
            type="text"
            value={settings.grade_level}
            onChange={(event) => onSettingsChange('grade_level', event.target.value)}
            className="teacher-input"
            placeholder="Example: Grade 6"
          />
        </div>
        <LanguageSelect
          value={settings.target_language}
          onChange={(value) => onSettingsChange('target_language', value)}
          options={languageOptions}
          label="Lesson language"
        />
      </div>

      <div className="mt-6">
        {data ? (
          <div className="space-y-4">
            <SectionCard title={data.lesson_title} subtitle={`${data.duration_minutes} minutes planned`} tone="soft">
              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <p className="text-sm font-semibold text-sky-800">Learning objectives</p>
                  <ul className="mt-3 space-y-2 text-sm text-slate-600">
                    {(data.objectives || []).map((objective, index) => (
                      <li key={`${objective}-${index}`} className="flex items-start gap-2">
                        <span className="mt-2 h-1.5 w-1.5 rounded-full bg-sky-500" />
                        <span>{objective}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="text-sm font-semibold text-sky-800">Materials needed</p>
                  <ul className="mt-3 space-y-2 text-sm text-slate-600">
                    {(data.materials_needed || []).map((item, index) => (
                      <li key={`${item}-${index}`} className="flex items-start gap-2">
                        <span className="mt-2 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </SectionCard>

            <SectionCard title="Teaching flow" subtitle="A step-by-step plan for the classroom">
              <div className="space-y-3">
                {(data.activities || []).map((activity) => (
                  <div key={`${activity.step}-${activity.title}`} className="rounded-[18px] border border-emerald-100 bg-white px-4 py-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <h5 className="text-base font-semibold text-slate-700">Step {activity.step}: {activity.title}</h5>
                      <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                        {activity.duration_minutes} min
                      </span>
                    </div>
                    <p className="mt-3 text-sm leading-6 text-slate-600">{activity.description}</p>
                    {activity.teaching_tip && (
                      <p className="mt-3 rounded-2xl bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-900">
                        <span className="font-semibold">Teaching tip:</span> {activity.teaching_tip}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </SectionCard>

            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title="Assessment" tone="soft">
                <p className="text-sm leading-6 text-slate-600 whitespace-pre-wrap">{data.assessment}</p>
              </SectionCard>
              <SectionCard title="Homework" tone="warm">
                <p className="text-sm leading-6 text-slate-600 whitespace-pre-wrap">
                  {data.homework || 'No homework was generated for this lesson plan.'}
                </p>
              </SectionCard>
            </div>
          </div>
        ) : (
          <EmptyState>Set the lesson details above and generate a classroom-ready plan for this chapter.</EmptyState>
        )}
      </div>
    </ModalFrame>
  );
};

export const QuizModal = ({
  state,
  settings,
  languageOptions,
  onSettingsChange,
  onGenerate,
  onClose
}) => {
  if (!state.show || !state.chapter) {
    return null;
  }

  const data = state.data;

  return (
    <ModalFrame
      title="Quiz builder"
      subtitle={`${state.chapter.title}${state.fromCache ? ' • showing saved copy' : ''}`}
      onClose={onClose}
      footer={(
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="teacher-btn-secondary">Close</button>
          <button type="button" onClick={onGenerate} disabled={state.loading} className="teacher-btn-primary">
            {state.loading ? 'Generating quiz...' : data ? 'Generate new quiz' : 'Generate quiz'}
          </button>
        </div>
      )}
    >
      {state.fromCache && (
        <Notice type="warning">You are viewing a saved quiz. Generate again for a fresh version.</Notice>
      )}
      {state.error && <Notice type="error">{state.error}</Notice>}

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <label className="mb-2 block text-sm font-semibold text-slate-700">Number of questions</label>
          <input
            type="number"
            min="3"
            max="20"
            value={settings.num_questions}
            onChange={(event) => onSettingsChange('num_questions', Number(event.target.value))}
            className="teacher-input"
          />
        </div>
        <LanguageSelect
          value={settings.target_language}
          onChange={(value) => onSettingsChange('target_language', value)}
          options={languageOptions}
          label="Quiz language"
        />
      </div>

      <div className="mt-6">
        {data ? (
          <div className="space-y-4">
            <SectionCard
              title={`${data.total_questions} question${data.total_questions === 1 ? '' : 's'} ready`}
              subtitle={data.target_language || 'Chapter language'}
              tone="soft"
            />

            {(data.questions || []).map((question, index) => (
              <SectionCard
                key={`${question.question}-${index}`}
                title={`Question ${index + 1}`}
                subtitle={formatQuestionTypeLabel(question.question_type)}
              >
                <p className="text-sm font-semibold leading-6 text-slate-700">{question.question}</p>
                {question.options?.length > 0 && (
                  <div className="mt-4 space-y-2">
                    {question.options.map((option, optionIndex) => (
                      <div key={`${option}-${optionIndex}`} className="rounded-2xl bg-stone-50 px-4 py-3 text-sm text-slate-600">
                        {String.fromCharCode(65 + optionIndex)}. {option}
                      </div>
                    ))}
                  </div>
                )}
                <details className="mt-4 rounded-2xl border border-emerald-100 bg-emerald-50/80 px-4 py-3">
                  <summary className="cursor-pointer text-sm font-semibold text-emerald-800">Show answer</summary>
                  <div className="mt-3 text-sm leading-6 text-emerald-900">
                    <p><span className="font-semibold">Correct answer:</span> {question.correct_answer}</p>
                    {question.explanation && (
                      <p className="mt-2"><span className="font-semibold">Why:</span> {question.explanation}</p>
                    )}
                  </div>
                </details>
              </SectionCard>
            ))}
          </div>
        ) : (
          <EmptyState>Choose a quiz size and language, then generate a version ready for class discussion or revision.</EmptyState>
        )}
      </div>
    </ModalFrame>
  );
};

export const TranslationModal = ({
  state,
  settings,
  languageOptions,
  onSettingsChange,
  onGenerate,
  onClose
}) => {
  if (!state.show || !state.chapter) {
    return null;
  }

  const data = state.data;

  return (
    <ModalFrame
      title="Local language content creator"
      subtitle={`${state.chapter.title}${state.fromCache ? ' • showing saved copy' : ''}`}
      onClose={onClose}
      footer={(
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="teacher-btn-secondary">Close</button>
          <button type="button" onClick={onGenerate} disabled={state.loading} className="teacher-btn-primary">
            {state.loading ? 'Translating...' : 'Generate translation'}
          </button>
        </div>
      )}
    >
      {state.fromCache && (
        <Notice type="warning">Showing a saved translation. Generate again if you need a fresh version.</Notice>
      )}
      {state.error && <Notice type="error">{state.error}</Notice>}

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <label className="mb-2 block text-sm font-semibold text-slate-700">Source content</label>
          <select
            value={settings.source_type}
            onChange={(event) => onSettingsChange('source_type', event.target.value)}
            className="teacher-select"
          >
            <option value="summary">Chapter summary</option>
            <option value="chapter_text">Chapter text</option>
            <option value="lesson_plan">Lesson plan</option>
          </select>
        </div>
        <LanguageSelect
          value={settings.target_language}
          onChange={(value) => onSettingsChange('target_language', value)}
          options={languageOptions}
          label="Target language"
          allowDefault={false}
        />
      </div>

      <div className="mt-6">
        {data ? (
          <SectionCard
            title={data.target_language}
            subtitle={`Translated from ${data.source_type.replace('_', ' ')}`}
            tone="soft"
          >
            <div className="rounded-[18px] bg-white px-4 py-4 text-sm leading-7 text-slate-700 whitespace-pre-wrap">
              {data.translated_text}
            </div>
          </SectionCard>
        ) : (
          <EmptyState>Translate summary, full chapter text, or lesson-plan content into the language your classroom needs.</EmptyState>
        )}
      </div>
    </ModalFrame>
  );
};

export const ReadingEvaluationModal = ({
  state,
  referenceText,
  language,
  languageOptions,
  isRecording,
  onReferenceChange,
  onLanguageChange,
  onStartRecording,
  onStopRecording,
  onClose
}) => {
  if (!state.show || !state.chapter) {
    return null;
  }

  const data = state.data;

  return (
    <ModalFrame
      title="Voice-based reading evaluation"
      subtitle={`${state.chapter.title}${state.fromCache ? ' • showing saved copy' : ''}`}
      onClose={onClose}
      maxWidth="max-w-4xl"
      footer={(
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm leading-6 text-slate-500">
            Record the teacher or student reading aloud. The score is calculated after you stop recording.
          </p>
          <button type="button" onClick={onClose} className="teacher-btn-secondary">Close</button>
        </div>
      )}
    >
      {state.fromCache && (
        <Notice type="warning">You are viewing a saved reading evaluation.</Notice>
      )}
      {state.error && <Notice type="error">{state.error}</Notice>}

      <div className="space-y-5">
        <SectionCard title="Reference passage" subtitle="Edit the text the learner should read aloud" tone="soft">
          <textarea
            rows="6"
            value={referenceText}
            onChange={(event) => onReferenceChange(event.target.value)}
            placeholder="Paste or edit the reading passage here."
            className="teacher-textarea min-h-[150px]"
          />
          <p className="mt-2 text-xs text-slate-500">Short, clean passages generally produce the most reliable score.</p>
        </SectionCard>

        <div className="grid gap-4 lg:grid-cols-[0.7fr,0.9fr]">
          <LanguageSelect
            value={language}
            onChange={onLanguageChange}
            options={languageOptions}
            label="Speech language"
          />

          <SectionCard title="Recording" subtitle={isRecording ? 'Recording in progress' : 'Ready to record'} tone="warm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              {isRecording ? (
                <button type="button" onClick={onStopRecording} disabled={state.loading} className="teacher-btn-primary">
                  Stop and score reading
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStartRecording}
                  disabled={state.loading || !referenceText.trim()}
                  className="teacher-btn-primary"
                >
                  {state.loading ? 'Evaluating...' : 'Start recording'}
                </button>
              )}
              <span className="text-sm text-slate-500">
                {isRecording ? 'Speak clearly until the full passage is completed.' : 'The evaluation starts automatically after the recording stops.'}
              </span>
            </div>
          </SectionCard>
        </div>

        {data && (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title={`${data.accuracy_score}%`} subtitle="Accuracy score" tone="soft" />
              <SectionCard title={`${data.fluency_score}%`} subtitle="Fluency score" tone="warm" />
            </div>

            <SectionCard title="Transcript">
              <p className="text-sm leading-7 text-slate-600 whitespace-pre-wrap">{data.transcript}</p>
            </SectionCard>

            <SectionCard title="Feedback">
              <p className="text-sm leading-7 text-slate-600 whitespace-pre-wrap">{data.feedback}</p>
            </SectionCard>

            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title="Missed words" tone="warm">
                <p className="text-sm leading-6 text-slate-600">
                  {data.missing_words?.length ? data.missing_words.join(', ') : 'None'}
                </p>
              </SectionCard>
              <SectionCard title="Extra words" tone="soft">
                <p className="text-sm leading-6 text-slate-600">
                  {data.extra_words?.length ? data.extra_words.join(', ') : 'None'}
                </p>
              </SectionCard>
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  );
};
