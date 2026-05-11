import i18n from '../i18n';
import enTranslations from '../locales/en.json';
import { apiFetch } from './api';
import { getLanguageByCode } from './languages';
import { mergeTranslationBundle, readCachedUiBundle, writeCachedUiBundle } from './uiTranslationCache';

const SOURCE_BUNDLE = enTranslations;
const UI_TRANSLATION_TIMEOUT_MS = 45000;

const inFlightTranslations = new Map();

const applyBundleToI18n = (languageCode, bundle, i18nInstance = i18n) => {
  if (!bundle || !languageCode || languageCode === 'en') {
    return;
  }

  const existingBundle = i18nInstance.getResourceBundle(languageCode, 'translation') || {};
  const mergedBundle = mergeTranslationBundle(existingBundle, bundle);
  i18nInstance.addResourceBundle(languageCode, 'translation', mergedBundle, true, true);
};

export const ensureAiLanguageBundle = async (languageCode, i18nInstance = i18n) => {
  if (!languageCode || languageCode === 'en') {
    return null;
  }

  const cachedBundle = readCachedUiBundle(languageCode);
  if (cachedBundle) {
    applyBundleToI18n(languageCode, cachedBundle, i18nInstance);
    return i18nInstance.getResourceBundle(languageCode, 'translation') || cachedBundle;
  }

  // Check if we already have a complete bundle (one that includes the new namespaces).
  // Partial locale files (hi.json etc.) exist but are missing homePage, libraryPage, bookPage.
  // We must NOT return early for those — the AI call is required to complete them.
  const existingBundle = i18nInstance.getResourceBundle(languageCode, 'translation');
  if (
    existingBundle &&
    existingBundle.homePage &&
    existingBundle.libraryPage &&
    existingBundle.bookPage
  ) {
    return existingBundle;
  }

  if (inFlightTranslations.has(languageCode)) {
    return inFlightTranslations.get(languageCode);
  }

  const language = getLanguageByCode(languageCode);
  const controller = typeof AbortController !== 'undefined'
    ? new AbortController()
    : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), UI_TRANSLATION_TIMEOUT_MS)
    : null;

  const request = apiFetch('/api/v1/ui/translations', {
    method: 'POST',
    signal: controller?.signal,
    headers: {
      'Content-Type': 'application/json',
      accept: 'application/json'
    },
    body: JSON.stringify({
      target_language: language.name,
      context: 'teacher-facing educational application designed for rural teachers',
      bundle: SOURCE_BUNDLE
    })
  })
    .then(async (response) => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.detail || 'Failed to translate the UI bundle.');
      }

      const translatedBundle = payload.bundle || {};
      writeCachedUiBundle(languageCode, translatedBundle);
      applyBundleToI18n(languageCode, translatedBundle, i18nInstance);
      return translatedBundle;
    })
    .catch((error) => {
      const fallbackBundle = readCachedUiBundle(languageCode);
      if (fallbackBundle) {
        applyBundleToI18n(languageCode, fallbackBundle, i18nInstance);
        return fallbackBundle;
      }

      console.warn('Unable to fetch translated UI bundle, continuing with the current language resources.', error);
      return null;
    })
    .finally(() => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      inFlightTranslations.delete(languageCode);
    });

  inFlightTranslations.set(languageCode, request);
  return request;
};
