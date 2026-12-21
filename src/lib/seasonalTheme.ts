/**
 * "Vista estacional" de Pulso Toroto: un acento de color + un toque decorativo por mes, sin tocar
 * el azul de marca (`--color-toroto-primary`) ni los componentes existentes — solo una franja en
 * `TopBar` y (para diciembre) nieve cayendo de fondo (`SnowOverlay`).
 *
 * El mes real decide qué ve todo el mundo (`naturalSeasonalTheme`): por ahora solo diciembre está
 * "en curso", así que es lo único que ve la tropa. Angie (`SEASONAL_THEME_PREVIEW_EMAILS`) puede
 * adelantarse y previsualizar cualquier otro mes desde antes, sin que eso cambie lo que ve nadie
 * más — igual que "Ver como" (`X-View-As`), vía el header `X-Preview-Season`.
 */
export type SeasonalThemeId = 'diciembre' | 'enero' | 'san-valentin' | 'primavera';

export const SEASONAL_THEME_IDS: SeasonalThemeId[] = ['diciembre', 'enero', 'san-valentin', 'primavera'];

export interface SeasonalThemeMeta {
  id: SeasonalThemeId;
  label: string;
  emoji: string;
  /** Acento decorativo (franja de TopBar, partículas de fondo, etc.) — nunca reemplaza el azul de marca. */
  accent: string;
  accentSoft: string;
  /** Saludo de la franja de TopBar, con el nombre de quien la está viendo. */
  tagline: (firstName: string) => string;
}

export const SEASONAL_THEMES: Record<SeasonalThemeId, SeasonalThemeMeta> = {
  diciembre: {
    id: 'diciembre',
    label: 'Diciembre',
    emoji: '❄️',
    accent: '#1f8a5f',
    accentSoft: '#eafff3',
    tagline: firstName => `Feliz diciembre, ${firstName}`,
  },
  enero: {
    id: 'enero',
    label: 'Enero · Año Nuevo',
    emoji: '🎆',
    accent: '#c9960c',
    accentSoft: '#fff8e1',
    tagline: firstName => `Un año nuevo para ti, ${firstName}`,
  },
  'san-valentin': {
    id: 'san-valentin',
    label: 'Febrero · San Valentín',
    emoji: '💙',
    accent: '#d6447e',
    accentSoft: '#fff0f5',
    tagline: firstName => `Con cariño, ${firstName}`,
  },
  primavera: {
    id: 'primavera',
    label: 'Marzo · Primavera',
    emoji: '🌱',
    accent: '#4f9d3a',
    accentSoft: '#f1fbea',
    tagline: firstName => `Florece esta primavera, ${firstName}`,
  },
};

export const SEASONAL_THEME_PREVIEW_EMAILS = ['ti@toroto.mx'];

const norm = (s: string): string => s.trim().toLowerCase();

/** El tema que corresponde al mes real — null fuera de diciembre a marzo (aún no hay vista para el resto del año). */
export function naturalSeasonalTheme(now: Date = new Date()): SeasonalThemeId | null {
  switch (now.getMonth()) {
    case 11:
      return 'diciembre';
    case 0:
      return 'enero';
    case 1:
      return 'san-valentin';
    case 2:
      return 'primavera';
    default:
      return null;
  }
}

export function canPreviewSeasonalThemes(sessionEmail: string): boolean {
  return SEASONAL_THEME_PREVIEW_EMAILS.includes(norm(sessionEmail));
}

/**
 * `sessionEmail` es quien de verdad inició sesión (decide si puede adelantarse de mes);
 * `previewSelection` es el mes que eligió previsualizar (si puede) — todos los demás siempre ven
 * `naturalSeasonalTheme(now)`, sin excepción.
 */
export function resolveSeasonalTheme(
  sessionEmail: string,
  now: Date = new Date(),
  previewSelection?: SeasonalThemeId | null,
): SeasonalThemeId | null {
  if (previewSelection && canPreviewSeasonalThemes(sessionEmail)) return previewSelection;
  return naturalSeasonalTheme(now);
}
