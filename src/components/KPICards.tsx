import React from 'react';
import { Package, DollarSign, Truck, CheckCircle2, AlertTriangle, Clock, Coins } from 'lucide-react';
import { PedidoItem } from '../types';
import { getDaysCount } from '../utils/excel';

interface KPICardsProps {
  pedidos: PedidoItem[];
  baseDate: string;
  onDelayedClick?: () => void;
  onFaturarClick?: () => void;
  onExpedirClick?: () => void;
  onTotalCDClick?: () => void;
  onTotalExpedidoClick?: () => void;
}

export default function KPICards({ pedidos, baseDate, onDelayedClick, onFaturarClick, onExpedirClick, onTotalCDClick, onTotalExpedidoClick }: KPICardsProps) {
  // Counts
  const faturarCount = pedidos.filter(p => !p.nf && !p.dataSaida).length;
  const expedirCount = pedidos.filter(p => p.nf && !p.dataSaida).length;
  const totalCD = faturarCount + expedirCount;
  const totalExpedido = pedidos.filter(p => p.dataSaida).length;

  // % No Prazo / % Atrasado based on Active Billed Orders currently awaiting dispatch inside the CD
  const faturadosAtivos = pedidos.filter(p => p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento);
  const totalFaturadosAtivos = faturadosAtivos.length;

  let noPrazoCount = 0;
  let atrasadoCount = 0;

  faturadosAtivos.forEach(p => {
    const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
    if (dias <= 3) {
      noPrazoCount++;
    } else {
      atrasadoCount++;
    }
  });

  const pctNoPrazo = totalFaturadosAtivos > 0 ? Math.round((noPrazoCount / totalFaturadosAtivos) * 100) : 100;
  const pctAtrasado = totalFaturadosAtivos > 0 ? Math.round((atrasadoCount / totalFaturadosAtivos) * 100) : 0;

  // Deterministic freight cost calculation based on carrier profile and UF
  const getOrderFrete = (p: PedidoItem) => {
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

  const shippedPedidos = pedidos.filter(p => p.dataSaida);
  const totalFreightPaid = shippedPedidos.reduce((sum, p) => sum + getOrderFrete(p), 0);
  const totalShippedValue = shippedPedidos.reduce((sum, p) => sum + (p.valorNf || 0), 0);
  const pctFreightOfValue = totalShippedValue > 0 ? (totalFreightPaid / totalShippedValue) * 100 : 0;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
      {/* CARD 1: TOTAL DE PEDIDOS NO CD */}
      <button
        id="kpi-orders-cd"
        onClick={onTotalCDClick}
        className="relative group overflow-hidden rounded-xl glass-panel kpi-card blue-border p-3 transition-all hover:border-blue-500/50 hover:shadow-lg hover:shadow-blue-500/10 cursor-pointer hover:bg-blue-950/10 text-left w-full select-none"
        title="Clique para ver os detalhes dos pedidos no CD"
      >
        <div className="absolute top-0 right-0 w-24 h-24 bg-blue-500/5 rounded-full blur-2xl transition-all group-hover:bg-blue-500/10"></div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">TOTAL NO CD</span>
          <div className="p-1.5 bg-blue-500/10 rounded-lg text-blue-400">
            <Package className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-1 mt-0.5">
          <span className="text-2xl font-black text-blue-500 tracking-tight">{totalCD}</span>
          <span className="text-[10px] text-zinc-500">pedidos</span>
        </div>
        <p className="text-[9px] text-zinc-500 mt-1 leading-tight">Pedidos atualmente no CD.</p>
        <div className="mt-2 text-[10px] text-zinc-500 flex items-center justify-between border-t border-zinc-850 pt-1.5">
          <span>Insumos Ativos</span>
          <span className="font-mono text-blue-400 font-semibold">{totalCD}</span>
        </div>
      </button>

      {/* CARD 2: DISPONÍVEL PARA FATURAR */}
      <div
        id="kpi-disp-faturar"
        onClick={onFaturarClick}
        className="relative group overflow-hidden rounded-xl glass-panel kpi-card gold-border p-3 transition-all hover:border-gold/80 hover:shadow-lg hover:shadow-gold/15 cursor-pointer hover:bg-gold/5"
        title="Clique para abrir lista de faturados pendentes"
      >
        <div className="absolute top-0 right-0 w-24 h-24 bg-gold/5 rounded-full blur-2xl transition-all group-hover:bg-gold/10"></div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">A FATURAR</span>
          <div className="p-1.5 bg-gold/10 rounded-lg text-gold">
            <DollarSign className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-1 mt-0.5">
          <span className="text-2xl font-black gold-text tracking-tight">{faturarCount}</span>
          <span className="text-[10px] text-zinc-500">unids</span>
        </div>
        <p className="text-[9px] text-zinc-500 mt-1 leading-tight">Aguardando emissão de NF.</p>
        <div className="mt-2 text-[10px] text-zinc-500 flex items-center justify-between border-t border-zinc-850 pt-1.5">
          <span>Pendente PCP</span>
          <span className="font-mono gold-text font-semibold">{faturarCount}</span>
        </div>
      </div>

      {/* CARD 3: DISPONÍVEL PARA EXPEDIR */}
      <div
        id="kpi-disp-expedir"
        onClick={onExpedirClick}
        className="relative group overflow-hidden rounded-xl glass-panel kpi-card light-blue-border p-3 transition-all hover:border-sky-500/80 hover:shadow-lg hover:shadow-sky-500/15 cursor-pointer hover:bg-sky-505/5"
        title="Clique para abrir lista de faturados aguardando expedição"
      >
        <div className="absolute top-0 right-0 w-24 h-24 bg-sky-500/5 rounded-full blur-2xl transition-all group-hover:bg-sky-500/10"></div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">A EXPEDIR</span>
          <div className="p-1.5 bg-sky-500/10 rounded-lg text-sky-450">
            <Truck className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-1 mt-0.5">
          <span className="text-2xl font-black text-sky-500 tracking-tight">{expedirCount}</span>
          <span className="text-[10px] text-zinc-500">unids</span>
        </div>
        <p className="text-[9px] text-zinc-500 mt-1 leading-tight">Faturados aguardando saída.</p>
        <div className="mt-2 text-[10px] text-zinc-500 flex items-center justify-between border-t border-zinc-850 pt-1.5">
          <span>Prontos p/ Carga</span>
          <span className="font-mono text-sky-400 font-semibold">{expedirCount}</span>
        </div>
      </div>

      {/* CARD 4: TOTAL EXPEDIDO */}
      <button
        id="kpi-total-expedido"
        onClick={onTotalExpedidoClick}
        className="relative group overflow-hidden rounded-xl glass-panel kpi-card green-border p-3 transition-all hover:border-green-500/50 hover:shadow-lg hover:shadow-green-500/10 cursor-pointer hover:bg-green-950/10 text-left w-full select-none"
        title="Clique para ver os detalhes dos pedidos expedidos por dia"
      >
        <div className="absolute top-0 right-0 w-24 h-24 bg-green-500/5 rounded-full blur-2xl transition-all group-hover:bg-green-500/10"></div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">TOTAL EXPEDIDO</span>
          <div className="p-1.5 bg-green-500/10 rounded-lg text-green-500">
            <CheckCircle2 className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-1 mt-0.5">
          <span className="text-2xl font-black text-green-500 tracking-tight">{totalExpedido}</span>
          <span className="text-[10px] text-zinc-500">concluídos</span>
        </div>
        <p className="text-[9px] text-zinc-500 mt-1 leading-tight">Pedidos concluídos e carregados.</p>
        <div className="mt-2 text-[10px] text-zinc-500 flex items-center justify-between border-t border-zinc-850 pt-1.5">
          <span>Com Ordem Carga</span>
          <span className="font-mono text-green-400 font-semibold">{totalExpedido}</span>
        </div>
      </button>

      {/* CARD 5: FRETE PAGO */}
      <div 
        id="kpi-frete-pago"
        className="relative group overflow-hidden rounded-xl glass-panel kpi-card gold-border p-3 transition-all hover:border-emerald-500/50 hover:shadow-lg hover:shadow-emerald-500/10 text-left"
        title="Total de frete que já pagamos e percentual referente ao valor total faturado/carregado"
      >
        <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 rounded-full blur-2xl transition-all group-hover:bg-emerald-500/10"></div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">FRETE TOTAL PAGO</span>
          <div className="p-1.5 bg-emerald-500/10 rounded-lg text-emerald-400">
            <Coins className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex flex-col mt-0.5">
          <span className="text-sm font-black text-emerald-400 tracking-tight">
            {totalFreightPaid.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}
          </span>
          <span className="text-[10px] text-zinc-400 font-bold mt-0.5 pr-1">
            {pctFreightOfValue.toFixed(2)}% <span className="text-[8px] text-zinc-500 font-normal">s/ Nf expedidas</span>
          </span>
        </div>
        <p className="text-[8px] text-zinc-500 mt-1 leading-tight">% de Frete sobre Carga.</p>
        <div className="mt-2 text-[10px] text-zinc-500 flex items-center justify-between border-t border-zinc-850 pt-1.5">
          <span>Carga Expedida</span>
          <span className="font-mono text-emerald-500 text-[9px] font-black">
            {totalShippedValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}
          </span>
        </div>
      </div>

      {/* CARD 6: % NO PRAZO */}
      <div id="kpi-on-time" className="relative group overflow-hidden rounded-xl glass-panel kpi-card green-border p-3 transition-all hover:border-green-500/50 hover:shadow-lg hover:shadow-green-500/10">
        <div className="absolute top-0 right-0 w-24 h-24 bg-green-500/5 rounded-full blur-2xl transition-all group-hover:bg-green-500/10"></div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">% NO PRAZO</span>
          <div className="p-1.5 bg-green-500/10 rounded-lg text-green-500">
            <Clock className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-1 mt-0.5">
          <span className="text-2xl font-black text-green-500 tracking-tight">{pctNoPrazo}%</span>
          <span className="text-[10px] text-zinc-500">eficiência</span>
        </div>
        <p className="text-[9px] text-zinc-500 mt-1 leading-tight">Faturados até 3 dias no CD.</p>
        <div className="mt-2 text-[10px] text-zinc-400 border-t border-zinc-850 pt-1.5 flex items-center justify-between">
          <div className="w-2/3 bg-zinc-800 rounded-full h-1 overflow-hidden">
            <div className="bg-green-500 h-full rounded-full" style={{ width: `${pctNoPrazo}%` }}></div>
          </div>
          <span className="font-mono text-[9px] font-bold text-green-400">{noPrazoCount}/{totalFaturadosAtivos}</span>
        </div>
      </div>

      {/* CARD 7: % ATRASADO */}
      <div
        id="kpi-delayed"
        onClick={onDelayedClick}
        className="relative group overflow-hidden rounded-xl glass-panel kpi-card red-border p-3 transition-all hover:border-red-500/80 hover:shadow-lg hover:shadow-red-500/15 cursor-pointer hover:bg-red-955/10"
        title="Clique para abrir lista de faturados em atraso de expedição no CD"
      >
        <div className="absolute top-0 right-0 w-24 h-24 bg-red-500/5 rounded-full blur-2xl transition-all group-hover:bg-red-500/10"></div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">% ATRASADO</span>
          <div className="p-1.5 bg-red-500/10 rounded-lg text-red-500">
            <AlertTriangle className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-1 mt-0.5">
          <span className="text-2xl font-black text-red-500 tracking-tight">{pctAtrasado}%</span>
          <span className="text-[10px] text-zinc-500">atraso</span>
        </div>
        <p className="text-[9px] text-zinc-500 mt-1 leading-tight">Faturados acima de 3 dias.</p>
        <div className="mt-2 text-[10px] text-zinc-400 border-t border-zinc-850 pt-1.5 flex items-center justify-between">
          <div className="w-2/3 bg-zinc-800 rounded-full h-1 overflow-hidden">
            <div className="bg-red-500 h-full rounded-full" style={{ width: `${pctAtrasado}%` }}></div>
          </div>
          <span className="font-mono text-[9px] font-bold text-red-400">{atrasadoCount}/{totalFaturadosAtivos}</span>
        </div>
      </div>
    </div>
  );
}
