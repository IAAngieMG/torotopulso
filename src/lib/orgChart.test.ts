import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rosterForTeams, teamsLedBy, homeTeamFor, allTeamNames, rosterEmailsForTeam } from './orgChart.ts';

test('rosterForTeams no duplica a quien lidera un equipo y es miembro de otro dentro del mismo alcance (caso Alejandro)', () => {
  // Alejandro es miembro de "Dirección General" (que lidera Santiago) y a la vez lidera
  // "Dirección de Gestión de Finanzas y Talento" — ambos equipos están en el alcance de Santiago.
  const roster = rosterForTeams(['Dirección General', 'Dirección de Gestión de Finanzas y Talento']);
  const alejandroEntries = roster.filter(p => p.email === 'alejandro@toroto.mx');
  assert.equal(alejandroEntries.length, 1, 'Alejandro debe aparecer una sola vez');
  assert.equal(alejandroEntries[0].isLeader, true, 'debe aparecer bajo el equipo que lidera, no como simple miembro');
  assert.equal(alejandroEntries[0].team, 'Dirección de Gestión de Finanzas y Talento');
});

test('rosterForTeams: nadie se repite en un alcance con varios niveles de cascada (caso Luis completo)', () => {
  const teams = ['Gerencia de Restauración Territorial', 'OT_Juan', 'Coordinación Territorial de Carbono_Xico'];
  const roster = rosterForTeams(teams);
  const emails = roster.map(p => p.email);
  assert.equal(new Set(emails).size, emails.length, 'no debe haber correos repetidos');
});

test('rosterForTeams con onlyLeaders solo regresa líderes, uno por persona', () => {
  const roster = rosterForTeams(['Dirección General', 'Dirección de Gestión de Finanzas y Talento'], { onlyLeaders: true });
  assert.deepEqual(
    roster.map(p => p.email).sort(),
    ['alejandro@toroto.mx', 'santiago@toroto.mx'].sort(),
  );
  assert.ok(roster.every(p => p.isLeader));
});

test('rosterForTeams con excludeEmail quita a esa persona del resultado', () => {
  const roster = rosterForTeams(['Gerencia de Restauración Territorial'], { excludeEmail: 'luis@toroto.mx' });
  assert.ok(!roster.some(p => p.email === 'luis@toroto.mx'));
  assert.ok(roster.some(p => p.email === 'karen@toroto.mx'));
});

test('Karen y Elis ya no lideran ningún equipo, pero siguen en el de siempre', () => {
  assert.deepEqual(teamsLedBy('karen@toroto.mx'), [], 'Karen ya no lidera "DTP de Restauración Territorial" (se quitó)');
  assert.deepEqual(teamsLedBy('dev@toroto.mx'), [], 'Elis ya no lidera "Tecnología de la Información" (se quitó)');
  assert.equal(homeTeamFor('karen@toroto.mx'), 'Gerencia de Restauración Territorial');
  assert.equal(homeTeamFor('dev@toroto.mx'), 'Dirección de Innovación y Comms');
  assert.ok(!allTeamNames().includes('DTP de Restauración Territorial'));
  assert.ok(!allTeamNames().includes('Tecnología de la Información'));
  // Nasly y José Emiliano (sus antiguos únicos reportes) ya no están en Toroto en absoluto.
  assert.ok(!rosterEmailsForTeam('Gerencia de Restauración Territorial').includes('nasly@toroto.mx'));
  assert.ok(!rosterEmailsForTeam('Dirección de Innovación y Comms').includes('emilianoflores@toroto.mx'));
});
