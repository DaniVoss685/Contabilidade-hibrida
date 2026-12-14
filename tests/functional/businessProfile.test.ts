// Perfil do negócio (PF/PJ + especialidade) — lógica pura, mesmas funções usadas de verdade pelas telas.
// Rodar com: npx tsx tests/functional/businessProfile.test.ts

import {
  resolveBusinessProfile,
  needsBusinessProfileSetup,
  showsPf,
  allowedTaxOrigins,
  defaultTaxOrigin,
  resolveExistingTaxOrigin,
  taxOriginOptionsFor,
  procedureCategoriesFor,
  defaultProcedureCategory,
  procedureCategoryLabel,
  procedureCategoryOptions,
  getCouncilLabel,
  getSpecialtyLabel,
  applySpecialtyToChart,
  groupTextOverridesFor,
  listSpecialties,
  getProfessionalTerms,
  formatCouncilRegistration,
  DENTAL_CHART_NAMES,
} from '../../src/lib/businessProfile';
import { INITIAL_CHART_OF_ACCOUNTS, OPERATIONAL_EXPENSE_GROUPS, applyOperationalGroupTextOverrides } from '../../src/lib/chartOfAccountsData';
import { mapDbPreferencesToApp, mapAppPreferencesToDb } from '../../src/lib/supabaseClient';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  console.log(`✅ PASSED: ${message}`);
}

