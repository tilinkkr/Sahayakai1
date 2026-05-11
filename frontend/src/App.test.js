import en from './locales/en.json';
import hi from './locales/hi.json';
import ml from './locales/ml.json';
import ta from './locales/ta.json';
import te from './locales/te.json';
import kn from './locales/kn.json';
import gu from './locales/gu.json';
import bn from './locales/bn.json';
import mr from './locales/mr.json';

const localeBundles = {
  hi,
  ml,
  ta,
  te,
  kn,
  gu,
  bn,
  mr
};

const flattenStringPaths = (value, prefix = []) => {
  if (typeof value === 'string') {
    return [prefix.join('.')];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item, index) => flattenStringPaths(item, [...prefix, index]));
  }

  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => (
      flattenStringPaths(item, [...prefix, key])
    ));
  }

  return [];
};

const getPath = (value, path) => path.split('.').reduce((current, key) => current?.[key], value);

test('all supported language bundles include the complete UI key shape', () => {
  const englishPaths = flattenStringPaths(en);

  Object.entries(localeBundles).forEach(([languageCode, bundle]) => {
    const missingPaths = englishPaths.filter((path) => typeof getPath(bundle, path) !== 'string');

    expect(missingPaths).toEqual([]);
    expect(flattenStringPaths(bundle)).toHaveLength(englishPaths.length);
    expect(getPath(bundle, 'homePage.hero.title')).not.toEqual(getPath(en, 'homePage.hero.title'));
    expect(getPath(bundle, 'libraryPage.hero.title')).not.toEqual(getPath(en, 'libraryPage.hero.title'));
    expect(getPath(bundle, 'bookPage.workflow.title')).not.toEqual(getPath(en, 'bookPage.workflow.title'));
  });
});
