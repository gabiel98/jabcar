import 'dotenv/config';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';
import { ambiente } from '../config/ambiente.js';

/**
 * RF061 - cria o usuário de banco que a aplicação deve usar.
 *
 * O critério pede acesso ao banco restrito por papéis. Até aqui o JabCar
 * conectava como root, que pode apagar qualquer base do servidor: uma falha
 * de injeção ou um comando errado em produção não teria nada entre ele e o
 * estrago. O usuário criado aqui só enxerga a base do JabCar e só recebe os
 * quatro comandos que a aplicação realmente executa.
 *
 * DDL fica de fora de propósito. Criar e alterar tabelas é tarefa da
 * migração, que roda separada e com outra credencial; a aplicação em
 * operação nunca precisa disso. Pelo mesmo motivo não há DROP nem GRANT.
 *
 * O script é repetível: rodar de novo apenas confirma as permissões.
 *
 * Uso: npm run usuario-banco
 */

const USUARIO = process.env.DB_APP_USER || 'jabcar_app';
const BASE = ambiente.banco.database;

/* Senha forte gerada aqui quando não vier do ambiente, para ninguém improvisar. */
const senha = process.env.DB_APP_PASSWORD
  || crypto.randomBytes(18).toString('base64url');

async function principal() {
  const conexao = await mysql.createConnection({
    host: ambiente.banco.host,
    port: ambiente.banco.port,
    user: ambiente.banco.user,
    password: ambiente.banco.password,
    multipleStatements: false
  });

  try {
    console.log(`\n  Preparando o usuário "${USUARIO}" para a base "${BASE}".`);

    /* Só os hosts locais: a aplicação roda no mesmo servidor do banco. */
    for (const host of ['localhost', '127.0.0.1']) {
      await conexao.query(
        `CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?`, [USUARIO, host, senha]);
      await conexao.query(
        `ALTER USER ?@? IDENTIFIED BY ?`, [USUARIO, host, senha]);

      /*
       * Os identificadores não aceitam parâmetro, então vão interpolados.
       * O nome do usuário e o da base vêm do .env, não de entrada de
       * usuário final, e ambos são validados abaixo antes de chegar aqui.
       */
      await conexao.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON \`${BASE}\`.* TO '${USUARIO}'@'${host}'`);
      console.log(`    permissões concedidas em ${USUARIO}@${host}`);
    }

    await conexao.query('FLUSH PRIVILEGES');

    console.log('\n  Pronto. Acrescente ao server/.env:\n');
    console.log(`    DB_USER=${USUARIO}`);
    console.log(`    DB_PASSWORD=${senha}\n`);
    console.log('  A migração continua precisando de um usuário com permissão de DDL:');
    console.log('  rode "npm run migrar" antes de trocar as credenciais, ou mantenha');
    console.log('  as credenciais administrativas em um .env separado.\n');
  } finally {
    await conexao.end();
  }
}

/* Nome de base e de usuário entram em SQL sem parâmetro; valida antes. */
const seguro = (texto) => /^[A-Za-z0-9_]+$/.test(texto);
if (!seguro(USUARIO) || !seguro(BASE)) {
  console.error('  Nome de usuário ou de base inválido: use apenas letras, números e _');
  process.exitCode = 1;
} else {
  try {
    await principal();
  } catch (erro) {
    console.error(`\n  Falha ao criar o usuário: ${erro.message}`);
    console.error('  É preciso rodar com uma credencial administrativa do MySQL.\n');
    process.exitCode = 1;
  }
}
