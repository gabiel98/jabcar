/**
 * Montagem da aplicação: rotas, menu lateral e controle de acesso na tela.
 *
 * O menu e as rotas protegidas consultam as permissões do perfil (RF006), de
 * modo que um recurso desativado pelo Administrador some do menu e deixa de
 * ser alcançável pela URL. A proteção que vale é a do servidor; esta existe
 * para o usuário não ver caminhos que não pode seguir.
 */
import { useCallback, useEffect, useState } from 'react';
import { Routes, Route, Navigate, NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, ClipboardList, CalendarDays, Car, Wrench, Fuel, FileText,
  Users, BarChart3, Settings, UserCircle, LogOut, Menu, Moon, Sun,
  PanelLeftClose, PanelLeftOpen
} from 'lucide-react';

import { usarAuth, PERFIS_GESTAO, PERFIS_TOTAIS } from './auth.jsx';
import { usarTema } from './tema.jsx';
import { get } from './api.js';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { CarregandoTela } from './componentes.jsx';
import LogoJabCar from './components/LogoJabCar.jsx';
import Avatar from './components/Avatar.jsx';
import SinoNotificacoes from './components/SinoNotificacoes.jsx';

import Login from './pages/Login.jsx';
import Painel from './pages/Painel.jsx';
import Solicitacoes from './pages/Solicitacoes.jsx';
import Viagens from './pages/Viagens.jsx';
import Frota from './pages/Frota.jsx';
import Manutencao from './pages/Manutencao.jsx';
import Abastecimento from './pages/Abastecimento.jsx';
import Licenciamento from './pages/Licenciamento.jsx';
import Usuarios from './pages/Usuarios.jsx';
import Relatorios from './pages/Relatorios.jsx';
import Administracao from './pages/Administracao.jsx';
import Perfil from './pages/Perfil.jsx';
import ConfirmarPresenca from './pages/ConfirmarPresenca.jsx';
import CadastroConvite from './pages/CadastroConvite.jsx';
import TrocarSenhaObrigatoria from './pages/TrocarSenhaObrigatoria.jsx';

const GESTAO = PERFIS_GESTAO;

const MENU = [
  {
    grupo: 'Principal',
    itens: [
      { para: '/', texto: 'Painel', icone: LayoutDashboard, perfis: '*' },
      { para: '/solicitacoes', texto: 'Solicitações', icone: ClipboardList, perfis: [...GESTAO, 'SOLICITANTE'] },
      { para: '/viagens', texto: 'Agenda de viagens', icone: CalendarDays, perfis: '*' }
    ]
  },
  {
    grupo: 'Gestão da frota',
    itens: [
      { para: '/frota', texto: 'Veículos e garagens', icone: Car, perfis: GESTAO, recurso: 'frota' },
      { para: '/manutencao', texto: 'Manutenção', icone: Wrench, perfis: GESTAO, recurso: 'manutencao' },
      { para: '/abastecimento', texto: 'Abastecimento', icone: Fuel, perfis: GESTAO, recurso: 'abastecimento' },
      { para: '/licenciamento', texto: 'Taxas e multas', icone: FileText, perfis: GESTAO, recurso: 'licenciamento' }
    ]
  },
  {
    grupo: 'Administração',
    itens: [
      { para: '/usuarios', texto: 'Usuários', icone: Users, perfis: GESTAO, recurso: 'usuarios' },
      { para: '/relatorios', texto: 'Relatórios', icone: BarChart3, perfis: GESTAO, recurso: 'relatorios' },
      { para: '/administracao', texto: 'Supervisão e regras', icone: Settings, perfis: PERFIS_TOTAIS }
    ]
  }
];

const NOME_PERFIL = {
  DESENVOLVEDOR: 'Desenvolvimento e testes',
  ADMIN: 'Administrador da Coordenação',
  COORDENACAO: 'Coordenação de Transporte',
  SOLICITANTE: 'Solicitante de veículo',
  MOTORISTA: 'Motorista'
};

