import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, UserPlus } from 'lucide-react';
import { RegrasSenha } from '../components/RegrasSenha.jsx';

import { get, post } from '../api.js';
import { rotuloPerfil } from '../rotulos.js';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Aviso, CampoSelect, CampoTexto, Carregando, Linha, Selo, usarDados } from '../componentes.jsx';
import LogoJabCar from '../components/LogoJabCar.jsx';

/*
 * RF037 — cadastro a partir do link enviado pela Coordenação.
 *
 * A página é pública, mas não é um cadastro aberto: o acesso depende do token,
 * e é o convite que define o perfil. A tela não oferece escolha de perfil nem
 * a envia ao servidor, que ignoraria de qualquer forma.
 */

const CATEGORIAS_CNH = ['A', 'B', 'AB', 'C', 'D', 'E', 'AD', 'AE']
  .map((c) => ({ valor: c, texto: c }));

export default function CadastroConvite() {
  const { token } = useParams();
  const { dados: convite, erro } = usarDados(() => get(`/publico/convite/${token}`), [token]);
  const [f, setF] = useState({
    nome: '', email: '', telefone: '', senha: '', confirmar: '',
    cnh: '', categoria_cnh: '', validade_cnh: ''
  });
  const [falha, setFalha] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [pronto, setPronto] = useState(null);

  /* O convite nominal já traz o e-mail; a pessoa não precisa redigitar. */
  useEffect(() => {
    if (convite?.email) setF((atual) => ({ ...atual, email: convite.email }));
  }, [convite]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const ehMotorista = convite?.perfil === 'MOTORISTA';

  /* RNF007 - o mínimo só habilita o botão; a política é conferida no servidor. */
  const curta = f.senha.length > 0 && f.senha.length < 8;
  const divergente = f.confirmar.length > 0 && f.senha !== f.confirmar;
  const semSobrenome = f.nome.trim().length > 0 && f.nome.trim().split(/\s+/).length < 2;

  const podeEnviar = f.nome.trim() && !semSobrenome && f.email.trim()
    && f.senha.length >= 8 && !divergente
    && (!ehMotorista || (f.cnh && f.categoria_cnh && f.validade_cnh));

  async function enviar() {
    setFalha('');
    setOcupado(true);
    try {
      const corpo = {
        nome: f.nome, email: f.email, telefone: f.telefone, senha: f.senha,
        ...(ehMotorista
          ? { cnh: f.cnh, categoria_cnh: f.categoria_cnh, validade_cnh: f.validade_cnh }
          : {})
      };
      setPronto(await post(`/publico/convite/${token}`, corpo));
    } catch (e) { setFalha(e.message); }
    finally { setOcupado(false); }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-sidebar via-primary to-sidebar p-4">
      <Card className="w-full max-w-lg overflow-hidden border-t-4 border-t-primary shadow-2xl">
        <CardContent className="p-7">
          <div className="mb-5 text-center">
            <LogoJabCar className="mx-auto mb-1 h-20 w-20 text-primary" titulo="JabCar" />
            <h1 className="text-2xl font-bold tracking-tight text-primary">JabCar</h1>
            <p className="text-sm text-muted-foreground">Cadastro por convite</p>
          </div>

          <Aviso tipo="destructive">{erro}</Aviso>
          {!convite && !erro && <Carregando linhas={4} />}

          {/* Link vencido ou já utilizado: a pessoa precisa saber a quem recorrer. */}
          {erro && (
            <p className="mt-4 text-center text-sm text-muted-foreground">
              Peça um novo link à Coordenação de Transporte.
            </p>
          )}

          {convite && pronto && (
            <div className="space-y-4 text-center">
              <CheckCircle2 className="mx-auto h-14 w-14 text-success" />
              <div>
                <p className="text-lg font-semibold">Cadastro concluído</p>
                <p className="text-sm text-muted-foreground">
                  {pronto.nome}, sua conta de {rotuloPerfil(pronto.perfil).toLowerCase()} está
                  pronta. Entre com {pronto.email} e a senha que você escolheu.
                </p>
              </div>
              <Button asChild className="w-full"><Link to="/login">Ir para o login</Link></Button>
            </div>
          )}

          {convite && !pronto && (
            <div className="space-y-4">
              <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                Convite para o perfil <Selo tipo="neutro">{rotuloPerfil(convite.perfil)}</Selo>
                {convite.email && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Enviado para {convite.email}. O cadastro precisa usar este endereço.
                  </p>
                )}
              </div>

              <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

              <CampoTexto label="Nome completo" obrigatorio value={f.nome} onChange={set('nome')}
                placeholder="Nome e sobrenome"
                ajuda={semSobrenome ? 'Informe também o sobrenome' : undefined} />
              <Linha>
                <CampoTexto label="E-mail" obrigatorio type="email" value={f.email}
                  onChange={set('email')} disabled={!!convite.email} />
                <CampoTexto label="Telefone" mascara="telefone" value={f.telefone} onChange={set('telefone')}
                  placeholder="(00) 00000-0000" />
              </Linha>

              {ehMotorista && (
                <>
                  <Separator />
                  <p className="text-sm font-medium">Habilitação</p>
                  <Linha cols={3}>
                    <CampoTexto label="CNH" mascara="cnh" obrigatorio value={f.cnh} onChange={set('cnh')} />
                    <CampoSelect label="Categoria" obrigatorio value={f.categoria_cnh}
                      onChange={(v) => setF({ ...f, categoria_cnh: v })} opcoes={CATEGORIAS_CNH} />
                    <CampoTexto label="Validade" obrigatorio type="date" value={f.validade_cnh}
                      onChange={set('validade_cnh')} />
                  </Linha>
                </>
              )}

              <Separator />
              <Linha>
                <CampoTexto label="Senha" obrigatorio type="password" autoComplete="new-password"
                  value={f.senha} onChange={set('senha')}
                  ajuda={curta ? 'A senha deve ter ao menos 8 caracteres' : undefined} />
                <RegrasSenha className="sm:col-span-2 -mt-1" />
                <CampoTexto label="Confirmar senha" obrigatorio type="password"
                  autoComplete="new-password" value={f.confirmar} onChange={set('confirmar')}
                  ajuda={divergente ? 'A confirmação não confere' : undefined} />
              </Linha>

              <Button className="w-full" disabled={!podeEnviar || ocupado} onClick={enviar}>
                <UserPlus />{ocupado ? 'Criando conta...' : 'Criar minha conta'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
