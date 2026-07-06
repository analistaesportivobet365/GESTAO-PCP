import React, { useState, useMemo } from 'react';
import { Sparkles, Brain, ScrollText, Send, Edit3, Check, RefreshCw, FileText, Download, AlertTriangle, HelpCircle, ArrowRight, Server, Plus, Trash2 } from 'lucide-react';
import { PedidoItem } from '../types';
import { jsPDF } from 'jspdf';

interface AiSlaAdvisorProps {
  pedidos: PedidoItem[];
  baseDate: string;
}

interface CarrierAnalysisItem {
  carrier: string;
  performanceSummary: string;
  regionalRecurrence: string;
  criticalOrders: string;
  argumentsForNegotiation: string[];
}

interface AiReportData {
  intro: string;
  carrierAnalysis: CarrierAnalysisItem[];
  generalSlaWarnings: string;
  actionPlan: string[];
}

export default function AiSlaAdvisor({ pedidos, baseDate }: AiSlaAdvisorProps) {
  const [userInstructions, setUserInstructions] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<AiReportData | null>(null);

  // Manage editable state
  const [isEditing, setIsEditing] = useState(false);
  const [editedIntro, setEditedIntro] = useState('');
  const [editedSlaWarnings, setEditedSlaWarnings] = useState('');
  const [editedCarrierAnalysis, setEditedCarrierAnalysis] = useState<CarrierAnalysisItem[]>([]);
  const [editedActionPlan, setEditedActionPlan] = useState<string[]>([]);

  // Simple date diff calculator
  const calculateDays = (startStr: string, endStr: string): number => {
    if (!startStr || !endStr) return 0;
    const s = new Date(startStr + 'T12:00:00');
    const e = new Date(endStr + 'T12:00:00');
    const diff = e.getTime() - s.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    return isNaN(days) ? 0 : Math.max(0, days);
  };

  // 1. Calculate live metrics of current delayed orders
  const metrics = useMemo(() => {
    // Audit-active orders are those dispatched
    const dispatched = pedidos.filter(p => !p.desistencia && !!p.dataSaida);
    const totalVolume = dispatched.length;
    const delivered = dispatched.filter(p => !!p.dataEntrega);
    const totalEntregues = delivered.length;

    // Delivery time calculations
    const auditedList = dispatched.map(p => {
      const isDelivered = !!p.dataEntrega;
      const dias = (p.dataSaida && p.dataEntrega)
        ? calculateDays(p.dataSaida, p.dataEntrega)
        : (isDelivered 
          ? (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida!, p.dataEntrega!))
          : calculateDays(p.dataSaida!, baseDate));
      const excedeuSla = dias > 13;
      return { ...p, dias, excedeuSla, isDelivered };
    });

    const totalNoPrazo = auditedList.filter(p => p.isDelivered && !p.excedeuSla).length;
    const totalAtrasado = auditedList.filter(p => p.isDelivered && p.excedeuSla).length;
    
    const avgSla = totalEntregues > 0 ? Math.round((totalNoPrazo / totalEntregues) * 100) : 100;
    
    const avgDias = totalEntregues > 0
      ? Number((auditedList.filter(p => p.isDelivered).reduce((sum, p) => sum + p.dias, 0) / totalEntregues).toFixed(1))
      : 0;

    const totalValorAfetado = auditedList.reduce((sum, p) => sum + (p.excedeuSla ? (p.valorNf || 0) : 0), 0);

    // Group late cases to aggregate by carrier and UF
    const delayedOnly = auditedList.filter(p => p.excedeuSla);

    return {
      totalVolume,
      totalEntregues,
      totalNoPrazo,
      totalAtrasado,
      avgDirectSla: avgSla,
      avgDias,
      totalValorAfetado,
      delayedOnly,
      auditedList
    };
  }, [pedidos, baseDate]);

  // Aggregated summary by carrier
  const carrierSummaryData = useMemo(() => {
    const map: Record<string, { name: string, totalVolume: number, noPrazo: number, totalAtrasadosGeral: number, daysSum: number, deliveredCount: number }> = {};
    
    metrics.auditedList.forEach(p => {
      const carr = (p.transportadora || 'NÃO IDENTIFICADA').trim().toUpperCase();
      if (!map[carr]) {
        map[carr] = { name: carr, totalVolume: 0, noPrazo: 0, totalAtrasadosGeral: 0, daysSum: 0, deliveredCount: 0 };
      }
      
      map[carr].totalVolume += 1;
      if (p.isDelivered) {
        map[carr].deliveredCount += 1;
        map[carr].daysSum += p.dias;
        if (!p.excedeuSla) {
          map[carr].noPrazo += 1;
        } else {
          map[carr].totalAtrasadosGeral += 1;
        }
      }
    });

    return Object.values(map).map(c => {
      const pontualidade = c.deliveredCount > 0 ? Math.round((c.noPrazo / c.deliveredCount) * 100) : 100;
      const mediaDias = c.deliveredCount > 0 ? Number((c.daysSum / c.deliveredCount).toFixed(1)) : 0;
      return {
        name: c.name,
        totalVolume: c.totalVolume,
        noPrazo: c.noPrazo,
        totalAtrasadosGeral: c.totalAtrasadosGeral,
        pontualidade,
        mediaDias
      };
    }).sort((a, b) => b.totalAtrasadosGeral - a.totalAtrasadosGeral);
  }, [metrics.auditedList]);

  // Handle prompt template presets selection
  const applyPreset = (presetText: string) => {
    setUserInstructions(presetText);
  };

  const presets = [
    {
      title: 'Multa por Quebra de SLA',
      prompt: 'Foque em um tom severo amparado por cláusula contratual. Aponte que desvios sistemáticos do prazo regulamentar de 13 dias darão ensejo a penalidades e redirecionamento de carga.'
    },
    {
      title: 'Auditoria de Reincidência Regional',
      prompt: 'Analise detalhadamente quais estados de destino (UFs) e cidades tiveram maior reincidência de atrasos. Exija um plano de contingência específico para essas praças.'
    },
    {
      title: 'Notificação Comercial Amigável',
      prompt: 'Mantenha um tom construtivo, valorizando a parceria comercial, porém exija justificativas plausíveis e revisão de fluxos logísticos frente ao SLA insatisfatório.'
    }
  ];

  // Request analysis from backend Gemini API
  const generateReport = async () => {
    setLoading(true);
    setError(null);
    setLoadingStep('Iniciando conexão segura...');

    try {
      // Step simulation for visual delight
      setTimeout(() => setLoadingStep('Consolidando dados de entregas reais...'), 800);
      setTimeout(() => setLoadingStep('Mapeando reincidências de atraso por UF...'), 1600);
      setTimeout(() => setLoadingStep('Gerando plano tático no Gemini AI...'), 2400);

      const reqBody = {
        stats: {
          totalVolume: metrics.totalVolume,
          totalEntregues: metrics.totalEntregues,
          totalNoPrazo: metrics.totalNoPrazo,
          totalAtrasado: metrics.totalAtrasado,
          avgSla: metrics.avgDirectSla,
          avgDias: metrics.avgDias
        },
        carrierSummary: carrierSummaryData,
        delayedOrders: metrics.delayedOnly.map(p => ({
          pedido: p.pedido,
          transportadora: p.transportadora || 'NÃO DEFINIDA',
          uf: p.uf,
          cidade: p.cidade,
          dias: p.dias,
          valorNf: p.valorNf
        })),
        userInstructions: userInstructions
      };

      const response = await fetch('/api/generate-ai-report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(reqBody)
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Erro do servidor (${response.status})`);
      }

      const reportData: AiReportData = await response.json();
      
      // Store generated fields in state so user can edit them
      setReport(reportData);
      setEditedIntro(reportData.intro);
      setEditedSlaWarnings(reportData.generalSlaWarnings);
      setEditedCarrierAnalysis(reportData.carrierAnalysis);
      setEditedActionPlan(reportData.actionPlan);
      setLoadingStep('Concluído!');
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Houve um erro crítico na requisição de diagnóstico.');
    } finally {
      setLoading(false);
      setLoadingStep('');
    }
  };

  // Toggle edit state or save changes
  const toggleEditMode = () => {
    if (isEditing) {
      // Save current edited values back to the report object
      if (report) {
        setReport({
          intro: editedIntro,
          generalSlaWarnings: editedSlaWarnings,
          carrierAnalysis: editedCarrierAnalysis,
          actionPlan: editedActionPlan
        });
      }
    }
    setIsEditing(!isEditing);
  };

  // Helper edit handlers
  const handleCarrierChange = (index: number, field: keyof CarrierAnalysisItem, value: any) => {
    setEditedCarrierAnalysis(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleCarrierArgChange = (carrierIndex: number, argIndex: number, value: string) => {
    setEditedCarrierAnalysis(prev => {
      const updated = [...prev];
      const args = [...updated[carrierIndex].argumentsForNegotiation];
      args[argIndex] = value;
      updated[carrierIndex] = { ...updated[carrierIndex], argumentsForNegotiation: args };
      return updated;
    });
  };

  const removeCarrierArg = (carrierIndex: number, argIndex: number) => {
    setEditedCarrierAnalysis(prev => {
      const updated = [...prev];
      const args = updated[carrierIndex].argumentsForNegotiation.filter((_, i) => i !== argIndex);
      updated[carrierIndex] = { ...updated[carrierIndex], argumentsForNegotiation: args };
      return updated;
    });
  };

  const addCarrierArg = (carrierIndex: number) => {
    setEditedCarrierAnalysis(prev => {
      const updated = [...prev];
      updated[carrierIndex] = {
        ...updated[carrierIndex],
        argumentsForNegotiation: [...updated[carrierIndex].argumentsForNegotiation, 'Novo argumento de cobrança...']
      };
      return updated;
    });
  };

  const handleActionPlanChange = (index: number, value: string) => {
    setEditedActionPlan(prev => {
      const updated = [...prev];
      updated[index] = value;
      return updated;
    });
  };

  const removeActionPlanItem = (index: number) => {
    setEditedActionPlan(prev => prev.filter((_, i) => i !== index));
  };

  const addActionPlanItem = () => {
    setEditedActionPlan(prev => [...prev, 'Ajustar programação de transporte diária para evitar retenções...']);
  };

  // Generate and Export as PDF utilizing jsPDF (elegant structure and spacing)
  const exportPdf = () => {
    if (!report) return;

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;
    let currentY = 20;

    // Helper functions to prevent text cutting or page overflows
    const checkPageOverflow = (neededHeight: number) => {
      if (currentY + neededHeight > pageHeight - 20) {
        doc.addPage();
        currentY = 20;
        drawPageBorder();
      }
    };

    const drawPageBorder = () => {
      doc.setDrawColor(241, 196, 15); // gold border highlight
      doc.setLineWidth(0.5);
      doc.line(10, 10, pageWidth - 10, 10);
      doc.line(10, pageHeight - 10, pageWidth - 10, pageHeight - 10);
      doc.line(10, 10, 10, pageHeight - 10);
      doc.line(pageWidth - 10, 10, pageWidth - 10, pageHeight - 10);
    };

    // Draw frame for the first page
    drawPageBorder();

    // 1. Elegant Header Title Banner
    doc.setFillColor(20, 20, 20);
    doc.rect(10, 10, pageWidth - 20, 30, 'F');
    
    doc.setTextColor(241, 196, 15); // gold color
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('AUDITORIA DE TRANSPORTES & SLA - IA DIAGNÓSTICO', 15, 23);
    
    doc.setTextColor(180, 180, 180);
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Gerado em: ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR')} | Base: CD Remix`, 15, 30);
    
    currentY = 50;

    // 2. Metrics Block Summary Info Box
    checkPageOverflow(30);
    doc.setFillColor(248, 249, 250);
    doc.rect(15, currentY, pageWidth - 30, 25, 'F');
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.3);
    doc.rect(15, currentY, pageWidth - 30, 25, 'D');

    // Inside Box Headers
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.setFont('Helvetica', 'bold');
    doc.text('VOLUME EXPEDIDO', 20, currentY + 8);
    doc.text('TAXA DE SLA GERAL', 65, currentY + 8);
    doc.text('ENTREGAS ATRASADAS', 115, currentY + 8);
    doc.text('TEMPO MÉDIO CD', 160, currentY + 8);

    // Inside Box Values
    doc.setFontSize(12);
    doc.setTextColor(20, 20, 20);
    doc.text(`${metrics.totalVolume} Pedidos`, 20, currentY + 16);
    
    // Highlight SLA value green or red
    if (metrics.avgDirectSla >= 90) {
      doc.setTextColor(41, 128, 185); // Blue-ish
    } else {
      doc.setTextColor(192, 57, 43); // Red
    }
    doc.text(`${metrics.avgDirectSla}%`, 65, currentY + 16);

    doc.setTextColor(192, 57, 43);
    doc.text(`${metrics.totalAtrasado} unds`, 115, currentY + 16);

    doc.setTextColor(44, 62, 80);
    doc.text(`${metrics.avgDias} dias`, 160, currentY + 16);

    currentY += 35;

    // 3. Write Introduction Section
    checkPageOverflow(40);
    doc.setFontSize(12);
    doc.setTextColor(20, 20, 20);
    doc.setFont('Helvetica', 'bold');
    doc.text('1. RESUMO EXECUTIVO DO DIAGNÓSTICO', 15, currentY);
    doc.setDrawColor(241, 196, 15);
    doc.setLineWidth(1);
    doc.line(15, currentY + 2, 90, currentY + 2);
    
    currentY += 10;
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(60, 60, 60);

    const txtLinesIntro = doc.splitTextToSize(editedIntro, pageWidth - 30);
    doc.text(txtLinesIntro, 15, currentY);
    currentY += (txtLinesIntro.length * 5) + 12;

    // 4. Detail Carrier analysis
    checkPageOverflow(45);
    doc.setFontSize(12);
    doc.setTextColor(20, 20, 20);
    doc.setFont('Helvetica', 'bold');
    doc.text('2. ANÁLISE DETALHADA POR PRESTADOR', 15, currentY);
    doc.line(15, currentY + 2, 90, currentY + 2);
    currentY += 10;

    editedCarrierAnalysis.forEach((c) => {
      checkPageOverflow(50);
      doc.setFontSize(10);
      doc.setTextColor(20, 20, 20);
      doc.setFont('Helvetica', 'bold');
      doc.text(`Transportadora: ${c.carrier}`, 15, currentY);
      
      currentY += 5;
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(80, 80, 80);
      
      const perfText = `SLA & Desempenho: ${c.performanceSummary}`;
      const splittingPerf = doc.splitTextToSize(perfText, pageWidth - 30);
      doc.text(splittingPerf, 15, currentY);
      currentY += (splittingPerf.length * 4.5) + 2.5;

      const regText = `Recorrência por Região: ${c.regionalRecurrence}`;
      const splittingReg = doc.splitTextToSize(regText, pageWidth - 30);
      doc.text(splittingReg, 15, currentY);
      currentY += (splittingReg.length * 4.5) + 2.5;

      const critText = `Casos Críticos Notáveis: ${c.criticalOrders}`;
      const splittingCrit = doc.splitTextToSize(critText, pageWidth - 30);
      doc.text(splittingCrit, 15, currentY);
      currentY += (splittingCrit.length * 4.5) + 3;

      // Bullet arguments
      doc.setFontSize(9.5);
      doc.setFont('Helvetica', 'bold');
      doc.setTextColor(192, 57, 43); // assertive red
      doc.text('Argumentos para Negociação Comercial:', 15, currentY);
      currentY += 5;

      doc.setFont('Helvetica', 'normal');
      doc.setTextColor(60, 60, 60);
      c.argumentsForNegotiation.forEach(arg => {
        checkPageOverflow(15);
        const argText = `• ${arg}`;
        const splittingArg = doc.splitTextToSize(argText, pageWidth - 35);
        doc.text(splittingArg, 20, currentY);
        currentY += (splittingArg.length * 4.5) + 1.5;
      });

      currentY += 7;
    });

    // 5. Warnings and business impacts
    checkPageOverflow(40);
    doc.setFontSize(12);
    doc.setTextColor(20, 20, 20);
    doc.setFont('Helvetica', 'bold');
    doc.text('3. IMPACTOS COMERCIAIS & ALERTAS DE SERVIÇO', 15, currentY);
    doc.setDrawColor(241, 196, 15);
    doc.line(15, currentY + 2, 90, currentY + 2);
    
    currentY += 10;
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(65, 65, 65);
    
    const splittingWarn = doc.splitTextToSize(editedSlaWarnings, pageWidth - 30);
    doc.text(splittingWarn, 15, currentY);
    
    currentY += (splittingWarn.length * 4.5) + 12;

    // 6. Action Plan checklist items
    checkPageOverflow(40);
    doc.setFontSize(12);
    doc.setTextColor(20, 20, 20);
    doc.setFont('Helvetica', 'bold');
    doc.text('4. PLANO DE AÇÃO OPERACIONAL RECOMENDADO', 15, currentY);
    doc.setDrawColor(241, 196, 15);
    doc.line(15, currentY + 2, 90, currentY + 2);
    
    currentY += 10;
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(50, 50, 50);

    editedActionPlan.forEach((item, index) => {
      checkPageOverflow(15);
      const actionTxt = `[ ] Passo ${index + 1}: ${item}`;
      const splittingAct = doc.splitTextToSize(actionTxt, pageWidth - 30);
      doc.text(splittingAct, 15, currentY);
      currentY += (splittingAct.length * 4.5) + 2.5;
    });

    // Footer signature notice at the end
    checkPageOverflow(25);
    currentY += 10;
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text('Este documento é reservado e para uso estrito de governança do setor comercial e de expedição do CD Remix.', 15, currentY);
    doc.text('Análise automatizada suportada por inteligência artificial em conformidade com as remessas e logs de alteração logísticos.', 15, currentY + 4);

    doc.save(`Remix_Auditoria_IA_SLA_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  return (
    <div className="space-y-6 font-sans text-zinc-100">
      
      {/* Dynamic Gold Gradient Logo Header Banner */}
      <div className="bg-gradient-to-r from-zinc-900 via-zinc-950 to-zinc-900 border border-zinc-800 rounded-xl p-5 md:p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-gold/5 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-48 h-48 bg-zinc-800/10 rounded-full blur-2xl pointer-events-none" />
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-gold/10 border border-gold/20 flex items-center justify-center text-gold animate-pulse">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-black tracking-tight text-white flex items-center gap-2">
                Consultor de IA & Diagnóstico de SLA
                <span className="bg-gold/10 text-gold border border-gold/20 text-[10px] font-black tracking-widest px-2 py-0.5 rounded uppercase">
                  SLA LIMIT: 13 DAYS
                </span>
              </h1>
              <p className="text-xs text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                Nossa IA analisa o histórico real de entregas, calcula reincidências de atraso regionalizada por estado e fornece argumentos irrefutáveis de SLA para embasamento comercial e cobranças de fretes.
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <span className="text-[10px] bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 font-mono text-zinc-400">
              Chave: <span className="text-emerald-400">✓ Injetada Servidor</span>
            </span>
          </div>
        </div>
      </div>

      {/* SLA audit core metrics box */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
        <div className="bg-zinc-900/60 border border-zinc-800/60 p-4 rounded-xl flex flex-col justify-between hover:border-zinc-700/60 transition-all">
          <span className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">Volume Auditoria</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-white">{metrics.totalVolume}</span>
            <span className="text-[10px] text-zinc-450 text-zinc-400">peds.</span>
          </div>
          <span className="text-[9px] text-zinc-500 block leading-none mt-1">com saída registrada</span>
        </div>

        <div className="bg-zinc-900/60 border border-zinc-800/60 p-4 rounded-xl flex flex-col justify-between hover:border-zinc-700/60 transition-all">
          <span className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">Taxa SLA de Entrega</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className={`text-2xl font-black ${metrics.avgDirectSla >= 90 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {metrics.avgDirectSla}%
            </span>
          </div>
          <span className="text-[9px] text-zinc-500 block leading-none mt-1">no prazo acordado</span>
        </div>

        <div className="bg-zinc-900/60 border border-zinc-800/60 p-4 rounded-xl flex flex-col justify-between hover:border-zinc-700/60 transition-all">
          <span className="text-[10px] font-black uppercase text-rose-450 text-rose-500 tracking-wider">Entregas em Atraso</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-rose-500">{metrics.totalAtrasado}</span>
            <span className="text-[10px] text-zinc-450 text-rose-400">ped.</span>
          </div>
          <span className="text-[9px] text-zinc-500 block leading-none mt-1">duração maior que 13 dias</span>
        </div>

        <div className="bg-zinc-900/60 border border-zinc-800/60 p-4 rounded-xl flex flex-col justify-between hover:border-zinc-700/60 transition-all">
          <span className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">Tempo Médio-SLA</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-white">{metrics.avgDias}</span>
            <span className="text-[10px] text-zinc-400">dias</span>
          </div>
          <span className="text-[9px] text-zinc-500 block leading-none mt-1">Média de trânsito em CD</span>
        </div>

        <div className="bg-zinc-900/60 border border-zinc-800/60 p-4 rounded-xl flex flex-col justify-between col-span-2 md:col-span-1 hover:border-zinc-700/60 transition-all">
          <span className="text-[10px] font-black uppercase text-gold tracking-wider">Valor em Risco</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-xl font-black text-gold">
              {metrics.totalValorAfetado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}
            </span>
          </div>
          <span className="text-[9px] text-zinc-400 block leading-none mt-1">Faturamento afetado por atraso</span>
        </div>
      </div>

      {/* Main Container */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Side: Prompt Panel & Presets */}
        <div className="lg:col-span-1 space-y-5">
          <div className="bg-zinc-900/60 border border-zinc-800 p-5 rounded-xl space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-zinc-800/60">
              <Brain className="w-5 h-5 text-gold" />
              <h2 className="text-sm font-bold text-white uppercase">Parametrização do Diagnóstico</h2>
            </div>

            {/* Presets Grid */}
            <div className="space-y-2">
              <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Diretrizes Rápidas (Presets)</label>
              <div className="grid grid-cols-1 gap-1.5">
                {presets.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => applyPreset(preset.prompt)}
                    className="text-left p-2 rounded-lg bg-zinc-950/40 border border-zinc-800/60 text-[11px] hover:border-gold hover:bg-zinc-950 transition-all font-medium text-zinc-300"
                  >
                    <div className="font-bold text-gold text-[10px] tracking-wide mb-0.5">{preset.title}</div>
                    <span className="text-zinc-400 text-[10px] line-clamp-1 leading-none">{preset.prompt}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Prompt Form */}
            <div className="space-y-2 pt-2">
              <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Instruções Customizadas ou Foco</label>
              <textarea
                value={userInstructions}
                onChange={(e) => setUserInstructions(e.target.value)}
                placeholder="Exemplo: Priorizar reincidências de atraso da Braspress e solicitar feedback sobre por que as entregas em SP estão demorando mais de 15 dias..."
                className="w-full h-32 bg-zinc-950/60 text-xs text-zinc-200 p-3 rounded-lg border border-zinc-800 focus:outline-none focus:border-gold placeholder:text-zinc-600 leading-normal"
              />
            </div>

            <button
              onClick={generateReport}
              disabled={loading || metrics.totalVolume === 0}
              className="w-full bg-gradient-to-r from-yellow-600 to-yellow-500 hover:from-yellow-500 hover:to-yellow-400 text-zinc-950 font-black text-xs py-3 rounded-lg flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Gerando Diagnóstico...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>GERAR DIAGNÓSTICO IA</span>
                </>
              )}
            </button>
            {metrics.totalVolume === 0 && (
              <p className="text-[10px] text-rose-450 text-rose-400 font-medium text-center">
                Atenção: Nenhum pedido com expedição registrada para auditar. Importe planilhas primeiro.
              </p>
            )}
          </div>
        </div>

        {/* Right Side: Editable Report & Results */}
        <div className="lg:col-span-2 space-y-5">
          {loading && (
            <div className="bg-zinc-900/40 border border-zinc-800 rounded-xl p-12 flex flex-col items-center justify-center space-y-4 text-center minimal-height-300">
              <div className="w-10 h-10 rounded-full border-t-2 border-r-2 border-gold animate-spin" />
              <div>
                <p className="text-sm font-bold text-white transition-opacity duration-300">Consultando Base de Dados do Gemini AI</p>
                <p className="text-xs text-gold/80 font-mono mt-1 font-semibold">{loadingStep || 'Formatando estruturas...'}</p>
              </div>
            </div>
          )}

          {error && (
            <div className="bg-zinc-950 border border-rose-500/20 rounded-xl p-6 flex items-start gap-4 text-zinc-100">
              <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-rose-500 uppercase">Falha na Geração do Diagnóstico</h3>
                <p className="text-xs text-zinc-400 mt-2 leading-relaxed">{error}</p>
                <div className="mt-4 flex gap-2">
                  <button 
                    onClick={generateReport}
                    className="px-3 py-1.5 text-[11px] font-bold bg-zinc-900 hover:bg-zinc-800 border border-rose-500/30 rounded text-zinc-100 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Tentar Novamente
                  </button>
                </div>
              </div>
            </div>
          )}

          {!report && !loading && !error && (
            <div className="bg-zinc-900/20 border border-dashed border-zinc-800 rounded-xl p-12 text-center flex flex-col justify-center items-center space-y-4">
              <ScrollText className="w-12 h-12 text-zinc-650 text-zinc-500" />
              <div>
                <h3 className="text-sm font-extrabold text-zinc-300 uppercase tracking-wider">Aguardando Execução Logística</h3>
                <p className="text-xs text-zinc-500 max-w-sm mt-1 mx-auto leading-relaxed">
                  Defina os direcionamentos rápidos ou parametrize as exigências específicas no painel ao lado e clique em "Gerar Diagnóstico IA".
                </p>
              </div>
            </div>
          )}

          {report && !loading && !error && (
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 md:p-6 shadow-xl space-y-6">
              
              {/* Report Header Commands */}
              <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-gold" />
                  <span className="text-xs font-black tracking-wider uppercase text-zinc-400">Minuta do Diagnóstico de Auditoria</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={toggleEditMode}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      isEditing
                        ? 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20'
                        : 'bg-zinc-850 hover:bg-zinc-800 text-zinc-200 border border-zinc-750'
                    }`}
                  >
                    {isEditing ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Salvar Minuta</span>
                      </>
                    ) : (
                      <>
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar Manualmente</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={exportPdf}
                    className="px-3 py-1.5 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-bold text-gold cursor-pointer transition-all flex items-center gap-1.5 shadow"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exportar PDF</span>
                  </button>
                </div>
              </div>

              {/* Editable Fields Content Render */}
              <div className="space-y-6 text-xs text-zinc-300 leading-relaxed md:max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
                
                {/* 1. Executive Intro */}
                <div className="space-y-2">
                  <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span className="w-1.5 h-3 bg-gold rounded-full" />
                    1. INTRODUÇÃO E RESUMO EXECUTIVO
                  </h3>
                  {isEditing ? (
                    <textarea
                      value={editedIntro}
                      onChange={(e) => setEditedIntro(e.target.value)}
                      className="w-full h-32 bg-zinc-950 p-3 rounded-lg border border-zinc-800 focus:outline-none focus:border-gold text-xs leading-normal"
                    />
                  ) : (
                    <p className="bg-zinc-950/40 p-3.5 rounded-lg border border-zinc-850 text-zinc-300 whitespace-pre-wrap">
                      {editedIntro}
                    </p>
                  )}
                </div>

                {/* 2. Detailed Carrier Analysis */}
                <div className="space-y-4">
                  <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span className="w-1.5 h-3 bg-gold rounded-full" />
                    2. ANÁLISE DETALHADA POR TRANSPORTADORA
                  </h3>
                  
                  <div className="space-y-4">
                    {editedCarrierAnalysis.map((c, idx) => (
                      <div key={idx} className="bg-zinc-950/30 border border-zinc-800/80 rounded-xl p-4 space-y-3.5">
                        <div className="flex items-center justify-between border-b border-zinc-850 pb-2">
                          <span className="text-[11px] font-black uppercase text-gold tracking-wide">{c.carrier}</span>
                          <span className="text-[9px] bg-zinc-900 border border-zinc-850 rounded px-1.5 py-0.5 text-zinc-400 font-bold uppercase">Sustentação SLA</span>
                        </div>

                        {/* Summary */}
                        <div className="space-y-1">
                          <label className="text-[9px] font-black text-zinc-500 uppercase tracking-widest block">Resumo Performance</label>
                          {isEditing ? (
                            <textarea
                              value={c.performanceSummary}
                              onChange={(e) => handleCarrierChange(idx, 'performanceSummary', e.target.value)}
                              className="w-full h-16 bg-zinc-950 text-xs p-2 rounded border border-zinc-800"
                            />
                          ) : (
                            <p className="text-zinc-300 italic">{c.performanceSummary}</p>
                          )}
                        </div>

                        {/* Recurrence */}
                        <div className="space-y-1">
                          <label className="text-[9px] font-black text-zinc-500 uppercase tracking-widest block font-bold text-orange-400">Reincidência Regional</label>
                          {isEditing ? (
                            <input
                              type="text"
                              value={c.regionalRecurrence}
                              onChange={(e) => handleCarrierChange(idx, 'regionalRecurrence', e.target.value)}
                              className="w-full bg-zinc-950 text-xs p-2 rounded border border-zinc-800"
                            />
                          ) : (
                            <p className="text-zinc-300 font-semibold">{c.regionalRecurrence}</p>
                          )}
                        </div>

                        {/* Critical cases */}
                        <div className="space-y-1">
                          <label className="text-[9px] font-black text-zinc-500 uppercase tracking-widest block text-rose-400">Casos Críticos Notáveis</label>
                          {isEditing ? (
                            <input
                              type="text"
                              value={c.criticalOrders}
                              onChange={(e) => handleCarrierChange(idx, 'criticalOrders', e.target.value)}
                              className="w-full bg-zinc-950 text-xs p-2 rounded border border-zinc-800"
                            />
                          ) : (
                            <p className="text-zinc-400 text-[10px] bg-zinc-950/40 p-2 rounded border border-zinc-900 font-mono">{c.criticalOrders}</p>
                          )}
                        </div>

                        {/* Arguments checklist */}
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[9px] font-black text-zinc-500 uppercase tracking-widest block text-emerald-400">Sustentação de Cobrança / Argumentos</label>
                            {isEditing && (
                              <button
                                onClick={() => addCarrierArg(idx)}
                                className="text-[9px] text-emerald-400 hover:text-white flex items-center gap-1 font-bold cursor-pointer"
                              >
                                <Plus className="w-3 h-3" /> Adicionar Argumento
                              </button>
                            )}
                          </div>
                          
                          <div className="space-y-1.5 bg-zinc-950/50 p-3 rounded-lg border border-zinc-900">
                            {c.argumentsForNegotiation.map((arg, argIdx) => (
                              <div key={argIdx} className="flex gap-2">
                                <span className="text-emerald-500 font-bold shrink-0 mt-1">•</span>
                                {isEditing ? (
                                  <div className="flex-1 flex gap-1 items-center">
                                    <input
                                      type="text"
                                      value={arg}
                                      onChange={(e) => handleCarrierArgChange(idx, argIdx, e.target.value)}
                                      className="flex-1 bg-zinc-900 text-xs p-1 rounded border border-zinc-800"
                                    />
                                    <button
                                      onClick={() => removeCarrierArg(idx, argIdx)}
                                      className="text-zinc-500 hover:text-rose-500 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <p className="text-zinc-300 font-medium leading-relaxed">{arg}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. General Warnings */}
                <div className="space-y-2">
                  <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span className="w-1.5 h-3 bg-gold rounded-full" />
                    3. IMPACTOS COMERCIAIS & ALERTAS DE SERVIÇO
                  </h3>
                  {isEditing ? (
                    <textarea
                      value={editedSlaWarnings}
                      onChange={(e) => setEditedSlaWarnings(e.target.value)}
                      className="w-full h-24 bg-zinc-950 p-3 rounded-lg border border-zinc-800 focus:outline-none focus:border-gold text-xs leading-normal"
                    />
                  ) : (
                    <p className="bg-zinc-950/40 p-3.5 rounded-lg border border-zinc-850 text-zinc-300 whitespace-pre-wrap leading-relaxed">
                      {editedSlaWarnings}
                    </p>
                  )}
                </div>

                {/* 4. Plan of action */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                      <span className="w-1.5 h-3 bg-gold rounded-full" />
                      4. PLANO DE AÇÃO RECOMENDADO CD
                    </h3>
                    {isEditing && (
                      <button
                        onClick={addActionPlanItem}
                        className="text-[9px] text-emerald-400 hover:text-white flex items-center gap-1 font-bold cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> Adicionar Ação
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 bg-zinc-950/40 p-3 rounded-lg border border-zinc-850">
                    {editedActionPlan.map((item, idx) => (
                      <div key={idx} className="flex gap-2">
                        <span className="text-gold font-bold shrink-0 mt-0.5">[{idx + 1}]</span>
                        {isEditing ? (
                          <div className="flex-1 flex gap-1 items-center">
                            <input
                              type="text"
                              value={item}
                              onChange={(e) => handleActionPlanChange(idx, e.target.value)}
                              className="flex-1 bg-zinc-900 text-xs p-1 rounded border border-zinc-850"
                            />
                            <button
                              onClick={() => removeActionPlanItem(idx)}
                              className="text-zinc-500 hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <p className="text-zinc-300 font-semibold">{item}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            </div>
          )}
        </div>

      </div>

    </div>
  );
}
