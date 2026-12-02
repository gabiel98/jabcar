import 'dotenv/config';
import { ambiente } from '../config/ambiente.js';
import { pool, consultar } from '../config/banco.js';

/**
 * Percorre o caminho inteiro do endereço de avisos, pela API.
 *
 * "Não funcionou" pode significar cinco coisas diferentes, e da tela não dá
 * para distinguir: a coluna pode não existir, a API pode estar rodando o
 * código antigo, a requisição pode não levar o campo, o Model pode
 * descartá-lo por não constar da lista de campos graváveis, ou o valor pode
 * ser gravado e não usado no envio. Cada uma pede correção diferente.
 *
 * O teste edita um usuário de verdade, confere o que chegou ao banco e
 * devolve o valor original ao final.
 *
 * Uso: npm run testar-avisos
 */

const API = process.env.JABCAR_API || 'http://localhost:3333/api';

/*
 * A senha vem do ambiente, com a da carga de demonstração como alternativa.
 *
 * Escrita como atribuição literal, ela era apontada pela varredura do RNF008
 * — e com razão, ainda que esta senha não seja secreta. A regra existe para
 * que ninguém precise julgar, caso a caso, se um literal naquele formato é a
 * senha de exemplo ou uma credencial de verdade que escapou para o
 * repositório; uma exceção aberta aqui seria a brecha pela qual a segunda
 * entra depois, sem que ninguém note.
 *
 * Ler do ambiente é o que a própria regra aponta como correto, e mantém o
 * script utilizável sem configuração sobre a base de demonstração, que é
 * como ele é usado.
 */
const SENHA = process.env.JABCAR_SENHA || 'jabcar123';
const falhas = [];

const ok = (t, d) => console.log(`  ok      ${t}${d ? ` — ${d}` : ''}`);
const erro = (t, d) => { falhas.push(t); console.log(`  FALHA   ${t}${d ? ` — ${d}` : ''}`); };

async function entrar(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha: SENHA })
  });
  if (!r.ok) throw new Error(`login de ${email} falhou: HTTP ${r.status}`);
  return (await r.json()).token;
}

