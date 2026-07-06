import React, { useState, useRef } from 'react';
import { Upload, FileSpreadsheet, Download, RefreshCw, AlertCircle, CheckCircle2, History, ClipboardList } from 'lucide-react';
import { parseExcelSpreadsheet, parseExcelDate, parseCsvSpreadsheet, parseSystemFloat } from '../utils/excel';
import { safeLocalStorage } from '../utils/storage';
import { PedidoItem, ImportLog, AlteracaoLog } from '../types';
import * as XLSX from 'xlsx';

interface ImportPanelProps {
  pedidos: PedidoItem[];
  setPedidos: React.Dispatch<React.SetStateAction<PedidoItem[]>>;
  importLogs: ImportLog[];
  setImportLogs: React.Dispatch<React.SetStateAction<ImportLog[]>>;
  alteracaoLogs: AlteracaoLog[];
  setAlteracaoLogs: React.Dispatch<React.SetStateAction<AlteracaoLog[]>>;
  addSystemLog: (pedidoId: string, campo: string, vAnterior: string, vNovo: string) => void;
  focusModule?: 'FATURAMENTO' | 'EXPEDIÇÃO' | 'TODOS';
  excludedCarriers?: string[];
  carrierMappings?: Record<string, string>;
}

export default function ImportPanel({
  pedidos,
  setPedidos,
  importLogs,
  setImportLogs,
  alteracaoLogs,
  setAlteracaoLogs,
  addSystemLog,
  focusModule = 'TODOS',
  excludedCarriers = [],
  carrierMappings = {}
}: ImportPanelProps) {
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isFaturamentoDragging, setIsFaturamentoDragging] = useState(false);
  const [isExpedicaoDragging, setIsExpedicaoDragging] = useState(false);
  const [activeTab, setActiveTab] = useState<'upload' | 'history' | 'changelog'>('upload');

  const fileInputFatRef = useRef<HTMLInputElement>(null);
  const fileInputExpRef = useRef<HTMLInputElement>(null);

  // Helper to map log fields to Pedido properties
  const mapCampoToPedidoField = (campo: string): keyof PedidoItem | null => {
    switch (campo) {
      case 'NF em faturamento':
      case 'NF':
      case 'NF Conciliação (Upload)':
        return 'nf';
      case 'Data Faturamento':
      case 'Faturamento (Upload)':
        return 'dataFaturamento';
      case 'Valor NF':
      case 'Valor NF (Upload)':
        return 'valorNf';
      case 'Transportadora':
      case 'Transportadora (Upload)':
        return 'transportadora';
      case 'Ordem de Carga':
        return 'ordemCarga';
      case 'Data Despacho':
      case 'Data Saída (Upload)':
        return 'dataSaida';
      case 'Data Entrega':
      case 'Data Entrega (Upload)':
      case 'Data de Entrega':
        return 'dataEntrega';
      default:
        return null;
    }
  };

  const handleRevertImport = (logId: string) => {
    const logToRevert = importLogs.find(l => l.id === logId);
    if (!logToRevert) return;

    const confirmMsg = `Deseja reverter a importação do arquivo "${logToRevert.nomeArquivo}"?\n\n` +
      `Isso fará com que:\n` +
      `1. Os ${logToRevert.registrosNovos} novos pedidos criados por engano neste arquivo sejam REMOVIDOS do CD.\n` +
      `2. Os ${logToRevert.registrosAtualizados} pedidos atualizados tenham seus campos restaurados para os valores anteriores.\n\n` +
      `Confirmar restauração?`;

    if (!window.confirm(confirmMsg)) {
      return;
    }

    const importTime = new Date(logToRevert.timestamp).getTime();

    // Find alteracaoLogs created around this import (within 6 seconds)
    const matchingMutations = alteracaoLogs.filter(m => {
      const mutTime = new Date(m.timestamp).getTime();
      return Math.abs(mutTime - importTime) < 6000;
    });

    const pedidoOriginalValues: Record<string, Record<string, string>> = {};

    // Sort ascending by timestamp to catch the oldest "valorAnterior" as the original value
    const sortedMutations = [...matchingMutations].sort((a, b) => 
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

    sortedMutations.forEach(m => {
      if (!pedidoOriginalValues[m.pedido]) {
        pedidoOriginalValues[m.pedido] = {};
      }
      const mappedField = mapCampoToPedidoField(m.campo);
      if (mappedField && pedidoOriginalValues[m.pedido][mappedField as string] === undefined) {
        pedidoOriginalValues[m.pedido][mappedField as string] = m.valorAnterior;
      }
    });

    const updatedPedidos = pedidos.map(p => {
      const origVals = pedidoOriginalValues[p.pedido];
      if (origVals) {
        const restored = { ...p };
        Object.entries(origVals).forEach(([field, val]) => {
          if (field === 'valorNf') {
            restored.valorNf = Number(val) || 0;
          } else {
            (restored as any)[field] = val === '-' ? '' : val;
          }
        });
        return restored;
      }
      return p;
    });

    const mockIds = ["1001", "1002", "1003", "1004", "1005", "1006", "1007", "1008", "1009", "1010", "1011", "1012", "1013"];
    const updatedPedidoIds = new Set(matchingMutations.map(m => m.pedido));

    const finalPedidos = updatedPedidos.filter(p => {
      const wasUpdated = updatedPedidoIds.has(p.pedido);
      if (wasUpdated) return true; // Keep, it was pre-existing and is now restored

      if (mockIds.includes(p.pedido)) return true; // Keep default template orders

      if (p.ordemCarga && p.ordemCarga.trim() !== '') return true; // Keep if has load details

      // Otherwise check if it has prior alteracao logs in database to confirm it existed before
      const hasPriorLogs = alteracaoLogs.some(m => 
        m.pedido === p.pedido && new Date(m.timestamp).getTime() < (importTime - 5000)
      );
      if (hasPriorLogs) return true;

      // If it doesn't meet any criteria above, it was newly inserted in this import. Drop it!
      return false;
    });

    setPedidos(finalPedidos);
    setImportLogs(prev => prev.filter(l => l.id !== logId));
    
    const matchingMutationIds = new Set(matchingMutations.map(m => m.id));
    setAlteracaoLogs(prev => prev.filter(m => !matchingMutationIds.has(m.id)));

    setSuccessMsg(`Sucesso! A importação de "${logToRevert.nomeArquivo}" foi totalmente revertida. Os ${logToRevert.registrosNovos} novos pedidos criados foram apagados e os ${logToRevert.registrosAtualizados} pedidos atualizados foram restaurados.`);
  };

  // Helper: Download a sample XLSX sheet
  const handleDownloadTemplate = (tipo: 'FATURAMENTO' | 'EXPEDIÇÃO') => {
    let headers: string[] = [];
    let data: any[] = [];
    let filename = '';

    if (tipo === 'FATURAMENTO') {
      headers = ['Pedido', 'NF', 'Data Faturamento', 'Cliente', 'Cidade', 'UF', 'Valor NF'];
      data = [
        [1021, '55081', '2026-06-02', 'LOREAL COSMETICOS DO BRASIL', 'Rio de Janeiro', 'RJ', 18450.00],
        [1022, '55082', '2026-06-01', 'WALMART BRASIL COMERCIO', 'Barueri', 'SP', 34500.90],
        [1023, '', '', 'SAMSUNG ELECTRONICS', 'Campinas', 'SP', 0.00], // pendente sem NF
      ];
      filename = 'Modelo_Faturamento.xlsx';
    } else {
      headers = ['Pedido', 'Ordem de Carga', 'Data Saída'];
      data = [
        [1021, 'OC-99001', '2026-06-02'],
        [1022, 'OC-99002', '2026-06-03'],
      ];
      filename = 'Modelo_Expedicao.xlsx';
    }

    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, tipo);
    XLSX.writeFile(wb, filename);
  };

  // Main processing: Faturamento spreadsheet
  const processFaturamentoData = async (file: File) => {
    setSuccessMsg(null);
    setErrorMsg(null);

    let result;
    if (file.name.toLowerCase().endsWith('.csv')) {
      try {
        const csvText = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => {
            try {
              const buffer = e.target?.result as ArrayBuffer;
              let decoded = '';
              try {
                // Try decoding as strict UTF-8
                const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
                decoded = utf8Decoder.decode(buffer);
              } catch (err) {
                // Fallback to Latin-1 / Windows-1252 if UTF-8 fails (common for Brazilian system/Excel exports)
                const latinDecoder = new TextDecoder('windows-1252');
                decoded = latinDecoder.decode(buffer);
              }
              resolve(decoded);
            } catch (err) {
              reject(err);
            }
          };
          reader.onerror = () => reject(new Error('Erro na leitura do arquivo CSV.'));
          reader.readAsArrayBuffer(file);
        });
        result = parseCsvSpreadsheet(csvText, 'FATURAMENTO');
      } catch (err: any) {
        setErrorMsg(err.message || 'Erro ao ler arquivo CSV');
        return;
      }
    } else {
      result = await parseExcelSpreadsheet(file, 'FATURAMENTO');
    }

    if (!result.success) {
      setErrorMsg(result.errors.join(' | '));
      return;
    }

    const list = result.data;
    let atualizadosCount = 0;
    let novosCount = 0;
    let desconsideradosCount = 0;

    const finalPedidosList = [...pedidos];
    const processedKeys = new Set<string>();

    list.forEach((row: any) => {
      // Validate key fields
      if (!row.pedido) return; // ignore invalid row

      const pedNum = String(row.pedido).trim();
      const rawNf = row.nf ? String(row.nf).trim() : '';
      const normNf = rawNf.toLowerCase().trim();
      const isPlaceholder = 
        normNf === '' ||
        normNf === '-' ||
        normNf === '0' ||
        normNf === '0.0' ||
        normNf.includes('faturar') ||
        normNf.includes('faturamento') ||
        normNf.includes('pendente') ||
        normNf.includes('sem nf') ||
        normNf.includes('sem nota') ||
        normNf.includes('produç') ||
        normNf.includes('produc') ||
        normNf.includes('estoque') ||
        normNf.includes('emissão') ||
        normNf.includes('emissao') ||
        normNf.includes('emitir') ||
        normNf.includes('falta') ||
        normNf.includes('não') ||
        normNf.includes('nao') ||
        normNf.includes('cancel') ||
        normNf === 'null' ||
        normNf === 'undefined';
      const nfNum = isPlaceholder ? '' : rawNf;
      const isColetado = row.coletado === 'SIM' || row.coletado === 'S' || String(row.coletado).toUpperCase() === 'SIM';
      
      let faturamentoDateRaw = '';
      if (row.dataFaturamento) {
        faturamentoDateRaw = parseExcelDate(row.dataFaturamento);
      } else if (row.data) {
        faturamentoDateRaw = parseExcelDate(row.data);
      }

      const clienteName = row.cliente ? String(row.cliente).trim() : 'Cliente Não Identificado';
      const cidadeName = row.cidade ? String(row.cidade).trim() : '-';
      const ufName = row.uf ? String(row.uf).toUpperCase().trim() : '-';
      const parsedVal = parseSystemFloat(row.valorNf);
      const transpNameRaw = row.transportadora ? String(row.transportadora).trim() : '';
      const transpName = (transpNameRaw && carrierMappings[transpNameRaw.toUpperCase()]) 
        ? carrierMappings[transpNameRaw.toUpperCase()] 
        : transpNameRaw;
      const deliveryDateRaw = row.dataEntrega ? parseExcelDate(row.dataEntrega) : '';

      // Prevent duplicate row processing within this same sheet
      const uniqueKey = pedNum;
      if (processedKeys.has(uniqueKey)) return;
      processedKeys.add(uniqueKey);

      // Status conditions: 
      // Pedido possui NF -> Status: FATURADO, Substatus: DISPONÍVEL PARA EXPEDIÇÃO
      // Pedido sem NF -> Status: PENDENTE, Substatus: DISPONÍVEL PARA FATURAMENTO
      let status: 'PENDENTE' | 'FATURADO' | 'CONCLUÍDO' = nfNum ? 'FATURADO' : 'PENDENTE';
      let substatus: 'DISPONÍVEL PARA FATURAMENTO' | 'DISPONÍVEL PARA EXPEDIÇÃO' | 'EXPEDIDO' = nfNum 
        ? 'DISPONÍVEL PARA EXPEDIÇÃO' 
        : 'DISPONÍVEL PARA FATURAMENTO';

      if (isColetado) {
        status = 'CONCLUÍDO';
        substatus = 'EXPEDIDO';
      }

      // Check if order already exists in current state (Strictly matching by Pedido ID)
      const cleanIdAggressive = (s?: any): string => {
        if (s === undefined || s === null) return '';
        let str = String(s).trim();
        if (str.endsWith('.0')) {
          str = str.slice(0, -2);
        }
        return str.normalize("NFD").replace(/[^0-9a-zA-Z]/g, "").replace(/^0+/, '');
      };

      const targetCleanPed = cleanIdAggressive(pedNum);
      const existingIdx = finalPedidosList.findIndex(p => cleanIdAggressive(p.pedido) === targetCleanPed);

      if (existingIdx !== -1) {
        // Order exists: Update BOTH fields related to billing and transport
        const current = finalPedidosList[existingIdx];
        atualizadosCount++;

        // Track changes inside changelog
        if (current.nf !== nfNum && nfNum) addSystemLog(pedNum, 'NF em faturamento', current.nf || '-', nfNum);
        if (current.dataFaturamento !== faturamentoDateRaw && faturamentoDateRaw) addSystemLog(pedNum, 'Data Faturamento', current.dataFaturamento || '-', faturamentoDateRaw);
        if (current.valorNf !== parsedVal && parsedVal) addSystemLog(pedNum, 'Valor NF', String(current.valorNf || 0), String(parsedVal));
        if (transpName && current.transportadora !== transpName) addSystemLog(pedNum, 'Transportadora', current.transportadora || '-', transpName);

        // Let's preserve Ordem de Carga & Data Saída state, and determine final status:
        // If order already has Ordem de Carga or resolved delivery, it stays CONCLUÍDO & EXPEDIDO
        const rowCtrc = row.ctrc ? String(row.ctrc).trim() : '';

        const hasColetadoColumn = row.coletado !== undefined;
        const fallbackDate = new Date().toISOString().split('T')[0];

        let updatedOrdem = current.ordemCarga;
        let updatedSaida = current.dataSaida;
        let baseStatus = current.status;
        let baseSubstatus = current.substatus;

        if (hasColetadoColumn) {
          if (isColetado) {
            updatedOrdem = current.ordemCarga || (row.ordemCarga ? String(row.ordemCarga).trim() : row.ordem || nfNum || `OC-${pedNum}`);
            updatedSaida = current.dataSaida || parseExcelDate(row.data) || fallbackDate;
            baseStatus = 'CONCLUÍDO';
            baseSubstatus = 'EXPEDIDO';
          } else {
            // Explicitly NOT collected in this row: Preserve existing system values! Do not erase May and June shipping info!
            updatedOrdem = current.ordemCarga || '';
            updatedSaida = current.dataSaida || '';
            baseStatus = current.status || (nfNum || current.nf ? 'FATURADO' : 'PENDENTE');
            baseSubstatus = current.substatus || (nfNum || current.nf ? 'DISPONÍVEL PARA EXPEDIÇÃO' : 'DISPONÍVEL PARA FATURAMENTO');
          }
        } else {
          // No Coletado? column: Preserve existing values or update based on new faturamento
          updatedOrdem = current.ordemCarga || (row.ordemCarga ? String(row.ordemCarga).trim() : '');
          updatedSaida = current.dataSaida;
          
          if (updatedOrdem || current.dataEntrega || deliveryDateRaw) {
            baseStatus = 'CONCLUÍDO';
            baseSubstatus = 'EXPEDIDO';
          } else {
            baseStatus = nfNum ? 'FATURADO' : (current.status || status);
            baseSubstatus = nfNum ? 'DISPONÍVEL PARA EXPEDIÇÃO' : (current.substatus || substatus);
          }
        }

        const getStatusWeight = (st?: string) => {
          if (st === 'CONCLUÍDO') return 3;
          if (st === 'FATURADO') return 2;
          return 1;
        };
        const finalStatus = getStatusWeight(current.status) > getStatusWeight(baseStatus) ? current.status : baseStatus;
        const finalSubstatus = getStatusWeight(current.status) > getStatusWeight(baseStatus) ? current.substatus : baseSubstatus;

        finalPedidosList[existingIdx] = {
          ...current,
          nf: nfNum || current.nf,
          dataFaturamento: faturamentoDateRaw || current.dataFaturamento,
          // Protect core fields from being overwritten if they are already populated in the main base
          cliente: (current.cliente && current.cliente !== 'Cliente Não Identificado' && current.cliente.trim() !== '') 
            ? current.cliente 
            : (clienteName !== 'Cliente Não Identificado' ? clienteName : current.cliente),
          cidade: (current.cidade && current.cidade !== '-' && current.cidade.trim() !== '') 
            ? current.cidade 
            : (cidadeName !== '-' ? cidadeName : current.cidade),
          uf: (current.uf && current.uf !== '-' && current.uf.trim() !== '') 
            ? current.uf 
            : (ufName !== '-' ? ufName : current.uf),
          valorNf: (current.valorNf && current.valorNf > 0) 
            ? current.valorNf 
            : (parsedVal || current.valorNf),
          transportadora: (current.transportadoraManual || (current.transportadora && current.transportadora.trim() !== '' && current.transportadora !== 'AGUARDAR' && current.transportadora !== 'FOB' && current.transportadora !== 'DIFICIL')) 
            ? current.transportadora 
            : (transpName || current.transportadora),
          ctrc: rowCtrc || current.ctrc,
          ordemCarga: updatedOrdem,
          dataSaida: updatedSaida,
          dataEntrega: current.entregaManual ? current.dataEntrega : (deliveryDateRaw || current.dataEntrega),
          status: current.entregaManual ? current.status : (finalStatus as any),
          substatus: current.entregaManual ? current.substatus : (finalSubstatus as any)
        };
      } else {
        // Order does not exist in current base (not in master list): DO NOT CREATE!
        desconsideradosCount++;
      }
    });

    setPedidos(finalPedidosList);
    
    // Log in history
    const newLog: ImportLog = {
      id: `log-fat-${Date.now()}`,
      timestamp: new Date().toISOString(),
      tipo: 'FATURAMENTO',
      nomeArquivo: file.name,
      registrosNovos: 0,
      registrosAtualizados: atualizadosCount
    };
    
    setImportLogs([newLog, ...importLogs]);
    setSuccessMsg(`Faturamento importado com sucesso! Foram atualizados ${atualizadosCount} pedidos na base. Foram desconsiderados/ignorados ${desconsideradosCount} registros do arquivo que não constam na sua carteira principal.`);
  };

  // Main processing: Expedição spreadsheet
  const processExpedicaoData = async (file: File) => {
    setSuccessMsg(null);
    setErrorMsg(null);

    let result;
    if (file.name.toLowerCase().endsWith('.csv')) {
      try {
        const csvText = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => {
            try {
              const buffer = e.target?.result as ArrayBuffer;
              let decoded = '';
              try {
                // Try decoding as strict UTF-8
                const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
                decoded = utf8Decoder.decode(buffer);
              } catch (err) {
                // Fallback to Latin-1 / Windows-1252 if UTF-8 fails (common for Brazilian system/Excel exports)
                const latinDecoder = new TextDecoder('windows-1252');
                decoded = latinDecoder.decode(buffer);
              }
              resolve(decoded);
            } catch (err) {
              reject(err);
            }
          };
          reader.onerror = () => reject(new Error('Erro na leitura do arquivo CSV.'));
          reader.readAsArrayBuffer(file);
        });
        result = parseCsvSpreadsheet(csvText, 'EXPEDIÇÃO');
      } catch (err: any) {
        setErrorMsg(err.message || 'Erro ao ler arquivo CSV');
        return;
      }
    } else {
      result = await parseExcelSpreadsheet(file, 'EXPEDIÇÃO');
    }

    if (!result.success) {
      setErrorMsg(result.errors.join(' | '));
      return;
    }

    const list = result.data;
    let atualizadosCount = 0;
    let novosCount = 0;
    let desconsideradosCount = 0;

    const updatedPedidosList = [...pedidos];

    list.forEach((row: any) => {
      if (!row.pedido) return; // invalid row

      const pedNum = String(row.pedido).trim();
      const isColetado = row.coletado === 'SIM' || row.coletado === 'S' || String(row.coletado).toUpperCase() === 'SIM';
      
      const ocNum = row.ordemCarga ? String(row.ordemCarga).trim() : (isColetado ? (row.nf || `OC-${pedNum}`) : '');
      const toldSaidaDate = row.dataSaida ? parseExcelDate(row.dataSaida) : (isColetado ? parseExcelDate(row.data) : '');
      const toldEntregaDate = row.dataEntrega ? parseExcelDate(row.dataEntrega) : '';

      const rawNf = row.nf ? String(row.nf).trim() : '';
      const normNf = rawNf.toLowerCase().trim();
      const isPlaceholder = 
        normNf === '' ||
        normNf === '-' ||
        normNf === '0' ||
        normNf === '0.0' ||
        normNf.includes('faturar') ||
        normNf.includes('faturamento') ||
        normNf.includes('pendente') ||
        normNf.includes('sem nf') ||
        normNf.includes('sem nota') ||
        normNf.includes('produç') ||
        normNf.includes('produc') ||
        normNf.includes('estoque') ||
        normNf.includes('emissão') ||
        normNf.includes('emissao') ||
        normNf.includes('emitir') ||
        normNf.includes('falta') ||
        normNf.includes('não') ||
        normNf.includes('nao') ||
        normNf.includes('cancel') ||
        normNf === 'null' ||
        normNf === 'undefined';
      const nfNum = isPlaceholder ? '' : rawNf;
      const faturamentoDate = row.dataFaturamento ? parseExcelDate(row.dataFaturamento) : (isColetado ? parseExcelDate(row.data) : '');
      const clienteName = row.cliente ? String(row.cliente).trim() : 'Cliente Não Identificado';
      const cidadeName = row.cidade ? String(row.cidade).trim() : '-';
      const ufName = row.uf ? String(row.uf).toUpperCase().trim() : '-';
      const parsedVal = parseSystemFloat(row.valorNf);
      const transpNameRaw = row.transportadora ? String(row.transportadora).trim() : '';
      const transpName = (transpNameRaw && carrierMappings[transpNameRaw.toUpperCase()]) 
        ? carrierMappings[transpNameRaw.toUpperCase()] 
        : transpNameRaw;

      // Find inside state (Strictly matching by Pedido ID)
      const cleanIdAggressive = (s?: any): string => {
        if (s === undefined || s === null) return '';
        let str = String(s).trim();
        if (str.endsWith('.0')) {
          str = str.slice(0, -2);
        }
        return str.normalize("NFD").replace(/[^0-9a-zA-Z]/g, "").replace(/^0+/, '');
      };

      const targetCleanPed = cleanIdAggressive(pedNum);
      const idx = updatedPedidosList.findIndex(p => cleanIdAggressive(p.pedido) === targetCleanPed);

      if (idx !== -1) {
        // Order exists: Update BOTH shipping and billing if available
        const current = updatedPedidosList[idx];
        atualizadosCount++;

        if (current.nf !== nfNum && nfNum) addSystemLog(pedNum, 'NF em faturamento', current.nf || '-', nfNum);
        if (current.dataFaturamento !== faturamentoDate && faturamentoDate) addSystemLog(pedNum, 'Data Faturamento', current.dataFaturamento || '-', faturamentoDate);
        if (current.valorNf !== parsedVal && parsedVal) addSystemLog(pedNum, 'Valor NF', String(current.valorNf || 0), String(parsedVal));
        if (ocNum && current.ordemCarga !== ocNum) addSystemLog(pedNum, 'Ordem de Carga', current.ordemCarga || '-', ocNum);
        if (toldSaidaDate && current.dataSaida !== toldSaidaDate) addSystemLog(pedNum, 'Data Despacho', current.dataSaida || '-', toldSaidaDate);
        if (toldEntregaDate && current.dataEntrega !== toldEntregaDate) addSystemLog(pedNum, 'Data Entrega', current.dataEntrega || '-', toldEntregaDate);
        if (transpName && current.transportadora !== transpName) addSystemLog(pedNum, 'Transportadora', current.transportadora || '-', transpName);

        const rowCtrc = row.ctrc ? String(row.ctrc).trim() : '';

        // Clear or preserve transport/collection fields depending on Coletado? column presence
        const hasColetadoColumn = row.coletado !== undefined;
        const fallbackDate = new Date().toISOString().split('T')[0];
        
        let finalOrdem = current.ordemCarga;
        let finalSaida = current.dataSaida;
        let finalStatus = current.status;
        let finalSubstatus = current.substatus;

        if (hasColetadoColumn) {
          if (isColetado) {
            finalOrdem = ocNum || current.ordemCarga;
            finalSaida = toldSaidaDate || current.dataSaida || fallbackDate;
            finalStatus = 'CONCLUÍDO';
            finalSubstatus = 'EXPEDIDO';
          } else {
            // Explicitly NOT collected in this row: Preserve existing system values! Do not erase May and June shipping info!
            finalOrdem = current.ordemCarga || '';
            finalSaida = current.dataSaida || '';
            finalStatus = current.status || (nfNum || current.nf ? 'FATURADO' : 'PENDENTE');
            finalSubstatus = current.substatus || (nfNum || current.nf ? 'DISPONÍVEL PARA EXPEDIÇÃO' : 'DISPONÍVEL PARA FATURAMENTO');
          }
        } else {
          // No Coletado? column: Preserve existing values or update based on new dates
          finalOrdem = ocNum || current.ordemCarga;
          finalSaida = toldSaidaDate || current.dataSaida;
          if (finalSaida || finalOrdem || toldEntregaDate || current.dataEntrega) {
            finalStatus = 'CONCLUÍDO';
            finalSubstatus = 'EXPEDIDO';
          } else {
            const hasNf = nfNum || current.nf;
            finalStatus = hasNf ? 'FATURADO' : current.status;
            finalSubstatus = hasNf ? 'DISPONÍVEL PARA EXPEDIÇÃO' : current.substatus;
          }
        }

        const getStatusWeight = (st?: string) => {
          if (st === 'CONCLUÍDO') return 3;
          if (st === 'FATURADO') return 2;
          return 1;
        };
        const finalStatusProtected = getStatusWeight(current.status) > getStatusWeight(finalStatus) ? current.status : finalStatus;
        const finalSubstatusProtected = getStatusWeight(current.status) > getStatusWeight(finalStatus) ? current.substatus : finalSubstatus;

        updatedPedidosList[idx] = {
          ...current,
          nf: nfNum || current.nf,
          dataFaturamento: faturamentoDate || current.dataFaturamento,
          // Protect core fields from being overwritten if they are already populated in the main base
          cliente: (current.cliente && current.cliente !== 'Cliente Não Identificado' && current.cliente.trim() !== '') 
            ? current.cliente 
            : (clienteName !== 'Cliente Não Identificado' ? clienteName : current.cliente),
          cidade: (current.cidade && current.cidade !== '-' && current.cidade.trim() !== '') 
            ? current.cidade 
            : (cidadeName !== '-' ? cidadeName : current.cidade),
          uf: (current.uf && current.uf !== '-' && current.uf.trim() !== '') 
            ? current.uf 
            : (ufName !== '-' ? ufName : current.uf),
          valorNf: (current.valorNf && current.valorNf > 0) 
            ? current.valorNf 
            : (parsedVal || current.valorNf),
          transportadora: (current.transportadoraManual || (current.transportadora && current.transportadora.trim() !== '' && current.transportadora !== 'AGUARDAR' && current.transportadora !== 'FOB' && current.transportadora !== 'DIFICIL')) 
            ? current.transportadora 
            : (transpName || current.transportadora),
          ctrc: rowCtrc || current.ctrc,
          ordemCarga: finalOrdem,
          dataSaida: finalSaida,
          dataEntrega: current.entregaManual ? current.dataEntrega : (toldEntregaDate || current.dataEntrega),
          status: current.entregaManual ? current.status : (finalStatusProtected as any),
          substatus: current.entregaManual ? current.substatus : (finalSubstatusProtected as any)
        };
      } else {
        // Order doesn't exist: DO NOT CREATE!
        desconsideradosCount++;
      }
    });

    setPedidos(updatedPedidosList);

    const newLog: ImportLog = {
      id: `log-exp-${Date.now()}`,
      timestamp: new Date().toISOString(),
      tipo: 'EXPEDIÇÃO',
      nomeArquivo: file.name,
      registrosNovos: 0,
      registrosAtualizados: atualizadosCount
    };

    setImportLogs([newLog, ...importLogs]);
    setSuccessMsg(`Expedição importada com sucesso! Foram atualizados ${atualizadosCount} pedidos na base. Foram desconsiderados/ignorados ${desconsideradosCount} registros do arquivo que não constam na sua carteira principal.`);
  };

  const handleQuickWipe = async () => {
    if (!window.confirm("Atenção! Deseja realmente ZERAR todo o Banco de Dados (pedidos, logs e planilhas) agora para iniciar os testes com a base 100% limpa?\n\nEsta ação apagará tudo imediatamente e não poderá ser desfeita.")) {
      return;
    }

    try {
      safeLocalStorage.setItem('pcp_premium_pedidos_v1', JSON.stringify([]));
      safeLocalStorage.setItem('pcp_premium_imports_v1', JSON.stringify([]));
      safeLocalStorage.setItem('pcp_premium_mutations_v1', JSON.stringify([]));
      setPedidos([]);
      setImportLogs([]);
      setAlteracaoLogs([]);
      
      setSuccessMsg("Banco de Dados totalmente zerado! Todos os pedidos e arquivos foram limpos com sucesso. Agora você pode prosseguir com o PASSO 1 (Alimentar Pedidos na Lista de Pedidos).");
      setErrorMsg(null);

      // Hard wipe server database instantly
      await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pedidos: [],
          importLogs: [],
          alteracaoLogs: [],
          baseDate: '2026-06-08',
          selectedMonth: '2026-06',
          excludedCarriers: []
        })
      });
    } catch (e) {
      console.error("Instant clean server sync failed: ", e);
    }
  };

  return (
    <div className="glass-panel rounded-xl overflow-hidden mb-6">
      <div className="flex flex-wrap items-center justify-between border-b border-zinc-800/50 bg-zinc-900/40 p-2 gap-2">
        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('upload')}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-all ${activeTab === 'upload' ? 'bg-zinc-800 text-gold shadow-md' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'}`}
          >
            <Upload className="w-3.5 h-3.5 text-gold" />
            Módulos de Importação
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-all ${activeTab === 'history' ? 'bg-zinc-800 text-gold shadow-md' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'}`}
          >
            <History className="w-3.5 h-3.5 text-gold" />
            Histórico de Importação
          </button>
          <button
            onClick={() => setActiveTab('changelog')}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-all ${activeTab === 'changelog' ? 'bg-zinc-800 text-gold shadow-md' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'}`}
          >
            <ClipboardList className="w-3.5 h-3.5 text-gold" />
            Log de Modificações
          </button>
        </div>

        <button
          onClick={handleQuickWipe}
          className="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-[11px] font-extrabold uppercase text-red-400 hover:text-white bg-red-500/10 hover:bg-red-650 border border-red-500/20 hover:border-red-550 rounded-lg transition-all cursor-pointer shadow-lg active:scale-95 duration-150"
          title="Zerar banco de dados para testar fluxo limpo"
        >
          <RefreshCw className="w-3.1 h-3.1" />
          Zerar Banco (Carregar Do Zero)
        </button>
      </div>

      <div className="p-5">
        {/* Banner feedback info */}
        {successMsg && (
          <div className="flex items-start gap-2 bg-emerald-950/20 text-emerald-400 border border-emerald-900/40 p-3 rounded-lg text-xs mb-4">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-500" />
            <span className="font-medium">{successMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="flex items-start gap-2 bg-red-950/20 text-red-400 border border-red-900/40 p-3 rounded-lg text-xs mb-4">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-500" />
            <span className="font-medium">{errorMsg}</span>
          </div>
        )}

        {/* Tab UPLOAD content */}
        {activeTab === 'upload' && (
          <div className={`grid grid-cols-1 ${focusModule === 'TODOS' ? 'md:grid-cols-2' : ''} gap-6`}>
            
            {/* Import container 1: FATURAMENTO */}
            {(focusModule === 'TODOS' || focusModule === 'FATURAMENTO') && (
              <div id="uploader-faturamento" className="bg-zinc-950/30 border border-zinc-800/60 rounded-xl p-5 hover:border-gold/20 transition-all flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5 text-gold">
                    <FileSpreadsheet className="w-4 h-4" />
                    <h5 className="font-bold text-xs uppercase tracking-wider text-zinc-200">1. Upload Faturamento</h5>
                  </div>
                  <button
                    onClick={() => handleDownloadTemplate('FATURAMENTO')}
                    className="flex items-center gap-1 text-[10px] text-zinc-400 hover:text-gold transition-colors uppercase font-mono border border-zinc-800 px-2 py-0.5 rounded cursor-pointer"
                    title="Baixar modelo do Excel de Faturamento"
                  >
                    <Download className="w-3 h-3" /> Sample
                  </button>
                </div>
                <p className="text-[11px] text-zinc-400 mb-4">
                  Importe o arquivo <code className="gold-text">Faturamento.xlsx</code> ou <code className="gold-text">Faturamento.csv</code> contendo: <code className="text-zinc-300">Pedido, NF, Data Faturamento, Cliente, Cidade, UF, Valor NF</code>.
                </p>
                
                {/* Drag zone Area */}
                <div
                  onDragOver={(e) => { e.preventDefault(); setIsFaturamentoDragging(true); }}
                  onDragLeave={() => setIsFaturamentoDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsFaturamentoDragging(false);
                    if (e.dataTransfer.files?.length > 0) {
                      processFaturamentoData(e.dataTransfer.files[0]);
                    }
                  }}
                  onClick={() => fileInputFatRef.current?.click()}
                  className={`border-2 border-dashed rounded-lg p-5 flex flex-col items-center justify-center cursor-pointer transition-colors text-center ${isFaturamentoDragging ? 'border-gold bg-gold/5' : 'border-zinc-800 hover:border-gold/30 bg-zinc-900/20'}`}
                >
                  <Upload className="w-6 h-6 text-zinc-500 mb-2 group-hover:text-gold" />
                  <span className="text-xs font-bold text-zinc-300">Solte o arquivo ou toque para selecionar</span>
                  <span className="text-[10px] text-zinc-500 mt-1">Formatos suportados: .xlsx, .xls, .csv (Separado por ponto e vírgula)</span>
                  <input
                    type="file"
                    ref={fileInputFatRef}
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        processFaturamentoData(e.target.files[0]);
                      }
                    }}
                    accept=".xlsx, .xls, .csv"
                    className="hidden"
                  />
                </div>
              </div>
            </div>
            )}

            {/* Import container 2: EXPEDIÇÃO */}
            {(focusModule === 'TODOS' || focusModule === 'EXPEDIÇÃO') && (
              <div id="uploader-expedicao" className="bg-zinc-950/30 border border-zinc-800/60 rounded-xl p-5 hover:border-sky-500/20 transition-all flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5 text-sky-400">
                    <FileSpreadsheet className="w-4 h-4" />
                    <h5 className="font-bold text-xs uppercase tracking-wider text-zinc-200">2. Upload Expedição</h5>
                  </div>
                  <button
                    onClick={() => handleDownloadTemplate('EXPEDIÇÃO')}
                    className="flex items-center gap-1 text-[10px] text-zinc-400 hover:text-sky-400 transition-colors uppercase font-mono border border-zinc-800 px-2 py-0.5 rounded cursor-pointer"
                    title="Baixar modelo do Excel de Expedição"
                  >
                    <Download className="w-3 h-3" /> Sample
                  </button>
                </div>
                <p className="text-[11px] text-zinc-400 mb-4">
                  Importe o arquivo <code className="text-sky-400">Expedicao.xlsx</code> ou <code className="text-sky-400">Expedicao.csv</code> contendo: <code className="text-zinc-300">Pedido, Ordem de Carga, Data Saída</code> para liberar e carregar.
                </p>
                
                {/* Drag zone Area */}
                <div
                  onDragOver={(e) => { e.preventDefault(); setIsExpedicaoDragging(true); }}
                  onDragLeave={() => setIsExpedicaoDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsExpedicaoDragging(false);
                    if (e.dataTransfer.files?.length > 0) {
                      processExpedicaoData(e.dataTransfer.files[0]);
                    }
                  }}
                  onClick={() => fileInputExpRef.current?.click()}
                  className={`border-2 border-dashed rounded-lg p-5 flex flex-col items-center justify-center cursor-pointer transition-colors text-center ${isExpedicaoDragging ? 'border-sky-500 bg-sky-500/5' : 'border-zinc-800 hover:border-sky-500/30 bg-zinc-900/20'}`}
                >
                  <Upload className="w-6 h-6 text-zinc-500 mb-2 group-hover:text-sky-500" />
                  <span className="text-xs font-bold text-zinc-300">Solte o arquivo ou toque para selecionar</span>
                  <span className="text-[10px] text-zinc-500 mt-1">Formatos suportados: .xlsx, .xls, .csv (Separado por ponto e vírgula)</span>
                  <input
                    type="file"
                    ref={fileInputExpRef}
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        processExpedicaoData(e.target.files[0]);
                      }
                    }}
                    accept=".xlsx, .xls, .csv"
                    className="hidden"
                  />
                </div>
              </div>
            </div>
            )}

          </div>
        )}

        {/* Tab HISTORY content */}
        {activeTab === 'history' && (
          <div>
            <h5 className="text-xs font-bold text-zinc-300 uppercase tracking-widest mb-3">Histórico de Arquivos Carregados</h5>
            {importLogs.length === 0 ? (
              <div className="text-center p-6 text-zinc-500 text-xs border border-dashed border-zinc-800 rounded-lg">
                Nenhum arquivo importado no momento.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400">
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">Hórario</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">Módulo</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">Nome do Arquivo</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider text-green-400 font-extrabold">Novos</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider text-sky-400 font-extrabold">Atualizados</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider text-right text-zinc-400">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/30">
                    {importLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-zinc-800/10 transition-colors font-medium">
                        <td className="py-2 px-3 text-zinc-300 font-mono">{new Date(log.timestamp).toLocaleString('pt-BR')}</td>
                        <td className="py-2 px-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${log.tipo === 'FATURAMENTO' ? 'bg-gold/10 gold-text' : 'bg-sky-500/10 text-sky-400'}`}>
                            {log.tipo}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-zinc-100 font-mono">{log.nomeArquivo}</td>
                        <td className="py-2 px-3 text-emerald-400 font-bold">{log.registrosNovos}</td>
                        <td className="py-2 px-3 text-sky-400 font-bold">{log.registrosAtualizados}</td>
                        <td className="py-2 px-3 text-right">
                          <button
                            onClick={() => handleRevertImport(log.id)}
                            className="bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 px-3.5 py-1 rounded border border-red-500/20 hover:border-red-500/30 font-bold text-[10px] transition-all cursor-pointer shadow-md hover:shadow-red-500/5 hover:-translate-y-0.5"
                          >
                            Reverter
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Tab CHANGELOG content */}
        {activeTab === 'changelog' && (
          <div>
            <h5 className="text-xs font-bold text-zinc-300 uppercase tracking-widest mb-3">Auditoria de Alterações Recentes</h5>
            {alteracaoLogs.length === 0 ? (
              <div className="text-center p-6 text-zinc-500 text-xs border border-dashed border-zinc-800 rounded-lg">
                Nenhuma modificação registrada no momento.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-60 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400">
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">Hórario</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">Pedido</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">Mudança</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">De</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">Para</th>
                      <th className="py-2.5 px-3 uppercase text-[10px] font-bold tracking-wider">Foco</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/30">
                    {alteracaoLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-zinc-800/10 transition-colors font-medium">
                        <td className="py-2 px-3 text-zinc-300 font-mono">{new Date(log.timestamp).toLocaleTimeString('pt-BR')}</td>
                        <td className="py-2 px-3 font-bold gold-text">#{log.pedido}</td>
                        <td className="py-2 px-3 text-zinc-300">{log.campo}</td>
                        <td className="py-2 px-3 text-zinc-500 font-mono max-w-[120px] truncate">{log.valorAnterior}</td>
                        <td className="py-2 px-3 text-zinc-100 font-mono font-bold max-w-[120px] truncate">{log.valorNovo}</td>
                        <td className="py-2 px-3 text-zinc-400">{log.usuario}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
