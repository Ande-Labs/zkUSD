/**
 * i18n Configuration
 *
 * NOTE: This is a stub configuration. Install next-intl to enable full i18n:
 * pnpm add next-intl
 *
 * Then uncomment the getRequestConfig import and export below.
 */

// Uncomment after installing next-intl:
// import { getRequestConfig } from 'next-intl/server';

export const locales = ['en', 'es'] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'en';

export const localeNames: Record<Locale, string> = {
  en: 'English',
  es: 'Español',
};

// Stub implementation - replace with getRequestConfig after installing next-intl
export async function getMessages(locale: string = defaultLocale) {
  const validLocale = locales.includes(locale as Locale) ? locale : defaultLocale;
  try {
    return (await import(`./messages/${validLocale}.json`)).default;
  } catch {
    return (await import('./messages/en.json')).default;
  }
}

// Uncomment after installing next-intl:
// export default getRequestConfig(async ({ locale }) => {
//   const validLocale = locales.includes(locale as Locale) ? locale : defaultLocale;
//   return {
//     messages: (await import(`./messages/${validLocale}.json`)).default,
//   };
// });
