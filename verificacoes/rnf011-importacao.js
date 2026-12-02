import path from 'node:path';
import { contaDe, SENHA } from './contas.js';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

/**
 * RNF011 — Capacidade de importação de dados.
 *
 * O requisito declara suporte a arquivos de até 10 MB e 10.000 registros por
 * importação, com validação e relatório de erros.
 *
 * Um número declarado em documento não vale nada sem ser exercitado: só ao
 * enviar 10.000 linhas de verdade é que aparecem o limite do corpo da
 * requisição, o tempo de processamento e o comportamento da validação em
 * escala. Este script envia a carga no limite, acima dele e com erros
 * deliberados, e mede o que acontece.
 *
 * Os registros criados são removidos ao final, para a base de demonstração
 * não ficar com dez mil abastecimentos de teste.
 *
 * Exige a API no ar. Uso: node verificacoes/rnf011-importacao.js
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(RAIZ, 'server', '.env') });

const API = `http://localhost:${process.env.PORT || 3333}/api`;
const LIMITE_DECLARADO = 10000;

const problemas = [];
const ok = (t) => console.log(`    [ok]    ${t}`);
const falha = (t) => { console.log(`    [FALHA] ${t}`); problemas.push(t); };
const nota = (t) => console.log(`            ${t}`);

async function entrar() {
  const resposta = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: contaDe('DESENVOLVEDOR'), senha: SENHA })
  });
  if (!resposta.ok) throw new Error(`login falhou com status ${resposta.status}`);
  return (await resposta.json()).token;
}

async function importar(token, tipo, linhas) {
  const inicio = Date.now();
  const resposta = await fetch(`${API}/importar/${tipo}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ linhas })
  });
  let corpo = null;
  try { corpo = await resposta.json(); } catch { /* resposta sem JSON */ }
  return { status: resposta.status, corpo, ms: Date.now() - inicio };
}

/* Gera abastecimentos válidos, variando o odômetro para parecerem reais. */
const gerar = (quantidade, placa) =>
  Array.from({ length: quantidade }, (_, i) => ({
    placa,
    data: '2026-02-10',
    litros: 40 + (i % 10),
    preco_litro: 6.19,
    km: 500000 + i
  }));

console.log('\n  RNF011 — Capacidade de importação de dados');
console.log('  ' + '-'.repeat(64));

let token;
try {
  token = await entrar();

  const veiculos = await (await fetch(`${API}/veiculos`, {
    headers: { Authorization: `Bearer ${token}` }
  })).json();
  const placa = veiculos.find((v) => v.ativo)?.placa;
  if (!placa) throw new Error('nenhum veículo ativo na base para receber a importação');

  /* ---- 1. tamanho do arquivo ---- */
  console.log('\n  1. Tamanho da carga');
  const dezMil = gerar(LIMITE_DECLARADO, placa);
  const bytes = Buffer.byteLength(JSON.stringify({ linhas: dezMil }), 'utf8');
  const mb = (bytes / 1024 / 1024).toFixed(2);
  nota(`${LIMITE_DECLARADO} registros ocupam ${mb} MB no formato enviado pela tela`);
  nota('o servidor aceita corpo de até 12 MB, acima do limite de 10 MB declarado');

  /* ---- 2. importação no limite ---- */
  console.log('\n  2. Importação no limite declarado');
  const noLimite = await importar(token, 'abastecimentos', dezMil);

  if (noLimite.status !== 200) {
    falha(`a importação de ${LIMITE_DECLARADO} registros devolveu status ${noLimite.status}`);
    if (noLimite.corpo?.erro) nota(noLimite.corpo.erro);
  } else if (noLimite.corpo.importados !== LIMITE_DECLARADO) {
    falha(`${noLimite.corpo.importados} de ${LIMITE_DECLARADO} registros importados`);
  } else {
    ok(`${noLimite.corpo.importados} registros importados em ${(noLimite.ms / 1000).toFixed(1)} s`);
    nota(`média de ${(noLimite.ms / LIMITE_DECLARADO).toFixed(2)} ms por registro`);
  }

  /* ---- 3. acima do limite ---- */
  console.log('\n  3. Recusa acima do limite');
  const acima = await importar(token, 'abastecimentos', gerar(LIMITE_DECLARADO + 1, placa));
  if (acima.status === 400 && /10.?000|limite/i.test(acima.corpo?.erro || '')) {
    ok(`${LIMITE_DECLARADO + 1} registros recusados: "${acima.corpo.erro}"`);
  } else {
    falha(`esperava recusa acima de ${LIMITE_DECLARADO}, veio status ${acima.status}`);
  }

  /* ---- 4. validação e relatório de erros ---- */
  console.log('\n  4. Validação e relatório de erros');
  const comErros = [
    { placa, data: '2026-02-11', litros: 40, preco_litro: 6.19, km: 600001 },
    { placa: 'XXX0000', data: '2026-02-11', litros: 40, preco_litro: 6.19, km: 600002 },
    { placa, litros: 40, preco_litro: 6.19, km: 600003 },
    { placa, data: '2026-02-11', preco_litro: 6.19, km: 600004 },
    { placa, data: '2026-02-11', litros: 45, preco_litro: 6.19, km: 600005 }
  ];
  const misto = await importar(token, 'abastecimentos', comErros);

  if (misto.status !== 200) {
    falha(`a importação com erros devolveu status ${misto.status}`);
  } else {
    const { importados, erros } = misto.corpo;
    if (importados === 2 && erros.length === 3) {
      ok(`${importados} linha(s) válida(s) importada(s) e ${erros.length} recusada(s)`);
      nota('as linhas boas entram mesmo com erros no mesmo arquivo');
      for (const e of erros) nota(`linha ${e.linha}: ${e.erro}`);
    } else {
      falha(`esperava 2 importadas e 3 com erro, veio ${importados} e ${erros.length}`);
      for (const e of erros) nota(`linha ${e.linha}: ${e.erro}`);
    }
  }

  /* ---- 5. tipo inválido ---- */
  console.log('\n  5. Tipo de importação inválido');
  const tipoErrado = await importar(token, 'veiculos', [{ placa }]);
  if (tipoErrado.status === 400) ok(`recusado: "${tipoErrado.corpo.erro}"`);
  else falha(`esperava recusa para tipo inválido, veio status ${tipoErrado.status}`);

  /* ---- limpeza ---- */
  console.log('\n  6. Limpeza dos registros de teste');
  const todos = await (await fetch(`${API}/abastecimentos`, {
    headers: { Authorization: `Bearer ${token}` }
  })).json();
  const lista = todos.registros || todos;
  const criados = lista.filter((a) => a.km >= 500000);

  let removidos = 0;
  for (const a of criados) {
    const r = await fetch(`${API}/abastecimentos/${a.id}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${token}` }
    });
    if (r.ok) removidos += 1;
  }
  nota(`${removidos} registro(s) de teste removido(s) da base`);
  if (removidos < criados.length) {
    falha(`${criados.length - removidos} registro(s) de teste não puderam ser removidos`);
  }

  console.log('\n  ' + '-'.repeat(64));
  if (problemas.length) {
    console.log(`  Resultado: ${problemas.length} problema(s) encontrado(s).\n`);
    process.exitCode = 1;
  } else {
    console.log('  Resultado: a capacidade declarada se confirma na execução.\n');
  }
} catch (erro) {
  console.error(`\n  Falha ao executar: ${erro.message}`);
  console.error('  A API precisa estar no ar para esta verificação.\n');
  process.exitCode = 1;
}