function Protegida({ children, perfis, recurso }) {
  const { usuario, carregando, precisaTrocarSenha, podeAcessar } = usarAuth();
  if (carregando) return <CarregandoTela />;
  if (!usuario) return <Navigate to="/login" replace />;
  // RF002 - nenhuma tela fica acessível enquanto a senha padrão não for trocada
  if (precisaTrocarSenha) return <TrocarSenhaObrigatoria />;
  if (perfis && !perfis.includes(usuario.perfil)) return <Navigate to="/" replace />;
  // RF006 - recurso desativado pelo Administrador não abre nem digitando a URL
  if (recurso && !podeAcessar(recurso)) return <Navigate to="/" replace />;
  return children;
}

function BotaoTema() {
  const { tema, alternar } = usarTema();
  return (
    <Button variant="ghost" size="icon" onClick={alternar}
      aria-label={tema === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}>
      {tema === 'dark' ? <Sun /> : <Moon />}
    </Button>
  );
}

function Layout({ children }) {
  const { usuario, sair, podeAcessar } = usarAuth();
  const [aberta, setAberta] = useState(false);

  /*
   * Barra lateral recolhida, lembrada entre sessões.
   *
   * A escolha é de quem usa e não muda nada no sistema, então guardá-la no
   * navegador basta — não justifica ida ao servidor nem coluna no banco. A
   * leitura é feita no valor inicial do estado, e não num efeito: num efeito,
   * a barra apareceria aberta por um instante e se recolheria em seguida a
   * cada carga da página, o que parece defeito.
   *
   * O acesso está protegido porque localStorage falha em algumas situações
   * — navegação privada em certos navegadores, cota cheia — e uma exceção
   * aqui derrubaria a aplicação inteira na montagem, por causa de uma
   * preferência de aparência.
   */
  const [recolhida, setRecolhida] = useState(() => {
    try { return localStorage.getItem('jabcar_menu_recolhido') === '1'; }
    catch { return false; }
  });

  const alternarRecolhida = () => {
    setRecolhida((r) => {
      const novo = !r;
      try { localStorage.setItem('jabcar_menu_recolhido', novo ? '1' : '0'); } catch { /* preferência é dispensável */ }
      return novo;
    });
  };
  const [notificacoes, setNotificacoes] = useState([]);
  const local = useLocation();

  useEffect(() => { setAberta(false); }, [local.pathname]);

  const carregarNotificacoes = useCallback(
    () => get('/notificacoes').then(setNotificacoes).catch(() => {}),
    []
  );

  useEffect(() => {
    carregarNotificacoes();
    const t = setInterval(carregarNotificacoes, 60000);
    return () => clearInterval(t);
  }, [local.pathname, carregarNotificacoes]);

  const naoLidas = notificacoes.filter((n) => !n.lida).length;

  const todos = MENU.flatMap((g) => g.itens);
  const titulo = todos.find((i) => i.para === local.pathname)?.texto
    || (local.pathname.startsWith('/solicitacoes') ? 'Solicitações' : 'Meu perfil');

  return (
    <div className="flex min-h-screen bg-background">
      {aberta && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setAberta(false)} aria-hidden="true" />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex shrink-0 flex-col bg-sidebar text-sidebar-foreground nao-imprimir',
          'transition-[width,transform] duration-200',
          /*
           * Recolhida só vale no desktop. Abaixo de 1024 px a barra já é
           * gaveta que entra e sai por cima do conteúdo, e recolher uma
           * gaveta não significa nada: ou ela está aberta, ou não está.
           */
          recolhida ? 'w-64 lg:w-[4.5rem]' : 'w-64',
          'lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          aberta ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className={cn('border-b border-sidebar-border py-4', recolhida ? 'lg:px-3 px-5' : 'px-5')}>
          <div className="flex items-center gap-2.5">
            <LogoJabCar className="h-9 w-9 shrink-0 text-warning" />
            {/*
              * O nome some quando a barra está recolhida, e o logo fica.
              * Esconder com largura zero deixaria o texto cortado no meio
              * durante a transição; retirá-lo do fluxo evita isso.
              */}
            <div className={cn('min-w-0', recolhida && 'lg:hidden')}>
              <p className="text-xl font-bold leading-none text-white">JabCar</p>
              <p className="text-[11px] uppercase tracking-wider opacity-70">Gestão de frotas</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto rolagem-fina px-2 py-3">
          {MENU.map((g) => {
            const itens = g.itens.filter(
              (i) => (i.perfis === '*' || i.perfis.includes(usuario.perfil)) && podeAcessar(i.recurso)
            );
            if (!itens.length) return null;
            return (
              <div key={g.grupo} className="mb-3">
                {/*
                  * A opacidade do rótulo de grupo é 70%, e não 50%.
                  *
                  * A auditoria do RNF010 mediu 3,80:1 de contraste com 50%,
                  * abaixo dos 4,5:1 que a WCAG pede no nível AA para texto
                  * normal. A 70% a razão sobe para 6,00:1 no tema claro e
                  * 6,45:1 no escuro, com folga.
                  *
                  * Setenta por cento não é número arbitrário: é a opacidade
                  * que o subtítulo e o rodapé deste mesmo menu já usavam, de
                  * modo que a correção unifica a escala em vez de criar mais
                  * um valor. O rótulo continua visivelmente subordinado aos
                  * itens, que é o papel dele.
                  */}
                <p className={cn(
                  'px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-widest opacity-70',
                  recolhida && 'lg:hidden'
                )}>
                  {g.grupo}
                </p>
                {itens.map(({ para, texto, icone: Icone }) => (
                  <NavLink
                    key={para}
                    to={para}
                    end={para === '/'}
                    /*
                     * Com a barra recolhida sobra só o ícone, e ícone sozinho
                     * não diz o que faz: o title mostra o nome ao passar o
                     * mouse e o aria-label o entrega ao leitor de tela, que
                     * de outro modo anunciaria apenas "link".
                     */
                    title={recolhida ? texto : undefined}
                    aria-label={texto}
                    className={({ isActive }) => cn(
                      'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                      /*
                       * Recolhida, o ícone fica centrado na faixa estreita.
                       * Sem isto ele permaneceria encostado à esquerda, com
                       * um vazio à direita onde o texto estava.
                       */
                      recolhida && 'lg:justify-center lg:px-0',
                      isActive
                        ? 'border-l-2 border-warning bg-sidebar-accent pl-[10px] font-semibold text-white'
                        : 'hover:bg-sidebar-accent/60 hover:text-white',
                      /*
                       * A marca de item ativo vira um traço no topo quando
                       * recolhida: a borda à esquerda com recuo empurraria o
                       * ícone para fora do centro, e a faixa é estreita
                       * demais para absorver isso.
                       */
                      recolhida && isActive && 'lg:border-l-0 lg:pl-0 lg:border-t-2'
                    )}
                  >
                    <Icone className="h-4 w-4 shrink-0" />
                    <span className={cn('truncate', recolhida && 'lg:hidden')}>{texto}</span>
                  </NavLink>
                ))}
              </div>
            );
          })}

          <Separator className="my-2 bg-sidebar-border" />
          <p className={cn(
            'px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-widest opacity-70',
            recolhida && 'lg:hidden'
          )}>Conta</p>
          <NavLink
            to="/perfil"
            title={recolhida ? 'Meu perfil' : undefined}
            aria-label={naoLidas > 0 ? `Meu perfil, ${naoLidas} não lida(s)` : 'Meu perfil'}
            className={({ isActive }) => cn(
              'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
              recolhida && 'lg:justify-center lg:px-0',
              isActive ? 'bg-sidebar-accent font-semibold text-white' : 'hover:bg-sidebar-accent/60 hover:text-white'
            )}
          >
            <span className="relative shrink-0">
              <UserCircle className="h-4 w-4" />
              {/*
                * Recolhida, o contador vira um ponto sobre o ícone.
                * O número ao lado transbordaria a faixa de 4,5rem, e cortá-lo
                * mostraria "1" onde há 12. O ponto diz o que importa nesse
                * estado — há algo não lido —, e o número volta ao expandir.
                */}
              {naoLidas > 0 && (
                <span className={cn(
                  'absolute -right-0.5 -top-0.5 hidden h-2 w-2 rounded-full bg-destructive',
                  recolhida && 'lg:block'
                )} aria-hidden="true" />
              )}
            </span>
            <span className={cn('flex-1 truncate', recolhida && 'lg:hidden')}>Meu perfil</span>
            {naoLidas > 0 && (
              <Badge variant="destructive" className={cn('h-5 px-1.5', recolhida && 'lg:hidden')}>
                {naoLidas}
              </Badge>
            )}
          </NavLink>
        </nav>

        <div className={cn(
          'border-t border-sidebar-border px-5 py-3 text-[11px] leading-relaxed opacity-70',
          recolhida && 'lg:hidden'
        )}>
          TCC — UFRR<br />Gabriel Peixoto Menezes da Costa
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b bg-background/95 px-4 py-2.5 backdrop-blur nao-imprimir">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setAberta(true)} aria-label="Abrir menu">
            <Menu />
          </Button>
          {/*
            * O botão de recolher só existe no desktop, onde a barra ocupa
            * espaço permanente ao lado do conteúdo. No celular ela já é uma
            * gaveta que some ao fechar, e um segundo controle ali seria um
            * botão que não muda nada visível.
            */}
          <Button
            variant="ghost"
            size="icon"
            className="hidden lg:inline-flex"
            onClick={alternarRecolhida}
            title={recolhida ? 'Expandir menu' : 'Recolher menu'}
            aria-label={recolhida ? 'Expandir menu' : 'Recolher menu'}
            aria-expanded={!recolhida}
          >
            {recolhida ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
          <h1 className="flex-1 truncate text-base font-semibold sm:text-lg">{titulo}</h1>

          <SinoNotificacoes notificacoes={notificacoes} aoRecarregar={carregarNotificacoes} />

          <BotaoTema />

          <NavLink to="/perfil" className="flex items-center gap-2.5" aria-label="Meu perfil">
            <div className="hidden text-right sm:block">
              <p className="max-w-[190px] truncate text-sm font-medium leading-tight">{usuario.nome}</p>
              <p className="text-[11px] text-muted-foreground">{NOME_PERFIL[usuario.perfil] || usuario.perfil}</p>
            </div>
            <Avatar foto={usuario.foto} nome={usuario.nome} className="h-9 w-9" tamanhoTexto="text-xs" />
          </NavLink>

          <Button variant="outline" size="sm" onClick={sair}>
            <LogOut />
            <span className="hidden sm:inline">Sair</span>
          </Button>
        </header>

        {usuario.perfil === 'DESENVOLVEDOR' && (
          <div className="border-b border-warning/40 bg-warning/10 px-4 py-1.5 text-center text-xs font-medium text-warning nao-imprimir">
            Perfil de desenvolvimento e testes — acesso irrestrito. Não utilizar em produção.
          </div>
        )}
        <main className="mx-auto w-full max-w-[1500px] flex-1 space-y-4 p-4 pb-16 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/confirmar/:token" element={<ConfirmarPresenca />} />
      {/* RF037 - cadastro por convite, sem login, com o perfil vindo do token */}
      <Route path="/cadastro/:token" element={<CadastroConvite />} />
      <Route path="*" element={
        <Protegida>
          <Layout>
            <Routes>
              <Route path="/" element={<Painel />} />
              <Route path="/solicitacoes" element={<Solicitacoes />} />
              <Route path="/solicitacoes/:id" element={<Solicitacoes />} />
              <Route path="/viagens" element={<Viagens />} />
              <Route path="/frota" element={<Protegida perfis={GESTAO} recurso="frota"><Frota /></Protegida>} />
              <Route path="/manutencao" element={<Protegida perfis={GESTAO} recurso="manutencao"><Manutencao /></Protegida>} />
              <Route path="/abastecimento" element={<Protegida perfis={GESTAO} recurso="abastecimento"><Abastecimento /></Protegida>} />
              <Route path="/licenciamento" element={<Protegida perfis={GESTAO} recurso="licenciamento"><Licenciamento /></Protegida>} />
              <Route path="/usuarios" element={<Protegida perfis={GESTAO} recurso="usuarios"><Usuarios /></Protegida>} />
              <Route path="/relatorios" element={<Protegida perfis={GESTAO} recurso="relatorios"><Relatorios /></Protegida>} />
              <Route path="/administracao" element={<Protegida perfis={PERFIS_TOTAIS}><Administracao /></Protegida>} />
              <Route path="/perfil" element={<Perfil />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Layout>
        </Protegida>
      } />
    </Routes>
  );
}
