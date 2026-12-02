import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';

import { get, post, fmtDataHora } from '../api.js';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Aviso, CampoArea, CampoTexto, Carregando, ParDado, usarDados } from '../componentes.jsx';
import LogoJabCar from '../components/LogoJabCar.jsx';

/**
 * RF053 — Passageiro acessa via link/QR Code, sem login, informa nome completo
 * e CPF e confirma ou cancela a presença na viagem.
 */
export default function ConfirmarPresenca() {
  const { token } = useParams();
  const { dados: v, erro } = usarDados(() => get(`/publico/viagem/${token}`), [token]);
  const [f, setF] = useState({ nome: '', cpf: '', telefone: '', necessidades: '' });
  const [resultado, setResultado] = useState(null);
  const [falha, setFalha] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function enviar(presenca) {
    setFalha('');
    setOcupado(true);
    try {
      const r = await post(`/publico/viagem/${token}/confirmar`, { ...f, presenca });
      setResultado(r);
    } catch (e) { setFalha(e.message); }
    finally { setOcupado(false); }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-sidebar via-primary to-sidebar p-4">
      <Card className="w-full max-w-lg overflow-hidden border-t-4 border-t-warning shadow-2xl">
        <CardContent className="p-7">
          <div className="mb-5 text-center">
            <LogoJabCar className="mx-auto mb-1 h-20 w-20 text-primary" titulo="JabCar" />
            <h1 className="text-2xl font-bold tracking-tight text-primary">JabCar</h1>
            <p className="text-sm text-muted-foreground">Confirmação de presença na viagem</p>
          </div>

          <Aviso tipo="destructive">{erro}</Aviso>
          {!v && !erro && <Carregando linhas={4} />}

          {v && (
            <>
              <div className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/40 p-4 sm:grid-cols-2">
                <ParDado label="Destino" className="sm:col-span-2">
                  <span className="font-semibold">{v.destino}</span>
                </ParDado>
                <ParDado label="Saída">{fmtDataHora(v.data_saida)}</ParDado>
                <ParDado label="Retorno previsto">{fmtDataHora(v.data_retorno)}</ParDado>
                <ParDado label="Ponto de embarque">{v.ponto_embarque || 'a definir'}</ParDado>
                <ParDado label="Veículo">{v.placa} — {v.modelo} {v.cor ? `(${v.cor})` : ''}</ParDado>
                <ParDado label="Motorista">
                  {v.motorista}
                  {v.motorista_telefone && <p className="text-xs text-muted-foreground">{v.motorista_telefone}</p>}
                </ParDado>
                <ParDado label="Responsável">
                  {v.responsavel || '-'}
                  {v.responsavel_telefone && <p className="text-xs text-muted-foreground">{v.responsavel_telefone}</p>}
                </ParDado>
              </div>

              <Separator className="my-5" />

              {resultado ? (
                <Aviso tipo={resultado.presenca ? 'success' : 'warning'}>
                  <strong>{resultado.passageiro}</strong>, sua presenca foi{' '}
                  {resultado.presenca ? 'CONFIRMADA' : 'CANCELADA'} com sucesso.
                  {resultado.presenca && ' Compareca ao ponto de embarque no horário indicado.'}
                </Aviso>
              ) : (
                <div className="space-y-3">
                  <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>
                  <CampoTexto label="Nome completo" obrigatorio value={f.nome}
                    onChange={(e) => setF({ ...f, nome: e.target.value })}
                    placeholder="Como consta na lista de passageiros" />
                  <CampoTexto label="CPF" mascara="cpf" obrigatorio value={f.cpf}
                    onChange={(e) => setF({ ...f, cpf: e.target.value })} placeholder="000.000.000-00" />
                  <CampoTexto label="Telefone para contato" value={f.telefone}
                    onChange={(e) => setF({ ...f, telefone: e.target.value })} />
                  <CampoArea label="Necessidades especiais (opcional)" value={f.necessidades}
                    onChange={(e) => setF({ ...f, necessidades: e.target.value })}
                    placeholder="Ex.: cadeirante, acompanhante, restrição de mobilidade" />

                  <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                    <Button variant="success" className="flex-1" disabled={ocupado || !f.nome || !f.cpf}
                      onClick={() => enviar(true)}>
                      <CheckCircle2 />Confirmar presença
                    </Button>
                    <Button variant="outline" disabled={ocupado || !f.nome || !f.cpf} onClick={() => enviar(false)}>
                      <XCircle />Não vou
                    </Button>
                  </div>

                  <p className="pt-2 text-xs text-muted-foreground">
                    Seus dados são utilizados apenas para controle de embarque desta viagem. A confirmação
                    registra data, hora e endereço de origem do acesso.
                  </p>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
