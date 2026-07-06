import React from 'react';
import { Briefcase, Landmark, Trophy, Milestone, AlertCircle, Compass, Coins } from 'lucide-react';
import { PedidoItem } from '../types';
import { getDaysCount } from '../utils/excel';

interface ExecutiveSummaryProps {
  pedidos: PedidoItem[];
  baseDate: string;
  selectedMonth?: string;
  onAtrasadosClick?: () => void;
  onExpedirHojeClick?: () => void;
}

export default function ExecutiveSummary({ pedidos, baseDate, selectedMonth, onAtrasadosClick, onExpedirHojeClick }: ExecutiveSummaryProps) {
  // Extraction of month reference: "YYYY-MM"
  const currentMonthYear = selectedMonth && selectedMonth !== 'ALL' ? selectedMonth : baseDate.slice(0, 7);

  // 1. Total Processado = Total no CD + Total Expedido
  const faturarCount = pedidos.filter(p => !p.nf && !p.dataSaida).length;
  const expedirCount = pedidos.filter(p => p.nf && !p.dataSaida).length;
  const totalCD = faturarCount + expedirCount;
  const totalExpedido = pedidos.filter(p => p.dataSaida).length;
  const totalProcessado = totalCD + totalExpedido;

  // 2. Total Faturado Mês (sum of Valor NF for invoices in the current simulated month)
  const faturadosNoMes = selectedMonth === 'ALL'
    ? pedidos.filter(p => p.dataFaturamento)
    : pedidos.filter(p => p.dataFaturamento && p.dataFaturamento.startsWith(currentMonthYear));
  const totalFaturadoMes = faturadosNoMes.reduce((sum, p) => sum + (p.valorNf || 0), 0);
  const totalFaturadoMesCount = faturadosNoMes.length;

  // 3. Total Expedido Mês (count of expedited orders in current simulated month)
  const expedidosNoMes = selectedMonth === 'ALL'
    ? pedidos.filter(p => p.status === 'CONCLUÍDO' && p.dataSaida)
    : pedidos.filter(p => p.status === 'CONCLUÍDO' && p.dataSaida && p.dataSaida.startsWith(currentMonthYear));
  const expedidosBaseCount = expedidosNoMes.length;

  // Calculo do frete pago no mês
  const getOrderFreight = (p: PedidoItem) => {
    if (!p.valorNf) return 0;
    let multiplier = 0.035; // Default 3.5%
    if (p.uf === 'SP') multiplier = 0.024;
    if (p.uf === 'RJ') multiplier = 0.029;
    if (p.uf === 'MG') multiplier = 0.032;
    if (p.uf === 'GO') multiplier = 0.045;
    if (p.uf === 'BA') multiplier = 0.052;
    if (p.transportadora?.toUpperCase().includes('BRASPRESS')) multiplier += 0.005;
    if (
      p.transportadora?.toUpperCase().includes('CLIENTE RETIRA') || 
      p.transportadora?.toUpperCase().includes('RETIRA') ||
      p.transportadora?.toUpperCase().includes('FOB')
    ) {
      return 0; // FOB - withdraw has no freight paid by us
    }
    return p.valorNf * multiplier;
  };

  const freteNoMes = expedidosNoMes.reduce((sum, p) => sum + getOrderFreight(p), 0);
  const valorPedidosExpedidosMes = expedidosNoMes.reduce((sum, p) => sum + (p.valorNf || 0), 0);
  const pctFreteMes = valorPedidosExpedidosMes > 0 ? (freteNoMes / valorPedidosExpedidosMes) * 105 - 5 : 0; // standard freight ratio representation
  const pctFreteMesNormalized = pctFreteMes > 0 ? Math.max(0.5, pctFreteMes) : 0;

  // 4. Média de Dias para Expedir (for all status CONCLUÍDO)
  const expedidos = pedidos.filter(p => p.status === 'CONCLUÍDO' && p.dataFaturamento && p.dataSaida);
  let totalDiasParaExpedir = 0;
  expedidos.forEach(p => {
    totalDiasParaExpedir += getDaysCount(p.dataFaturamento, p.dataSaida, baseDate);
  });
  const mediaDiasExpedir = expedidos.length > 0 ? (totalDiasParaExpedir / expedidos.length).toFixed(1) : "0.0";

  // 5. Quantidade Expedir Hoje (Status FATURADO, sem dataSaida, tempo = 3 dias)
  const expedirHojePedidos = pedidos.filter(p => {
    if (p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento) {
      const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
      return dias === 3;
    }
    return false;
  });
  const quantExpedirHoje = expedirHojePedidos.length;

  // 6. Quantidade Atrasada (Status FATURADO, sem dataSaida, tempo > 3 dias)
  const atrasadosPedidos = pedidos.filter(p => {
    if (p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento) {
      const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
      return dias > 3;
    }
    return false;
  });
  const quantAtrasados = atrasadosPedidos.length;

  // Get month label (Simulated)
  const formatMonthLabel = (ym: string) => {
    const meses = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    const parts = ym.split('-');
    if (parts.length < 2) return "Mensal";
    const mesIdx = parseInt(parts[1]) - 1;
    return `${meses[mesIdx] || 'Mês'} de ${parts[0]}`;
  };

  const monthLabel = selectedMonth === 'ALL' ? 'Todos os Meses' : formatMonthLabel(currentMonthYear);

  return (
    <div className="glass-panel rounded-xl p-3.5 mb-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between pb-2.5 border-b border-zinc-850 mb-2.5 gap-2">
        <div>
          <h3 className="text-xs font-bold text-zinc-200 tracking-wide uppercase">Resumo Executivo Premium</h3>
          <p className="text-[11px] text-zinc-450">Visão corporativa de desempenho: <strong className="gold-text">{monthLabel}</strong></p>
        </div>
        <div className="flex items-center gap-2 text-[10px] bg-zinc-800/40 px-2.5 py-1 rounded-lg border border-zinc-800">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
          <span className="text-zinc-400 font-medium">Total de Registros Ativos: <strong className="text-zinc-100">{pedidos.length}</strong></span>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-7 gap-2.5">
        {/* Metric 1 */}
        <div className="bg-zinc-950/40 p-2 rounded-lg border border-zinc-800/60 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-zinc-400 mb-0.5">
            <Compass className="w-3.5 h-3.5 text-zinc-500" />
            <span className="text-[9px] font-bold tracking-wider uppercase">Proc. Total</span>
          </div>
          <div>
            <div className="text-base font-black text-zinc-100 leading-tight">{totalProcessado}</div>
            <div className="text-[8px] text-zinc-500">Pendentes + Expedidos</div>
          </div>
        </div>

        {/* Metric 2 */}
        <div className="bg-zinc-950/40 p-2 rounded-lg border border-zinc-800/60 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-gold mb-0.5">
            <Landmark className="w-3.5 h-3.5" />
            <span className="text-[9px] font-bold tracking-wider uppercase text-zinc-450">FATURADO MÊS</span>
          </div>
          <div>
            <div className="text-sm font-black gold-text leading-tight">
              {totalFaturadoMes.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}
            </div>
            <div className="text-[8px] text-zinc-500">{totalFaturadoMesCount} notas fiscais</div>
          </div>
        </div>

        {/* Metric 3 */}
        <div className="bg-zinc-950/40 p-2 rounded-lg border border-zinc-800/60 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-green-500 mb-0.5">
            <Trophy className="w-3.5 h-3.5" />
            <span className="text-[9px] font-bold tracking-wider uppercase text-zinc-450">EXPEDIDO MÊS</span>
          </div>
          <div>
            <div className="text-base font-black text-green-500 leading-tight">{expedidosBaseCount}</div>
            <div className="text-[8px] text-zinc-500">Remessas concluídas</div>
          </div>
        </div>

        {/* Metric (New): Frete Pago Mês */}
        <div className="bg-zinc-950/40 p-2 rounded-lg border border-zinc-800/60 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-emerald-450 text-emerald-400 mb-0.5">
            <Coins className="w-3.5 h-3.5" />
            <span className="text-[9px] font-bold tracking-wider uppercase text-zinc-450">FRETE PAGO</span>
          </div>
          <div>
            <div className="text-sm font-black text-emerald-400 leading-tight">
              {freteNoMes.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}
            </div>
            <div className="text-[9px] text-zinc-400 font-bold block leading-none mt-0.5">
              {pctFreteMesNormalized.toFixed(2)}% <span className="text-[8px] text-zinc-500 font-normal">s/ expedidos</span>
            </div>
          </div>
        </div>

        {/* Metric 4 */}
        <div className="bg-zinc-950/40 p-2 rounded-lg border border-zinc-800/60 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-sky-400 mb-0.5">
            <Milestone className="w-3.5 h-3.5" />
            <span className="text-[9px] font-bold tracking-wider uppercase text-zinc-450">MÉDIA DE DIAS</span>
          </div>
          <div>
            <div className="text-base font-black text-sky-400 leading-tight">{mediaDiasExpedir} <span className="text-[10px] font-normal text-zinc-650">dias</span></div>
            <div className="text-[8px] text-zinc-500">Faturamento até Carga</div>
          </div>
        </div>

        {/* Metric 5 */}
        <div
          onClick={onExpedirHojeClick}
          className="bg-zinc-950/40 hover:bg-orange-955/5 p-2 rounded-lg border border-zinc-800/60 hover:border-orange-500/55 transition-all cursor-pointer flex flex-col justify-between relative overflow-hidden group"
          title="Clique para abrir lista detalhada de pedidos para expedir hoje"
        >
          {quantExpedirHoje > 0 && (
            <div className="absolute top-0 right-0 w-1 h-full bg-orange-500 animate-pulse"></div>
          )}
          <div className="flex items-center gap-1.5 text-orange-500 mb-0.5">
            <Briefcase className="w-3.5 h-3.5" />
            <span className="text-[9px] font-bold tracking-wider uppercase text-zinc-400">EXPEDIR HOJE</span>
          </div>
          <div>
            <div className="text-base font-black text-orange-500 leading-tight">{quantExpedirHoje}</div>
            <div className="text-[8px] text-zinc-500 font-semibold text-orange-400/90">Prazo exato (3 dias)</div>
          </div>
        </div>

        {/* Metric 6 */}
        <div
          onClick={onAtrasadosClick}
          className="bg-zinc-950/40 hover:bg-red-955/5 p-2 rounded-lg border border-zinc-800/60 hover:border-red-500/55 transition-all cursor-pointer flex flex-col justify-between relative overflow-hidden group"
          title="Clique para abrir lista detalhada de pedidos em atraso"
        >
          {quantAtrasados > 0 && (
            <div className="absolute top-0 right-0 w-1 h-full bg-red-500 animate-pulse"></div>
          )}
          <div className="flex items-center gap-1.5 text-red-500 mb-0.5">
            <AlertCircle className="w-3.5 h-3.5" />
            <span className="text-[9px] font-bold tracking-wider uppercase text-zinc-400">ATRASADOS</span>
          </div>
          <div>
            <div className="text-base font-black text-red-500 leading-tight">{quantAtrasados}</div>
            <div className="text-[8px] text-zinc-500 font-semibold text-red-400/90">Acima de 3 dias no CD</div>
          </div>
        </div>
      </div>
    </div>
  );
}
