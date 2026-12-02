/**
 * Dados da própria conta (RF003, RF052, RF054, RF060).
 *
 * Reúne o que cada pessoa altera por conta própria: contato, foto, senha,
 * notificações recebidas e o vínculo com o Telegram. O motorista também
 * declara aqui a própria disponibilidade — documentos obrigatórios, como a
 * habilitação, continuam a cargo da Coordenação.
 */
import { useEffect, useRef, useState } from 'react';
import { BellRing, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { RegrasSenha } from '../components/RegrasSenha.jsx';

import { get, put, post, del, fmtData, fmtDataHora } from '../api.js';
import { usarAuth } from '../auth.jsx';
import { rotuloPerfil } from '../rotulos.js';
import { Button } from '@/components/ui/button';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Acoes, Aviso, BarraFiltros, CampoSelect, CampoTexto, Carregando, Grade, Linha, Modal,
  ParDado, Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';
import { Separator } from '@/components/ui/separator';
import FotoUsuario from '../components/FotoUsuario.jsx';

export default function Perfil() {
  const { usuario, setUsuario } = usarAuth();

  /*
   * Os dados vêm do servidor ao abrir a tela, e não só do contexto.
   *
   * O contexto é carregado uma vez, no login, e não acompanha o que muda
   * depois. Para nome e telefone isso não aparece, porque é a própria
   * pessoa quem altera — mas o endereço de avisos é definido pela gestão, e
   * quem o teve alterado via aqui o valor de quando entrou, não o atual.
   *
   * O contexto continua servindo de valor inicial, para a tela aparecer
   * preenchida de imediato em vez de piscar vazia enquanto a resposta vem.
   */
  const { dados: perfilAtual } = usarDados(() => get('/auth/me'));

  const [f, setF] = useState({
    nome: usuario.nome,
    email: usuario.email,
    email_notificacao: usuario.email_notificacao || '',
    telefone: usuario.telefone || ''
  });

  useEffect(() => {
    if (!perfilAtual) return;
    setF({
      nome: perfilAtual.nome,
      email: perfilAtual.email,
      email_notificacao: perfilAtual.email_notificacao || '',
      telefone: perfilAtual.telefone || ''
    });
    /*
     * O contexto também é atualizado: o cabeçalho mostra o nome e a foto
     * dali, e deixá-lo desatualizado faria a mesma informação aparecer
     * diferente em dois lugares da mesma tela.
     */
    setUsuario((u) => (u ? { ...u, ...perfilAtual } : u));
  }, [perfilAtual, setUsuario]);
  const [foto, setFoto] = useState(usuario.foto || '');
  const [salvandoFoto, setSalvandoFoto] = useState(false);
  const [senhas, setSenhas] = useState({ senha_atual: '', senha_nova: '', confirmar: '' });
  const [msg, setMsg] = useState('');
  const [erro, setErro] = useState('');
  const { dados: notificacoes, recarregar } = usarDados(() => get('/notificacoes'));
  const { dados: frequentes, recarregar: recFreq } = usarDados(() => get('/passageiros-frequentes'));
  const [pf, setPf] = useState({ nome: '', cpf: '', telefone: '', email: '', necessidades: '' });
  const [modalSenha, setModalSenha] = useState(false);
  const blocoNotificacoes = useRef(null);
  const local = useLocation();

  // O sino do cabeçalho leva para /perfil#notificações
  useEffect(() => {
    if (local.hash === '#notificacoes' && blocoNotificacoes.current) {
      blocoNotificacoes.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [local.hash, notificacoes]);

  async function salvarPerfil() {
    setErro('');
    setMsg('');
    try {
      /*
       * Só os campos que esta tela edita são enviados.
       *
       * O endereço de avisos aparece aqui em leitura e é alterado pela
       * gestão; o servidor já o descarta nesta rota, mas mandá-lo assim
       * mesmo faria o código sugerir que ele é editável — e quem lesse
       * depois precisaria ir até o controller para descobrir que não é.
       */
      const u = await put('/auth/perfil', {
        nome: f.nome, email: f.email, telefone: f.telefone
      });
      setUsuario({ ...usuario, ...u });
      setMsg('Dados atualizados com sucesso.');
    } catch (e) { setErro(e.message); }
  }

  /** RF003 - a foto é gravada assim que escolhida, sem depender do botão Salvar. */
  async function salvarFoto(novaFoto) {
    setErro('');
    setMsg('');
    setSalvandoFoto(true);
    const anterior = foto;
    setFoto(novaFoto);
    try {
      const u = await put('/auth/perfil', { foto: novaFoto });
      setUsuario({ ...usuario, ...u });
      setMsg(novaFoto ? 'Foto de perfil atualizada.' : 'Foto de perfil removida.');
    } catch (e) {
      setFoto(anterior);
      setErro(e.message);
    } finally {
      setSalvandoFoto(false);
    }
  }

  async function trocarSenha() {
    setErro('');
    setMsg('');
    try {
      if (senhas.senha_nova !== senhas.confirmar) throw new Error('A confirmação não confere com a nova senha');
      await put('/auth/perfil/senha', { senha_atual: senhas.senha_atual, senha_nova: senhas.senha_nova });
      setSenhas({ senha_atual: '', senha_nova: '', confirmar: '' });
      setModalSenha(false);
      setMsg('Senha alterada com sucesso.');
    } catch (e) { setErro(e.message); }
  }

  const naoLidas = (notificacoes || []).filter((n) => !n.lida).length;

  return (
    <div className="space-y-4">
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>

      <Grade cols={2}>
        <Secao titulo="Meus dados">
          <div className="space-y-3">
            <div className="flex items-center gap-4">
              <FotoUsuario foto={foto} nome={f.nome} aoAlterar={salvarFoto} ocupado={salvandoFoto} />
              <div className="min-w-0">
                <p className="text-sm font-medium">Foto de perfil</p>
                <p className="text-xs text-muted-foreground">
                  Clique na imagem para enviar um arquivo ou tirar a foto pela câmera.
                </p>
              </div>
            </div>
            <Separator />
            <CampoTexto label="Nome completo" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
            {/*
              * O e-mail de acesso aparece, e não se edita aqui.
              *
              * É a credencial de entrada: um engano de digitação deixaria a
              * pessoa sem acesso à própria conta, sem ninguém para notar. A
              * alteração fica com a Administração, pela tela de Usuários,
              * onde há registro de quem mudou o quê.
              */}
            <ParDado label="E-mail de acesso">
              {f.email}
              <p className="mt-1 text-xs text-muted-foreground">
                É com ele que você entra no sistema. Para alterá-lo, procure a Administração.
              </p>
            </ParDado>
            {/*
              * O endereço de avisos aparece aqui, e não se edita aqui.
              *
              * Quem altera é a Coordenação de Transporte ou a Administração,
              * pela tela de Usuários. A razão é de responsabilidade: o aviso
              * de viagem é comunicação institucional, e deixar cada pessoa
              * redirecioná-lo para onde quiser tira da gestão a garantia de
              * que a mensagem chegou a um endereço conhecido.
              *
              * Mostrar o valor continua sendo necessário: sem isso, quem não
              * recebe um aviso não tem como saber se o problema é o endereço
              * cadastrado ou outra coisa.
              */}
            <ParDado label="E-mail para avisos">
              {f.email_notificacao || f.email}
              <p className="mt-1 text-xs text-muted-foreground">
                {f.email_notificacao
                  ? 'Endereço definido pela gestão. Os avisos do sistema chegam aqui, e não no e-mail de acesso.'
                  : 'Os avisos chegam no seu e-mail de acesso. Para receber em outro endereço, peça à Coordenação de Transporte.'}
              </p>
            </ParDado>
            <CampoTexto label="Telefone" mascara="telefone" value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })}
              placeholder="(00) 00000-0000" />
            <ParDado label="Perfil de acesso"><Selo tipo="neutro">{rotuloPerfil(usuario.perfil)}</Selo></ParDado>
            <Button onClick={salvarPerfil}>Salvar alterações</Button>
          </div>
        </Secao>

        <Secao titulo="Segurança da conta">
          <div className="space-y-4">
            <ParDado label="Senha">
              <span className="font-mono tracking-widest">••••••••</span>
            </ParDado>
            <p className="text-sm text-muted-foreground">
              Use uma senha pessoal, com no mínimo 6 caracteres, diferente da senha padrão
              institucional entregue pela administração.
            </p>
            <Button variant="outline" onClick={() => { setErro(''); setModalSenha(true); }}>
              <KeyRound />Alterar senha
            </Button>
          </div>
        </Secao>
      </Grade>

      <AvisosTelegram aoAvisar={setMsg} aoFalhar={setErro} />

      {usuario.perfil === 'MOTORISTA' && (
        <Disponibilidade aoAvisar={setMsg} aoFalhar={setErro} />
      )}

      {usuario.perfil === 'SOLICITANTE' && (
        <Secao titulo="Passageiros frequentes" contador={frequentes?.length}>
          <BarraFiltros>
            <CampoTexto label="Nome" obrigatorio value={pf.nome} onChange={(e) => setPf({ ...pf, nome: e.target.value })} envolucro="w-52" />
            <CampoTexto label="CPF" mascara="cpf" value={pf.cpf} onChange={(e) => setPf({ ...pf, cpf: e.target.value })} envolucro="w-44" />
            <CampoTexto label="Telefone" mascara="telefone" value={pf.telefone} onChange={(e) => setPf({ ...pf, telefone: e.target.value })} envolucro="w-44" />
            <CampoTexto label="E-mail" type="email" value={pf.email} onChange={(e) => setPf({ ...pf, email: e.target.value })} envolucro="w-56" />
            <CampoTexto label="Necessidades especiais" value={pf.necessidades}
              onChange={(e) => setPf({ ...pf, necessidades: e.target.value })} envolucro="w-56" />
            <Button disabled={!pf.nome} onClick={async () => {
              await post('/passageiros-frequentes', pf);
              setPf({ nome: '', cpf: '', telefone: '', email: '', necessidades: '' });
              setMsg('Passageiro adicionado a lista.');
              recFreq();
            }}>
              <Plus />Adicionar
            </Button>
          </BarraFiltros>

          <TabelaSimples
            colunas={['Nome', 'CPF', 'Contato', 'Necessidades', '']}
            dados={frequentes || []}
            vazio="Nenhum passageiro frequente cadastrado."
            renderLinha={(p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.nome}</TableCell>
                <TableCell>{p.cpf || '-'}</TableCell>
                <TableCell>{p.telefone || p.email || '-'}</TableCell>
                <TableCell>{p.necessidades || '-'}</TableCell>
                <TableCell>
                  <Button size="sm" variant="ghost" aria-label={`Remover ${p.nome} dos passageiros frequentes`}
                    onClick={async () => {
                    await del(`/passageiros-frequentes/${p.id}`);
                    recFreq();
                  }}>
                    <Trash2 />
                  </Button>
                </TableCell>
              </TableRow>
            )}
          />
        </Secao>
      )}

      <div ref={blocoNotificacoes} id="notificacoes" className="scroll-mt-20" />
      <Secao
        titulo="Notificações"
        contador={naoLidas}
        acoes={naoLidas > 0 ? (
          <Button variant="outline" size="sm" onClick={async () => { await post('/notificacoes/ler'); recarregar(); }}>
            <BellRing />Marcar todas como lidas
          </Button>
        ) : null}
      >
        {!notificacoes ? <Carregando /> : notificacoes.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma notificação.</p>
        ) : (
          <ul className="divide-y">
            {notificacoes.map((n) => (
              <li key={n.id} className={`flex flex-col gap-1 py-3 sm:flex-row sm:gap-3 ${n.lida ? 'opacity-60' : ''}`}>
                <span className="whitespace-nowrap text-xs text-muted-foreground">{fmtDataHora(n.criado_em)}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {n.titulo}
                    {!n.lida && <Selo tipo="pendente" className="ml-2">Nova</Selo>}
                  </p>
                  <p className="text-sm text-muted-foreground">{n.mensagem}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Secao>

      <ModalSenha
        aberto={modalSenha}
        aoFechar={() => setModalSenha(false)}
        senhas={senhas}
        setSenhas={setSenhas}
        aoConfirmar={trocarSenha}
        erro={erro}
        limparErro={() => setErro('')}
      />
    </div>
  );
}

/**
 * RF060 - vínculo da conta do Telegram.
 *
 * O bot não consegue procurar ninguém: ele só responde a quem falou com ele
 * primeiro, e é dessa conversa que sai o número do chat. Por isso o vínculo
 * é feito pela própria pessoa, e não pela Coordenação — ela teria como
 * cadastrar o número, mas não como obtê-lo.
 */
function AvisosTelegram({ aoAvisar, aoFalhar }) {
  const { dados, recarregar } = usarDados(() => get('/auth/me'));
  const [chatId, setChatId] = useState('');
  const [ocupado, setOcupado] = useState(false);
  /* null = ainda não procurou; [] = procurou e não achou nada. */
  const [conversas, setConversas] = useState(null);

  useEffect(() => {
    if (dados) setChatId(dados.telegram_chat_id || '');
  }, [dados]);

  if (!dados) return null;
  const vinculado = Boolean(dados.telegram_chat_id);

  async function procurar() {
    aoFalhar(''); aoAvisar(''); setOcupado(true);
    try {
      const r = await get('/auth/perfil/telegram/conversas');
      if (!r.ok) { aoFalhar(r.erro); setConversas(null); }
      else setConversas(r.conversas);
    } catch (e) { aoFalhar(e.message); }
    finally { setOcupado(false); }
  }

  async function salvar(valor) {
    aoFalhar(''); aoAvisar(''); setOcupado(true);
    try {
      const r = await put('/auth/perfil/telegram', { telegram_chat_id: valor });
      aoAvisar(valor
        ? `Telegram vinculado. Você deve ter recebido uma mensagem de confirmação.${
          r?.aviso ? ` ${r.aviso}` : ''}`
        : 'Telegram desvinculado. Os avisos continuam aparecendo aqui no sistema.');
      recarregar();
    } catch (e) { aoFalhar(e.message); }
    finally { setOcupado(false); }
  }

  return (
    <Secao titulo="Avisos pelo Telegram"
      descricao="Receba lembretes de viagem no celular, além das notificações desta tela.">
      <div className="space-y-4">
        {vinculado ? (
          <>
            <ParDado label="Situação">
              <Selo tipo="aprovada">Vinculado</Selo>
            </ParDado>
            <p className="text-sm text-muted-foreground">
              Os avisos de viagem chegam no seu Telegram. Para parar de recebê-los, desvincule
              abaixo — eles continuam aparecendo aqui no sistema.
            </p>
            <Button variant="outline" disabled={ocupado} onClick={() => salvar('')}>
              Desvincular
            </Button>
          </>
        ) : (
          <>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Abra o Telegram e procure o bot do JabCar.</li>
              <li>Envie <span className="font-mono">/start</span> para ele.</li>
              <li>Volte aqui e clique em <em>Procurar minha conversa</em>.</li>
            </ol>

            <Acoes>
              <Button variant="outline" disabled={ocupado} onClick={procurar}>
                {ocupado ? 'Procurando...' : 'Procurar minha conversa'}
              </Button>
            </Acoes>

            {/*
              * A lista é o caminho normal. O campo manual existe para quando a
              * conversa é antiga demais: o Telegram guarda as mensagens
              * recentes por cerca de um dia, e depois disso ela some da busca.
              */}
            {conversas !== null && (
              conversas.length ? (
                <div className="space-y-2">
                  <p className="text-sm font-medium">Conversas encontradas</p>
                  {conversas.map((c) => (
                    <div key={c.chat_id}
                      className="flex items-center justify-between rounded-md border px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{c.nome || 'Sem nome'}</p>
                        <p className="text-xs text-muted-foreground">
                          {c.usuario ? `${c.usuario} · ` : ''}chat {c.chat_id}
                        </p>
                        {/*
                          * O vínculo existente aparece em vez de a conversa
                          * sumir da lista. Escondê-la deixava a tela dizendo
                          * que nada foi encontrado, sem caminho de saída.
                          */}
                        {c.vinculadoA && (
                          <p className="mt-0.5 text-xs text-warning">
                            Já vinculado à conta de {c.vinculadoA}. Se escolher, os avisos das
                            duas contas chegarão neste mesmo Telegram.
                          </p>
                        )}
                      </div>
                      <Button size="sm" variant={c.vinculadoA ? 'outline' : 'default'}
                        disabled={ocupado} onClick={() => salvar(c.chat_id)}>
                        É esta
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <Aviso tipo="warning">
                  Nenhuma conversa nova encontrada. Envie <span className="font-mono">/start</span>{' '}
                  ao bot e procure de novo. Se já faz mais de um dia, mande qualquer mensagem
                  para ele antes.
                </Aviso>
              )
            )}

            <Separator />
            <Linha>
              <CampoTexto label="Ou informe o número do chat" value={chatId} envolucro="w-56"
                onChange={(e) => setChatId(e.target.value)}
                placeholder="Ex.: 123456789"
                ajuda="Só precisa disto se a busca acima não encontrar a conversa." />
            </Linha>
            <Button variant="secondary" disabled={!chatId.trim() || ocupado}
              onClick={() => salvar(chatId.trim())}>
              {ocupado ? 'Verificando...' : 'Vincular este número'}
            </Button>
          </>
        )}
      </div>
    </Secao>
  );
}

/**
 * RF052 - disponibilidade declarada pelo motorista.
 *
 * A CNH aparece aqui para consulta, não para edição: documento obrigatório
 * passa pela Coordenação, conforme o critério do requisito. O que o motorista
 * controla é se está disponível e, quando não está, até quando.
 */
function Disponibilidade({ aoAvisar, aoFalhar }) {
  const { dados, recarregar } = usarDados(() => get('/auth/me'));
  const [f, setF] = useState(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!dados) return;
    setF({
      disponivel: dados.disponivel !== 0,
      indisponivel_de: (dados.indisponivel_de || '').slice(0, 10),
      indisponivel_ate: (dados.indisponivel_ate || '').slice(0, 10)
    });
  }, [dados]);

  if (!dados || !f) return <Secao titulo="Minha disponibilidade"><Carregando /></Secao>;

  const vencida = dados.validade_cnh && dados.validade_cnh.slice(0, 10) < new Date().toISOString().slice(0, 10);

  async function salvar() {
    aoFalhar('');
    aoAvisar('');
    setSalvando(true);
    try {
      await put('/auth/perfil/disponibilidade', f);
      aoAvisar(f.disponivel
        ? 'Você está marcado como disponível para a escala.'
        : 'Afastamento registrado. A Coordenação não vai escalar você nesse período.');
      recarregar();
    } catch (e) { aoFalhar(e.message); } finally { setSalvando(false); }
  }

  return (
    <Secao titulo="Minha disponibilidade"
      descricao="A Coordenação usa esta informação ao montar a escala de viagens.">
      <div className="space-y-4">
        <Grade cols={3}>
          <ParDado label="CNH">{dados.cnh || '-'}</ParDado>
          <ParDado label="Categoria">{dados.categoria_cnh || '-'}</ParDado>
          <ParDado label="Validade">
            {dados.validade_cnh
              ? <Selo tipo={vencida ? 'reprovada' : 'aprovada'}>{fmtData(dados.validade_cnh)}</Selo>
              : '-'}
          </ParDado>
        </Grade>
        <p className="text-xs text-muted-foreground">
          Habilitação e validade são alteradas pela Coordenação. Procure-a se algum dado estiver errado.
        </p>

        <Separator />

        <CampoSelect label="Estou" envolucro="w-56"
          value={f.disponivel ? 'sim' : 'nao'}
          onChange={(v) => setF({ ...f, disponivel: v === 'sim' })}
          opcoes={[
            { valor: 'sim', texto: 'Disponível para viagens' },
            { valor: 'nao', texto: 'Afastado / indisponível' }
          ]} />

        {!f.disponivel && (
          <Linha cols={2}>
            <CampoTexto label="Afastado de" obrigatorio type="date" value={f.indisponivel_de}
              onChange={(e) => setF({ ...f, indisponivel_de: e.target.value })} />
            <CampoTexto label="Até" obrigatorio type="date" value={f.indisponivel_ate}
              onChange={(e) => setF({ ...f, indisponivel_ate: e.target.value })}
              ajuda={f.indisponivel_de && f.indisponivel_ate && f.indisponivel_ate < f.indisponivel_de
                ? 'A data final não pode ser anterior à inicial' : undefined} />
          </Linha>
        )}

        <Button onClick={salvar} disabled={salvando}>
          {salvando ? 'Salvando...' : 'Salvar disponibilidade'}
        </Button>
      </div>
    </Secao>
  );
}

/** RF003 - troca de senha pelo próprio usuário, em janela. */
function ModalSenha({ aberto, aoFechar, senhas, setSenhas, aoConfirmar, erro, limparErro }) {
  /* RNF007 - o mínimo só habilita o botão; a política completa é do servidor. */
  const curta = senhas.senha_nova.length > 0 && senhas.senha_nova.length < 8;
  const divergente = senhas.confirmar.length > 0 && senhas.senha_nova !== senhas.confirmar;
  const repetida = senhas.senha_nova.length > 0 && senhas.senha_nova === senhas.senha_atual;
  const podeEnviar = senhas.senha_atual && senhas.senha_nova.length >= 8 && !divergente && !repetida;

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Alterar senha"
      descricao="Informe a senha atual e escolha uma nova."
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button onClick={aoConfirmar} disabled={!podeEnviar}>
            <KeyRound />Salvar nova senha
          </Button>
        </>
      }
    >
      <Aviso tipo="destructive" aoFechar={limparErro}>{erro}</Aviso>

      <CampoTexto label="Senha atual" obrigatorio type="password" autoComplete="current-password"
        value={senhas.senha_atual}
        onChange={(e) => setSenhas({ ...senhas, senha_atual: e.target.value })} />
      <CampoTexto label="Nova senha" obrigatorio type="password" autoComplete="new-password"
        value={senhas.senha_nova}
        onChange={(e) => setSenhas({ ...senhas, senha_nova: e.target.value })}
        ajuda={curta ? 'A senha deve ter ao menos 8 caracteres'
          : repetida ? 'A nova senha precisa ser diferente da atual'
          : undefined} />
      <RegrasSenha className="-mt-1" />
      <CampoTexto label="Confirmar nova senha" obrigatorio type="password" autoComplete="new-password"
        value={senhas.confirmar}
        onChange={(e) => setSenhas({ ...senhas, confirmar: e.target.value })}
        ajuda={divergente ? 'A confirmação não confere com a nova senha' : undefined} />
    </Modal>
  );
}
