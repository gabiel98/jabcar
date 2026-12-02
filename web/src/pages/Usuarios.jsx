import { useState } from 'react';
import { KeyRound, Link2, Plus, X } from 'lucide-react';

import { get, post, put, fmtData, fmtDataHora } from '../api.js';
import { usarAuth } from '../auth.jsx';
import { rotuloPerfilCurto } from '../rotulos.js';
import Avatar from '../components/Avatar.jsx';
import { Button } from '@/components/ui/button';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Acoes, Aviso, BarraFiltros, Bloco, CampoSelect, CampoTexto, Carregando,
  Linha, Modal, ParDado, Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';

export const SENHA_PADRAO = 'Ufrr@2026';

const rotuloPerfil = (valor) => PERFIS.find((p) => p.valor === valor)?.texto || valor;

/*
 * As categorias da CNH são siglas e vão para a tela como estão.
 *
 * Informadas apenas pelo código, o select as trataria como palavra e "AB"
 * viraria "Ab". O par valor/texto evita isso sem exceção no componente.
 */
const CATEGORIAS_CNH = ['A', 'B', 'AB', 'C', 'D', 'E', 'AD', 'AE']
  .map((c) => ({ valor: c, texto: c }));

const PERFIS = [
  { valor: 'SOLICITANTE', texto: 'Solicitante de veículo' },
  { valor: 'MOTORISTA', texto: 'Motorista' },
  { valor: 'COORDENACAO', texto: 'Coordenação de Transporte' },
  { valor: 'ADMIN', texto: 'Administrador da Coordenação' },
  { valor: 'DESENVOLVEDOR', texto: 'Desenvolvimento e testes' }
];

