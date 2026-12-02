import mysql from 'mysql2/promise';
import { ambiente } from './ambiente.js';

/**
 * Camada de infraestrutura de dados (MVC - Model).
 * Mantem um pool de conexões reutilizado por toda a aplicação.
 *
 * O driver mysql2 atende tanto MySQL quanto MariaDB; o desenvolvimento e os
 * testes de carga foram feitos sobre MariaDB 10.4.32, distribuído pelo XAMPP.
 */
export const pool = mysql.createPool({
  ...ambiente.banco,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true,
  timezone: 'local',
  charset: 'utf8mb4_general_ci'
});

/** Executa um comando e devolve todas as linhas. */
export async function consultar(sql, parametros = []) {
  const [linhas] = await pool.query(sql, parametros);
  return linhas;
}

/** Executa um comando e devolve apenas a primeira linha (ou null). */
export async function consultarUm(sql, parametros = []) {
  const linhas = await consultar(sql, parametros);
  return linhas[0] ?? null;
}

/** Executa INSERT/UPDATE/DELETE e devolve { insertId, affectedRows }. */
export async function executar(sql, parametros = []) {
  const [resultado] = await pool.query(sql, parametros);
  return { insertId: resultado.insertId, affectedRows: resultado.affectedRows };
}

/** Executa varias operações dentro de uma transação. */
export async function transacao(callback) {
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    const resultado = await callback(conexao);
    await conexao.commit();
    return resultado;
  } catch (erro) {
    await conexao.rollback();
    throw erro;
  } finally {
    conexao.release();
  }
}

/** Verifica se o banco está acessível. Usado na inicialização. */
export async function testarConexao() {
  const conexao = await pool.getConnection();
  await conexao.ping();
  conexao.release();
}
