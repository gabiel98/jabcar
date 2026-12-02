/**
 * Entrada no sistema (RF001, RF002).
 *
 * Além do acesso, trata a recuperação de senha e a troca obrigatória no
 * primeiro acesso. A contagem de tentativas e o bloqueio temporário são
 * aplicados pelo servidor; a tela apenas informa o motivo da recusa.
 */
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { KeyRound, LogIn } from 'lucide-react';
import { RegrasSenha } from '../components/RegrasSenha.jsx';

import { usarAuth } from '../auth.jsx';
import { post } from '../api.js';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Aviso, CampoTexto, Modal } from '../componentes.jsx';
import LogoJabCar from '../components/LogoJabCar.jsx';

const DEMO = [
  ['Desenvolvimento e testes', 'dev@jabcar.ufrr.br', true],
  ['Administrador', 'admin@jabcar.ufrr.br'],
  ['Coordenação de Transporte', 'coordenacao@jabcar.ufrr.br'],
  ['Solicitante de veículo', 'ana.ribeiro@jabcar.ufrr.br'],
  ['Motorista', 'jose.motorista@jabcar.ufrr.br']
];

export default function Login() {
  const { usuario, entrar } = usarAuth();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [recuperar, setRecuperar] = useState(false);

  if (usuario) return <Navigate to="/" replace />;

  async function enviar(e) {
    e.preventDefault();
    setErro('');
    setOcupado(true);
    try { await entrar(email, senha); }
    catch (err) { setErro(err.message); }
    finally { setOcupado(false); }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-sidebar via-primary to-sidebar p-4">
      <Card className="w-full max-w-md overflow-hidden border-t-4 border-t-warning shadow-2xl">
        <CardContent className="p-7">
          <div className="mb-6 text-center">
            <LogoJabCar className="mx-auto mb-1 h-24 w-24 text-primary" titulo="JabCar" />
            <h1 className="text-3xl font-bold tracking-tight text-primary">JabCar</h1>
            <p className="text-sm text-muted-foreground">Sistema de gestão de frotas</p>
          </div>

          <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>

          <form onSubmit={enviar} className="space-y-4">
            <CampoTexto label="E-mail" type="email" autoComplete="username" required obrigatorio
              value={email} onChange={(e) => setEmail(e.target.value)} placeholder="seu.email@instituicao.br" />
            <CampoTexto label="Senha" type="password" autoComplete="current-password" required obrigatorio
              value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="••••••••" />
            <Button type="submit" className="w-full" disabled={ocupado}>
              <LogIn />
              {ocupado ? 'Entrando...' : 'Entrar'}
            </Button>
          </form>

          <div className="mt-3 text-center">
            <Button variant="link" size="sm" onClick={() => setRecuperar(true)}>
              <KeyRound />
              Esqueci minha senha
            </Button>
          </div>

          <Separator className="my-5" />

          <div className="rounded-lg bg-muted/60 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Acessos de demonstração — senha <code className="rounded bg-background px-1 py-0.5">jabcar123</code>
            </p>
            <div className="space-y-1">
              {DEMO.map(([papel, mail, ehDev]) => (
                <button
                  key={mail}
                  type="button"
                  onClick={() => { setEmail(mail); setSenha('jabcar123'); }}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-background ${
                    ehDev ? 'border border-warning/40 bg-warning/10' : ''
                  }`}
                >
                  <span className={`font-medium ${ehDev ? 'text-warning' : ''}`}>
                    {papel}
                    {ehDev && <span className="ml-1 font-normal opacity-80">— acesso total</span>}
                  </span>
                  <span className="truncate text-muted-foreground">{mail}</span>
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <RecuperarSenha aberto={recuperar} aoFechar={() => setRecuperar(false)} />
    </div>
  );
}

function RecuperarSenha({ aberto, aoFechar }) {
  const [etapa, setEtapa] = useState(1);
  const [email, setEmail] = useState('');
  const [tk, setTk] = useState('');
  const [senha, setSenha] = useState('');
  const [msg, setMsg] = useState('');
  const [erro, setErro] = useState('');

  async function solicitar() {
    setErro('');
    try {
      const r = await post('/auth/recuperar', { email });
      setTk(r.token_demo || '');
      setMsg(r.token_demo
        ? 'Token gerado. Em produção ele seria enviado por e-mail ou WhatsApp.'
        : r.mensagem);
      setEtapa(2);
    } catch (e) { setErro(e.message); }
  }

  async function redefinir() {
    setErro('');
    try {
      await post('/auth/redefinir', { token: tk, senha });
      setMsg('Senha redefinida com sucesso! Você já pode entrar.');
      setEtapa(3);
    } catch (e) { setErro(e.message); }
  }

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Recuperação de senha"
      descricao="Informe o e-mail cadastrado para gerar um link de redefinição."
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Fechar</Button>
          {etapa === 1 && <Button onClick={solicitar} disabled={!email}>Gerar link</Button>}
          {etapa === 2 && <Button onClick={redefinir} disabled={!tk || senha.length < 8}>Redefinir senha</Button>}
        </>
      }
    >
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      <Aviso tipo="success">{msg}</Aviso>
      {etapa === 1 && (
        <CampoTexto label="E-mail cadastrado" type="email" value={email}
          onChange={(e) => setEmail(e.target.value)} placeholder="seu.email@instituicao.br" />
      )}
      {etapa === 2 && (
        <>
          <CampoTexto label="Token de recuperação" value={tk} onChange={(e) => setTk(e.target.value)} />
          <CampoTexto label="Nova senha" type="password" value={senha}
            onChange={(e) => setSenha(e.target.value)} />
          <RegrasSenha />
        </>
      )}
    </Modal>
  );
}
