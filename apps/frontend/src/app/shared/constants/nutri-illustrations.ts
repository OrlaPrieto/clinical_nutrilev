export type NutriIllustrationKey =
  | 'menu'
  | 'super'
  | 'habitos'
  | 'meta'
  | 'citas'
  | 'saludo-manana'
  | 'saludo-tarde'
  | 'saludo-noche'
  | 'logro-primer-paso'
  | 'logro-medio-camino'
  | 'logro-meta-lograda';

/**
 * Editorial watercolor/gouache botanical illustrations (transparent Retina PNGs).
 */
export const NUTRI_ILLUSTRATIONS: Readonly<Record<NutriIllustrationKey, string>> = {
  menu: 'images/illustrations/menu.png',
  super: 'images/illustrations/super.png',
  habitos: 'images/illustrations/habitos.png',
  meta: 'images/illustrations/meta.png',
  citas: 'images/illustrations/citas.png',
  'saludo-manana': 'images/illustrations/saludo-manana.png',
  'saludo-tarde': 'images/illustrations/saludo-tarde.png',
  'saludo-noche': 'images/illustrations/saludo-noche.png',
  'logro-primer-paso': 'images/illustrations/logro-primer-paso.png',
  'logro-medio-camino': 'images/illustrations/logro-medio-camino.png',
  'logro-meta-lograda': 'images/illustrations/logro-meta-lograda.png',
} as const;

export function getMilestoneIllustration(milestoneId: string): string {
  if (milestoneId === '25-percent') return NUTRI_ILLUSTRATIONS['logro-primer-paso'];
  if (milestoneId === 'halfway') return NUTRI_ILLUSTRATIONS['logro-medio-camino'];
  return NUTRI_ILLUSTRATIONS['logro-meta-lograda'];
}
