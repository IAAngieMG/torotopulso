import { test } from 'node:test';
import assert from 'node:assert/strict';
import { naturalSeasonalTheme, canPreviewSeasonalThemes, resolveSeasonalTheme, SEASONAL_THEMES, SEASONAL_THEME_IDS } from './seasonalTheme.ts';

test('naturalSeasonalTheme mapea diciembre-marzo y null el resto del año', () => {
  assert.equal(naturalSeasonalTheme(new Date(2026, 11, 21)), 'diciembre');
  assert.equal(naturalSeasonalTheme(new Date(2027, 0, 15)), 'enero');
  assert.equal(naturalSeasonalTheme(new Date(2027, 1, 14)), 'san-valentin');
  assert.equal(naturalSeasonalTheme(new Date(2027, 2, 20)), 'primavera');
  assert.equal(naturalSeasonalTheme(new Date(2027, 3, 1)), null, 'abril en adelante aún no tiene vista');
  assert.equal(naturalSeasonalTheme(new Date(2027, 6, 1)), null);
});

test('canPreviewSeasonalThemes solo para Angie (ti@toroto.mx)', () => {
  assert.equal(canPreviewSeasonalThemes('ti@toroto.mx'), true);
  assert.equal(canPreviewSeasonalThemes('TI@Toroto.MX'), true, 'normaliza mayúsculas/espacios');
  assert.equal(canPreviewSeasonalThemes('luis@toroto.mx'), false);
});

test('resolveSeasonalTheme: solo Angie puede adelantarse de mes, nadie más', () => {
  const now = new Date(2026, 11, 21); // diciembre
  assert.equal(resolveSeasonalTheme('luis@toroto.mx', now, 'primavera'), 'diciembre', 'un líder no puede previsualizar otro mes');
  assert.equal(resolveSeasonalTheme('ti@toroto.mx', now, 'primavera'), 'primavera', 'Angie sí puede adelantarse');
  assert.equal(resolveSeasonalTheme('ti@toroto.mx', now, null), 'diciembre', 'sin selección, Angie ve lo mismo que todos');
  assert.equal(resolveSeasonalTheme('ti@toroto.mx', now), 'diciembre');
});

test('cada tagline saluda con el nombre de quien lo ve', () => {
  for (const id of SEASONAL_THEME_IDS) {
    assert.match(SEASONAL_THEMES[id].tagline('Angie'), /Angie/, `tagline de ${id} debe incluir el nombre`);
  }
  assert.equal(SEASONAL_THEMES.diciembre.tagline('Luis'), 'Feliz diciembre, Luis');
});
