export const UI_TRANSLATION_BUNDLE_VERSION = '2026-05-11-language-preload-1';

const CACHE_PREFIX = 'sahayak-ai-ui-bundle';

export const getUiTranslationCacheKey = (languageCode) => (
  `${CACHE_PREFIX}:${UI_TRANSLATION_BUNDLE_VERSION}:${languageCode}`
);

export const readCachedUiBundle = (languageCode) => {
  if (typeof window === 'undefined' || !window.localStorage || !languageCode || languageCode === 'en') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(getUiTranslationCacheKey(languageCode));
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw);
    return parsed?.bundle ?? null;
  } catch (error) {
    console.warn('Unable to read cached UI translation bundle:', error);
    return null;
  }
};

export const writeCachedUiBundle = (languageCode, bundle) => {
  if (typeof window === 'undefined' || !window.localStorage || !languageCode || languageCode === 'en' || !bundle) {
    return;
  }

  try {
    window.localStorage.setItem(
      getUiTranslationCacheKey(languageCode),
      JSON.stringify({
        savedAt: new Date().toISOString(),
        bundle
      })
    );
  } catch (error) {
    console.warn('Unable to cache UI translation bundle:', error);
  }
};

export const mergeMissingTranslationBundle = (baseBundle, incomingBundle) => {
  if (!incomingBundle || typeof incomingBundle !== 'object') {
    return baseBundle;
  }

  if (Array.isArray(baseBundle)) {
    return baseBundle;
  }

  if (typeof baseBundle !== 'object' || baseBundle === null) {
    return baseBundle ?? incomingBundle;
  }

  const merged = { ...baseBundle };
  Object.entries(incomingBundle).forEach(([key, value]) => {
    if (!Object.prototype.hasOwnProperty.call(baseBundle, key)) {
      merged[key] = value;
      return;
    }

    if (
      value
      && typeof value === 'object'
      && !Array.isArray(value)
      && baseBundle[key]
      && typeof baseBundle[key] === 'object'
      && !Array.isArray(baseBundle[key])
    ) {
      merged[key] = mergeMissingTranslationBundle(baseBundle[key], value);
    }
  });

  return merged;
};

export const mergeTranslationBundle = (baseBundle, incomingBundle) => {
  if (!incomingBundle || typeof incomingBundle !== 'object') {
    return baseBundle;
  }

  if (Array.isArray(baseBundle) || Array.isArray(incomingBundle)) {
    return incomingBundle;
  }

  const merged = { ...(baseBundle || {}) };
  Object.entries(incomingBundle).forEach(([key, value]) => {
    if (
      value
      && typeof value === 'object'
      && !Array.isArray(value)
      && merged[key]
      && typeof merged[key] === 'object'
      && !Array.isArray(merged[key])
    ) {
      merged[key] = mergeTranslationBundle(merged[key], value);
      return;
    }

    merged[key] = value;
  });

  return merged;
};
