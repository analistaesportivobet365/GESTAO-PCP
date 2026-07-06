import React, { useState } from 'react';
import { Clock, AlertTriangle, ArrowUpRight, Flame, CheckCircle2, Truck, Copy, Check } from 'lucide-react';
import { PedidoItem } from '../types';
import { getDaysCount } from '../utils/excel';

interface OperationalAlertsProps {
  pedidos: PedidoItem[];
  baseDate: string;
}

export default function OperationalAlerts({ pedidos, baseDate }: OperationalAlertsProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyMessage = (pedidoId: string, carrier: string, clientName: string, daysTransito: number, nf: string) => {
    const message = `Prezada equipe da ${carrier},\n\nSolicitamos urgência na entrega referente ao Pedido #${pedidoId} (NF: ${nf || 'Não informada'}) destinado ao cliente ${clientName}.\nO produto já foi expedido do nosso CD há ${daysTransito} dias e consta como pendente de entrega no sistema.\n\nFavor nos atualizar com o status real da carga e previsão imediata da finalização desta entrega.\n\nAtenciosamente,\nEquipe PCP Logística`;
    
    navigator.clipboard.writeText(message);
    setCopiedId(pedidoId);
    setTimeout(() => {
      setCopiedId(null);
    }, 2000);
  };

  // Expedir Hoje: Active custom status of FATURADO and without dataSaida, where days = 3
  const expedirHojeList = pedidos.filter(p => {
    if (p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento) {
      const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
      return dias === 3;
    }
    return false;
  }).map(p => ({
    ...p,
    dias: p.dataFaturamento ? getDaysCount(p.dataFaturamento, undefined, baseDate) : 0
  }));

  // Atrasados: Active status of FATURADO and without dataSaida, where days > 3
  // Ordered from longest wait to shortest wait (most delayed to least delayed)
  const atrasadosList = pedidos.filter(p => {
    if (p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento) {
      const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
      return dias > 3;
    }
    return false;
  }).map(p => ({
    ...p,
    dias: p.dataFaturamento ? getDaysCount(p.dataFaturamento, undefined, baseDate) : 0
  })).sort((a, b) => b.dias - a.dias); // Descending

  // Cobrança Transporte: Shipped (dataSaida is present) but not delivered (dataEntrega is empty) for more than 5 days
  const cobrancaTransporteList = pedidos.filter(p => {
    if (p.dataSaida && !p.dataEntrega && !p.desistencia) {
      const dias = getDaysCount(p.dataSaida, undefined, baseDate);
      return dias > 5;
    }
    return false;
  }).map(p => ({
    ...p,
    diasTransito: p.dataSaida ? getDaysCount(p.dataSaida, undefined, baseDate) : 0
  })).sort((a, b) => b.diasTransito - a.diasTransito);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
      {/* Column A: EXPEDIR HOJE (3 Dias) */}
      <div id="alerts-expedir-hoje" className="glass-panel kpi-card border-t-orange-500 rounded-xl overflow-hidden p-5 relative">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-3 w-3 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-orange-550"></span>
            </span>
            <h4 className="text-base font-bold text-zinc-105 flex items-center gap-2">
              <Clock className="w-5 h-5 text-orange-500" />
              EXPEDIR HOJE (Prazo Crítico)
            </h4>
          </div>
          <span className="text-xs bg-orange-950/50 text-orange-400 font-bold border border-orange-850 px-2 py-0.5 rounded-full">
            {expedirHojeList.length} {expedirHojeList.length === 1 ? 'pedido' : 'pedidos'}
          </span>
        </div>

        {expedirHojeList.length === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center text-zinc-500 text-xs border border-dashed border-zinc-800 rounded-lg">
            <Flame className="w-5 h-5 text-zinc-650 mb-2" />
            Nenhum pedido atinge o prazo de 3 dias hoje.
          </div>
        ) : (
          <div className="max-h-60 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
            {expedirHojeList.map((p) => (
              <div key={p.id} className="flex items-center justify-between p-3 rounded-lg bg-orange-500/5 border border-orange-500/10 hover:bg-orange-500/10 transition-colors">
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-zinc-200 font-sans"># {p.pedido}</span>
                    <span className="text-[10px] bg-zinc-800 text-zinc-300 font-mono px-1.5 py-0.5 rounded border border-zinc-700">NF: {p.nf}</span>
                  </div>
                  <span className="text-xs text-zinc-400 mt-1 line-clamp-1">{p.cliente}</span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-xs font-bold text-orange-400">{p.dias} dias no CD</span>
                  <span className="text-[9px] text-zinc-500 font-mono mt-0.5 font-bold">Fat: {p.dataFaturamento}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Column B: ATRASADOS (> 3 Dias) */}
      <div id="alerts-atrasados" className="glass-panel kpi-card border-t-red-500 rounded-xl overflow-hidden p-5 relative">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-3 w-3 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
            </span>
            <h4 className="text-base font-bold text-zinc-105 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-red-500" />
              ALERTAS ATRASADOS (Prazo Excedido)
            </h4>
          </div>
          <span className="text-xs bg-red-950/50 text-red-400 font-bold border border-red-900/50 px-2 py-0.5 rounded-full animate-pulse">
            {atrasadosList.length} {atrasadosList.length === 1 ? 'pedido' : 'pedidos'}
          </span>
         </div>

        {atrasadosList.length === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center text-zinc-500 text-xs border border-dashed border-zinc-800 rounded-lg">
            <CheckCircle2 className="w-5 h-5 text-zinc-650 mb-2" />
            Excelente! Nenhum recebimento atrasado no pátio.
          </div>
        ) : (
          <div className="max-h-60 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
            {atrasadosList.map((p) => (
              <div key={p.id} className="flex items-center justify-between p-3 rounded-lg bg-red-500/5 border border-red-500/10 hover:bg-red-500/10 transition-colors">
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-zinc-200 font-sans"># {p.pedido}</span>
                    <span className="text-[10px] bg-zinc-800 text-zinc-300 font-mono px-1.5 py-0.5 rounded border border-zinc-700">NF: {p.nf}</span>
                  </div>
                  <span className="text-xs text-zinc-400 mt-1 line-clamp-1">{p.cliente}</span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-xs font-bold text-red-500 flex items-center gap-1">
                    {p.dias} dias no CD
                    <ArrowUpRight className="w-3   h-3 text-red-500" />
                  </span>
                  <span className="text-[9px] text-zinc-500 font-mono mt-0.5 font-bold">Fat: {p.dataFaturamento}</span>
                </div>
              </div>
            ))}
          </div>
         )}
      </div>

      {/* Column C: COBRANÇA DE TRANSPORTE (> 5 Dias em Trânsito) */}
      <div id="alerts-transporte-cobrar" className="glass-panel kpi-card border-t-amber-500 rounded-xl overflow-hidden p-5 relative">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-3 w-3 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500"></span>
            </span>
            <h4 className="text-base font-bold text-zinc-105 flex items-center gap-2">
              <Truck className="w-5 h-5 text-amber-500" />
              COBRAR TRANSPORTADOR (&gt; 5 Dias)
            </h4>
          </div>
          <span className="text-xs bg-amber-950/50 text-amber-400 font-bold border border-amber-900/50 px-2 py-0.5 rounded-full animate-pulse">
            {cobrancaTransporteList.length} {cobrancaTransporteList.length === 1 ? 'pedido' : 'pedidos'}
          </span>
         </div>

        {cobrancaTransporteList.length === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center text-zinc-500 text-xs border border-dashed border-zinc-800 rounded-lg">
            <CheckCircle2 className="w-5 h-5 text-zinc-650 mb-2" />
            Excelente! Sem atrasos críticos em transporte.
          </div>
        ) : (
          <div className="max-h-60 overflow-y-auto space-y-2 pr-1 custom-scrollbar w-full">
            {cobrancaTransporteList.map((p) => (
              <div key={p.id} className="flex flex-col p-3 rounded-lg bg-amber-500/5 border border-amber-500/10 hover:bg-amber-500/10 transition-colors">
                <div className="flex items-center justify-between">
                  <div className="flex flex-col">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-zinc-200 font-sans"># {p.pedido}</span>
                      <span className="text-[10px] bg-zinc-800 text-zinc-300 font-mono px-1.5 py-0.5 rounded border border-zinc-700">NF: {p.nf || 'S/N'}</span>
                    </div>
                    <span className="text-xs text-zinc-400 mt-1 line-clamp-1">{p.cliente}</span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-xs font-bold text-amber-500 flex items-center gap-1">
                      {p.diasTransito} dias em trânsito
                    </span>
                    <span className="text-[9px] text-zinc-500 font-mono mt-0.5 font-bold">Saída: {p.dataSaida?.split('-').reverse().join('/')}</span>
                  </div>
                </div>

                <div className="mt-2.5 pt-2 border-t border-zinc-800/60 flex items-center justify-between gap-2">
                  <div className="truncate text-[10px] font-sans">
                    <span className="text-zinc-500 font-bold">Transp.:</span>{' '}
                    <strong className="text-amber-400 uppercase font-bold">{p.transportadora || 'Não Definido'}</strong>
                  </div>
                  <button
                    onClick={() => handleCopyMessage(p.pedido, p.transportadora || 'Transportadora', p.cliente, p.diasTransito, p.nf || '')}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[9px] font-black uppercase tracking-wider transition-all border shrink-0 ${
                      copiedId === p.pedido
                        ? 'bg-emerald-950/40 text-emerald-400 border-emerald-900/40'
                        : 'bg-zinc-900 hover:bg-zinc-850 text-gold hover:text-white border-zinc-700 hover:border-zinc-550 cursor-pointer'
                    }`}
                    title="Copiar texto de cobrança formal pré-formatado"
                  >
                    {copiedId === p.pedido ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Cobrar</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
         )}
      </div>
    </div>
  );
}
