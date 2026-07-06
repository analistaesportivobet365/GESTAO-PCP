import React, { useState } from 'react';
import { User, MapPin, Building, ChevronRight, BarChart3 } from 'lucide-react';
import { PedidoItem } from '../types';
import { getDaysCount } from '../utils/excel';

interface DelayRankingsProps {
  pedidos: PedidoItem[];
  baseDate: string;
}

export default function DelayRankings({ pedidos, baseDate }: DelayRankingsProps) {
  // Get active delayed orders (Invoiced, not shipped, > 3 days)
  const delayedPedidos = pedidos.filter(p => {
    if (p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento) {
      const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
      return dias > 3;
    }
    return false;
  }).map(p => ({
    ...p,
    dias: p.dataFaturamento ? getDaysCount(p.dataFaturamento, undefined, baseDate) : 0
  }));

  // Group by Cliente
  const clienteGroups: { [key: string]: { name: string, count: number, totalDays: number } } = {};
  delayedPedidos.forEach(p => {
    if (!clienteGroups[p.cliente]) {
      clienteGroups[p.cliente] = { name: p.cliente, count: 0, totalDays: 0 };
    }
    clienteGroups[p.cliente].count += 1;
    clienteGroups[p.cliente].totalDays += p.dias;
  });
  const rankingClientes = Object.values(clienteGroups).sort((a, b) => b.totalDays - a.totalDays);

  // Group by Cidade
  const cidadeGroups: { [key: string]: { name: string, count: number, totalDays: number, uf: string } } = {};
  delayedPedidos.forEach(p => {
    const key = `${p.cidade}-${p.uf}`;
    if (!cidadeGroups[key]) {
      cidadeGroups[key] = { name: p.cidade, count: 0, totalDays: 0, uf: p.uf };
    }
    cidadeGroups[key].count += 1;
    cidadeGroups[key].totalDays += p.dias;
  });
  const rankingCidades = Object.values(cidadeGroups).sort((a, b) => b.totalDays - a.totalDays);

  // Group by UF
  const ufGroups: { [key: string]: { name: string, count: number, totalDays: number } } = {};
  delayedPedidos.forEach(p => {
    if (!ufGroups[p.uf]) {
      ufGroups[p.uf] = { name: p.uf, count: 0, totalDays: 0 };
    }
    ufGroups[p.uf].count += 1;
    ufGroups[p.uf].totalDays += p.dias;
  });
  const rankingUFs = Object.values(ufGroups).sort((a, b) => b.totalDays - a.totalDays);

  const maxDaysCliente = rankingClientes.length > 0 ? rankingClientes[0].totalDays : 1;
  const maxDaysCidade = rankingCidades.length > 0 ? rankingCidades[0].totalDays : 1;
  const maxDaysUF = rankingUFs.length > 0 ? rankingUFs[0].totalDays : 1;

  return (
    <div className="glass-panel rounded-xl p-5 mb-6">
      <div className="flex items-center gap-2 mb-4">
        <BarChart3 className="w-5 h-5 text-gold" />
        <h4 className="text-base font-bold text-zinc-100 uppercase tracking-wide">
          Ranking de Gargalos (Atraso Acumulado)
        </h4>
        <span className="text-[10px] text-zinc-500 font-mono font-bold">(Com base nos dias totais aguardando)</span>
      </div>

      {delayedPedidos.length === 0 ? (
        <div className="h-40 flex flex-col items-center justify-center text-zinc-500 text-xs border border-dashed border-zinc-800 rounded-lg">
          Nenhum atraso ativo para gerar rankings de bottleneck operacional.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Rank 1: Cliente */}
          <div className="bg-zinc-950/40 p-4 rounded-xl border border-zinc-800/60">
            <div className="flex items-center gap-2 mb-3 border-b border-zinc-800/40 pb-2">
              <User className="w-4 h-4 text-sky-450" />
              <span className="text-xs font-bold text-zinc-200 uppercase tracking-widest">Por Cliente</span>
            </div>
            <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
              {rankingClientes.map((item, idx) => {
                const pct = Math.max(8, Math.round((item.totalDays / maxDaysCliente) * 100));
                return (
                  <div key={idx} className="text-xs">
                    <div className="flex justify-between font-medium text-zinc-300 mb-1">
                      <span className="truncate max-w-[160px] text-zinc-300" title={item.name}>
                        {idx + 1}. {item.name}
                      </span>
                      <span className="font-mono text-[11px] text-red-400 font-bold">
                        {item.totalDays}d <span className="text-zinc-550 text-[10px]">({item.count} ped)</span>
                      </span>
                    </div>
                    <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                      <div className="bg-sky-500/80 h-full rounded-full" style={{ width: `${pct}%` }}></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Rank 2: Cidade */}
          <div className="bg-zinc-950/40 p-4 rounded-xl border border-zinc-800/60">
            <div className="flex items-center gap-2 mb-3 border-b border-zinc-800/40 pb-2">
              <MapPin className="w-4 h-4 text-gold" />
              <span className="text-xs font-bold text-zinc-200 uppercase tracking-widest">Por Cidade</span>
            </div>
            <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
              {rankingCidades.map((item, idx) => {
                const pct = Math.max(8, Math.round((item.totalDays / maxDaysCidade) * 100));
                return (
                  <div key={idx} className="text-xs">
                    <div className="flex justify-between font-medium text-zinc-300 mb-1">
                      <span className="truncate max-w-[160px] text-zinc-300" title={`${item.name} - ${item.uf}`}>
                        {idx + 1}. {item.name} / {item.uf}
                      </span>
                      <span className="font-mono text-[11px] text-red-400 font-bold">
                        {item.totalDays}d <span className="text-zinc-550 text-[10px]">({item.count} ped)</span>
                      </span>
                    </div>
                    <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                      <div className="bg-gold h-full rounded-full" style={{ width: `${pct}%` }}></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Rank 3: UF */}
          <div className="bg-zinc-950/40 p-4 rounded-xl border border-zinc-800/60">
            <div className="flex items-center gap-2 mb-3 border-b border-zinc-800/40 pb-2">
              <Building className="w-4 h-4 text-emerald-405" />
              <span className="text-xs font-bold text-zinc-200 uppercase tracking-widest">Por Estado (UF)</span>
            </div>
            <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
              {rankingUFs.map((item, idx) => {
                const pct = Math.max(8, Math.round((item.totalDays / maxDaysUF) * 100));
                return (
                  <div key={idx} className="text-xs">
                    <div className="flex justify-between font-medium text-zinc-300 mb-1">
                      <span className="text-zinc-300">{idx + 1}. {item.name}</span>
                      <span className="font-mono text-[11px] text-red-400 font-bold">
                        {item.totalDays}d <span className="text-zinc-550 text-[10px]">({item.count} ped)</span>
                      </span>
                    </div>
                    <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                      <div className="bg-emerald-500/80 h-full rounded-full" style={{ width: `${pct}%` }}></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
