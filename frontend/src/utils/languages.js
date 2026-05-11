export const SUPPORTED_LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English', shortLabel: 'EN' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', shortLabel: 'हि' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', shortLabel: 'മ' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', shortLabel: 'म' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', shortLabel: 'த' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', shortLabel: 'తె' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', shortLabel: 'ಕ' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', shortLabel: 'ગુ' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', shortLabel: 'বা' }
];

const LANGUAGE_LOCALE_MAP = {
  en: 'en-US',
  hi: 'hi-IN',
  ml: 'ml-IN',
  mr: 'mr-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  kn: 'kn-IN',
  gu: 'gu-IN',
  bn: 'bn-IN'
};

export const getLanguageByCode = (code) => (
  SUPPORTED_LANGUAGES.find((language) => language.code === code) || SUPPORTED_LANGUAGES[0]
);

export const getLocaleForLanguage = (code) => (
  LANGUAGE_LOCALE_MAP[code] || LANGUAGE_LOCALE_MAP.en
);
