/** Feet and inches for people in the US, cm for everyone else. */
export const INCH = typeof navigator !== 'undefined' && navigator.language === 'en-US';
export const size = (cm: number) => (INCH ? `${Math.round(cm / 2.54)}″` : `${Math.round(cm)} cm`);
