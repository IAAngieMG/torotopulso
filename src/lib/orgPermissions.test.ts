import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveOrgAccess, scopedTeamNames, allViewAsTargets } from './orgPermissions.ts';
import { allTeamNames } from './orgChart.ts';

test('los 4 correos de visión global ven todos los equipos, aunque no lideren ninguna DIRECCIÓN', () => {
  for (const email of ['santiago@toroto.mx', 'ti@toroto.mx', 'patricia@toroto.mx', 'karla@toroto.mx']) {
    const access = resolveOrgAccess(email);
    assert.equal(access.granted, true, email);
    assert.equal(access.visionGlobal, true, email);
    assert.equal(access.dataScope, 'all', email);
    assert.deepEqual(scopedTeamNames(access), allTeamNames(), email);
  }
});

test('Karla (visión global, no lidera equipo) toma su equipo de membresía como "Mi equipo"', () => {
  assert.equal(resolveOrgAccess('karla@toroto.mx').primaryTeam, 'RH');
  assert.equal(resolveOrgAccess('ti@toroto.mx').primaryTeam, 'Dirección de Innovación y Comms');
});

test('Samantha ya no tiene visión global: solo ve el pulso de RH (acceso restringido, sin liderarlo)', () => {
  const access = resolveOrgAccess('samantha@toroto.mx');
  assert.equal(access.granted, true);
  assert.equal(access.visionGlobal, false);
  assert.equal(access.primaryTeam, 'RH');
  assert.deepEqual(access.secondaryTeams, []);
  assert.deepEqual(access.dataScope, ['RH']);
});

test('Iván Castro ya no tiene acceso: salió de Toroto y AYC ahora la lidera Daniela', () => {
  const access = resolveOrgAccess('ivancastro@toroto.mx');
  assert.equal(access.granted, false);
});

test('Daniela lidera Operaciones Corporativas y AYC a la vez: su cascada llega hasta Contabilidad y Administración', () => {
  const access = resolveOrgAccess('dgavaldon@toroto.mx');
  assert.equal(access.granted, true);
  assert.equal(access.visionGlobal, false);
  assert.equal(access.primaryTeam, 'Dirección de Operaciones Corporativas');
  assert.ok(access.secondaryTeams.includes('AYC'));
  assert.ok(access.secondaryTeams.includes('RH'));
  // AYC (Raúl, Iris, Aretha) -> Raúl lidera Contabilidad, Iris lidera Administración.
  assert.ok(access.secondaryTeams.includes('Contabilidad'));
  assert.ok(access.secondaryTeams.includes('Administración'));
});

test('Alejandro tiene visión global igual que Santiago', () => {
  const access = resolveOrgAccess('alejandro@toroto.mx');
  assert.equal(access.granted, true);
  assert.equal(access.visionGlobal, true);
  assert.equal(access.primaryTeam, 'Dirección de Gestión de Finanzas y Talento');
  assert.deepEqual(access.secondaryTeams, []);
  assert.equal(access.dataScope, 'all');
});

test('la cascada hace match sin importar mayúsculas en el correo (David)', () => {
  const access = resolveOrgAccess('DAVID@toroto.mx');
  assert.equal(access.granted, true);
  assert.equal(access.primaryTeam, 'Dirección de Innovación y Comms');
  assert.deepEqual(access.secondaryTeams, ['Innovación y Tecnología']);
});

test('un líder sin reportes que a su vez lideren otro equipo no tiene secundarios (caso base)', () => {
  const access = resolveOrgAccess('yessica@toroto.mx');
  assert.equal(access.granted, true);
  assert.equal(access.visionGlobal, false);
  assert.equal(access.primaryTeam, 'Coordinación Territorial de Carbono_Yessica');
  assert.deepEqual(access.secondaryTeams, []);
  assert.deepEqual(scopedTeamNames(access), ['Coordinación Territorial de Carbono_Yessica']);
});

test('Karen y Elis ya no lideran ningún equipo propio: su primaryTeam es el de siempre, sin acceso de líder', () => {
  const karen = resolveOrgAccess('karen@toroto.mx');
  assert.equal(karen.granted, false, 'sin equipo propio ni estar en una lista especial, ya no tiene acceso de líder');
  const elis = resolveOrgAccess('dev@toroto.mx');
  assert.equal(elis.granted, false);
});

test('un colaborador que no lidera ningún equipo y no está en las listas especiales no tiene acceso', () => {
  const access = resolveOrgAccess('ana@toroto.mx');
  assert.equal(access.granted, false);
});

test('un correo que no existe en el organigrama no tiene acceso', () => {
  const access = resolveOrgAccess('nadie@toroto.mx');
  assert.equal(access.granted, false);
  assert.equal(access.fullName, '');
});

