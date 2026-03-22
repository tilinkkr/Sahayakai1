import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getLanguageByCode, SUPPORTED_LANGUAGES } from '../utils/languages';
import { ensureAiLanguageBundle } from '../utils/uiTranslations';

const LanguageSelector = ({ scrolled = false }) => {
  const { i18n, t } = useTranslation();
  const dropdownRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isSwitchingLanguage, setIsSwitchingLanguage] = useState(false);
  const [currentLanguage, setCurrentLanguage] = useState(getLanguageByCode(i18n.language));

  useEffect(() => {
    setCurrentLanguage(getLanguageByCode(i18n.language));
  }, [i18n.language]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleLanguageChange = async (languageCode) => {
    try {
      setIsSwitchingLanguage(true);
      await i18n.changeLanguage(languageCode);
      localStorage.setItem('preferredLanguage', languageCode);
      setCurrentLanguage(getLanguageByCode(languageCode));
      setIsOpen(false);
      ensureAiLanguageBundle(languageCode, i18n).catch((error) => {
        console.warn('Unable to refresh the optional AI language bundle:', error);
      });
    } catch (error) {
      console.error('Unable to switch language bundle cleanly:', error);
      await i18n.changeLanguage(languageCode);
      localStorage.setItem('preferredLanguage', languageCode);
      setCurrentLanguage(getLanguageByCode(languageCode));
      setIsOpen(false);
    } finally {
      setIsSwitchingLanguage(false);
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        disabled={isSwitchingLanguage}
        className={`flex items-center gap-3 rounded-full border px-4 py-2.5 text-sm font-semibold transition-all ${
          scrolled
            ? 'border-emerald-200 bg-white/90 text-slate-700 shadow-sm'
            : 'border-white/20 bg-white/12 text-amber-50 backdrop-blur-md'
        } ${isSwitchingLanguage ? 'cursor-wait opacity-80' : ''}`}
      >
        <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
          scrolled ? 'bg-amber-100 text-amber-700' : 'bg-white/20 text-white'
        }`}>
          {currentLanguage.shortLabel}
        </span>
        <span className="hidden sm:block">{currentLanguage.nativeName}</span>
        <svg className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
          <div className="absolute right-0 z-50 mt-3 w-72 overflow-hidden rounded-[22px] border border-emerald-100 bg-[rgba(255,253,248,0.96)] shadow-[0_24px_60px_-35px_rgba(58,109,139,0.45)] backdrop-blur-xl">
          <div className="border-b border-emerald-100 bg-[linear-gradient(135deg,rgba(241,247,251,0.96),rgba(255,249,235,0.96))] px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-700">
              {t('languageSelector.title', 'Teaching language')}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {t('languageSelector.description', 'Choose the language your classroom uses most often.')}
            </p>
            {isSwitchingLanguage && (
              <p className="mt-2 text-xs font-semibold text-emerald-700">
                {t('languageSelector.loading', 'Preparing the translated workspace...')}
              </p>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto p-2">
            {SUPPORTED_LANGUAGES.map((language) => {
              const active = language.code === currentLanguage.code;
              return (
                <button
                  key={language.code}
                  type="button"
                  onClick={() => handleLanguageChange(language.code)}
                  disabled={isSwitchingLanguage}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors ${
                    active ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700 hover:bg-stone-50'
                  } ${isSwitchingLanguage ? 'cursor-wait opacity-80' : ''}`}
                >
                  <span className={`flex h-10 w-10 items-center justify-center rounded-full text-xs font-bold ${
                    active ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-50 text-amber-700'
                  }`}>
                    {language.shortLabel}
                  </span>
                  <span className="flex-1">
                    <span className="block text-sm font-semibold">{language.nativeName}</span>
                    <span className="block text-xs text-slate-500">{language.name}</span>
                  </span>
                  {active && (
                    <svg className="h-5 w-5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default LanguageSelector;
