import { useState } from 'react';
import { KeyRound, ShieldAlert } from 'lucide-react';
import { RegrasSenha } from '../components/RegrasSenha.jsx';

import { usarAuth } from '../auth.jsx';
import { put } from '../api.js';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Aviso, CampoTexto } from '../componentes.jsx';
import LogoJabCar from '../components/LogoJabCar.jsx';

/**
 * RF002 - redefinição obrigatória no primeiro acesso.
 *
 * Exibida no lugar de todo o sistema enquanto o usuário estiver com a
 * senha padrão institucional. Não ha como navegar para outra tela sem
 * concluir a troca; resta apenas sair.
 */
export default function TrocarSenhaObrigatoria() {
  const { usuario, sair, senhaTrocada } = usarAuth();
  const [f, setF] = useState({ senha_atual: '', senha_nova: '', confirmar: '' });
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const curta = f.senha_nova.length > 0 && f.senha_nova.length < 8;
  const divergente = f.confirmar.length > 0 && f.senha_nova !== f.confirmar;
  const repetida = f.senha_nova.length > 0 && f.senha_nova === f.senha_atual;
  const podeEnviar = f.senha_atual && f.senha_nova.length >= 8 && !divergente && !repetida;

  async function enviar(e) {
    e.preventDefault();
    setErro('');
    setOcupado(true);
    try {
      await put('/auth/perfil/senha', { senha_atual: f.senha_atual, senha_nova: f.senha_nova });
      senhaTrocada();
    } catch (err) {
      setErro(err.message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-sidebar via-primary to-sidebar p-4">
      <Card className="w-full max-w-md overflow-hidden border-t-4 border-t-warning shadow-2xl">
        <CardContent className="p-7">
          <div className="mb-5 text-center">
            <LogoJabCar className="mx-auto mb-1 h-16 w-16 text-primary" titulo="JabCar" />
            <h1 className="text-2xl font-bold tracking-tight text-primary">JabCar</h1>
            <p className="text-sm text-muted-foreground">Primeiro acesso</p>
          </div>

          <Aviso tipo="warning">
            <span className="font-semibold">Troca de senha obrigatória.</span>{' '}
            Sua conta está com a senha padrão institucional. Defina uma senha pessoal
            para continuar usando o sistema.
          </Aviso>

          <p className="mb-4 text-sm text-muted-foreground">
            Conectado como <span className="font-medium text-foreground">{usuario.nome}</span>
          </p>

          <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>

          <form onSubmit={enviar} className="space-y-3">
            <CampoTexto label="Senha atual" obrigatorio type="password" autoComplete="current-password"
              value={f.senha_atual} onChange={(e) => setF({ ...f, senha_atual: e.target.value })}
              placeholder="A senha que você recebeu" />
            <CampoTexto label="Nova senha" obrigatorio type="password" autoComplete="new-password"
              value={f.senha_nova} onChange={(e) => setF({ ...f, senha_nova: e.target.value })}
              ajuda={curta ? 'A senha deve ter ao menos 8 caracteres'
                : repetida ? 'A nova senha precisa ser diferente da atual'
                : undefined} />
            <RegrasSenha className="-mt-1" />
            <CampoTexto label="Confirmar nova senha" obrigatorio type="password" autoComplete="new-password"
              value={f.confirmar} onChange={(e) => setF({ ...f, confirmar: e.target.value })}
              ajuda={divergente ? 'A confirmação não confere com a nova senha' : undefined} />

            <Button type="submit" className="w-full" disabled={!podeEnviar || ocupado}>
              <KeyRound />
              {ocupado ? 'Salvando...' : 'Definir nova senha e continuar'}
            </Button>
          </form>

          <Separator className="my-5" />

          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Enquanto a senha padrão não for alterada, o acesso as demais telas
              permanece bloqueado. Se preferir trocar depois, saia e entre novamente mais tarde.
            </p>
          </div>

          <Button variant="ghost" size="sm" className="mt-3 w-full" onClick={sair}>
            Sair do sistema
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
