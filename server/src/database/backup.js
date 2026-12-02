/**
 * Cópia diária do banco (RNF005).
 *
 * Faz uma coisa só: gerar a cópia e apagar as mais antigas. É este script
 * que a tarefa agendada chama todo dia, e é dele que decorre o RPO de 24
 * horas declarado no requisito.
 *
 * Está separado da verificação (verificacoes/bloco4/rnf005-backup.js) de
 * propósito. A verificação faz o ciclo inteiro — copia, restaura num banco
 * descartável, confere que o conteúdo voltou íntegro e mede o RTO — e serve
 * para provar, de tempos em tempos, que as cópias prestam. Agendar a
 * verificação para rodar diariamente seria restaurar o banco todo dia sem
 * necessidade, gastando tempo e criando um banco extra a cada madrugada.
 *
 * Backup sem restauração testada é esperança, não é backup; e restauração
 * testada todo dia é desperdício. Daí os dois scripts e as duas cadências.
 *
 * Uso:  npm run backup
 * Destino: a variável JABCAR_BACKUP_DIR, ou a pasta "backups" do projeto.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import { ambiente } from '../config/ambiente.js';


const DESTINO = process.env.JABCAR_BACKUP_DIR
  || path.resolve(process.cwd(), 'backups');

/*
 * Quantas cópias ficam guardadas.
 *
 * Catorze cobre duas semanas, que é o intervalo em que um problema de dados
 * costuma ser notado — um registro apagado por engano raramente aparece no
 * mesmo dia. Guardar indefinidamente encheria o disco e, no dia em que ele
 * enchesse, a cópia daquele dia falharia: o excesso de zelo viraria a
 * ausência de backup.
 */
const MANTER = Number(process.env.JABCAR_BACKUP_MANTER || 14);

const b = ambiente.banco;

function acharPrograma(nome) {
  if (process.platform !== 'win32') return nome;
  for (const pasta of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const alvo = path.join(pasta, `${nome}.exe`);
    if (fs.existsSync(alvo)) return alvo;
  }
  throw new Error(`"${nome}" não encontrado no PATH. `
    + 'Acrescente a pasta bin do banco (no XAMPP, C:\\xampp\\mysql\\bin).');
}

function principal() {
  const inicio = Date.now();
  fs.mkdirSync(DESTINO, { recursive: true });

  const marca = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const arquivo = path.join(DESTINO, `jabcar-${marca}.sql`);

  const dump = spawnSync(acharPrograma('mysqldump'), [
    `--host=${b.host}`, `--port=${b.port}`, `--user=${b.user}`,
    ...(b.password ? [`--password=${b.password}`] : []),
    /*
     * Rotinas, gatilhos e eventos entram na cópia. Sem eles a restauração
     * devolveria as tabelas e perderia o comportamento, e o sistema voltaria
     * parecendo íntegro estando pela metade — o pior tipo de falha de
     * recuperação, porque não se anuncia.
     */
    '--routines', '--triggers', '--events',
    '--single-transaction',   // consistente sem travar a aplicação
    '--default-character-set=utf8mb4',
    b.database
  ], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, shell: false });

  if (dump.status !== 0) {
    console.error(`[${new Date().toISOString()}] FALHA ao gerar a cópia`);
    console.error(dump.stderr?.slice(0, 500));
    process.exit(1);
  }

  fs.writeFileSync(arquivo, dump.stdout, 'utf8');
  const mb = (fs.statSync(arquivo).size / 1024 / 1024).toFixed(2);

  /* Rotação: as mais antigas saem depois que a nova entrou, nunca antes. */
  const copias = fs.readdirSync(DESTINO)
    .filter((n) => /^jabcar-.*\.sql$/.test(n))
    .sort()
    .reverse();
  const removidas = copias.slice(MANTER);
  for (const velha of removidas) fs.unlinkSync(path.join(DESTINO, velha));

  console.log(`[${new Date().toISOString()}] cópia de ${mb} MB em ${arquivo}`
    + ` (${((Date.now() - inicio) / 1000).toFixed(1)}s)`);
  console.log(`  ${copias.length - removidas.length} cópia(s) guardada(s)`
    + `${removidas.length ? `, ${removidas.length} antiga(s) removida(s)` : ''}`);
}

try {
  principal();
} catch (e) {
  console.error(`[${new Date().toISOString()}] FALHA: ${e.message}`);
  process.exit(1);
}
