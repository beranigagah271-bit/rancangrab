import { enLocale } from './en.ts';
import { idLocale } from './id.ts';
import type { SupportedLanguage, TranslationDictionary } from './types.ts';

export type { SupportedLanguage, TranslationDictionary } from './types.ts';

export const locales: Record<SupportedLanguage, TranslationDictionary> = {
  id: idLocale,
  en: enLocale,
};

export function getIntlLocale(lang: SupportedLanguage): string {
  return lang === 'en' ? 'en-US' : 'id-ID';
}