export default function Usuarios() {
  const { ehAdmin } = usarAuth();
  const [perfil, setPerfil] = useState('');
  const { dados, erro, recarregar } = usarDados(() => get(`/usuarios${perfil ? `?perfil=${perfil}` : ''}`), [perfil]);
  const [editando, setEditando] = useState(null);
  const [convite, setConvite] = useState(false);
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState('');
  const [msg, setMsg] = useState('');

  /* Poucas dezenas de usuários: o recorte roda no cliente, sobre a lista já carregada. */
  const visiveis = (dados || []).filter((u) => {
    const termo = busca.trim().toLowerCase();
    if (termo && ![u.nome, u.email, u.telefone, u.cnh]
      .some((c) => String(c || '').toLowerCase().includes(termo))) return false;
    if (situacao === 'ativo' && !u.ativo) return false;
    if (situacao === 'inativo' && u.ativo) return false;
    return true;
  });
  const temFiltro = !!(perfil || busca || situacao);

  return (
    <div className="space-y-4">
      <BarraFiltros>
        <CampoTexto label="Busca livre" value={busca} onChange={(e) => setBusca(e.target.value)}
          envolucro="w-64" placeholder="Procure pelo nome, e-mail, telefone ou CNH" />
        <CampoSelect label="Perfil" opcoes={PERFIS} vazio="Todos" value={perfil} onChange={setPerfil} envolucro="w-56" />
        <CampoSelect label="Situação" value={situacao} onChange={setSituacao} placeholder="Todas" envolucro="w-40"
          opcoes={[{ valor: 'ativo', texto: 'Ativo' }, { valor: 'inativo', texto: 'Inativo' }]} />
        {temFiltro && (
          <Button variant="ghost" size="sm" className="self-end"
            onClick={() => { setPerfil(''); setBusca(''); setSituacao(''); }}>
            <X />Limpar filtros
          </Button>
        )}
        {dados && (
          <p className="self-end pb-2 text-sm text-muted-foreground">
            {visiveis.length} de {dados.length} usuário{dados.length === 1 ? '' : 's'}
          </p>
        )}
        <div className="flex-1" />
        <Button variant="outline" onClick={() => setConvite(true)}><Link2 />Gerar link de cadastro</Button>
        <Button onClick={() => setEditando({})}><Plus />Cadastrar usuário</Button>
      </BarraFiltros>

      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao titulo="Usuários do sistema" contador={visiveis.length}>
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={['Nome', 'E-mail', 'Perfil', 'CNH', 'Situação', 'Ações']}
            dados={visiveis}
            vazio={temFiltro ? 'Nenhum usuário atende aos filtros.' : 'Nenhum usuário cadastrado.'}
            renderLinha={(u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <Avatar foto={u.foto} nome={u.nome} className="h-8 w-8" tamanhoTexto="text-[11px]" />
                    <div>
                      <span className="font-medium">{u.nome}</span>
                      <p className="text-xs text-muted-foreground">{u.telefone || 'sem telefone'}</p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell>
                  <Selo tipo="neutro">{PERFIS.find((p) => p.valor === u.perfil)?.texto || u.perfil}</Selo>
                </TableCell>
                <TableCell>
                  {u.cnh ? (
                    <>
                      {u.cnh} ({u.categoria_cnh})
                      <p className={`text-xs ${new Date(u.validade_cnh) < new Date() ? 'text-destructive' : 'text-muted-foreground'}`}>
                        válida até {fmtData(u.validade_cnh)}
                      </p>
                    </>
                  ) : '-'}
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Selo tipo={u.ativo ? 'ativo' : 'inativo'}>{u.ativo ? 'Ativo' : 'Inativo'}</Selo>
                    {/*
                      * RF002 - conta ainda com a senha padrão institucional.
                      *
                      * O texto vai dentro de um span, e não como string
                      * direta: o Selo passa string por rotuloStatus, que
                      * existe para normalizar nomes de situação vindos do
                      * banco e deixaria "Senha provisória" em outra forma.
                      */}
                    {Number(u.trocar_senha) === 1 && (
                      <Selo tipo="pendente">
                        <span title="A pessoa ainda não definiu uma senha pessoal. Até lá, o acesso ao sistema fica bloqueado.">
                          Senha provisória
                        </span>
                      </Selo>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <Acoes>
                    <Button size="sm" variant="outline" onClick={() => setEditando(u)}>Editar</Button>
                    {/*
                      * RF002 - redefinir senha é exclusivo da Administração.
                      *
                      * A regra que vale é a da API, que recusa a chamada de
                      * qualquer outro perfil. Esconder o botão aqui evita
                      * oferecer à Coordenação uma ação que ela veria falhar,
                      * mas não é o que protege a rota — a verificação do
                      * RNF007 encontrou exatamente esse engano em outros
                      * pontos do sistema, onde a opção sumia do menu e a
                      * rota seguia aberta.
                      */}
                    {ehAdmin && (
                      <Button size="sm" variant="ghost" onClick={async () => {
                        if (!confirm(`Redefinir a senha de ${u.nome} para o padrão institucional (${SENHA_PADRAO})?\n\n`
                          + 'Ela será obrigada a definir uma senha pessoal no próximo acesso, '
                          + 'e receberá um aviso informando a redefinição.')) return;
                        const r = await post(`/usuarios/${u.id}/resetar-senha`);
                        setMsg(`Senha de ${u.nome} redefinida para ${r.senha_provisoria}. `
                          + 'O sistema vai exigir a troca no próximo acesso dela.');
                        recarregar();
                      }}>
                        <KeyRound />Resetar senha
                      </Button>
                    )}
                    <Button size="sm" variant={u.ativo ? 'destructive' : 'success'} onClick={async () => {
                      await put(`/usuarios/${u.id}`, { ativo: u.ativo ? 0 : 1 });
                      setMsg('Situação alterada.');
                      recarregar();
                    }}>
                      {u.ativo ? 'Inativar' : 'Reativar'}
                    </Button>
                  </Acoes>
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>

      {editando && (
        <FormUsuario usuario={editando} ehAdmin={ehAdmin} aoFechar={() => setEditando(null)}
          aoSalvar={(m) => { setEditando(null); setMsg(m); recarregar(); }} />
      )}
      {convite && <Convites aoFechar={() => setConvite(false)} />}
    </div>
  );
}

function FormUsuario({ usuario, ehAdmin, aoFechar, aoSalvar }) {
  const novo = !usuario.id;
  const [f, setF] = useState({
    nome: '', email: '', email_notificacao: '', telefone: '', perfil: 'SOLICITANTE',
    cnh: '', categoria_cnh: '', validade_cnh: '', disponivel: 1, ...usuario
  });
  const [erro, setErro] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setV = (k) => (v) => setF({ ...f, [k]: v });
  const perfisDisponiveis = ehAdmin
    ? PERFIS
    : PERFIS.filter((p) => !['ADMIN', 'DESENVOLVEDOR'].includes(p.valor));
  const mudouPerfil = !novo && f.perfil !== usuario.perfil;
  const viraMotorista = mudouPerfil && f.perfil === 'MOTORISTA';

  async function salvar() {
    setErro('');
    try {
      if (novo) {
        const r = await post('/usuarios', f);
        aoSalvar(r.senha_provisoria
          ? `Usuário criado. Senha provisória: ${r.senha_provisoria}`
          : 'Usuário criado com sucesso.');
      } else {
        await put(`/usuarios/${usuario.id}`, f);
        aoSalvar('Usuário atualizado.');
      }
    } catch (e) { setErro(e.message); }
  }

  return (
    <Modal largo aberto aoFechar={aoFechar} titulo={novo ? 'Cadastrar usuário' : `Editar ${usuario.nome}`}
      descricao={novo ? `Se nenhuma senha for definida, a conta recebe a senha padrão institucional ${SENHA_PADRAO} e o sistema exige a troca no primeiro acesso.` : undefined}
      rodape={<><Button variant="outline" onClick={aoFechar}>Cancelar</Button><Button onClick={salvar}>Salvar</Button></>}>
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      <Linha>
        <CampoTexto label="Nome completo" obrigatorio value={f.nome} onChange={set('nome')} />
        {/*
          * No cadastro qualquer gestor define o e-mail; na edição, só a
          * Administração altera.
          *
          * A diferença é de natureza: ao cadastrar, o endereço está sendo
          * criado junto com a conta. Depois, alterá-lo é trocar a credencial
          * de entrada de outra pessoa — muda quem consegue entrar, e isso
          * cabe a quem responde pelo acesso.
          */}
        {novo || ehAdmin ? (
          <CampoTexto label="E-mail de acesso" obrigatorio type="email" value={f.email}
            onChange={set('email')}
            ajuda={novo
              ? 'Credencial de entrada no sistema.'
              : 'Alterar troca a credencial de entrada desta pessoa.'} />
        ) : (
          <ParDado label="E-mail de acesso">
            {f.email}
            <p className="mt-1 text-xs text-muted-foreground">
              Credencial de entrada. Apenas a Administração pode alterá-la.
            </p>
          </ParDado>
        )}
      </Linha>
      {/*
        * RF060 - endereço de entrega dos avisos, definido pela gestão.
        *
        * Cada pessoa altera o próprio em Meu perfil; aqui a Coordenação e a
        * Administração alteram o de qualquer usuário. Os dois casos que isso
        * cobre são reais: o motorista que não entra no sistema para
        * configurar nada, e a pessoa cujo endereço institucional mudou sem
        * que ela percebesse que parou de receber aviso de viagem.
        *
        * Só aparece na edição. No cadastro, o usuário ainda não existe e o
        * campo sugeriria uma escolha a ser feita agora, quando o padrão —
        * receber no próprio e-mail de acesso — já é o correto.
        */}
      {!novo && (
        <CampoTexto label="E-mail para avisos" type="email"
          value={f.email_notificacao || ''} onChange={set('email_notificacao')}
          placeholder={f.email}
          ajuda={f.email_notificacao
            ? 'Os avisos desta pessoa chegam neste endereço. Apague para voltar ao e-mail de acesso.'
            : `Em branco, os avisos chegam em ${f.email || 'e-mail de acesso'}. Preencha para entregá-los em outro endereço, sem alterar o login.`} />
      )}
      <Linha>
        <CampoTexto label="Telefone" mascara="telefone" value={f.telefone || ''} onChange={set('telefone')} />
        <CampoSelect label="Perfil" obrigatorio value={f.perfil} onChange={setV('perfil')} opcoes={perfisDisponiveis}
          disabled={!novo && !ehAdmin}
          ajuda={novo ? ''
            : ehAdmin
              ? (mudouPerfil
                ? `O acesso passará de ${rotuloPerfil(usuario.perfil)} para ${rotuloPerfil(f.perfil)}.`
                : 'Você pode alterar o perfil de acesso deste usuário.')
              : 'Somente o Administrador altera o perfil de acesso'} />
      </Linha>

      {mudouPerfil && (
        <Aviso tipo="warning">
          Ao salvar, o acesso de <strong>{usuario.nome}</strong> passa de{' '}
          {rotuloPerfil(usuario.perfil)} para {rotuloPerfil(f.perfil)}. A pessoa precisará
          entrar novamente para que a mudanca tenha efeito.
        </Aviso>
      )}

      {f.perfil === 'MOTORISTA' && (
        <Bloco titulo={viraMotorista ? 'Dados do motorista (obrigatórios para o novo perfil)' : 'Dados do motorista'}>
          <Linha cols={3}>
            <CampoTexto label="CNH" mascara="cnh" obrigatorio value={f.cnh || ''} onChange={set('cnh')} />
            <CampoSelect label="Categoria" obrigatorio value={f.categoria_cnh || ''} onChange={setV('categoria_cnh')}
              opcoes={CATEGORIAS_CNH} />
            <CampoTexto label="Validade da CNH" obrigatorio type="date" value={f.validade_cnh || ''} onChange={set('validade_cnh')} />
          </Linha>
          {!novo && !viraMotorista && (
            <Linha cols={3}>
              <CampoSelect label="Disponibilidade" value={String(f.disponivel ?? 1)} onChange={setV('disponivel')}
                opcoes={[{ valor: '1', texto: 'Disponível' }, { valor: '0', texto: 'Indisponível' }]} />
              <CampoTexto label="Indisponível de" type="date" value={f.indisponivel_de || ''} onChange={set('indisponivel_de')} />
              <CampoTexto label="Indisponível até" type="date" value={f.indisponivel_ate || ''} onChange={set('indisponivel_ate')} />
            </Linha>
          )}
        </Bloco>
      )}
    </Modal>
  );
}

/* RF037 — link de convite */
function Convites({ aoFechar }) {
  const { dados, recarregar } = usarDados(() => get('/convites'));
  const [f, setF] = useState({ perfil: 'SOLICITANTE', email: '', dias: 7 });
  const [gerado, setGerado] = useState('');

  return (
    <Modal largo aberto aoFechar={aoFechar} titulo="Links de cadastro (convites)"
      descricao="Gere um link seguro e com validade para que novos solicitantes ou motoristas se cadastrem."
      rodape={<Button variant="outline" onClick={aoFechar}>Fechar</Button>}>
      {gerado && (
        <Aviso tipo="success">
          Link gerado: <code className="break-all rounded bg-background px-1 py-0.5 text-xs">{gerado}</code>
        </Aviso>
      )}

      <BarraFiltros className="mb-0">
        <CampoSelect label="Perfil" value={f.perfil} onChange={(v) => setF({ ...f, perfil: v })}
          opcoes={[{ valor: 'SOLICITANTE', texto: 'Solicitante' }, { valor: 'MOTORISTA', texto: 'Motorista' }]}
          envolucro="w-44" />
        <CampoTexto label="E-mail (opcional)" type="email" value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })} envolucro="w-60" />
        <CampoTexto label="Validade (dias)" type="number" value={f.dias}
          onChange={(e) => setF({ ...f, dias: e.target.value })} envolucro="w-32" />
        <Button onClick={async () => {
          const r = await post('/convites', { ...f, dias: Number(f.dias) });
          setGerado(`${location.origin}/cadastro/${r.token}`);
          recarregar();
        }}>
          <Link2 />Gerar link
        </Button>
      </BarraFiltros>

      <TabelaSimples
        colunas={['Perfil', 'E-mail', 'Expira em', 'Situação']}
        dados={dados || []}
        vazio="Nenhum convite gerado."
        renderLinha={(c) => (
          <TableRow key={c.id}>
            <TableCell>{rotuloPerfilCurto(c.perfil)}</TableCell>
            <TableCell>{c.email || '-'}</TableCell>
            <TableCell className="whitespace-nowrap">{fmtDataHora(c.expira_em)}</TableCell>
            <TableCell><Selo tipo={c.usado ? 'neutro' : 'ativo'}>{c.usado ? 'Utilizado' : 'Ativo'}</Selo></TableCell>
          </TableRow>
        )}
      />
    </Modal>
  );
}