function runTests() {
  console.log('====================================================');
  console.log('TESTES: PERFIL DO NEGÓCIO (PF/PJ + ESPECIALIDADE)');
  console.log('====================================================\n');

  // ---- Perfil ausente = comportamento de antes ----
  const dflt = resolveBusinessProfile(undefined);
  assert(dflt.specialty === 'ODONTOLOGIA' && dflt.receivingMode === 'HYBRID', 'DEFAULT-01: sem perfil = Odontologia + Híbrido');
  assert(showsPf(undefined) && showsPf(null), 'DEFAULT-02: sem perfil, pessoa física continua aparecendo');
  assert(JSON.stringify(allowedTaxOrigins(undefined)) === '["CPF","CNPJ"]', 'DEFAULT-03: sem perfil, origens = CPF e CNPJ');
  assert(defaultTaxOrigin(undefined) === 'CPF', 'DEFAULT-04: sem perfil, padrão do lançamento novo continua CPF');
  assert(!needsBusinessProfileSetup(undefined), 'DEFAULT-05: clínica antiga (sem perfil) NÃO é forçada pela tela de primeiro acesso');
  assert(needsBusinessProfileSetup({ receivingMode: 'HYBRID', specialty: 'ODONTOLOGIA', configuredAt: null }), 'DEFAULT-06: clínica nova (perfil pendente) vê a tela de primeiro acesso');
  assert(!needsBusinessProfileSetup({ receivingMode: 'PJ_ONLY', specialty: 'DERMATOLOGIA', configuredAt: '2026-12-14T10:00:00Z' }), 'DEFAULT-07: depois de configurar, a tela não volta');
  assert(resolveBusinessProfile({ specialty: 'XPTO' as any, receivingMode: 'qualquer' as any }).specialty === 'ODONTOLOGIA', 'DEFAULT-08: valor inválido cai no padrão (nunca quebra)');

  // ---- 100% PJ ----
  const pj = { receivingMode: 'PJ_ONLY' as const, specialty: 'DERMATOLOGIA' as const, configuredAt: 'x' };
  assert(!showsPf(pj), 'PJ-01: tudo na PJ → não mostra pessoa física');
  assert(JSON.stringify(allowedTaxOrigins(pj)) === '["CNPJ"]', 'PJ-02: só CNPJ para lançamento novo');
  assert(defaultTaxOrigin(pj) === 'CNPJ', 'PJ-03: padrão do lançamento novo é CNPJ');
  assert(resolveExistingTaxOrigin('CPF', pj) === 'CPF', 'PJ-04: registro antigo em CPF continua CPF (nunca reescreve histórico)');
  assert(resolveExistingTaxOrigin(undefined, pj) === 'CNPJ', 'PJ-05: registro sem origem usa o padrão do perfil');
  assert(JSON.stringify(taxOriginOptionsFor(pj, 'CPF')) === '["CNPJ","CPF"]', 'PJ-06: editar um registro antigo em CPF mantém a opção CPF disponível');
  assert(JSON.stringify(taxOriginOptionsFor(pj, 'CNPJ')) === '["CNPJ"]', 'PJ-07: registro CNPJ em perfil PJ mostra só CNPJ');
  const hybrid = { receivingMode: 'HYBRID' as const, specialty: 'ODONTOLOGIA' as const, configuredAt: 'x' };
  assert(JSON.stringify(taxOriginOptionsFor(hybrid, 'CPF')) === '["CPF","CNPJ"]', 'HIB-01: híbrido mostra as duas origens');
  assert(defaultTaxOrigin(hybrid) === 'CPF', 'HIB-02: híbrido mantém padrão CPF');

  // ---- Especialidades ----
  assert(listSpecialties().length === 13, 'ESP-01: 13 especialidades disponíveis');
  assert(getCouncilLabel(undefined) === 'CRO', 'ESP-02: padrão = CRO');
  assert(getCouncilLabel({ specialty: 'ENDOCRINOLOGIA' }) === 'CRM', 'ESP-03: endocrinologia = CRM');
  assert(getCouncilLabel({ specialty: 'PSICOLOGIA' }) === 'CRP', 'ESP-04: psicologia = CRP');
  assert(getCouncilLabel({ specialty: 'NUTRICAO' }) === 'CRN', 'ESP-05: nutrição = CRN');
  assert(getCouncilLabel({ specialty: 'FISIOTERAPIA' }) === 'CREFITO', 'ESP-06: fisioterapia = CREFITO');
  assert(getSpecialtyLabel({ specialty: 'OUTRA', customSpecialtyLabel: ' Reumatologia ' }) === 'Reumatologia', 'ESP-07: "Outra" usa o nome digitado');
  assert(getSpecialtyLabel({ specialty: 'DERMATOLOGIA', customSpecialtyLabel: 'ignorado' }) === 'Dermatologia', 'ESP-08: nome livre só vale para "Outra"');

  // ---- Categorias de procedimento ----
  const dental = procedureCategoriesFor(undefined).map((c) => c.value).join(',');
  assert(
    dental === 'PREVENTIVA,DENTISTICA,ENDODONTIA,PERIODONTIA,CIRURGIA,PROTESE,IMPLANTODONTIA,ORTODONTIA,ESTETICA,OUTROS',
    'CAT-01: categorias odontológicas idênticas às de antes (mesmos valores gravados no banco)'
  );
  assert(defaultProcedureCategory(undefined) === 'DENTISTICA', 'CAT-02: padrão de odontologia continua DENTISTICA');
  assert(procedureCategoryLabel('PROTESE', undefined, 'long') === 'Prótese Dentária', 'CAT-03: rótulo longo de odontologia preservado');
  assert(procedureCategoryLabel('IMPLANTODONTIA', undefined, 'short') === 'Implante', 'CAT-04: rótulo curto de odontologia preservado');
  const derma = procedureCategoriesFor({ specialty: 'DERMATOLOGIA' }).map((c) => c.value);
  assert(derma.includes('LASER') && !derma.includes('ENDODONTIA'), 'CAT-05: dermatologia tem suas categorias e não tem as de dentista');
  assert(defaultProcedureCategory({ specialty: 'ENDOCRINOLOGIA' }) === 'CONSULTA', 'CAT-06: especialidade médica abre em Consulta');
  assert(
    procedureCategoryLabel('ENDODONTIA', { specialty: 'DERMATOLOGIA' }, 'short') === 'Endodontia',
    'CAT-07: procedimento antigo (categoria de outra especialidade) continua com nome decente'
  );
  assert(procedureCategoryLabel('ALGO_DESCONHECIDO', { specialty: 'DERMATOLOGIA' }) === 'ALGO_DESCONHECIDO', 'CAT-08: categoria desconhecida aparece crua, nunca some');
  const opts = procedureCategoryOptions({ specialty: 'DERMATOLOGIA' }, 'PROTESE');
  assert(opts.some((o) => o.value === 'PROTESE') && opts.some((o) => o.value === 'LASER'), 'CAT-09: seletor inclui a categoria atual do procedimento mesmo fora da lista da especialidade');
  const opts2 = procedureCategoryOptions({ specialty: 'DERMATOLOGIA' }, 'LASER');
  assert(opts2.filter((o) => o.value === 'LASER').length === 1, 'CAT-10: categoria atual já presente não duplica');
  for (const s of listSpecialties()) {
    const vals = procedureCategoriesFor({ specialty: s.id }).map((c) => c.value);
    assert(new Set(vals).size === vals.length && vals.includes('OUTROS'), `CAT-11[${s.id}]: valores únicos e "Outros" disponível`);
  }

  // ---- Plano de contas ----
  const stripFlags = (arr: typeof INITIAL_CHART_OF_ACCOUNTS) =>
    JSON.stringify(arr.map((c) => ({ id: c.id, code: c.code, g: c.groupCode, d: c.dedutivelLivroCaixaPf, f: c.impactaFatorRPj, o: c.despesaOperacionalPj, a: c.active })));
  const base = INITIAL_CHART_OF_ACCOUNTS;
  assert(applySpecialtyToChart(base, undefined) === base, 'PLANO-01: odontologia sobre o plano padrão não muda nada (mesma referência)');
  for (const s of listSpecialties()) {
    const out = applySpecialtyToChart(base, { specialty: s.id });
    assert(stripFlags(out) === stripFlags(base), `PLANO-02[${s.id}]: ids, códigos, grupos e flags fiscais NUNCA mudam`);
  }
  const endo = applySpecialtyToChart(base, { specialty: 'ENDOCRINOLOGIA' });
  const byId = (arr: typeof base, id: string) => arr.find((c) => c.id === id)!.name;
  assert(byId(endo, 'cat_04_04') === 'Kits de coleta e exames pontuais', 'PLANO-03: slot de ortodontia vira insumo da endocrinologia');
  assert(byId(endo, 'cat_11_01') === 'Anuidade do CRM', 'PLANO-04: anuidade do conselho vira CRM');
  assert(byId(endo, 'cat_07_01') === 'Manutenção de maca e mobiliário clínico', 'PLANO-05: "cadeira odontológica" vira maca/mobiliário');
  assert(byId(endo, 'cat_01_01') === byId(base, 'cat_01_01'), 'PLANO-06: categorias genéricas (Salários) não são tocadas');
  const back = applySpecialtyToChart(endo, { specialty: 'ODONTOLOGIA' });
  assert(stripFlags(back) === stripFlags(base) && byId(back, 'cat_11_01') === 'Anuidade do CRO' && byId(back, 'cat_04_04') === DENTAL_CHART_NAMES.cat_04_04, 'PLANO-07: voltar para odontologia restaura os nomes padrão');
  const derm = applySpecialtyToChart(endo, { specialty: 'DERMATOLOGIA' });
  assert(byId(derm, 'cat_04_04') === 'Toxina botulínica e bioestimuladores', 'PLANO-08: trocar de especialidade direto (endo → derma) também relabela');
  const custom = base.map((c) => (c.id === 'cat_04_04' ? { ...c, name: 'Meu material especial' } : c));
  const customOut = applySpecialtyToChart(custom, { specialty: 'DERMATOLOGIA' });
  assert(byId(customOut, 'cat_04_04') === 'Meu material especial', 'PLANO-09: nome personalizado pelo usuário NUNCA é sobrescrito');
  const inactive = base.map((c) => (c.id === 'cat_04_05' ? { ...c, active: false } : c));
  assert(applySpecialtyToChart(inactive, { specialty: 'DERMATOLOGIA' }).find((c) => c.id === 'cat_04_05')!.active === false, 'PLANO-10: categoria desativada continua desativada');
  assert(applySpecialtyToChart(endo, { specialty: 'ENDOCRINOLOGIA' }) === endo, 'PLANO-11: reaplicar a mesma especialidade não muda nada (idempotente)');
  assert(Object.keys(groupTextOverridesFor(undefined)).length === 0, 'PLANO-12: odontologia não troca textos dos grupos');
  assert(groupTextOverridesFor({ specialty: 'DERMATOLOGIA' })['11'].name === '11 - Desenvolvimento Profissional e CRM', 'PLANO-13: grupo 11 usa o conselho da especialidade');
  assert(!JSON.stringify(applySpecialtyToChart(base, { specialty: 'DERMATOLOGIA' }).map((c) => c.name)).match(/odont|\bCRO\b|ortodon|endodon|implantodon/i), 'PLANO-14: nenhum nome do plano de contas fica com termo de dentista fora de odontologia');

  // ---- Nomes dos grupos acompanham a área ----
  const groupOf = (arr: typeof base, id: string) => arr.find((c) => c.id === id)!.groupName;
  assert(groupOf(base, 'cat_11_01') === '11 - Desenvolvimento Profissional e CRO', 'GRUPO-01: padrão de odontologia usa CRO no grupo 11');
  assert(groupOf(derm, 'cat_11_01') === '11 - Desenvolvimento Profissional e CRM', 'GRUPO-02: dermatologia usa CRM no grupo 11');
  assert(groupOf(derm, 'cat_04_01') === '04 - Materiais e Insumos Clínicos', 'GRUPO-03: grupo 04 deixa de dizer "Odontológicos"');
  assert(groupOf(applySpecialtyToChart(derm, { specialty: 'ODONTOLOGIA' }), 'cat_04_01') === '04 - Materiais Odontológicos e Insumos Clínicos', 'GRUPO-04: voltar para odontologia restaura o nome do grupo');
  applyOperationalGroupTextOverrides(groupTextOverridesFor({ specialty: 'PSICOLOGIA' }));
  assert(OPERATIONAL_EXPENSE_GROUPS['11'].shortName === 'Profissional e CRP' && OPERATIONAL_EXPENSE_GROUPS['11'].code === '11' && OPERATIONAL_EXPENSE_GROUPS['04'].isVariableCpv === true, 'GRUPO-05: texto do grupo muda, código e marca de custo variável não');
  applyOperationalGroupTextOverrides({});
  assert(OPERATIONAL_EXPENSE_GROUPS['11'].shortName === 'Profissional e CRO', 'GRUPO-06: chamar com {} restaura o padrão odontológico');

  // ---- Vocabulário da profissão ----
  const tOdonto = getProfessionalTerms(undefined);
  assert(tOdonto.council === 'CRO' && tOdonto.practitionerShort === 'Dentista' && tOdonto.federalCouncil === 'CFO' && tOdonto.defaultSpecialtyText === 'Cirurgião-Dentista / Clínica Geral', 'TERMOS-01: sem perfil = vocabulário odontológico de sempre');
  const tDerma = getProfessionalTerms({ specialty: 'DERMATOLOGIA' });
  assert(tDerma.council === 'CRM' && tDerma.practitioner === 'Médico(a)' && tDerma.defaultSpecialtyText === 'Dermatologia', 'TERMOS-02: dermatologia = CRM / Médico(a) / texto padrão da especialidade');
  assert(getProfessionalTerms({ specialty: 'PSICOLOGIA' }).encounter === 'Sessão' && getProfessionalTerms({ specialty: 'PSICOLOGIA' }).council === 'CRP', 'TERMOS-03: psicologia = Sessão / CRP');
  assert(getProfessionalTerms({ specialty: 'FISIOTERAPIA' }).federalCouncil === 'COFFITO', 'TERMOS-04: fisioterapia = COFFITO');
  assert(getProfessionalTerms({ specialty: 'OUTRA' }).practitioner === 'Profissional', 'TERMOS-05: "Outra" usa termos neutros');
  for (const sp of listSpecialties()) {
    const t = getProfessionalTerms({ specialty: sp.id });
    assert(!!t.council && !!t.practitioner && !!t.encounter && (sp.id === 'ODONTOLOGIA' || !/dent|odont/i.test(t.practitioner + t.practitionerPlural + t.adjective + t.ethicsCode)), `TERMOS-06[${sp.id}]: termos completos e sem "dentista" fora de odontologia`);
  }
  assert(formatCouncilRegistration({ specialty: 'ENDOCRINOLOGIA' }, 'MG', '12345') === 'CRM-MG 12345', 'TERMOS-07: registro formatado com o conselho da área');
  assert(formatCouncilRegistration(undefined, 'SP', '98765') === 'CRO-SP 98765' && formatCouncilRegistration(undefined, 'SP', '') === '', 'TERMOS-08: odontologia mantém CRO-SP; sem número não mostra nada');

  // ---- Persistência (mapeadores) ----
  const prefsDb = mapAppPreferencesToDb({ alertFatorR: true, alertDueDates: true, operationalReminders: true }, 't1');
  assert(!('business_profile' in prefsDb), 'PERSIST-01: sem perfil, a coluna nova nem é enviada (não depende da migration)');
  const saved = mapAppPreferencesToDb({ alertFatorR: true, alertDueDates: true, operationalReminders: true, businessProfile: pj }, 't1');
  assert(saved.business_profile?.receivingMode === 'PJ_ONLY' && saved.business_profile?.specialty === 'DERMATOLOGIA', 'PERSIST-02: perfil é enviado ao banco');
  const back2 = mapDbPreferencesToApp({ business_profile: saved.business_profile });
  assert(back2.businessProfile?.receivingMode === 'PJ_ONLY' && back2.businessProfile?.specialty === 'DERMATOLOGIA', 'PERSIST-03: perfil volta do banco igual');
  assert(mapDbPreferencesToApp({}).businessProfile === undefined, 'PERSIST-04: linha de preferências antiga (sem a coluna) = sem perfil = comportamento de antes');

  console.log('\n🎉 TODOS OS TESTES DO PERFIL DO NEGÓCIO PASSARAM!');
}

runTests();