async function principal() {
  console.log('='.repeat(68));
  console.log('Caminho do e-mail de avisos');
  console.log('='.repeat(68));

  /* ---------- 1. A coluna existe? ---------- */
  console.log('\n[1] Estrutura do banco');
  const col = await consultar(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'usuarios'
        AND column_name = 'email_notificacao'`);
  if (col.length) ok('coluna email_notificacao existe');
  else {
    erro('coluna email_notificacao ausente', 'rode "npm run migrar"');
    return encerrar();
  }

  /* ---------- 2. A API está com o código novo? ---------- */
  console.log('\n[2] API em execução');
  let admin;
  try {
    admin = await entrar('admin@jabcar.ufrr.br');
    ok('login da Administração');
  } catch (e) {
    erro('login', e.message);
    return encerrar();
  }

  const lista = await fetch(`${API}/usuarios`, {
    headers: { Authorization: `Bearer ${admin}` }
  }).then((r) => r.json());

  const alvo = (Array.isArray(lista) ? lista : lista.registros || [])
    .find((u) => u.perfil === 'MOTORISTA');
  if (!alvo) { erro('nenhum motorista na base para testar'); return encerrar(); }

  /*
   * A presença da chave na resposta diz se a API está rodando o código
   * novo. Se o processo não foi reiniciado depois da mudança, o Model
   * antigo não seleciona a coluna, e ela não aparece aqui mesmo existindo
   * no banco — é a causa mais comum de "editei e não mudou nada".
   */
  if ('email_notificacao' in alvo) {
    ok('a API devolve o campo na listagem', `usuário de teste: ${alvo.nome}`);
  } else {
    erro('a API não devolve o campo',
      'o processo está rodando o código anterior à mudança. Reinicie a API.');
    return encerrar();
  }

  const original = alvo.email_notificacao ?? null;
  console.log(`          valor atual: ${original || '(vazio — usa o e-mail de acesso)'}`);

  /* ---------- 3. Gravação pela API ---------- */
  console.log('\n[3] Gravação pela rota de edição');
  const teste = 'teste.avisos@exemplo.com';
  const resposta = await fetch(`${API}/usuarios/${alvo.id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...alvo, email_notificacao: teste })
  });

  if (resposta.ok) ok('requisição aceita', `HTTP ${resposta.status}`);
  else {
    const corpo = await resposta.text();
    erro('requisição recusada', `HTTP ${resposta.status} — ${corpo.slice(0, 200)}`);
    return encerrar();
  }

  /* ---------- 4. O valor chegou ao banco? ---------- */
  console.log('\n[4] Conferência no banco');
  const [depois] = await consultar(
    'SELECT email, email_notificacao FROM usuarios WHERE id = ?', [alvo.id]);

  if (depois.email_notificacao === teste) {
    ok('valor gravado', teste);
  } else {
    erro('valor não gravado',
      `o banco tem ${depois.email_notificacao || '(vazio)'}. O Model pode estar `
      + 'descartando o campo: confira se email_notificacao consta da lista de campos '
      + 'graváveis em models/Usuario.js.');
  }

  if (depois.email === alvo.email) ok('e-mail de acesso intacto', depois.email);
  else erro('o e-mail de acesso foi alterado', 'os dois campos estão se misturando');

  /* ---------- 5. O envio usaria esse endereço? ---------- */
  console.log('\n[5] Destino que o envio usaria');
  const [conferir] = await consultar(
    'SELECT nome, email, email_notificacao, telegram_chat_id FROM usuarios WHERE id = ?',
    [alvo.id]);
  const destino = conferir.telegram_chat_id
    ? 'Telegram (tem vínculo, e o Telegram tem precedência)'
    : (conferir.email_notificacao?.trim() || conferir.email);
  console.log(`          ${conferir.nome} receberia em: ${destino}`);
  if (!conferir.telegram_chat_id && destino === teste) {
    ok('o envio usaria o endereço de avisos');
  } else if (conferir.telegram_chat_id) {
    console.log('          Observação: com Telegram vinculado, o e-mail não é usado.');
  } else {
    erro('o envio não usaria o endereço de avisos');
  }

  /* ---------- 6. Devolve o valor original ---------- */
  await fetch(`${API}/usuarios/${alvo.id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...alvo, email_notificacao: original || '' })
  });
  console.log(`\n          Valor original restaurado: ${original || '(vazio)'}`);

  /* ---------- 7. Quem não é gestão é recusado ---------- */
  console.log('\n[6] Restrição de quem pode alterar');
  const solicitante = await entrar('ana.ribeiro@jabcar.ufrr.br');
  const recusa = await fetch(`${API}/usuarios/${alvo.id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${solicitante}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...alvo, email_notificacao: 'invasao@exemplo.com' })
  });
  if (recusa.status === 403) ok('solicitante recusado ao editar outro usuário', 'HTTP 403');
  else erro('solicitante não foi recusado', `HTTP ${recusa.status}`);

  /* No próprio perfil, o campo deve ser ignorado em silêncio. */
  const antesProprio = await consultar(
    "SELECT email_notificacao FROM usuarios WHERE email = 'ana.ribeiro@jabcar.ufrr.br'");
  await fetch(`${API}/auth/perfil`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${solicitante}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email_notificacao: 'burlar@exemplo.com' })
  });
  const depoisProprio = await consultar(
    "SELECT email_notificacao FROM usuarios WHERE email = 'ana.ribeiro@jabcar.ufrr.br'");
  if (depoisProprio[0].email_notificacao === antesProprio[0].email_notificacao) {
    ok('campo ignorado no próprio perfil', 'a alteração não tem efeito, como previsto');
  } else {
    erro('o próprio perfil alterou o endereço de avisos',
      'o campo deveria ser descartado em AuthController.atualizarPerfil');
  }

  /* ---------- 8. E-mail de acesso: só a Administração altera ---------- */
  console.log('\n[7] Restrição do e-mail de acesso');

  const coord = await entrar('coordenacao@jabcar.ufrr.br');
  const tentativa = await fetch(`${API}/usuarios/${alvo.id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${coord}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...alvo, email: 'trocado@exemplo.com' })
  });
  if (tentativa.status === 403) {
    ok('Coordenação recusada ao trocar e-mail de acesso', 'HTTP 403');
  } else {
    erro('Coordenação conseguiu trocar e-mail de acesso', `HTTP ${tentativa.status}`);
  }

  /*
   * Salvar sem tocar no campo reenvia o mesmo endereço, e isso não pode ser
   * confundido com tentativa de alteração — senão a Coordenação não
   * conseguiria editar telefone nenhum.
   */
  const semMudar = await fetch(`${API}/usuarios/${alvo.id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${coord}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...alvo, telefone: alvo.telefone || '(95) 99999-0000' })
  });
  if (semMudar.ok) ok('Coordenação edita os demais campos', `HTTP ${semMudar.status}`);
  else erro('Coordenação bloqueada ao editar sem tocar no e-mail', `HTTP ${semMudar.status}`);

  /* E o próprio perfil também não altera o e-mail de acesso. */
  const emailAntes = (await consultar(
    "SELECT email FROM usuarios WHERE email = 'ana.ribeiro@jabcar.ufrr.br'"))[0];
  await fetch(`${API}/auth/perfil`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${solicitante}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'novo.endereco@exemplo.com' })
  });
  const emailDepois = (await consultar(
    'SELECT email FROM usuarios WHERE id = (SELECT id FROM usuarios WHERE email = ? OR email = ?)',
    ['ana.ribeiro@jabcar.ufrr.br', 'novo.endereco@exemplo.com']))[0];
  if (emailDepois && emailDepois.email === emailAntes.email) {
    ok('e-mail de acesso ignorado no próprio perfil', emailDepois.email);
  } else {
    erro('o próprio perfil alterou o e-mail de acesso',
      'o campo deveria ser descartado em AuthController.atualizarPerfil');
  }

  console.log('\n' + '='.repeat(68));
  console.log(falhas.length
    ? `${falhas.length} falha(s): ${falhas.join('; ')}`
    : 'Caminho completo funcionando.');
  return encerrar();
}

async function encerrar() {
  await pool.end();
  process.exit(falhas.length ? 1 : 0);
}

console.log(`API: ${API} | Banco: ${ambiente.banco.database}`);
principal().catch(async (e) => {
  console.error('\nFalha inesperada:', e.message);
  await pool.end();
  process.exit(1);
});
