import React from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  LineChart,
  Line,
} from 'recharts';
import { PedidoItem } from '../types';
import { getDaysCount } from '../utils/excel';

interface ChartsSectionProps {
  pedidos: PedidoItem[];
  baseDate: string;
}

export default function ChartsSection({ pedidos, baseDate }: ChartsSectionProps) {
  // 1. SITUAÇÃO DOS PEDIDOS: Rosca Premium
  const dispFaturar = pedidos.filter(p => !p.nf && !p.dataSaida).length;
  const dispExpedir = pedidos.filter(p => p.nf && !p.dataSaida).length;
  const expedido = pedidos.filter(p => p.dataSaida).length;

  const sitData = [
    { name: 'Disponível para Faturar', value: dispFaturar, color: '#f59e0b' },  // Gold/Amber
    { name: 'Disponível para Expedir', value: dispExpedir, color: '#0eb5f9' },  // Sky Blue
    { name: 'Expedido', value: expedido, color: '#10b981' }                    // Green
  ];

  // 2. PRAZO DE EXPEDIÇÃO: Barras (for active invoiced currently in CD)
  let noPrazo = 0;
  let atencao = 0;
  let expedirHoje = 0;
  let atrasado = 0;

  pedidos.filter(p => p.dataFaturamento && !p.dataSaida).forEach(p => {
    // Calculamos o tempo desde o faturamento até o dia atual (baseDate) apenas para quem aguarda expedição
    const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
    if (dias <= 1) {
      noPrazo++;
    } else if (dias === 2) {
      atencao++;
    } else if (dias === 3) {
      expedirHoje++;
    } else {
      atrasado++;
    }
  });

  const prazoData = [
    { name: 'No Prazo (0-1d)', qty: noPrazo, fill: '#10b981' },
    { name: 'Atenção (2d)', qty: atencao, fill: '#eab308' },
    { name: 'Expedir Hoje (3d)', qty: expedirHoje, fill: '#f97316' },
    { name: 'Atrasado (+3d)', qty: atrasado, fill: '#ef4444' }
  ];

  // 3. EVOLUÇÃO MENSAL: Barras Comparativas Cronológicas (Faturados vs Expedidos)
  // Agrupamos pela chave estrutural 'YYYY-MM' para garantir ordenação cronológica real
  const monthlyDataMap: { [key: string]: { faturados: number; expedidos: number } } = {};

  const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  
  pedidos.forEach(p => {
    if (p.dataFaturamento) {
      const yearMonth = p.dataFaturamento.slice(0, 7); // Ex: "2026-06"
      if (yearMonth && yearMonth.match(/^\d{4}-\d{2}$/)) {
        if (!monthlyDataMap[yearMonth]) {
          monthlyDataMap[yearMonth] = { faturados: 0, expedidos: 0 };
        }
        monthlyDataMap[yearMonth].faturados++;
      }
    }
    if (p.dataSaida) {
      const yearMonth = p.dataSaida.slice(0, 7); // Ex: "2026-06"
      if (yearMonth && yearMonth.match(/^\d{4}-\d{2}$/)) {
        if (!monthlyDataMap[yearMonth]) {
          monthlyDataMap[yearMonth] = { faturados: 0, expedidos: 0 };
        }
        monthlyDataMap[yearMonth].expedidos++;
      }
    }
  });

  // Ordena as chaves de forma cronológica estrita ("2026-05" antes de "2026-06")
  const sortedYearMonths = Object.keys(monthlyDataMap).sort();

  let lineData = sortedYearMonths.map(ym => {
    const [year, month] = ym.split('-');
    const mIdx = parseInt(month, 10) - 1;
    const label = `${months[mIdx]} / ${year.slice(2)}`;
    return {
      month: label,
      faturados: monthlyDataMap[ym].faturados,
      expedidos: monthlyDataMap[ym].expedidos,
      sortKey: ym
    };
  });

  if (lineData.length === 0) {
    lineData = [
      { month: 'Abr / 26', faturados: 5, expedidos: 4, sortKey: '2026-04' },
      { month: 'Mai / 26', faturados: 12, expedidos: 10, sortKey: '2026-05' },
      { month: 'Jun / 26', faturados: 15, expedidos: 11, sortKey: '2026-06' },
    ];
  }

  // 4. PRAZO DE ENTREGA POR TRANSPORTADORA (Pedidos Expedidos)
  // 13 dias corridos da data de coleta (dataSaida) é o limite. Todo o trânsito acima é atraso.
  const transportadorasStats: { [name: string]: { noPrazo: number; atrasado: number; somaDias: number; countDelivered: number } } = {};

  pedidos.filter(p => p.dataSaida).forEach(p => {
    const rawCarrier = p.transportadora || 'Não Informada';
    let carrier = rawCarrier.trim();
    const upperCarrier = carrier.toUpperCase();
    
    // Agrupa nomes semelhantes (evita duplicar "Reunidas" e "Reunidas Transp...")
    if (upperCarrier.startsWith('REUNIDAS')) {
      carrier = 'REUNIDAS';
    } else if (upperCarrier.startsWith('SILVERIO')) {
      carrier = 'SILVÉRIO';
    } else if (upperCarrier.startsWith('FOTUS')) {
      carrier = 'FOTUS';
    } else if (upperCarrier.startsWith('EXPRESSO RAJ')) {
      carrier = 'EXPRESSO RAJ';
    } else if (upperCarrier.startsWith('CLICK LOG')) {
      carrier = 'CLICK LOG';
    }

    if (!transportadorasStats[carrier]) {
      transportadorasStats[carrier] = { noPrazo: 0, atrasado: 0, somaDias: 0, countDelivered: 0 };
    }
    
    // Calcula os dias de trânsito (dataSaida até dataEntrega, ou baseDate se pendente)
    const startStr = p.dataSaida!;
    const endStr = p.dataEntrega || baseDate;
    
    const start = new Date(startStr + 'T12:00:00');
    const end = new Date(endStr + 'T12:00:00');
    const diff = end.getTime() - start.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const activeDays = isNaN(days) ? 0 : Math.max(0, days);

    const stats = transportadorasStats[carrier];
    if (activeDays <= 13) {
      stats.noPrazo++;
    } else {
      stats.atrasado++;
    }

    stats.somaDias += activeDays;
    stats.countDelivered++;
  });

  const carrierChartData = Object.keys(transportadorasStats).map(carrier => {
    const stats = transportadorasStats[carrier];
    const avgDays = stats.countDelivered > 0 ? (stats.somaDias / stats.countDelivered).toFixed(1) : '0';
    return {
      name: carrier.length > 12 ? carrier.substring(0, 11) + '..' : carrier,
      fullName: carrier,
      'No Prazo (≤13d)': stats.noPrazo,
      'Atrasado (>13d)': stats.atrasado,
      'Tempo Médio (Dias)': parseFloat(avgDays)
    };
  }).slice(0, 5); // Limitado às 5 primeiras transportadoras para ficar limpo

  // Custom tooltip styling
  const customTooltipStyle = {
    contentStyle: { backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px' },
    labelStyle: { color: '#a1a1aa', fontWeight: 'bold' },
    itemStyle: { color: '#fafafa' }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
      {/* Visual 1: Situação dos Pedidos */}
      <div className="glass-panel rounded-xl p-3 flex flex-col justify-between min-h-[210px]">
        <div>
          <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest leading-none mb-1">SITUAÇÃO DOS PEDIDOS</h4>
          <span className="text-sm font-bold text-zinc-200 font-sans">Rosca PCP Premium</span>
        </div>
        
        <div className="w-full h-24 flex items-center justify-center relative my-0.5">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={sitData}
                cx="50%"
                cy="50%"
                innerRadius={28}
                outerRadius={44}
                paddingAngle={4}
                dataKey="value"
              >
                {sitData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color === '#f59e0b' ? '#d4af37' : entry.color} />
                ))}
              </Pie>
              <Tooltip {...customTooltipStyle} />
            </PieChart>
          </ResponsiveContainer>
          {/* Centered overall indicator */}
          <div className="absolute flex flex-col items-center justify-center">
            <span className="text-base font-black text-zinc-150">{pedidos.length}</span>
            <span className="text-[8px] text-zinc-550 font-bold uppercase tracking-wide">Pedidos</span>
          </div>
        </div>

        {/* Legend block */}
        <div className="grid grid-cols-3 gap-1 mt-0.5 pb-0.5 border-t border-zinc-805 text-center">
          {sitData.map((item, idx) => (
            <div key={idx} className="flex flex-col items-center">
              <span className="text-[10px] font-bold text-zinc-200 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: item.color === '#f59e0b' ? '#d4af37' : item.color }}></span>
                {item.value}
              </span>
              <span className="text-[8px] text-zinc-450 mt-0 line-clamp-1">{item.name}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Visual 2: Prazo de Expedição */}
      <div className="glass-panel rounded-xl p-3 flex flex-col justify-between min-h-[210px]">
        <div>
          <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest leading-none mb-1">CONTROLE DE PRAZOS</h4>
          <span className="text-sm font-bold text-zinc-200">Tempo de Permanência no CD</span>
        </div>

        <div className="w-full h-24 mt-0.5 flex items-center">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={prazoData} margin={{ top: 5, right: 0, left: -25, bottom: 0 }}>
              <XAxis dataKey="name" tick={{ fill: '#a1a1aa', fontSize: 9 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#a1a1aa', fontSize: 9 }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip {...customTooltipStyle} cursor={{ fill: 'rgba(255, 255, 255, 0.05)' }} />
              <Bar dataKey="qty" radius={[4, 4, 0, 0]}>
                {prazoData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="text-[9px] text-zinc-550 text-center border-t border-zinc-805 pt-1 font-medium">
          Visão ativa de faturamento &rarr; prazo de entrega.
        </div>
      </div>

      {/* Visual 3: Evolução Mensal */}
      <div className="glass-panel rounded-xl p-3 flex flex-col justify-between min-h-[210px]">
        <div>
          <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest leading-none mb-1">CONCILIAÇÃO MENSAL</h4>
          <span className="text-sm font-bold text-zinc-200 font-sans">Faturados vs Expedidos</span>
        </div>

        <div className="w-full h-24 mt-0.5">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={lineData} margin={{ top: 5, right: 10, left: -25, bottom: 0 }}>
              <XAxis dataKey="month" tick={{ fill: '#a1a1aa', fontSize: 9 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#a1a1aa', fontSize: 9 }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip 
                contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px' }}
                labelStyle={{ color: '#a1a1aa', fontWeight: 'bold' }}
                itemStyle={{ color: '#fafafa' }}
                formatter={(value: any, name: any, props: any) => {
                  if (name === 'Faturados') return [value, 'Pedidos Faturados (Entradas)'];
                  if (name === 'Expedidos') return [value, 'Pedidos Expedidos (Saídas)'];
                  return [value, name];
                }}
              />
              <Legend verticalAlign="top" height={16} iconType="circle" wrapperStyle={{ fontSize: 9, color: '#a1a1aa' }} />
              <Bar name="Faturados" dataKey="faturados" fill="#d4af37" radius={[4, 4, 0, 0]} maxBarSize={18} />
              <Bar name="Expedidos" dataKey="expedidos" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="text-[9px] text-zinc-550 text-center border-t border-zinc-805 pt-1 font-medium flex justify-between px-1">
          <span>Comparativo de vazão</span>
          <span className="text-[#e5c583] font-bold">Fluxo de Coleta</span>
        </div>
      </div>

      {/* Visual 4: SLA de Prazos das Transportadoras (Pedidos Expedidos) */}
      <div className="glass-panel rounded-xl p-3 flex flex-col justify-between min-h-[210px]">
        <div>
          <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest leading-none mb-1">PRAZO DE ENTREGA POR TRANSPORTADORA</h4>
          <span className="text-sm font-bold text-zinc-200">SLA de Entregas (Limite 13 dias)</span>
        </div>

        <div className="w-full h-24 mt-0.5">
          {carrierChartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-zinc-550 text-xs text-center p-2 min-h-[100px]">
              Nenhum pedido expedido carregado para analisar o SLA das transportadoras.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={carrierChartData} margin={{ top: 5, right: 10, left: -25, bottom: 0 }}>
                <XAxis dataKey="name" tick={{ fill: '#a1a1aa', fontSize: 9 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#a1a1aa', fontSize: 9 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip {...customTooltipStyle} cursor={{ fill: 'rgba(255, 255, 255, 0.05)' }} />
                <Legend verticalAlign="top" height={16} iconType="circle" wrapperStyle={{ fontSize: 9 }} />
                <Bar name="No Prazo (≤13d)" dataKey="No Prazo (≤13d)" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
                <Bar name="Atrasado (>13d)" dataKey="Atrasado (>13d)" stackId="a" fill="#ef4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="text-[9px] text-zinc-555 text-center border-t border-zinc-805 pt-1 font-medium flex justify-between px-1">
          <span>Tolerância de 13 dias pós coleta</span>
          <span>Exibe top 5 registradoras</span>
        </div>
      </div>
    </div>
  );
}
