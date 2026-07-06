import React, { useState, useRef, useMemo } from 'react';
import { Truck, Calendar, Upload, Search, ShieldAlert, CheckCircle2, AlertTriangle, AlertCircle, TrendingUp, BarChart3, HelpCircle, Download, ArrowUpDown, ChevronRight, Clock, ArrowUp, ArrowDown, GitMerge } from 'lucide-react';
import { PedidoItem } from '../types';
import { parseExcelDate } from '../utils/excel';
import * as XLSX from 'xlsx';

interface TransportAuditDashboardProps {
  pedidos: PedidoItem[];
  setPedidos: React.Dispatch<React.SetStateAction<PedidoItem[]>>;
  baseDate: string;
  addSystemLog: (pedidoId: string, campo: string, vAnterior: string, vNovo: string) => void;
  excludedCarriers?: string[];
  setExcludedCarriers?: React.Dispatch<React.SetStateAction<string[]>>;
  selectedMonth?: string;
  carrierMappings?: Record<string, string>;
  setCarrierMappings?: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}

export default function TransportAuditDashboard({
  pedidos,
  setPedidos,
  baseDate,
  addSystemLog,
  excludedCarriers = [],
  setExcludedCarriers,
  selectedMonth = 'ALL',
  carrierMappings = {},
  setCarrierMappings,
}: TransportAuditDashboardProps) {
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ON_TIME' | 'DELAYED' | 'TRANSIT_OK' | 'TRANSIT_DELAY' | 'NO_SHIPPING'>('ALL');
  const [selectedManualPedido, setSelectedManualPedido] = useState<{ pedidoId: string, currentVal: string } | null>(null);
  
  // Carrier merging states
  const [mergeSourceCarrier, setMergeSourceCarrier] = useState<string | null>(null);
  const [mergeTargetCarrier, setMergeTargetCarrier] = useState<string>('');
  const [customTargetCarrier, setCustomTargetCarrier] = useState<string>('');

  const allCarriersList = useMemo(() => {
    const names = new Set<string>();
    pedidos.forEach(p => {
      if (p.transportadora && p.transportadora.trim() !== '') {
        names.add(p.transportadora.trim().toUpperCase());
      }
    });
    return Array.from(names).sort();
  }, [pedidos]);
  
  // Sorting states
  const [sortField, setSortField] = useState<'pedido' | 'cliente' | 'transportadora' | 'dataSaida' | 'dataEntrega' | 'dias' | 'derivedLabel' | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: 'pedido' | 'cliente' | 'transportadora' | 'dataSaida' | 'dataEntrega' | 'dias' | 'derivedLabel') => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const handleMergeCarriersConfirm = () => {
    if (!mergeSourceCarrier) return;
    
    const targetName = (mergeTargetCarrier === 'CUSTOM' ? customTargetCarrier : mergeTargetCarrier).trim().toUpperCase();
    if (!targetName) return;

    let affectedCount = 0;
    const updated = pedidos.map(p => {
      if (p.transportadora && p.transportadora.trim().toUpperCase() === mergeSourceCarrier.trim().toUpperCase()) {
        affectedCount++;
        addSystemLog(p.pedido, 'Unificar Transportadora', p.transportadora, targetName);
        return {
          ...p,
          transportadora: targetName
        };
      }
      return p;
    });

    setPedidos(updated);
    setSuccessMsg(`Mesclagem concluída! ${affectedCount} pedidos da transportadora "${mergeSourceCarrier}" foram alterados para "${targetName}".`);
    
    // Save persistent carrier mapping!
    if (setCarrierMappings) {
      setCarrierMappings(prev => {
        const next = { ...prev };
        const srcUpper = mergeSourceCarrier.trim().toUpperCase();
        next[srcUpper] = targetName;
        // Transitively update any existing pointers
        Object.keys(next).forEach(key => {
          if (next[key] === srcUpper) {
            next[key] = targetName;
          }
        });
        return next;
      });
    }

    // Reset state
    setMergeSourceCarrier(null);
    setMergeTargetCarrier('');
    setCustomTargetCarrier('');
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Helper to parse dates in format DD/MM/YYYY or YYYY-MM-DD
  const parseDateString = (str: string): string => {
    if (!str || str.trim() === '-' || str.trim() === '') return '';
    const trimmed = str.trim();
    // check if starting with YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.substring(0, 10);
    }
    // check for DD/MM/YYYY
    const match = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (match) {
      const day = match[1].padStart(2, '0');
      const month = match[2].padStart(2, '0');
      const year = match[3];
      return `${year}-${month}-${day}`;
    }
    return '';
  };

  // Helper to calculate days between two dates YYYY-MM-DD
  const calculateDays = (startStr: string, endStr: string): number => {
    if (!startStr || !endStr) return 0;
    const s = new Date(startStr + 'T12:00:00');
    const e = new Date(endStr + 'T12:00:00');
    const diff = e.getTime() - s.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    return isNaN(days) ? 0 : Math.max(0, days);
  };

  // Helper to parse dates supporting various formats, Date objects, and Excel serial numbers
  const parseAnyDate = (val: any): string => {
    if (!val) return '';
    if (val instanceof Date) {
      if (isNaN(val.getTime())) return '';
      const year = val.getUTCFullYear();
      const month = String(val.getUTCMonth() + 1).padStart(2, '0');
      const day = String(val.getUTCDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
    const str = String(val).trim();
    if (str === '-' || str === '') return '';
    
    // Support Excel serial numbers (e.g. 46180)
    if (/^\d{5}$/.test(str)) {
      try {
        const serial = parseInt(str, 10);
        const dateObj = new Date((serial - 25569) * 86400 * 1000);
        if (!isNaN(dateObj.getTime())) {
          const year = dateObj.getUTCFullYear();
          const month = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
          const day = String(dateObj.getUTCDate()).padStart(2, '0');
          return `${year}-${month}-${day}`;
        }
      } catch (e) {}
    }
    return parseDateString(str);
  };

  // Main processing of the Transport/Occurrences XLSX or CSV file (SheetJS-powered)
  const processTransportCsv = async (file: File) => {
    setSuccessMsg(null);
    setErrorMsg(null);

    try {
      let rawRows: any[][] = [];
      const isCsv = file.name.toLowerCase().endsWith('.csv');

      if (isCsv) {
        const text = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => {
            resolve(e.target?.result as string || '');
          };
          reader.onerror = () => reject(new Error('Falha ao ler o arquivo CSV.'));
          reader.readAsText(file, 'utf-8');
        });

        if (!text) {
          throw new Error("O arquivo está vazio.");
        }

        // Clean BOM and split lines
        const cleanText = text.replace(/^\uFEFF/, "");
        const lines = cleanText.split(/\r?\n/);

        // Detect delimiter: check which of ';' or ',' or '\t' is most prevalent
        let delimiter = ';';
        let maxCols = 0;
        const testDelimiters = [';', ',', '\t'];
        for (const testDel of testDelimiters) {
          let currentColsCount = 0;
          let nonZeroCount = 0;
          for (let i = 0; i < Math.min(lines.length, 15); i++) {
            const parts = lines[i].split(testDel);
            if (parts.length > 1) {
              currentColsCount += parts.length;
              nonZeroCount++;
            }
          }
          if (nonZeroCount > 0 && currentColsCount > maxCols) {
            maxCols = currentColsCount;
            delimiter = testDel;
          }
        }

        // Split columns in each line
        lines.forEach(line => {
          if (line.trim() === '') return;
          const parts = line.split(delimiter).map(p => {
            let s = p.trim();
            if (s.startsWith('"') && s.endsWith('"')) {
              s = s.substring(1, s.length - 1);
            }
            return s;
          });
          rawRows.push(parts);
        });
      } else {
        const data = await new Promise<any>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => {
            resolve(e.target?.result);
          };
          reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
          reader.readAsBinaryString(file);
        });

        if (!data) {
          throw new Error("O arquivo está vazio.");
        }

        // Read binary worksheets (.xlsx / .xls)
        const workbook = XLSX.read(data, { type: 'binary', cellDates: false });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        rawRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
      }

      if (rawRows.length === 0) {
        throw new Error("O arquivo não contém linhas de dados.");
      }

      let headerLineIdx = -1;

      // Locate headers row
      for (let i = 0; i < Math.min(rawRows.length, 15); i++) {
        const row = rawRows[i];
        if (!row || !Array.isArray(row)) continue;
        const lineStr = row.map(v => String(v || '')).join(' ').toLowerCase();
        if (lineStr.includes('pedido') && (lineStr.includes('transportadora') || lineStr.includes('transp')) && (lineStr.includes('ctrc') || lineStr.includes('dt. ent') || lineStr.includes('dtent') || lineStr.includes('data ent'))) {
          headerLineIdx = i;
          break;
        }
      }

      if (headerLineIdx === -1) {
        // Fallback search 1: check if row has many columns and key labels
        for (let i = 0; i < Math.min(rawRows.length, 10); i++) {
          const row = rawRows[i];
          if (!row || !Array.isArray(row)) continue;
          const lineStr = row.map(v => String(v || '')).join(' ').toLowerCase();
          if (row.length > 5 && lineStr.includes('pedido') && (lineStr.includes('ctrc') || lineStr.includes('nf') || lineStr.includes('dt. ent') || lineStr.includes('dtent'))) {
            headerLineIdx = i;
            break;
          }
        }
      }

      if (headerLineIdx === -1) {
        // Fallback search 2: loose terms
        for (let i = 0; i < Math.min(rawRows.length, 10); i++) {
          const row = rawRows[i];
          if (!row || !Array.isArray(row)) continue;
          const lineStr = row.map(v => String(v || '')).join(' ').toLowerCase();
          if (lineStr.includes('pedido') && (lineStr.includes('nf') || lineStr.includes('dt. ent') || lineStr.includes('dtent') || lineStr.includes('data ent'))) {
            headerLineIdx = i;
            break;
          }
        }
      }

      if (headerLineIdx === -1) {
        // Final fallback: assume line 0 is the header
        if (rawRows.length > 0) {
          headerLineIdx = 0;
        }
      }

      const rawHeaders = rawRows[headerLineIdx] || [];
      const headers = rawHeaders.map(h => String(h || '').trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, ""));
      const dataRows = rawRows.slice(headerLineIdx + 1);

      // Indexes mapping aligning strictly to Column C (index 2) for NF and Column O (index 14) for Dt. ent.
      let pedidoIdx = headers.findIndex(h => h === 'pedido' || h === 'nrofotus' || h === 'nromaterial');
      if (pedidoIdx === -1) pedidoIdx = 0; // standard column A (index 0)

      let transportadoraIdx = headers.findIndex(h => h === 'transportadora' || h === 'nometransportadora' || h.includes('carrier') || h.includes('transp'));
      if (transportadoraIdx === -1) transportadoraIdx = 6; // standard column G (index 6)

      let ctrcIdx = headers.findIndex(h => h === 'ctrc' || h === 'cte' || h === 'conhecimento');
      if (ctrcIdx === -1) ctrcIdx = 8; // standard column I (index 8)

      let dtEntIdx = headers.findIndex(h => h === 'dtent' || h === 'dataentrega' || h === 'entregueem' || h.includes('dtent') || h.includes('dataent'));
      if (dtEntIdx === -1) dtEntIdx = 14; // standard column O (index 14)

      const situacaoIdx = headers.findIndex(h => h === 'situacao' || h === 'situacaotransporte');
      
      let dtInicioIdx = headers.findIndex(h => h === 'dtinicio' || h === 'datainicio' || h.includes('dtinicio') || h.includes('datainicio'));
      if (dtInicioIdx === -1) dtInicioIdx = 10; // standard column K (index 10)

      // Columns for direct onboarding of new records
      let nfIdx = headers.findIndex(h => h === 'nf' || h === 'notafiscal' || h === 'nota');
      if (nfIdx === -1) nfIdx = 2; // standard column C (index 2)

      let clienteIdx = headers.findIndex(h => h === 'destinatario' || h === 'cliente' || h === 'nome');
      if (clienteIdx === -1) clienteIdx = 5; // standard column F (index 5)

      let destinoIdx = headers.findIndex(h => h === 'destino' || h === 'cidade' || h === 'municipio');
      if (destinoIdx === -1) destinoIdx = 7; // standard column H (index 7)

      let dtEmiIdx = headers.findIndex(h => h.includes('dtemi') || h.includes('dataemi') || h.includes('emissao'));
      if (dtEmiIdx === -1) dtEmiIdx = 3; // standard column D (index 3)

      const ocorrenciaIdx = headers.findIndex(h => h === 'ultocorrencia' || h.includes('ocorr') || h.includes('status'));

      const updatedPedidosList = [...pedidos];
      let auditCount = 0;

      dataRows.forEach((row) => {
        if (!row || !Array.isArray(row) || row.length === 0) return;
        
        // Clean & extract targets
        const rawPedidoVal = row[pedidoIdx] !== undefined ? String(row[pedidoIdx]).replace(/"/g, '').trim() : '';
        if (!rawPedidoVal || rawPedidoVal === '-') return;

        // Support multiple order IDs inside the same row (e.g. "176234898; 175129098" or "16651, 16669")
        const extractedPedidos = rawPedidoVal.split(/[\s;,\/\-]+/).map(p => p.trim()).filter(p => p.length > 3 && /^\d+$/.test(p));

        if (extractedPedidos.length === 0) {
          extractedPedidos.push(rawPedidoVal);
        }

        // Extracted variables with fallback index values if columns default
        const rawCarrier = transportadoraIdx < row.length && row[transportadoraIdx] !== undefined ? String(row[transportadoraIdx]).replace(/"/g, '').trim() : '';
        const rawCtrc = ctrcIdx < row.length && row[ctrcIdx] !== undefined ? String(row[ctrcIdx]).trim() : '';
        const rawDtEnt = dtEntIdx < row.length && row[dtEntIdx] !== undefined ? row[dtEntIdx] : '';
        const rawSituacao = situacaoIdx !== -1 && situacaoIdx < row.length && row[situacaoIdx] !== undefined ? String(row[situacaoIdx]).trim() : '';
        const rawDtInicio = dtInicioIdx < row.length && row[dtInicioIdx] !== undefined ? row[dtInicioIdx] : '';

        // Safely extract fallback variables for new orders onboarding
        const rawNf = nfIdx < row.length && row[nfIdx] !== undefined ? String(row[nfIdx]).trim() : '';
        const rawCliente = clienteIdx < row.length && row[clienteIdx] !== undefined ? String(row[clienteIdx]).trim() : '';
        const rawDestino = destinoIdx < row.length && row[destinoIdx] !== undefined ? String(row[destinoIdx]).trim() : '';
        const rawDtEmi = dtEmiIdx < row.length && row[dtEmiIdx] !== undefined ? row[dtEmiIdx] : '';
        const rawOcorrencia = ocorrenciaIdx !== -1 && ocorrenciaIdx < row.length && row[ocorrenciaIdx] !== undefined ? String(row[ocorrenciaIdx]).trim() : '';

        // Process dates
        const parsedDtEntrega = parseAnyDate(rawDtEnt);
        const fallbackDtSaida = parseAnyDate(rawDtInicio);

        // Match with database orders
        extractedPedidos.forEach((targetId) => {
          const cleanIdAggressive = (s?: any): string => {
            if (s === undefined || s === null) return '';
            let str = String(s).trim();
            if (str.endsWith('.0')) {
              str = str.slice(0, -2);
            }
            return str.normalize("NFD").replace(/[^0-9a-zA-Z]/g, "").replace(/^0+/, '');
          };

          const targetCleanId = cleanIdAggressive(targetId);
          let idx = updatedPedidosList.findIndex(p => cleanIdAggressive(p.pedido) === targetCleanId);

          // FALLBACK MATCHING: If matching by Pedido ID fails, we fall back to matching by Nota Fiscal (NF)
          if (idx === -1 && rawNf && rawNf !== '-') {
            const cleanNfAggressive = (s?: any): string => {
              if (s === undefined || s === null) return '';
              let str = String(s).trim();
              if (str.endsWith('.0')) {
                str = str.slice(0, -2);
              }
              return str.normalize("NFD").replace(/[^0-9a-zA-Z]/g, "").replace(/^0+/, '');
            };
            const targetCleanNf = cleanNfAggressive(rawNf);
            if (targetCleanNf) {
              idx = updatedPedidosList.findIndex(p => cleanNfAggressive(p.nf) === targetCleanNf);
            }
          }

          if (idx !== -1) {
            // MATCH FOUND! We audit and update this order.
            const current = updatedPedidosList[idx];
            const realPedidoId = current.pedido || targetId;
            auditCount++;

            const activeDtSaida = current.dataSaida || fallbackDtSaida;
            const isManual = !!current.entregaManual;
            const finalDtEntrega = isManual ? (current.dataEntrega || parsedDtEntrega) : (parsedDtEntrega || current.dataEntrega);

            // Log CTRC / Transportadora changes
            if (rawCarrier && current.transportadora !== rawCarrier) {
              addSystemLog(realPedidoId, 'Transportadora', current.transportadora || '-', rawCarrier);
            }
            if (rawCtrc && current.ctrc !== rawCtrc) {
              addSystemLog(realPedidoId, 'CTRC / CTE', current.ctrc || '-', rawCtrc);
            }
            if (parsedDtEntrega && !isManual && current.dataEntrega !== parsedDtEntrega) {
              addSystemLog(realPedidoId, 'Data de Entrega', current.dataEntrega || '-', parsedDtEntrega);
            }

            // Calculate transit days metrics (only if delivered, otherwise keep 0 to compute dynamically from actual baseDate)
            let calculatedTransit = 0;
            if (activeDtSaida && finalDtEntrega) {
              calculatedTransit = calculateDays(activeDtSaida, finalDtEntrega);
            }

            updatedPedidosList[idx] = {
              ...current,
              transportadora: rawCarrier || current.transportadora,
              ctrc: rawCtrc || current.ctrc,
              dataEntrega: finalDtEntrega,
              sitTransporteOriginal: rawSituacao || rawOcorrencia || current.sitTransporteOriginal,
              dataSaida: activeDtSaida,
              diasTransporte: calculatedTransit,
              status: finalDtEntrega ? 'CONCLUÍDO' : current.status,
              substatus: finalDtEntrega ? 'EXPEDIDO' : current.substatus,
            };
          }
        });
      });

      setPedidos(updatedPedidosList);
      setSuccessMsg(`Auditoria concluída! ${auditCount} pedidos correspondentes ao seu histórico PCP foram auditados e atualizados. Pedidos não listados previamente na sua base de dados foram desconsiderados.`);
    } catch (err: any) {
      setErrorMsg('Falha no processamento: ' + err.message);
    }
  };

  // Helper generator of a sample CSV deliveries spreadsheet to download
  const handleDownloadSample = () => {
    const headers = 'Pedido;Série;NF;Dt. emi.;Remetente;Destinatário;Transportadora;Destino;CTRC;Dt. emi.;Dt. início;Prev. entrega;Prev. loja;Prev. ajustada;Dt. ent.;Dia(s) atraso;Dia(s) atraso ajustada;Últ. ocorrência;Cód. últ. ocorrência;Situação;Natureza de Operação';
    const rows = [
      '174848398;1;16665;29/05/2026;FOTUS ENERGIA SOLAR;CARLOS ROBERTO;SILVERIO SERVICOS;São Francisco do Sul / SC;413;29/05/2026;2026-05-29 20:20:56;09/06/2026;;;01/06/2026;0;0;Chegada na filial;102;Trânsito - No prazo;',
      '175815898;1;16666;29/05/2026;FOTUS ENERGIA SOLAR;MAURICIO LUIZ;SILVERIO SERVICOS;Palhoça / SC;414;29/05/2026;2026-05-29 20:25:57;09/06/2026;;;-;;0;-;Pedido na transportadora;102;Trânsito - No prazo;',
      '175475398;1;16710;29/05/2026;FOTUS ENERGIA SOLAR;VALDIR INACIO;TRANSFELIZ;Harmonia / RS;11146;02/06/2026;2026-06-02 09:06:00;15/06/2026;;;-;;0;-;Chegada na unidade;0;Trânsito - No prazo;',
      '170315698;1;16213;07/05/2026;FOTUS ENERGIA SOLAR;ANTONIO CARLOS;REUNIDAS TRANSPORTES;Cornélio Procópio / PR;3553922;07/05/2026;2026-05-07 16:45:24;08/05/2026;;;01/06/2026;24;24;Entrega em Atraso;98;Trânsito - Fora do prazo;'
    ];
    const csvContent = '\uFEFF' + [headers, ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "Model_Auditoria_Prazos_Transp.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Local filtered subset of orders based on selectedMonth to keep matches/imports global!
  const pedidosFiltradosLocal = useMemo(() => {
    if (!selectedMonth || selectedMonth === 'ALL') return pedidos;
    return pedidos.filter(p => {
      // 1. Billed in the selected month
      if (p.dataFaturamento && p.dataFaturamento.startsWith(selectedMonth)) {
        return true;
      }
      // 2. Shipped in the selected month
      if (p.dataSaida && p.dataSaida.startsWith(selectedMonth)) {
        return true;
      }
      // 3. Currently active in the CD (has not left yet)
      if (!p.dataSaida) {
        return true;
      }
      return false;
    });
  }, [pedidos, selectedMonth]);

  // Compile calculations & Transport Metrics
  const metrics = useMemo(() => {
    // Filter out orders that have a transportadora in the excluded list
    const activePedidos = pedidosFiltradosLocal.filter(p => {
      if (!p.transportadora) return true;
      const carrierNorm = p.transportadora.trim().toUpperCase();
      return !excludedCarriers.some(ec => ec.trim().toUpperCase() === carrierNorm);
    });

    // Only count orders that have been dispatched (has dataSaida)
    const auditados = activePedidos.filter(p => p.dataSaida);
    const entregues = auditados.filter(p => p.dataEntrega);
    const emTransito = auditados.filter(p => !p.dataEntrega);

    let entreguesNoPrazo = 0;
    let entreguesComAtraso = 0;

    entregues.forEach(p => {
      const dias = (p.dataSaida && p.dataEntrega) ? calculateDays(p.dataSaida, p.dataEntrega) : (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida!, p.dataEntrega!));
      if (dias <= 13) {
        entreguesNoPrazo++;
      } else {
        entreguesComAtraso++;
      }
    });

    let transitoNoPrazo = 0;
    let transitoAtrasado = 0;
    let transitoMaisDe5Dias = 0;

    emTransito.forEach(p => {
      const dias = calculateDays(p.dataSaida!, baseDate);
      if (dias <= 13) {
        transitoNoPrazo++;
      } else {
        transitoAtrasado++;
      }
      if (dias > 5) {
        transitoMaisDe5Dias++;
      }
    });

    const totalConcluidoAuditado = entregues.length;
    const taxaPontualidade = totalConcluidoAuditado > 0 
      ? Math.round((entreguesNoPrazo / totalConcluidoAuditado) * 100) 
      : 0;

    // Transportadora analysis breakdown
    const transportadorasMap: { [name: string]: { total: number; entregues: number; noPrazo: number; atrasados: number; somaDias: number; transitoTotal: number; transitoAtrasado: number } } = {};

    auditados.forEach(p => {
      const carrier = p.transportadora || 'NÃO ESPECIFICADA';
      if (!transportadorasMap[carrier]) {
        transportadorasMap[carrier] = { total: 0, entregues: 0, noPrazo: 0, atrasados: 0, somaDias: 0, transitoTotal: 0, transitoAtrasado: 0 };
      }

      const stat = transportadorasMap[carrier];
      stat.total++;

      const isDelivered = !!p.dataEntrega;
      const dias = (p.dataSaida && p.dataEntrega)
        ? calculateDays(p.dataSaida, p.dataEntrega)
        : (isDelivered 
          ? (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida!, p.dataEntrega!))
          : calculateDays(p.dataSaida!, baseDate));

      if (isDelivered) {
        stat.entregues++;
        stat.somaDias += dias;
        if (dias <= 13) {
          stat.noPrazo++;
        } else {
          stat.atrasados++;
        }
      } else {
        stat.transitoTotal++;
        if (dias > 13) {
          stat.transitoAtrasado++;
        }
      }
    });

    const carrierRanking = Object.keys(transportadorasMap).map(name => {
      const stat = transportadorasMap[name];
      const mediaDias = stat.entregues > 0 ? (stat.somaDias / stat.entregues).toFixed(1) : '-';
      const pontualidade = stat.entregues > 0 
        ? Math.round((stat.noPrazo / stat.entregues) * 100) 
        : 0;
      const totalAtrasadosGeral = stat.atrasados + stat.transitoAtrasado;

      return {
        nome: name,
        totalVolume: stat.total,
        entregues: stat.entregues,
        emTransito: stat.transitoTotal,
        noPrazo: stat.noPrazo,
        atrasados: stat.atrasados,
        totalAtrasadosGeral,
        mediaDias,
        pontualidade,
      };
    }).sort((a, b) => b.pontualidade - a.pontualidade || b.totalVolume - a.totalVolume);

    return {
      totalAuditados: auditados.length,
      totalEntregues: entregues.length,
      totalEmTransito: emTransito.length,
      entreguesNoPrazo,
      entreguesComAtraso,
      transitoNoPrazo,
      transitoAtrasado,
      transitoMaisDe5Dias,
      taxaPontualidade,
      carrierRanking
    };
  }, [pedidosFiltradosLocal, baseDate, excludedCarriers]);

  // Comprehensive sorting & filtering of audited entries
  const filteredAuditedOrders = useMemo(() => {
    return pedidosFiltradosLocal
      .filter(p => {
        // Filter out excluded carriers from individual table
        if (p.transportadora) {
          const carrierNorm = p.transportadora.trim().toUpperCase();
          if (excludedCarriers.some(ec => ec.trim().toUpperCase() === carrierNorm)) {
            return false;
          }
        }
        // Enforce search
        const term = searchQuery.toLowerCase();
        const matchesSearch = 
          p.pedido.toLowerCase().includes(term) ||
          p.cliente.toLowerCase().includes(term) ||
          (p.nf ? String(p.nf).toLowerCase().includes(term) : false) ||
          (p.transportadora ? p.transportadora.toLowerCase().includes(term) : false) ||
          (p.ctrc ? p.ctrc.toLowerCase().includes(term) : false);

        if (!matchesSearch) return false;

        // Apply transport filter
        const isDispatched = !!p.dataSaida;
        const isDelivered = !!p.dataEntrega;
        const dias = (p.dataSaida && p.dataEntrega)
          ? calculateDays(p.dataSaida, p.dataEntrega)
          : (isDelivered 
            ? (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida!, p.dataEntrega!))
            : (isDispatched ? calculateDays(p.dataSaida!, baseDate) : 0));
        const excedeuSla = dias > 13;

        if (statusFilter === 'ALL') return true;
        if (statusFilter === 'NO_SHIPPING') return !isDispatched;
        
        // If query wants shipping metrics, only keep dispatched
        if (!isDispatched) return false;

        if (statusFilter === 'ON_TIME') return isDelivered && !excedeuSla;
        if (statusFilter === 'DELAYED') return isDelivered && excedeuSla;
        if (statusFilter === 'TRANSIT_OK') return !isDelivered && !excedeuSla;
        if (statusFilter === 'TRANSIT_DELAY') return !isDelivered && excedeuSla;

        return true;
      })
      .map(p => {
        const isDispatched = !!p.dataSaida;
        const isDelivered = !!p.dataEntrega;
        const dias = (p.dataSaida && p.dataEntrega)
          ? calculateDays(p.dataSaida, p.dataEntrega)
          : (isDelivered 
            ? (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida!, p.dataEntrega!))
            : (isDispatched ? calculateDays(p.dataSaida!, baseDate) : 0));
        const excedeuSla = dias > 13;
        const precisaCobranca = isDispatched && !isDelivered && dias > 5;

        let derivedLabel = 'Aguardando Coleta';
        let badgeColor = 'bg-zinc-800 text-zinc-400 border-zinc-700';

        if (isDispatched) {
          if (isDelivered) {
            if (excedeuSla) {
              derivedLabel = 'Entregue com Atraso';
              badgeColor = 'bg-rose-500/10 text-rose-400 border-rose-500/20';
            } else {
              derivedLabel = 'Entregue no Prazo';
              badgeColor = 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
            }
          } else {
            if (excedeuSla) {
              derivedLabel = 'Atrasado em Trânsito';
              badgeColor = 'bg-amber-650/10 text-amber-500 border-amber-600/20';
            } else {
              derivedLabel = 'Em Trânsito (No Prazo)';
              badgeColor = 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20';
            }
          }
        }

        return {
          ...p,
          dias,
          excedeuSla,
          isDispatched,
          isDelivered,
          precisaCobranca,
          derivedLabel,
          badgeColor
        };
      });
  }, [pedidosFiltradosLocal, baseDate, searchQuery, statusFilter, excludedCarriers]);

  // Client-side table sort engine based on selected field and direction
  const sortedAuditedOrders = useMemo(() => {
    const list = [...filteredAuditedOrders];
    if (!sortField) return list;

    list.sort((a, b) => {
      let valA: any = '';
      let valB: any = '';

      if (sortField === 'pedido') {
        const numA = parseInt(a.pedido.replace(/\D/g, ''), 10) || 0;
        const numB = parseInt(b.pedido.replace(/\D/g, ''), 10) || 0;
        return sortDirection === 'asc' ? numA - numB : numB - numA;
      } else if (sortField === 'dias') {
        valA = a.dias ?? -1;
        valB = b.dias ?? -1;
        if (valA === valB) return 0;
        return sortDirection === 'asc' ? (valA < valB ? -1 : 1) : (valA < valB ? 1 : -1);
      } else if (sortField === 'dataSaida' || sortField === 'dataEntrega') {
        const parseD = (s?: string) => {
          if (!s) return '';
          const parts = s.split('/');
          if (parts.length === 3) {
            return `${parts[2]}-${parts[1]}-${parts[0]}`;
          }
          return s;
        };
        valA = parseD(a[sortField]);
        valB = parseD(b[sortField]);
      } else {
        valA = String(a[sortField] || '').toLowerCase();
        valB = String(b[sortField] || '').toLowerCase();
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }, [filteredAuditedOrders, sortField, sortDirection]);

  const handleExportCobrancaCsv = () => {
    if (filteredAuditedOrders.length === 0) {
      alert("Nenhum registro para exportar com os filtros atuais.");
      return;
    }

    const dataToExport = filteredAuditedOrders.map((p) => {
      return {
        'Pedido': p.pedido,
        'Nota Fiscal (NF)': p.nf || '-',
        'CTRC / Conhecimento': p.ctrc || '-',
        'Transportadora': p.transportadora || 'NÃO ESPECIFICADA',
        'Cliente': p.cliente,
        'Cidade': p.cidade || '-',
        'UF': p.uf || '-',
        'Data Saída (CD)': p.dataSaida || '-',
        'Data Entrega': p.dataEntrega || 'Pendente',
        'Tempo em Trânsito (Dias)': p.dias,
        'SLA Limite Excedido?': p.excedeuSla ? 'SIM (>13d)' : 'NÃO',
        'Status do Prazo': p.derivedLabel,
        'Cobrança Necessária?': p.precisaCobranca ? 'COBRAR (Mais de 5 dias em trânsito)' : 'NÃO'
      };
    });

    const headers = Object.keys(dataToExport[0]);
    const csvRows = [
      headers.join(';'), // Semicolon separator
      ...dataToExport.map(row => 
        headers.map(fieldName => {
          const value = row[fieldName as keyof typeof row];
          const stringified = value !== undefined && value !== null ? String(value) : '';
          const cleanValue = stringified.replace(/"/g, '""');
          if (cleanValue.includes(';') || cleanValue.includes('\n') || cleanValue.includes('"')) {
            return `"${cleanValue}"`;
          }
          return cleanValue;
        }).join(';')
      )
    ];

    const csvContent = '\uFEFF' + csvRows.join('\n'); // UTF-8 BOM
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    
    const dateStr = new Date().toISOString().slice(0, 10);
    const filterDesc = statusFilter !== 'ALL' ? `_${statusFilter}` : '';
    link.setAttribute('download', `Cobranca_Transportadoras_${dateStr}${filterDesc}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const rankTotalVolume = metrics.carrierRanking.reduce((sum, r) => sum + (r.totalVolume || 0), 0);
  const rankTotalNoPrazo = metrics.carrierRanking.reduce((sum, r) => sum + (r.noPrazo || 0), 0);
  const rankTotalAtrasado = metrics.carrierRanking.reduce((sum, r) => sum + (r.totalAtrasadosGeral || 0), 0);
  const rankAvgDias = metrics.carrierRanking.length > 0 
    ? (metrics.carrierRanking.reduce((sum, r) => sum + (r.mediaDias || 0), 0) / metrics.carrierRanking.length).toFixed(1)
    : '0.0';
  const rankAvgSla = rankTotalVolume > 0 
    ? Math.round((rankTotalNoPrazo / rankTotalVolume) * 100)
    : 100;

  const detailTotalVolume = sortedAuditedOrders.length;
  const detailTotalEntregues = sortedAuditedOrders.filter(p => p.isDelivered).length;
  const detailTotalNoPrazo = sortedAuditedOrders.filter(p => p.isDelivered && !p.excedeuSla).length;
  const detailTotalAtrasado = sortedAuditedOrders.filter(p => p.isDelivered && p.excedeuSla).length;
  const deliveredOrders = sortedAuditedOrders.filter(p => p.isDelivered);
  const detailAvgDias = deliveredOrders.length > 0
    ? (deliveredOrders.reduce((sum, p) => sum + (p.dias || 0), 0) / deliveredOrders.length).toFixed(1)
    : '0.0';
  const detailAvgSla = detailTotalEntregues > 0
    ? Math.round((detailTotalNoPrazo / detailTotalEntregues) * 100)
    : 100;

  return (
    <div className="space-y-6 font-sans text-zinc-100">
      
      {/* Intro details */}
      <div className="flex flex-col md:flex-row items-baseline md:items-center justify-between gap-2 border-b border-zinc-800/50 pb-4">
        <div>
          <h2 className="text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#e5c583] to-[#cba358] uppercase tracking-wider">
            Auditoria & SLAs de Transporte
          </h2>
          <p className="text-xs text-zinc-500">
            Meça o tempo real das transportadoras com base no limite estrito de <span className="text-gold font-bold">13 dias corridos</span>.
          </p>
        </div>
        <div className="text-[11px] font-mono font-semibold bg-zinc-900 border border-zinc-800 px-3 py-1 rounded text-zinc-400">
          Limite de Tolerância: <span className="text-rose-400 font-bold">13 Dias Corridos (Coleta &rarr; Entrega)</span>
        </div>
      </div>

      {/* CSV importer & template block */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* CSV Drop Uploader */}
        <div className="lg:col-span-2 glass-panel border border-zinc-800 rounded-xl p-5 hover:border-[#cba358]/35 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-gold">
                <Truck className="w-4 h-4 text-gold" />
                <h5 className="font-bold text-xs uppercase tracking-wider">Upload Prazos de Entrega / Ocorrências</h5>
              </div>
              <button
                onClick={handleDownloadSample}
                className="flex items-center gap-1 text-[10px] text-zinc-400 hover:text-gold transition-all uppercase font-mono border border-zinc-800 px-2 py-0.5 rounded cursor-pointer build-btn"
                title="Baixar planilha CSV modelo de Prazos"
              >
                <Download className="w-3 h-3" /> Sample CSV
              </button>
            </div>
            <p className="text-[11px] text-zinc-400 mb-4">
              Importe o arquivo consolidado de ocorrências da transportadora. O sistema atualizará <span className="font-bold text-zinc-100">apenas pedidos pertencentes</span> ao seu histórico de PCP (Pedidos do CD), medindo prazos, CTRC, status entregue e ociosidades.
            </p>

            <div
              onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                if (e.dataTransfer.files?.length > 0) {
                  processTransportCsv(e.dataTransfer.files[0]);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-6 flex flex-col items-center justify-center cursor-pointer transition-colors text-center ${
                isDragOver ? 'border-gold bg-gold/5' : 'border-zinc-800 hover:border-gold/30 bg-zinc-900/20'
              }`}
            >
              <Upload className="w-7 h-7 text-zinc-500 mb-2" />
              <span className="text-xs font-bold text-zinc-300">Arraste o CSV ocorrências ou toque para selecionar</span>
              <span className="text-[10px] text-zinc-500 mt-1">Semicolon-separated CSV com "Pedido", "Transportadora", "CTRC", "Dt. ent.", "Situação"</span>
              <input
                type="file"
                ref={fileInputRef}
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    processTransportCsv(e.target.files[0]);
                  }
                }}
                accept=".csv"
                className="hidden"
              />
            </div>
          </div>

          {/* Toast / feedback */}
          <div className="mt-4">
            {successMsg && (
              <div className="flex items-start gap-2 bg-emerald-950/20 text-emerald-400 border border-emerald-900/40 p-3 rounded-lg text-xs">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-500" />
                <span className="leading-snug">{successMsg}</span>
              </div>
            )}
            {errorMsg && (
              <div className="flex items-start gap-2 bg-rose-950/20 text-rose-400 border border-rose-900/40 p-3 rounded-lg text-xs">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-500" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        </div>

        {/* Rapid summary statistics block */}
        <div className="glass-panel border border-zinc-805 bg-zinc-900/20 border-zinc-800/80 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-zinc-300 mb-3">
              <TrendingUp className="w-4 h-4 text-emerald-500" />
              <span className="text-xs font-black uppercase tracking-wider">Pontualidade Geral (SLA)</span>
            </div>
            
            <div className="flex items-baseline gap-1 mt-1 justify-center my-4">
              <span className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-tr from-emerald-400 to-teal-500 tracking-tighter">
                {metrics.taxaPontualidade}%
              </span>
              <span className="text-xs text-zinc-500 font-bold uppercase tracking-wider font-mono">OTIF SLA</span>
            </div>

            <div className="w-full bg-zinc-850 rounded-full h-2 overflow-hidden mb-5">
              <div className="bg-gradient-to-r from-emerald-500 to-teal-500 h-full rounded-full" style={{ width: `${metrics.taxaPontualidade}%` }}></div>
            </div>

            <div className="space-y-2 border-t border-zinc-800/50 pt-4 text-xs font-medium">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Total Matched Coletado:</span>
                <span className="font-bold text-zinc-200 font-mono">{metrics.totalAuditados} pedidos</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>Entregues no Prazo (&le;13d):</span>
                <span className="font-bold text-emerald-450 text-emerald-400 font-mono">{metrics.entreguesNoPrazo}</span>
              </div>
              <div className="flex items-center justify-between text-rose-400">
                <span>Entregues em Atraso (&gt;13d):</span>
                <span className="font-bold font-mono">{metrics.entreguesComAtraso}</span>
              </div>
            </div>
          </div>
          
          <div className="bg-zinc-950/30 p-2.5 rounded-lg border border-zinc-850 text-[11px] text-zinc-500 leading-normal mt-4">
            * O prazo limite de 13 dias corridos é calculado com base na diferença entre a <span className="font-bold text-zinc-400">Data Saída</span> (Coleta do CD) e a <span className="font-bold text-zinc-400">Data de Entrega</span>.
          </div>
        </div>
      </div>

      {/* SLA Metric Cards row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        
        <div className="glass-panel border border-zinc-800/60 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-zinc-400 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">Coletas Auditadas</span>
            <Clock className="w-3.5 h-3.5 text-zinc-500" />
          </div>
          <div className="mt-1">
            <div className="text-2xl font-black text-zinc-100 font-mono">{metrics.totalAuditados}</div>
            <p className="text-[10px] text-zinc-500 mt-1">Pedidos com saída registrada no CD.</p>
          </div>
        </div>

        <div className="glass-panel border border-zinc-800/60 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-zinc-400 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-450 text-emerald-400">Entregues no Prazo</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <div className="mt-1">
            <div className="text-2xl font-black text-emerald-400 font-mono">{metrics.entreguesNoPrazo}</div>
            <p className="text-[10px] text-zinc-500 mt-1">&le; 13 dias para entregar.</p>
          </div>
        </div>

        <div className="glass-panel border border-zinc-800/60 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-rose-450 text-rose-400 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">Entregas em Atraso</span>
            <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <div className="mt-1">
            <div className="text-2xl font-black text-rose-550 text-rose-500 font-mono">{metrics.entreguesComAtraso}</div>
            <p className="text-[10px] text-zinc-500 mt-1">Excederam o SLA de 13 dias corridos.</p>
          </div>
        </div>

        <div className="glass-panel border border-zinc-800/60 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-zinc-400 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">Em Trânsito (OK)</span>
            <Truck className="w-3.5 h-3.5 text-cyan-500" />
          </div>
          <div className="mt-1">
            <div className="text-2xl font-black text-cyan-400 font-mono">{metrics.transitoNoPrazo}</div>
            <p className="text-[10px] text-zinc-500 mt-1">Em trânsito com tempo &le; 13d.</p>
          </div>
        </div>

        <div className="glass-panel border border-zinc-800/60 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-yellow-500 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-500">Em Trânsito Atrasado</span>
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="mt-1">
            <div className="text-2xl font-black text-amber-500 font-mono">{metrics.transitoAtrasado}</div>
            <p className="text-[10px] text-zinc-500 mt-1">Ainda sem entrega, com &gt; 13d do CD.</p>
          </div>
        </div>

      </div>

      {/* Carriers Performance Rank */}
      <div className="glass-panel border border-zinc-800 rounded-xl overflow-hidden">
        <div className="border-b border-zinc-800/60 bg-zinc-900/20 px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 text-gold h-4" />
            <h4 className="font-extrabold text-xs uppercase tracking-wider text-zinc-200">
              Desempenho de Eficiência por Transportadora (Ranking SLA)
            </h4>
          </div>
          <span className="bg-emerald-500/10 text-emerald-400 text-[10px] font-bold tracking-wider rounded-lg px-2 py-0.5 border border-emerald-500/20 uppercase font-mono">
            SLA Alvo: 100% Pontualidade
          </span>
        </div>

        <div className="p-4 overflow-x-auto">
          {metrics.carrierRanking.length === 0 ? (
            <div className="text-center p-10 text-zinc-500 text-xs border border-dashed border-zinc-800 rounded-lg">
              Faça a importação do relatório de coletas/entregas para visualizar o ranking de transportadoras aqui.
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400 font-bold uppercase text-[10px] tracking-wider">
                  <th className="py-3 px-3">Rank / Transportadora</th>
                  <th className="py-3 px-3 text-center">Pedidos Levados (Mês)</th>
                  <th className="py-3 px-3 text-center text-emerald-450 text-emerald-400">Entregues OK</th>
                  <th className="py-3 px-3 text-center text-rose-450 text-rose-500">Atrasos</th>
                  <th className="py-3 px-3 text-center">Tempo Médio Entrega</th>
                  <th className="py-3 px-3 text-right">% de Performance (SLA)</th>
                  {setExcludedCarriers && <th className="py-3 px-3 text-right">Ação</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/30">
                {metrics.carrierRanking.map((rank, index) => (
                  <tr key={index} className="hover:bg-zinc-800/15 transition-colors font-semibold">
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-2">
                        <span className={`w-5 h-5 rounded-md flex items-center justify-center font-mono font-bold text-[10px] ${
                          index === 0 ? 'bg-amber-550 bg-amber-500/20 text-gold border border-gold/40' :
                          index === 1 ? 'bg-zinc-200/10 text-zinc-300 border border-zinc-700' :
                          'bg-zinc-950 text-zinc-500 border border-zinc-850'
                        }`}>
                          {index + 1}
                        </span>
                        <div className="flex items-center gap-2 group/carrier">
                          <span 
                            className="text-zinc-100 font-bold hover:text-gold transition-colors cursor-pointer select-none" 
                            onClick={() => setMergeSourceCarrier(rank.nome)}
                            title="Clique para mesclar ou renomear"
                          >
                            {rank.nome}
                          </span>
                          <button
                            onClick={() => setMergeSourceCarrier(rank.nome)}
                            className="p-1 text-zinc-500 hover:text-gold hover:bg-zinc-900 rounded opacity-0 group-hover/carrier:opacity-100 transition-opacity cursor-pointer"
                            title="Unificar ou Renomear Transportadora"
                          >
                            <GitMerge className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono text-zinc-300">{rank.totalVolume} ped.</td>
                    <td className="py-3.5 px-3 text-center text-emerald-400 font-mono font-bold">{rank.noPrazo}</td>
                    <td className="py-3.5 px-3 text-center text-rose-450 text-rose-500 font-mono">{rank.totalAtrasadosGeral}</td>
                    <td className="py-3.5 px-3 text-center font-mono text-zinc-300">
                      <span className="bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px]">
                        {rank.mediaDias} dias corridos
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <div className="text-emerald-400 font-black font-mono">{rank.pontualidade}%</div>
                        <div className="w-16 bg-zinc-800 rounded-full h-1.5 overflow-hidden hidden md:block">
                          <div className={`h-full rounded-full ${
                            rank.pontualidade >= 90 ? 'bg-emerald-500' :
                            rank.pontualidade >= 75 ? 'bg-yellow-500' :
                            'bg-rose-500'
                          }`} style={{ width: `${rank.pontualidade}%` }}></div>
                        </div>
                      </div>
                    </td>
                    {setExcludedCarriers && (
                      <td className="py-3.5 px-3 text-right">
                        <button
                          onClick={() => {
                            if (!excludedCarriers.some(c => c.toUpperCase() === rank.nome.toUpperCase())) {
                              setExcludedCarriers([...excludedCarriers, rank.nome]);
                            }
                          }}
                          className="bg-red-950/20 hover:bg-red-900/30 border border-red-950 hover:text-white text-red-400 text-[10px] font-bold px-2 py-1 rounded transition-colors cursor-pointer"
                          title="Excluir transportadora do dashboard"
                        >
                          Excluir
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-zinc-800 bg-zinc-950/60 text-xs font-black uppercase text-gold">
                <tr>
                  <td className="py-3 px-3 text-gold">TOTAL / MÉDIA GERAL</td>
                  <td className="py-3 px-3 text-center font-mono text-zinc-100">{rankTotalVolume} ped.</td>
                  <td className="py-3 px-3 text-center text-emerald-400 font-mono">{rankTotalNoPrazo}</td>
                  <td className="py-3 px-3 text-center text-rose-500 font-mono">{rankTotalAtrasado}</td>
                  <td className="py-3 px-3 text-center font-mono text-zinc-300">
                    <span className="bg-zinc-900 border border-zinc-850 rounded px-1.5 py-0.5 text-[10px]">
                      {rankAvgDias} dias méd.
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-400 font-mono pr-3">
                    {rankAvgSla}%
                  </td>
                  {setExcludedCarriers && <td className="py-3 px-3"></td>}
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </div>

      {/* Shipping Audit Table */}
      <div className="glass-panel border border-zinc-800 rounded-xl overflow-hidden">
        
        {/* Controls strip */}
        <div className="p-5 border-b border-zinc-800 bg-zinc-900/10 flex flex-col xl:flex-row items-center justify-between gap-4">
          
          {/* Left search */}
          <div className="relative w-full xl:w-80">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-zinc-500" />
            <input
              type="text"
              placeholder="Filtrar por Pedido, NF, CTRC ou Carrier..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 p-2 pl-9 rounded-lg w-full text-xs text-zinc-200 focus:outline-none focus:border-gold/40 transition-colors placeholder:text-zinc-500"
            />
          </div>

          {/* Right side container with filters and download button */}
          <div className="flex flex-col sm:flex-row items-center gap-3 w-full xl:w-auto justify-end">
            {/* Right filters tabs */}
            <div className="flex flex-wrap items-center gap-1.5 bg-zinc-950 p-1 rounded-lg border border-zinc-800/75 text-[10px] text-zinc-400 font-bold w-full sm:w-auto justify-center sm:justify-start">
              {[
                { id: 'ALL', label: 'Todos' },
                { id: 'ON_TIME', label: 'No Prazo (Entregue)' },
                { id: 'DELAYED', label: 'Em Atraso (Entregue)' },
                { id: 'TRANSIT_OK', label: 'Em Trânsito (No Prazo)' },
                { id: 'TRANSIT_DELAY', label: 'Overdue Transit (>13d)' },
                { id: 'NO_SHIPPING', label: 'Sem Coleta CD' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setStatusFilter(tab.id as any)}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-all ${
                    statusFilter === tab.id 
                      ? 'bg-zinc-800 text-gold shadow' 
                      : 'hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              onClick={handleExportCobrancaCsv}
              className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-zinc-950 text-xs font-black px-4 py-2 rounded-lg shadow shadow-amber-550/20 transition-all cursor-pointer whitespace-nowrap justify-center w-full sm:w-auto"
              title="Exportar dados filtrados da auditoria para uma planilha CSV otimizada para cobrar os transportadores"
            >
              <Download className="w-4 h-4" /> Exportar CSV Cobrança
            </button>
          </div>

        </div>

        {metrics.transitoMaisDe5Dias > 0 && (
          <div className="bg-amber-500/5 border-b border-amber-500/15 p-4 flex items-center gap-3 text-xs leading-relaxed text-amber-300">
            <span className="flex h-2.5 w-2.5 relative shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
            </span>
            <span>
              📋 Há <strong>{metrics.transitoMaisDe5Dias} mercadorias</strong> expedidas há mais de 5 dias que ainda não foram entregues! Recomendamos cobrar com ênfase a transportadora responsável (utilize os alarmes na guia de Alertas Operacionais ou a tabela de auditoria abaixo).
            </span>
          </div>
        )}

        {/* Detailed Audit items List */}
        <div className="table-wrapper overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 text-zinc-400 font-bold uppercase text-[10px] tracking-wider bg-zinc-950/20 select-none">
                <th 
                  onClick={() => handleSort('pedido')} 
                  className="py-3 px-4 cursor-pointer hover:bg-zinc-800/40 transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Pedido / CTRC</span>
                    {sortField === 'pedido' ? (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-zinc-600 hover:text-zinc-400" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('cliente')} 
                  className="py-3 px-4 cursor-pointer hover:bg-zinc-800/40 transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Cliente / Destinatário</span>
                    {sortField === 'cliente' ? (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-zinc-600 hover:text-zinc-400" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('transportadora')} 
                  className="py-3 px-4 cursor-pointer hover:bg-zinc-800/40 transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Transportadora</span>
                    {sortField === 'transportadora' ? (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-zinc-600 hover:text-zinc-400" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('dataSaida')} 
                  className="py-3 px-4 text-center cursor-pointer hover:bg-zinc-800/40 transition-colors"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Data Coleta (CD)</span>
                    {sortField === 'dataSaida' ? (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-zinc-600 hover:text-zinc-400" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('dataEntrega')} 
                  className="py-3 px-4 text-center cursor-pointer hover:bg-zinc-800/40 transition-colors"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Data Entrega</span>
                    {sortField === 'dataEntrega' ? (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-zinc-600 hover:text-zinc-400" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('dias')} 
                  className="py-3 px-4 text-center cursor-pointer hover:bg-zinc-800/40 transition-colors"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Tempo em Trânsito</span>
                    {sortField === 'dias' ? (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-zinc-600 hover:text-zinc-400" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('derivedLabel')} 
                  className="py-3 px-4 text-right cursor-pointer hover:bg-zinc-800/40 transition-colors"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Status do Prazo</span>
                    {sortField === 'derivedLabel' ? (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3.5 h-3.5 text-gold" style={{ color: '#e5c583' }} />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-zinc-600 hover:text-zinc-400" />
                    )}
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-850 divide-zinc-800/30">
              {sortedAuditedOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center p-12 text-zinc-500 font-semibold text-xs leading-relaxed">
                    Nenhum pedido atende aos filtros definidos.
                    <p className="text-[11px] text-zinc-600 mt-1 font-normal">
                      Certifique-se de carregar as ocorrências de transportadora acima para habilitar o painel ou mude as buscas.
                    </p>
                  </td>
                </tr>
              ) : (
                sortedAuditedOrders.map((p) => (
                  <tr key={p.id} className="hover:bg-zinc-800/15 transition-all text-xs font-semibold">
                    
                    {/* Pedido & CTRC */}
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-zinc-100 font-extrabold tracking-wide font-mono">#{p.pedido}</span>
                        {p.nf && (
                          <span className="text-[10px] bg-zinc-800 text-zinc-300 font-mono px-1.5 py-0.5 rounded border border-zinc-700 font-bold" title="Nota Fiscal">
                            NF: {p.nf}
                          </span>
                        )}
                      </div>
                      {p.ctrc && (
                        <div className="text-[9px] text-[#cba358] font-mono mt-0.5">
                          CTRC: {p.ctrc}
                        </div>
                      )}
                      {p.precisaCobranca && (
                        <div className="mt-1 text-[9px] bg-amber-500/10 text-amber-500 font-extrabold px-2 py-0.5 rounded border border-amber-500/20 inline-flex items-center gap-1 animate-pulse">
                          <span>⚠️ COBRAR TRANSPORTADORA (+{p.dias}d)</span>
                        </div>
                      )}
                    </td>

                    {/* Cliente / Destino */}
                    <td className="py-3 px-4">
                      <div className="text-zinc-300 font-bold truncate max-w-[200px]" title={p.cliente}>
                        {p.cliente}
                      </div>
                      <div className="text-[10px] text-zinc-500 uppercase mt-0.5">
                        {p.cidade} / {p.uf}
                      </div>
                    </td>

                    {/* Transportadora */}
                    <td className="py-3 px-4">
                      <span className="text-zinc-205 font-bold uppercase text-[11px]">
                        {p.transportadora || 'NÃO DESIGNADA'}
                      </span>
                    </td>

                    {/* Coleta */}
                    <td className="py-3 px-4 text-center">
                      <span className="font-mono text-zinc-300">
                        {p.dataSaida || '-'}
                      </span>
                    </td>

                    {/* Entrega */}
                    <td className="py-3 px-4 text-center">
                      {p.isDelivered ? (
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="font-mono text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                            {p.dataEntrega}
                          </span>
                          <button
                            onClick={() => setSelectedManualPedido({ pedidoId: p.pedido, currentVal: p.dataEntrega || '' })}
                            className="bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-gold px-1.5 py-0.5 rounded cursor-pointer text-[10px]"
                            title="Alterar data manualmente"
                          >
                            ✏️
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setSelectedManualPedido({ pedidoId: p.pedido, currentVal: '' })}
                          className="bg-[#cba358]/10 hover:bg-[#cba358]/20 text-[#cba358] border border-[#cba358]/25 text-[10px] px-2 py-0.5 rounded transition font-bold cursor-pointer"
                          title="Registrar entrega manually"
                        >
                          + Entrega
                        </button>
                      )}
                    </td>

                    {/* Transit time */}
                    <td className="py-3 px-4 text-center font-mono">
                      {!p.isDispatched ? (
                        <span className="text-zinc-550 text-zinc-500">Sem Coleta</span>
                      ) : (
                        <span className={`text-[11px] font-bold ${p.excedeuSla ? 'text-rose-450 text-rose-500' : 'text-emerald-400'}`}>
                          {p.dias} dias corridos {p.excedeuSla && <span className="text-[8px] font-mono block">ATRASADO</span>}
                          {!p.isDelivered && <span className="text-[9px] text-zinc-500 font-normal block font-sans">Em Trânsito</span>}
                        </span>
                      )}
                    </td>

                    {/* Status check label */}
                    <td className="py-3 px-4 text-right">
                      <span className={`inline-block px-2.5 py-1 text-[9px] font-black uppercase tracking-wider rounded border ${p.badgeColor}`}>
                        {p.derivedLabel}
                      </span>
                    </td>

                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="border-t-2 border-zinc-800 bg-zinc-950/60 text-xs font-black uppercase text-gold">
              <tr>
                <td className="py-3 px-4 text-gold">TOTAL / MÉDIA GERAL ({detailTotalVolume} PED.)</td>
                <td className="py-3 px-4"></td>
                <td className="py-3 px-4"></td>
                <td className="py-3 px-4 text-center font-mono text-zinc-300">
                  {sortedAuditedOrders.filter(p => p.isDispatched).length} Coletas
                </td>
                <td className="py-3 px-4 text-center font-mono text-zinc-300">
                  {detailTotalEntregues} Entregues
                </td>
                <td className="py-3 px-4 text-center font-mono text-zinc-300">
                  <span className="bg-zinc-900 border border-zinc-850 rounded px-1.5 py-0.5 text-[10px]">
                    {detailAvgDias} dias méd.
                  </span>
                </td>
                <td className="py-3 px-4 text-right text-emerald-400 font-mono pr-4 animate-pulse">
                  SLA: {detailAvgSla}%
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

      </div>

      {/* Modal para Registro Manual de Entrega */}
      {selectedManualPedido && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#0b0b0d] border border-gold/30 rounded-xl max-w-sm w-full p-6 shadow-2xl shadow-gold/5 space-y-4 font-sans">
            <h3 className="text-sm font-black text-[#e5c583] uppercase tracking-wider">Registrar Entrega Manual</h3>
            <p className="text-xs text-zinc-400">
              Informe a data real de entrega para o pedido <strong className="text-zinc-200">#{selectedManualPedido.pedidoId}</strong>.
            </p>
            
            <div className="space-y-4 pt-1">
              <input
                id="manual-delivery-date-input"
                type="date"
                defaultValue={selectedManualPedido.currentVal || baseDate}
                className="w-full bg-zinc-900 border border-zinc-800 p-2.5 rounded-lg text-gold font-bold font-mono focus:outline-none focus:border-gold/40 text-xs"
              />
            </div>
            
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setSelectedManualPedido(null)}
                className="px-3 py-1.5 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  const input = document.getElementById('manual-delivery-date-input') as HTMLInputElement;
                  if (input && input.value) {
                    const targetId = selectedManualPedido.pedidoId;
                    const deliveryDate = input.value;
                    const matched = pedidos.find(p => p.pedido === targetId);
                    if (matched) {
                      let calculatedTransit = 0;
                      const activeSaida = matched.dataSaida;
                      if (activeSaida) {
                        calculatedTransit = calculateDays(activeSaida, deliveryDate);
                      }
                      
                      const updated = pedidos.map(p => {
                        if (p.pedido === targetId) {
                          return {
                            ...p,
                            dataEntrega: deliveryDate,
                            diasTransporte: calculatedTransit,
                            status: 'CONCLUÍDO' as const,
                            substatus: 'EXPEDIDO' as const,
                            entregaManual: true
                          };
                        }
                        return p;
                      });
                      setPedidos(updated);
                      addSystemLog(targetId, 'Data Entrega (Manual)', matched.dataEntrega || '-', deliveryDate);
                    }
                    setSelectedManualPedido(null);
                  }
                }}
                className="px-4 py-1.5 text-xs font-bold bg-gradient-to-tr from-[#cba358] to-[#e5c583] text-zinc-950 rounded-lg shadow-md hover:opacity-90 transition-all cursor-pointer"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Unificar / Mesclar Transportadora */}
      {mergeSourceCarrier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#0b0b0d] border border-gold/30 rounded-xl max-w-md w-full p-6 shadow-2xl shadow-gold/5 space-y-4 font-sans text-left">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-gold/10 text-gold rounded-lg">
                <GitMerge className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-black text-[#e5c583] uppercase tracking-wider">Unificar / Mesclar Transportadora</h3>
            </div>
            
            <p className="text-xs text-zinc-400 leading-relaxed">
              Você selecionou <strong className="text-zinc-200 uppercase font-mono bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 rounded">{mergeSourceCarrier}</strong>.
              Isso atualizará <strong className="text-zinc-200">{pedidos.filter(p => p.transportadora?.toUpperCase() === mergeSourceCarrier.toUpperCase()).length}</strong> pedidos vinculados a este nome para o novo nome unificado.
            </p>
            
            <div className="space-y-3 pt-1">
              <div>
                <label className="block text-[10px] font-black uppercase text-zinc-500 tracking-wider mb-1.5">
                  1. Escolha uma transportadora existente
                </label>
                <select
                  value={mergeTargetCarrier}
                  onChange={(e) => {
                    setMergeTargetCarrier(e.target.value);
                    if (e.target.value !== 'CUSTOM') {
                      setCustomTargetCarrier('');
                    }
                  }}
                  className="w-full bg-zinc-900 border border-zinc-850 p-2.5 rounded-lg text-zinc-200 font-bold focus:outline-none focus:border-gold/30 text-xs cursor-pointer"
                >
                  <option value="">-- Selecione uma transportadora existente --</option>
                  <option value="CUSTOM">+ CRIAR/DIGITAR NOVO NOME CUSTOMIZADO</option>
                  {allCarriersList
                    .filter(c => c.toUpperCase() !== mergeSourceCarrier.toUpperCase())
                    .map((carrier, idx) => (
                      <option key={idx} value={carrier}>
                        {carrier}
                      </option>
                    ))}
                </select>
              </div>

              {(mergeTargetCarrier === 'CUSTOM' || mergeTargetCarrier === '') && (
                <div className="animate-fadeIn">
                  <label className="block text-[10px] font-black uppercase text-zinc-500 tracking-wider mb-1.5">
                    {mergeTargetCarrier === 'CUSTOM' ? '2. Digite o novo nome unificado' : 'Ou digite um nome de destino totalmente novo'}
                  </label>
                  <input
                    type="text"
                    value={customTargetCarrier}
                    onChange={(e) => {
                      setCustomTargetCarrier(e.target.value);
                      if (mergeTargetCarrier !== 'CUSTOM' && e.target.value.trim() !== '') {
                        setMergeTargetCarrier('CUSTOM');
                      }
                    }}
                    placeholder="Ex: CLICK LOG"
                    className="w-full bg-zinc-900 border border-zinc-850 p-2.5 rounded-lg text-gold font-bold font-mono focus:outline-none focus:border-gold/30 text-xs placeholder-zinc-650"
                  />
                  <p className="text-[10px] text-zinc-500 mt-1">
                    Isso mudará todas as ocorrências de "{mergeSourceCarrier}" para o nome acima.
                  </p>
                </div>
              )}
            </div>
            
            <div className="flex justify-end gap-3 pt-3 border-t border-zinc-900">
              <button
                onClick={() => {
                  setMergeSourceCarrier(null);
                  setMergeTargetCarrier('');
                  setCustomTargetCarrier('');
                }}
                className="px-3 py-1.5 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                disabled={
                  !mergeTargetCarrier || 
                  (mergeTargetCarrier === 'CUSTOM' && !customTargetCarrier.trim())
                }
                onClick={handleMergeCarriersConfirm}
                className="px-4 py-1.5 text-xs font-bold bg-gradient-to-tr from-[#cba358] to-[#e5c583] text-zinc-950 rounded-lg shadow-md hover:opacity-90 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Unificar e Corrigir
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
