import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Executa em sequência as verificações automatizadas dos requisitos não
 * funcionais e resume o resultado.
 *
 * Cada script é independente e pode ser rodado sozinho; este apenas reúne a
 * execução para quem quer o quadro inteiro de uma vez, como antes de uma
 * entrega ou de uma apresentação.
 *
 * O código de saída acompanha o conjunto: diferente de zero se qualquer
 * verificação falhar, o que permite usá-lo em integração contínua.
 *
 * Uso: npm run rnf
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url));

const VERIFICACOES = [
  { arquivo: 'rnf007-autorizacao.js', nome: 'RNF007 — Autenticação e autorização', api: true },
  { arquivo: 'rnf008-criptografia.js', nome: 'RNF008 — Criptografia', api: false },
  { arquivo: 'rnf009-arquitetura.js', nome: 'RNF009 — Código limpo e documentado', api: false },
  { arquivo: 'rnf011-importacao.js', nome: 'RNF011 — Capacidade de importação', api: true }
];

const executar = (arquivo) => new Promise((resolve) => {
  const processo = spawn(process.execPath, [path.join(AQUI, arquivo)], { stdio: 'inherit' });
  processo.on('close', (codigo) => resolve(codigo === 0));
});

console.log('\n'.padEnd(2) + '='.repeat(70));
console.log('  JabCar — verificação automatizada dos requisitos não funcionais');
console.log('  ' + '='.repeat(68));
console.log('\n  As verificações marcadas abaixo precisam da API no ar:');
for (const v of VERIFICACOES.filter((x) => x.api)) console.log(`    - ${v.nome}`);

const resultados = [];
for (const v of VERIFICACOES) {
  resultados.push({ nome: v.nome, passou: await executar(v.arquivo) });
}

console.log('\n  ' + '='.repeat(68));
console.log('  Resumo');
console.log('  ' + '='.repeat(68));
for (const r of resultados) {
  console.log(`    ${r.passou ? '[conforme]   ' : '[pendências] '} ${r.nome}`);
}

const falharam = resultados.filter((r) => !r.passou).length;
console.log('\n  ' + (falharam
  ? `${falharam} de ${resultados.length} verificação(ões) com pendências.`
  : `As ${resultados.length} verificações passaram.`) + '\n');

process.exitCode = falharam ? 1 : 0;