test('Luis lidera Gerencia de Restauración Territorial y su cascada llega hasta Carbono_Xico vía Juan', () => {
  const access = resolveOrgAccess('luis@toroto.mx');
  assert.equal(access.granted, true);
  assert.equal(access.primaryTeam, 'Gerencia de Restauración Territorial');
  assert.deepEqual(new Set(access.secondaryTeams), new Set(['OT_Juan', 'Coordinación Territorial de Carbono_Xico']));
});

test('Helen ahora es miembro de OT_Juan (reporta a Juan) y no lidera ningún equipo propio', () => {
  const access = resolveOrgAccess('helen@toroto.mx');
  assert.equal(access.granted, false);
});

test('Sofia llega hasta Eleazar: su cascada desde Dirección P3 incluye P3', () => {
  const access = resolveOrgAccess('sofiasalas@toroto.mx');
  assert.equal(access.granted, true);
  assert.equal(access.primaryTeam, 'Dirección P3');
  assert.deepEqual(access.secondaryTeams, ['P3']);
});

test('Armando ya no está en Toroto: sus reportes (Mario, Miguel, Diana) suben a reportar directo a José y siguen alcanzables', () => {
  const access = resolveOrgAccess('jose@toroto.mx');
  assert.equal(access.granted, true);
  assert.equal(access.primaryTeam, 'Dirección de Carbono');
  // Mario ahora es miembro directo de "Dirección de Carbono" y sigue liderando su propio equipo,
  // así que la cascada de José debe seguir llegando hasta "Coordinación Territorial de Carbono_Mario".
  assert.ok(access.secondaryTeams.includes('Coordinación Territorial de Carbono_Mario'));
  assert.ok(!access.secondaryTeams.includes('Gestión de Proyectos_Armando'));
});

test('Armando ya no tiene acceso (ya no está en el organigrama)', () => {
  const access = resolveOrgAccess('armando@toroto.mx');
  assert.equal(access.granted, false);
});

test('Gabriella lidera Comercial de Carbono (ella y Juan Carlos), y José la ve como secundario desde Dirección de Carbono', () => {
  const jose = resolveOrgAccess('jose@toroto.mx');
  assert.equal(jose.granted, true);
  assert.ok(jose.secondaryTeams.includes('Comercial de Carbono'));
  assert.ok(jose.secondaryTeams.includes('Gestión de Proyectos_Jenni'));
  assert.ok(jose.secondaryTeams.includes('Coordinación Territorial de Carbono_Yessica'));

  const gabriella = resolveOrgAccess('gabriella@toroto.mx');
  assert.equal(gabriella.granted, true);
  assert.equal(gabriella.primaryTeam, 'Comercial de Carbono');
  assert.deepEqual(gabriella.dataScope, ['Comercial de Carbono']);
});

test('Mauro se separó del equipo de Yessica: ambos reportan directo a Jenni y lideran su propio equipo por separado', () => {
  const jenni = resolveOrgAccess('jenni@toroto.mx');
  assert.equal(jenni.granted, true);
  assert.ok(jenni.secondaryTeams.includes('Coordinación Territorial de Carbono_Yessica'));
  assert.ok(jenni.secondaryTeams.includes('Coordinación Territorial de Carbono_Mauro'));

  const yessica = resolveOrgAccess('yessica@toroto.mx');
  assert.equal(yessica.primaryTeam, 'Coordinación Territorial de Carbono_Yessica');
  assert.deepEqual(yessica.dataScope, ['Coordinación Territorial de Carbono_Yessica']);

  const mauro = resolveOrgAccess('mauro@toroto.mx');
  assert.equal(mauro.granted, true);
  assert.equal(mauro.primaryTeam, 'Coordinación Territorial de Carbono_Mauro');
  assert.deepEqual(mauro.dataScope, ['Coordinación Territorial de Carbono_Mauro']);
});

test('allViewAsTargets incluye a todo líder y perfil con acceso otorgado, no una lista fija', () => {
  const targets = allViewAsTargets(['ti@toroto.mx']);
  const emails = targets.map(t => t.email);
  assert.ok(emails.includes('samantha@toroto.mx'), 'Samantha (acceso restringido) debe poder simularse');
  assert.ok(emails.includes('sofiasalas@toroto.mx'), 'cualquier líder, no solo la lista fija anterior, debe estar disponible');
  assert.ok(emails.includes('luis@toroto.mx'));
  assert.ok(!emails.includes('ti@toroto.mx'), 'no debe incluirse a quien está viendo la lista');
  assert.ok(!emails.includes('ana@toroto.mx'), 'quien no tiene acceso otorgado no debe aparecer como destino de "Ver como"');
});
