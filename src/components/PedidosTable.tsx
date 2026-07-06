import React, { useState } from 'react';
import { Search, Filter, X, FileSpreadsheet, FileText, Trash2, Edit3, Plus, ChevronLeft, ChevronRight, Check, CheckSquare, RefreshCcw, Upload, AlertCircle, Download, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { PedidoItem } from '../types';
import { getDaysCount, getPrazoStyle, exportPedidosToExcelFile, exportPedidosToPdfFile, exportPedidosToCobrançaCsv, parseCsvSpreadsheet, parseExcelSpreadsheet, parseExcelDate, parseSystemFloat } from '../utils/excel';

interface PedidosTableProps {
  pedidos: PedidoItem[];
  setPedidos: React.Dispatch<React.SetStateAction<PedidoItem[]>>;
  baseDate: string;
  addSystemLog: (pedidoId: string, campo: string, vAnterior: string, vNovo: string) => void;
  excludedCarriers?: string[];
  initialFilterAtrasadoExpedir?: boolean;
  initialFilterStatus?: string;
  initialFilterPedido?: string;
  carrierMappings?: Record<string, string>;
}

export default function PedidosTable({ pedidos, setPedidos, baseDate, addSystemLog, excludedCarriers = [], initialFilterAtrasadoExpedir = false, initialFilterStatus = 'TODOS', initialFilterPedido = '', carrierMappings = {} }: PedidosTableProps) {
  // Filter States
  const [filterAtrasadoExpedir, setFilterAtrasadoExpedir] = useState(initialFilterAtrasadoExpedir);
  const [filterPedido, setFilterPedido] = useState(initialFilterPedido);
  const [filterCliente, setFilterCliente] = useState('');
  const [filterCidade, setFilterCidade] = useState('');
  const [filterUF, setFilterUF] = useState('');
  const [filterNF, setFilterNF] = useState('');
  const [filterStatus, setFilterStatus] = useState(initialFilterStatus);
  const [filterOnlyManual, setFilterOnlyManual] = useState(false);

  React.useEffect(() => {
    setFilterAtrasadoExpedir(initialFilterAtrasadoExpedir);
  }, [initialFilterAtrasadoExpedir]);

  React.useEffect(() => {
    setFilterStatus(initialFilterStatus);
  }, [initialFilterStatus]);

  React.useEffect(() => {
    setFilterPedido(initialFilterPedido);
  }, [initialFilterPedido]);
  
  // Date Range Filter States
  const [filterDateType, setFilterDateType] = useState<'faturamento' | 'saida' | 'entrega'>('faturamento');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  // Sorting States
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setCurrentPage(1); // Reset to page 1
  };

  // Manual Add Form Modal State
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newPedido, setNewPedido] = useState<Partial<PedidoItem>>({
    pedido: '',
    cliente: '',
    cidade: '',
    uf: '',
    nf: '',
    dataFaturamento: '',
    valorNf: 0,
    ordemCarga: '',
    dataSaida: '',
    transportadora: '',
    ctrc: '',
    dataEntrega: '',
    desistencia: false,
    dataDesistencia: ''
  });

  // Editing Row States
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFormData, setEditFormData] = useState<Partial<PedidoItem>>({});

  // Delete Action confirmation modal state
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ id: string; pedidoNum: string } | null>(null);

  // CSV Reconciliation and Import states
  const csvImportInputRef = React.useRef<HTMLInputElement>(null);
  const [reconciliationResult, setReconciliationResult] = useState<{
    isOpen: boolean;
    novosCount: number;
    fechadosCount: number;
    atualizadosCount: number;
    removidosCount?: number;
    totalCount: number;
    filename: string;
  } | null>(null);

  // Reset all filters
  const handleClearFilters = () => {
    setFilterAtrasadoExpedir(false);
    setFilterPedido('');
    setFilterCliente('');
    setFilterCidade('');
    setFilterUF('');
    setFilterNF('');
    setFilterStatus('TODOS');
    setFilterDateType('faturamento');
    setFilterStartDate('');
    setFilterEndDate('');
    setFilterOnlyManual(false);
    setCurrentPage(1);
  };

  // Filter computation logic
  const filteredPedidos = pedidos.filter((p) => {
    // Flag: apenas atrasados para expedir (> 3 dias faturado no CD sem saída)
    if (filterAtrasadoExpedir) {
      if (p.status !== 'FATURADO' || p.dataSaida) return false;
      const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
      if (dias <= 3) return false;
    }

    // Pedido
    if (filterOnlyManual && !p.lancamentoManual) return false;

    // Pedido text match
    if (filterPedido && !p.pedido.toLowerCase().includes(filterPedido.toLowerCase())) return false;
    // Cliente
    if (filterCliente && !p.cliente.toLowerCase().includes(filterCliente.toLowerCase())) return false;
    // Cidade
    if (filterCidade && !p.cidade.toLowerCase().includes(filterCidade.toLowerCase())) return false;
    // UF
    if (filterUF && !p.uf.toLowerCase().includes(filterUF.toLowerCase())) return false;
    // NF
    if (filterNF && !(p.nf || '').toLowerCase().includes(filterNF.toLowerCase())) return false;
    // Status filter
    if (filterStatus !== 'TODOS') {
      if (filterStatus === 'PENDENTE' && p.status !== 'PENDENTE') return false;
      if (filterStatus === 'FATURADO' && p.status !== 'FATURADO') return false;
      if (filterStatus === 'CONCLUÍDO' && p.status !== 'CONCLUÍDO') return false;
    }
    
    // Date Range (faturamento, saida or entrega)
    let targetDate = '';
    if (filterDateType === 'faturamento') targetDate = p.dataFaturamento || '';
    else if (filterDateType === 'saida') targetDate = p.dataSaida || '';
    else if (filterDateType === 'entrega') targetDate = p.dataEntrega || '';

    if (filterStartDate && targetDate < filterStartDate) return false;
    if (filterEndDate && targetDate > filterEndDate) return false;

    return true;
  });

  // Sorting calculation
  const sortedPedidos = React.useMemo(() => {
    const list = [...filteredPedidos];
    if (!sortField) return list;

    list.sort((a, b) => {
      let valA: any = '';
      let valB: any = '';

      if (sortField === 'pedido') {
        const numA = parseInt(a.pedido.replace(/\D/g, ''), 10) || 0;
        const numB = parseInt(b.pedido.replace(/\D/g, ''), 10) || 0;
        return sortDirection === 'asc' ? numA - numB : numB - numA;
      } else if (sortField === 'cidadeUf') {
        valA = `${a.cidade || ''} / ${a.uf || ''}`.toLowerCase();
        valB = `${b.cidade || ''} / ${b.uf || ''}`.toLowerCase();
      } else if (sortField === 'controlePrazo') {
        const diasA = a.dataFaturamento ? getDaysCount(a.dataFaturamento, a.dataSaida, baseDate) : -999;
        const diasB = b.dataFaturamento ? getDaysCount(b.dataFaturamento, b.dataSaida, baseDate) : -999;
        return sortDirection === 'asc' ? diasA - diasB : diasB - diasA;
      } else if (sortField === 'faturamento' || sortField === 'saida' || sortField === 'entrega') {
        const parseD = (s?: string) => {
          if (!s) return '';
          const parts = s.split('/');
          if (parts.length === 3) {
            return `${parts[2]}-${parts[1]}-${parts[0]}`;
          }
          return s;
        };
        const keyMap: Record<string, keyof PedidoItem> = {
          faturamento: 'dataFaturamento',
          saida: 'dataSaida',
          entrega: 'dataEntrega'
        };
        valA = parseD(a[keyMap[sortField]] as string);
        valB = parseD(b[keyMap[sortField]] as string);
      } else if (sortField === 'status') {
        valA = String(a.status || '').toLowerCase();
        valB = String(b.status || '').toLowerCase();
      } else {
        const k = sortField as keyof PedidoItem;
        valA = String(a[k] || '').toLowerCase();
        valB = String(b[k] || '').toLowerCase();
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }, [filteredPedidos, sortField, sortDirection, baseDate]);

  // Pagination calculations
  const totalItems = sortedPedidos.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, totalItems);
  const paginatedItems = sortedPedidos.slice(startIndex, endIndex);

  const totalValorNf = React.useMemo(() => {
    return sortedPedidos.reduce((sum, p) => sum + (p.valorNf || 0), 0);
  }, [sortedPedidos]);

  // Manual Record Add Handler
  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPedido.pedido || !newPedido.cliente) {
      alert("Por favor, preencha o número do Pedido e o Cliente.");
      return;
    }

    // Check duplicate
    const exists = pedidos.some(p => p.pedido === newPedido.pedido);
    if (exists) {
      alert(`O pedido #${newPedido.pedido} já existe no sistema. Atualize-o acima ou selecione outro código.`);
      return;
    }

    const pedNum = String(newPedido.pedido).trim();
    const hasNf = !!newPedido.nf;
    const hasOc = !!newPedido.ordemCarga;
    const hasDelivery = !!newPedido.dataEntrega;

    let computedStatus: 'PENDENTE' | 'FATURADO' | 'CONCLUÍDO' = 'PENDENTE';
    let computedSubstatus: 'DISPONÍVEL PARA FATURAMENTO' | 'DISPONÍVEL PARA EXPEDIÇÃO' | 'EXPEDIDO' = 'DISPONÍVEL PARA FATURAMENTO';

    if (hasDelivery || hasOc) {
      computedStatus = 'CONCLUÍDO';
      computedSubstatus = 'EXPEDIDO';
    } else if (hasNf) {
      computedStatus = 'FATURADO';
      computedSubstatus = 'DISPONÍVEL PARA EXPEDIÇÃO';
    }

    const item: PedidoItem = {
      id: pedNum,
      pedido: pedNum,
      cliente: String(newPedido.cliente).trim(),
      cidade: String(newPedido.cidade || '-').trim(),
      uf: String(newPedido.uf || '-').toUpperCase().trim(),
      nf: newPedido.nf || undefined,
      dataFaturamento: newPedido.dataFaturamento || undefined,
      valorNf: newPedido.valorNf ? parseFloat(String(newPedido.valorNf)) : undefined,
      ordemCarga: newPedido.ordemCarga || undefined,
      dataSaida: newPedido.dataSaida || undefined,
      transportadora: newPedido.transportadora ? (carrierMappings[newPedido.transportadora.trim().toUpperCase()] || newPedido.transportadora.trim()) : undefined,
      ctrc: newPedido.ctrc || undefined,
      dataEntrega: newPedido.dataEntrega || undefined,
      entregaManual: hasDelivery ? true : undefined,
      transportadoraManual: newPedido.transportadora ? true : undefined,
      status: computedStatus,
      substatus: computedSubstatus,
      desistencia: newPedido.desistencia || undefined,
      dataDesistencia: newPedido.desistencia ? (newPedido.dataDesistencia || baseDate) : undefined,
      lancamentoManual: true
    };

    setPedidos([item, ...pedidos]);
    addSystemLog(pedNum, 'Lançamento Manual', '-', 'Lançado no Painel');
    setIsAddOpen(false);
    
    // Reset form fields
    setNewPedido({
      pedido: '',
      cliente: '',
      cidade: '',
      uf: '',
      nf: '',
      dataFaturamento: '',
      valorNf: 0,
      ordemCarga: '',
      dataSaida: '',
      transportadora: '',
      ctrc: '',
      dataEntrega: '',
      desistencia: false,
      dataDesistencia: ''
    });
  };

  // Row Edit Trigger
  const handleStartEdit = (item: PedidoItem) => {
    setEditingId(item.id);
    setEditFormData({ ...item });
  };

  // Row Edit Save
  const handleSaveEdit = (id: string) => {
    if (!editFormData.pedido) return;

    const hasNf = !!editFormData.nf;
    const hasOc = !!editFormData.ordemCarga;
    const hasDelivery = !!editFormData.dataEntrega;

    let computedStatus: 'PENDENTE' | 'FATURADO' | 'CONCLUÍDO' = 'PENDENTE';
    let computedSubstatus: 'DISPONÍVEL PARA FATURAMENTO' | 'DISPONÍVEL PARA EXPEDIÇÃO' | 'EXPEDIDO' = 'DISPONÍVEL PARA FATURAMENTO';

    if (hasOc || hasDelivery) {
      computedStatus = 'CONCLUÍDO';
      computedSubstatus = 'EXPEDIDO';
    } else if (hasNf) {
      computedStatus = 'FATURADO';
      computedSubstatus = 'DISPONÍVEL PARA EXPEDIÇÃO';
    }

    const oldItem = pedidos.find(p => p.id === id);

    const updated = pedidos.map((p) => {
      if (p.id === id) {
        const finalDesistencia = editFormData.desistencia || undefined;
        const finalDataDesistencia = editFormData.desistencia ? (editFormData.dataDesistencia || baseDate) : undefined;
        
        const carrierChanged = editFormData.transportadora !== p.transportadora;
        const deliveryChanged = editFormData.dataEntrega !== p.dataEntrega;
        
        return {
          ...p,
          ...editFormData,
          desistencia: finalDesistencia,
          dataDesistencia: finalDataDesistencia,
          status: computedStatus,
          substatus: computedSubstatus,
          entregaManual: editFormData.dataEntrega ? (deliveryChanged ? true : p.entregaManual) : false,
          transportadoraManual: editFormData.transportadora ? (carrierChanged ? true : p.transportadoraManual) : false
        } as PedidoItem;
      }
      return p;
    });

    setPedidos(updated);
    setEditingId(null);
    
    if (oldItem && oldItem.desistencia !== editFormData.desistencia) {
      addSystemLog(editFormData.pedido, 'Desistência', oldItem.desistencia ? 'Sim' : 'Não', editFormData.desistencia ? 'Sim' : 'Não');
    }
    if (oldItem && oldItem.dataDesistencia !== editFormData.dataDesistencia) {
      addSystemLog(editFormData.pedido, 'Data Desistência', oldItem.dataDesistencia || '-', editFormData.dataDesistencia || '-');
    }

    addSystemLog(editFormData.pedido, 'Edição Manual', oldItem?.status || '-', computedStatus);
  };

  // Remove individual order row
  const handleDeleteRow = (id: string, pedidoNum: string) => {
    setDeleteConfirmation({ id, pedidoNum });
  };

  const executeDeleteRow = () => {
    if (deleteConfirmation) {
      const { id, pedidoNum } = deleteConfirmation;
      setPedidos(pedidos.filter(p => p.id !== id));
      addSystemLog(pedidoNum, 'Exclusão', 'Existente', 'Excluído');
      setDeleteConfirmation(null);
    }
  };

  const handleImportPedidosFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      let result;
      if (file.name.toLowerCase().endsWith('.csv')) {
        const csvText = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (event) => {
            try {
              const buffer = event.target?.result as ArrayBuffer;
              let decoded = '';
              try {
                const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
                decoded = utf8Decoder.decode(buffer);
              } catch (err) {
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
      } else {
        result = await parseExcelSpreadsheet(file, 'FATURAMENTO');
      }

      if (!result.success) {
        alert(result.errors.join(' | '));
        return;
      }

      const rows = result.data;
      if (rows.length === 0) {
        alert("Cabeçalho identificado, porém nenhum registro/linha de pedido pôde ser extraído.");
        return;
      }

      let novosCount = 0;
      let fechadosCount = 0;
      let atualizadosCount = 0;

      const updatedPedidos = [...pedidos];

      rows.forEach((row: any) => {
        if (!row.pedido) return;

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
        const coletadoVal = row.coletado ? String(row.coletado).trim().toUpperCase() : '';
        const isColetado = coletadoVal === 'SIM' || coletadoVal === 'S';
        
        let faturamentoDateRaw = '';
        if (row.dataFaturamento) {
          faturamentoDateRaw = parseExcelDate(row.dataFaturamento);
        } else if (row.data) {
          faturamentoDateRaw = parseExcelDate(row.data);
        }

        const clienteName = row.cliente ? String(row.cliente).trim() : 'Cliente Não Identificado';
        const cidadeName = row.cidade ? String(row.cidade).trim() : '-';
        const ufName = row.uf ? String(row.uf).toUpperCase().trim() : '-';
        
        let parsedVal = 0;
        if (row.valorNf) {
          const rawValStr = String(row.valorNf).replace(/[^0-9,\.\-]/g, '');
          parsedVal = parseSystemFloat(rawValStr);
        }

        const transpNameRaw = row.transportadora ? String(row.transportadora).trim() : '';
        const transpName = (transpNameRaw && carrierMappings[transpNameRaw.toUpperCase()]) 
          ? carrierMappings[transpNameRaw.toUpperCase()] 
          : transpNameRaw;
        const ctrcVal = row.ctrc ? String(row.ctrc).trim() : '';
        const dataEntregaVal = row.dataEntrega ? parseExcelDate(row.dataEntrega) : '';

        // Status determinations
        let computedStatus: 'PENDENTE' | 'FATURADO' | 'CONCLUÍDO' = nfNum ? 'FATURADO' : 'PENDENTE';
        let computedSubstatus: 'DISPONÍVEL PARA FATURAMENTO' | 'DISPONÍVEL PARA EXPEDIÇÃO' | 'EXPEDIDO' = nfNum 
          ? 'DISPONÍVEL PARA EXPEDIÇÃO' 
          : 'DISPONÍVEL PARA FATURAMENTO';

        if (isColetado || dataEntregaVal) {
          computedStatus = 'CONCLUÍDO';
          computedSubstatus = 'EXPEDIDO';
        }

        const existingIdx = updatedPedidos.findIndex(p => p.pedido === pedNum);

        if (existingIdx !== -1) {
          const current = updatedPedidos[existingIdx];
          
          // Match and reconciliation rules: "vai fechar com os pedidos que não estão faturados ou estao na producao"
          // We apply the match if order is already in state and is not fully completed yet (PENDENTE or FATURADO)
          const wasOpen = current.status === 'PENDENTE' || current.status === 'FATURADO';
          const isNowClosed = computedStatus === 'CONCLUÍDO';
          const isClosing = wasOpen && isNowClosed;

          if (isClosing) {
            fechadosCount++;
          } else {
            atualizadosCount++;
          }

          // Generate audit logs
          if (current.nf !== nfNum && nfNum) addSystemLog(pedNum, 'NF Conciliação (Upload)', current.nf || '-', nfNum);
          if (current.dataFaturamento !== faturamentoDateRaw && faturamentoDateRaw) addSystemLog(pedNum, 'Faturamento (Upload)', current.dataFaturamento || '-', faturamentoDateRaw);
          if (parsedVal && current.valorNf !== parsedVal) addSystemLog(pedNum, 'Valor NF (Upload)', String(current.valorNf || 0), String(parsedVal));
          if (transpName && current.transportadora !== transpName) addSystemLog(pedNum, 'Transportadora (Upload)', current.transportadora || '-', transpName);
          if (isClosing) addSystemLog(pedNum, 'Fechamento de Carga via Conciliação (Upload)', current.status, 'CONCLUÍDO');

          // Clear or preserve transport/collection fields depending on Coletado? column presence
          const hasColetadoColumn = row.coletado !== undefined;
          
          let finalOrdem = current.ordemCarga;
          let finalSaida = current.dataSaida;
          let finalStatus = current.status;
          let finalSubstatus = current.substatus;

          if (hasColetadoColumn) {
            if (isColetado) {
              finalOrdem = row.ordemCarga || row.ordem || nfNum || `OC-${pedNum}` || current.ordemCarga;
              finalSaida = parseExcelDate(row.data) || current.dataSaida || baseDate;
              finalStatus = 'CONCLUÍDO';
              finalSubstatus = 'EXPEDIDO';
            } else {
              // Explicitly NOT collected/shipped: Preserve existing system values! Do not erase May and June shipping info!
              finalOrdem = current.ordemCarga || '';
              finalSaida = current.dataSaida || '';
              finalStatus = current.status || (nfNum ? 'FATURADO' : 'PENDENTE');
              finalSubstatus = current.substatus || (nfNum ? 'DISPONÍVEL PARA EXPEDIÇÃO' : 'DISPONÍVEL PARA FATURAMENTO');
            }
          } else {
            // No Coletado? column: Preserve existing values or update if faturamento is now empty
            finalOrdem = row.ordemCarga || current.ordemCarga;
            finalSaida = current.dataSaida;
            if (isClosing || isNowClosed) {
              finalStatus = 'CONCLUÍDO';
              finalSubstatus = 'EXPEDIDO';
            } else {
              finalStatus = nfNum ? 'FATURADO' : (current.status || 'PENDENTE');
              finalSubstatus = nfNum ? 'DISPONÍVEL PARA EXPEDIÇÃO' : (current.substatus || 'DISPONÍVEL PARA FATURAMENTO');
            }
          }

        const getStatusWeight = (st?: string) => {
          if (st === 'CONCLUÍDO') return 3;
          if (st === 'FATURADO') return 2;
          return 1;
        };
        const finalStatusProtected = getStatusWeight(current.status) > getStatusWeight(finalStatus) ? current.status : finalStatus;
        const finalSubstatusProtected = getStatusWeight(current.status) > getStatusWeight(finalStatus) ? current.substatus : finalSubstatus;

        updatedPedidos[existingIdx] = {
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
          ctrc: ctrcVal || current.ctrc,
          dataEntrega: current.entregaManual ? current.dataEntrega : (dataEntregaVal || current.dataEntrega),
          ordemCarga: finalOrdem,
          dataSaida: finalSaida,
          status: current.entregaManual ? current.status : (finalStatusProtected as any),
          substatus: current.entregaManual ? current.substatus : (finalSubstatusProtected as any)
        };

        } else {
          // Process fully new order
          novosCount++;
          const finalOrdem = row.ordemCarga || (isColetado ? (row.ordem || nfNum || `OC-${pedNum}`) : '') || undefined;
          const finalSaida = isColetado ? parseExcelDate(row.data) : undefined;

          updatedPedidos.push({
            id: pedNum,
            pedido: pedNum,
            nf: nfNum || undefined,
            dataFaturamento: faturamentoDateRaw || undefined,
            cliente: clienteName,
            cidade: cidadeName,
            uf: ufName,
            valorNf: parsedVal || undefined,
            transportadora: transpName || undefined,
            ctrc: ctrcVal || undefined,
            dataEntrega: dataEntregaVal || undefined,
            ordemCarga: finalOrdem,
            dataSaida: finalSaida,
            status: computedStatus,
            substatus: computedSubstatus
          });

          addSystemLog(pedNum, 'Lançamento via Importação (Upload)', '-', `Status: ${computedStatus}`);
        }
      });

      // Filter out pre-existing orders that are not in the current import and not manually created
      const importedPedidoIdsSet = new Set<string>();
      rows.forEach((row: any) => {
        if (row.pedido) {
          importedPedidoIdsSet.add(String(row.pedido).trim());
        }
      });

      // DO NOT delete pre-existing orders anymore! We preserve all of them so user never loses historic data (e.g. May and June).
      let removidosCount = 0;

      setPedidos(updatedPedidos);

      setReconciliationResult({
        isOpen: true,
        novosCount,
        fechadosCount,
        atualizadosCount,
        removidosCount,
        totalCount: rows.length,
        filename: file.name
      });

      if (e.target) {
        e.target.value = '';
      }

    } catch (error: any) {
      alert("Erro ao ler e processar o arquivo: " + error.message);
    }
  };

  return (
    <div className="glass-panel rounded-xl overflow-hidden shadow-2xl">
      
      {/* Table Title and Actions */}
      <div className="p-5 border-b border-zinc-800 bg-zinc-950/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h4 className="text-base font-bold text-zinc-100 flex items-center gap-1.5 uppercase tracking-wide">
            <CheckSquare className="w-5 h-5 text-gold" />
            Quadro Geral de Controle - PCP & Logística
          </h4>
          <p className="text-xs text-zinc-400 mt-0.5">Filtros avançados e controle de faturamentos/carregamentos.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Add Manual Order Button */}
          <button
            onClick={() => setIsAddOpen(true)}
            className="flex items-center gap-1 bg-gold hover:bg-gold/90 text-zinc-950 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer shadow shadow-gold/25"
          >
            <Plus className="w-3.5 h-3.5" /> Lançar Pedido
          </button>

          {/* Alimentar Pedidos (Excel/CSV) Button */}
          <button
            onClick={() => csvImportInputRef.current?.click()}
            className="flex items-center gap-1.5 bg-zinc-900 border border-gold/30 hover:border-gold/50 text-gold px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer shadow shadow-black/40"
            title="IMPORTAÇÃO MATRIZ: Registrar novos pedidos e alimentar a base principal do CD. Qualquer outra planilha de faturamento, expedição ou transporte deve ser carregada em sua própria aba."
          >
            <Upload className="w-3.5 h-3.5 bounce-simple" /> Importação Matriz (Alimentar Pedidos)
          </button>
          <input
            type="file"
            ref={csvImportInputRef}
            onChange={handleImportPedidosFile}
            accept=".xlsx,.xls,.csv"
            className="hidden"
          />

          {/* Flag Atrasados Expedição Toggle */}
          <button
            type="button"
            onClick={() => { setFilterAtrasadoExpedir(!filterAtrasadoExpedir); setCurrentPage(1); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer border shadow shadow-black/30 ${
              filterAtrasadoExpedir
                ? 'bg-red-500 text-zinc-950 border-red-450 font-black'
                : 'bg-zinc-900/80 text-red-400 border-red-950/40 hover:bg-red-955/10 hover:border-red-900/60'
            }`}
            title="Listar apenas pedidos com faturamento superior a 3 dias que ainda estão no CD (Sem data de saída)"
          >
            <AlertCircle className={`w-3.5 h-3.5 ${filterAtrasadoExpedir ? 'text-zinc-950 animate-bounce' : 'text-red-400'}`} />
            <span>FLEG: ATRASADOS ({pedidos.filter(p => p.status === 'FATURADO' && !p.dataSaida && getDaysCount(p.dataFaturamento, undefined, baseDate) > 3).length})</span>
          </button>
          
          {/* Flag Apenas Manuais Toggle */}
          <button
            type="button"
            onClick={() => { setFilterOnlyManual(!filterOnlyManual); setCurrentPage(1); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer border shadow shadow-black/30 relative ${
              filterOnlyManual
                ? 'bg-amber-500 text-zinc-950 border-amber-400 font-extrabold shadow-amber-500/25'
                : 'bg-zinc-900/80 text-amber-400 border-amber-950/40 hover:bg-amber-500/10 hover:border-amber-900/60'
            }`}
            title="Listar apenas pedidos faturados ou lançados manualmente no sistema"
          >
            <span className={`w-2 h-2 rounded-full ${filterOnlyManual ? 'bg-zinc-950 animate-pulse' : 'bg-amber-500/55'}`} />
            <span>APENAS MANUAIS ({pedidos.filter(p => p.lancamentoManual).length})</span>
            {filterOnlyManual && (
              <span className="absolute -top-1 -right-1 bg-amber-400 text-zinc-950 text-[8px] font-black w-4 h-4 rounded-full flex items-center justify-center animate-pulse border border-zinc-900 leading-none">
                {pedidos.filter(p => p.lancamentoManual).length}
              </span>
            )}
          </button>
          
          {/* Export triggers */}
          <button
            onClick={() => exportPedidosToExcelFile(pedidos, baseDate)}
            className="flex items-center gap-1.5 bg-zinc-800 hover:bg-zinc-750 text-zinc-205 border border-zinc-700 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-405" /> Excel
          </button>
          <button
            onClick={() => exportPedidosToPdfFile(pedidos, baseDate)}
            className="flex items-center gap-1.5 bg-zinc-800 hover:bg-zinc-750 text-zinc-205 border border-zinc-700 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-red-405" /> PDF
          </button>
          <button
            onClick={() => exportPedidosToCobrançaCsv(pedidos, baseDate)}
            className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-zinc-950 px-3 py-1.5 rounded-lg text-xs font-black shadow shadow-amber-550/20 transition-all cursor-pointer"
            title="Exportar planilha CSV com todos os prazos calculados para contactar e cobrar os transportadores"
          >
            <Download className="w-3.5 h-3.5" /> CSV Cobrança
          </button>
        </div>
      </div>

      {/* Advanced Filters Section */}
      <div className="p-5 border-b border-zinc-800 bg-zinc-950/10 grid grid-cols-2 lg:grid-cols-9 gap-3">
        {/* Filter 1: Pedido */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Pedido</label>
          <div className="relative">
            <input
              type="text"
              placeholder="Ex: 1001"
              value={filterPedido}
              onChange={(e) => { setFilterPedido(e.target.value); setCurrentPage(1); }}
              className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50"
            />
          </div>
        </div>

        {/* Filter 2: Cliente */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Cliente</label>
          <input
            type="text"
            placeholder="Buscar..."
            value={filterCliente}
            onChange={(e) => { setFilterCliente(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50"
          />
        </div>

        {/* Filter 3: Cidade */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Cidade</label>
          <input
            type="text"
            placeholder="Emissor..."
            value={filterCidade}
            onChange={(e) => { setFilterCidade(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50"
          />
        </div>

        {/* Filter 4: UF */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">UF</label>
          <input
            type="text"
            maxLength={2}
            placeholder="UF"
            value={filterUF}
            onChange={(e) => { setFilterUF(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50 uppercase font-mono"
          />
        </div>

        {/* Filter 5: NF */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Nota Fiscal (NF)</label>
          <input
            type="text"
            placeholder="NF..."
            value={filterNF}
            onChange={(e) => { setFilterNF(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50"
          />
        </div>

        {/* Filter 6: Status */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Status</label>
          <select
            value={filterStatus}
            onChange={(e) => { setFilterStatus(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-1 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50 font-bold"
          >
            <option value="TODOS">TODOS OS PEDIDOS</option>
            <option value="PENDENTE">PENDENTE (A FATURAR)</option>
            <option value="FATURADO">FATURADO (A EXPEDIR)</option>
            <option value="CONCLUÍDO">CONCLUÍDO (EXPEDIDO)</option>
          </select>
        </div>

        {/* Filter 7: Campo de Data */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Filtrar por data de:</label>
          <select
            value={filterDateType}
            onChange={(e: any) => { setFilterDateType(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-1 py-1.5 text-xs text-gold focus:outline-none focus:border-gold/50 font-bold font-sans"
          >
            <option value="faturamento">FATURAMENTO</option>
            <option value="saida">SAÍDA / COLETA</option>
            <option value="entrega">ENTREGA REAL</option>
          </select>
        </div>

        {/* Filter 8: Data Início */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Data Início</label>
          <input
            type="date"
            value={filterStartDate}
            onChange={(e) => { setFilterStartDate(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50"
          />
        </div>

        {/* Filter 9: Data Fim */}
        <div className="flex flex-col">
          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Data Fim</label>
          <input
            type="date"
            value={filterEndDate}
            onChange={(e) => { setFilterEndDate(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50"
          />
        </div>
      </div>

      {/* Dynamic Sorting Control Panel */}
      <div className="bg-zinc-950/40 p-4 border-b border-zinc-900/60 flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Left side: Sort Field Choices */}
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="p-1 bg-[#e5c583]/10 text-[#e5c583] rounded border border-[#e5c583]/20">
              <ArrowUpDown className="w-3.5 h-3.5 animate-pulse" />
            </span>
            <span className="text-[10px] font-black tracking-widest text-zinc-300 uppercase">Ordenação Rápida:</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'pedido', label: 'Nº Pedido' },
              { id: 'cliente', label: 'Cliente' },
              { id: 'cidadeUf', label: 'Cidade / UF' },
              { id: 'faturamento', label: 'Faturamento' },
              { id: 'controlePrazo', label: 'Dias de Prazo' },
              { id: 'status', label: 'Status' }
            ].map((option) => {
              const isActive = sortField === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    if (isActive) {
                      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
                    } else {
                      setSortField(option.id);
                      setSortDirection('asc');
                    }
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 uppercase tracking-wide border select-none ${
                    isActive
                      ? 'bg-[#cba358]/15 text-[#e5c583] border-[#cba358]/50 shadow-inner'
                      : 'bg-zinc-900/40 hover:bg-zinc-800 text-zinc-400 border-zinc-800'
                  }`}
                >
                  <span>{option.label}</span>
                  {isActive && (
                    sortDirection === 'asc' ? (
                      <ArrowUp className="w-3 h-3 text-[#e5c583]" />
                    ) : (
                      <ArrowDown className="w-3 h-3 text-[#e5c583]" />
                    )
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right side: Ascending / Descending Switches */}
        <div className="flex items-center gap-2.5">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Direção:</span>
          <div className="inline-flex rounded-lg bg-zinc-900/60 p-0.5 border border-zinc-850">
            <button
              type="button"
              onClick={() => { setSortDirection('asc'); setCurrentPage(1); }}
              className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1 ${
                sortDirection === 'asc'
                  ? 'bg-[#cba358] text-zinc-950 font-black shadow-md shadow-[#cba358]/10'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
              title="Colocar em ordem crescente (menor para maior / A-Z)"
            >
              <ArrowUp className="w-3 h-3" />
              <span>Crescente (A-Z)</span>
            </button>
            <button
              type="button"
              onClick={() => { setSortDirection('desc'); setCurrentPage(1); }}
              className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1 ${
                sortDirection === 'desc'
                  ? 'bg-[#cba358] text-zinc-950 font-black shadow-md shadow-[#cba358]/10'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
              title="Colocar em ordem decrescente (maior para menor / Z-A)"
            >
              <ArrowDown className="w-3 h-3" />
              <span>Decrescente (Z-A)</span>
            </button>
          </div>
          {sortField && (
            <button
              type="button"
              onClick={() => { setSortField(null); setSortDirection('asc'); }}
              className="text-zinc-500 hover:text-red-400 hover:bg-red-950/20 p-1.5 border border-zinc-800/60 hover:border-red-900/30 rounded transition-all cursor-pointer"
              title="Limpar classificação de ordem"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Clear filters badge row if active */}
      {(filterPedido || filterCliente || filterCidade || filterUF || filterNF || filterStatus !== 'TODOS' || filterStartDate || filterEndDate || filterAtrasadoExpedir || filterOnlyManual) && (
        <div className="bg-zinc-950/20 px-5 py-2 border-b border-zinc-800/40 flex items-center justify-between">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Filtros ativos:</span>
            {filterAtrasadoExpedir && <span className="text-[9px] font-bold bg-red-950/25 text-red-400 border border-red-900/30 px-2 py-0.5 rounded">🚩 Apenas Atrasados para Expedir (&gt;3 dias CD)</span>}
            {filterOnlyManual && <span className="text-[9px] font-bold bg-amber-950/25 text-amber-400 border border-amber-900/35 px-2 py-0.5 rounded">⚡ Lançamentos Manuais</span>}
            {filterPedido && <span className="text-[9px] font-bold bg-zinc-800 gold-text border border-zinc-700 px-2 py-0.5 rounded">Pedido: {filterPedido}</span>}
            {filterCliente && <span className="text-[9px] font-bold bg-zinc-800 gold-text border border-zinc-700 px-2 py-0.5 rounded">Cliente: {filterCliente}</span>}
            {filterCidade && <span className="text-[9px] font-bold bg-zinc-800 gold-text border border-zinc-700 px-2 py-0.5 rounded">Cidade: {filterCidade}</span>}
            {filterUF && <span className="text-[9px] font-bold bg-zinc-800 gold-text border border-zinc-700 px-2 py-0.5 rounded">UF: {filterUF}</span>}
            {filterNF && <span className="text-[9px] font-bold bg-zinc-800 gold-text border border-zinc-700 px-2 py-0.5 rounded">NF: {filterNF}</span>}
            {filterStatus !== 'TODOS' && <span className="text-[9px] font-bold bg-zinc-800 gold-text border border-zinc-700 px-2 py-0.5 rounded">Status: {filterStatus}</span>}
            {filterStartDate && <span className="text-[9px] font-bold bg-zinc-800 gold-text border border-zinc-700 px-2 py-0.5 rounded">Início ({filterDateType}): {filterStartDate}</span>}
            {filterEndDate && <span className="text-[9px] font-bold bg-zinc-800 gold-text border border-zinc-700 px-2 py-0.5 rounded">Fim ({filterDateType}): {filterEndDate}</span>}
          </div>
          <button
            onClick={handleClearFilters}
            className="flex items-center gap-1 text-[10px] font-bold text-red-400 hover:text-red-300 transition-colors uppercase cursor-pointer"
          >
            <X className="w-3 h-3" /> Limpar Filtros
          </button>
        </div>
      )}

      {/* Manual Add Order Panel (Slide Down Modal Inline) */}
      {isAddOpen && (
        <div className="bg-zinc-950/40 border-b border-zinc-800/80 p-5">
          <div className="flex items-center justify-between mb-4">
            <h5 className="text-xs font-bold text-gold uppercase tracking-widest">Lançar Novo Pedido no Fluxo</h5>
            <button onClick={() => setIsAddOpen(false)} className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          
          <form onSubmit={handleAddSubmit} className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-5 gap-3 text-xs">
            {/* Field 1 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Pedido *</span>
              <input
                type="text"
                required
                placeholder="Ex. 1025"
                value={newPedido.pedido}
                onChange={(e) => setNewPedido({ ...newPedido, pedido: e.target.value })}
                className="bg-zinc-900/60 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-250 font-bold"
              />
            </div>
            {/* Field 2 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Cliente *</span>
              <input
                type="text"
                required
                placeholder="Ex. GPA SA"
                value={newPedido.cliente}
                onChange={(e) => setNewPedido({ ...newPedido, cliente: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
              />
            </div>
            {/* Field 3 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Cidade</span>
              <input
                type="text"
                placeholder="Indaiatuba"
                value={newPedido.cidade}
                onChange={(e) => setNewPedido({ ...newPedido, cidade: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
              />
            </div>
            {/* Field 4 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">UF</span>
              <input
                type="text"
                maxLength={2}
                placeholder="SP"
                value={newPedido.uf}
                onChange={(e) => setNewPedido({ ...newPedido, uf: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200 font-mono uppercase"
              />
            </div>
            {/* Field 5 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Nota Fiscal (NF)</span>
              <input
                type="text"
                placeholder="Opcional se pendente"
                value={newPedido.nf}
                onChange={(e) => setNewPedido({ ...newPedido, nf: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
              />
            </div>
            {/* Field 6 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Data Faturamento</span>
              <input
                type="date"
                value={newPedido.dataFaturamento}
                onChange={(e) => setNewPedido({ ...newPedido, dataFaturamento: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
              />
            </div>
            {/* Field 7 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Valor NF (R$)</span>
              <input
                type="number"
                step="0.01"
                value={newPedido.valorNf || ''}
                onChange={(e) => setNewPedido({ ...newPedido, valorNf: parseFloat(e.target.value) || 0 })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200 font-mono"
              />
            </div>
            {/* Field 8 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Ordem de Carga</span>
              <input
                type="text"
                placeholder="Ex. OC-9905"
                value={newPedido.ordemCarga}
                onChange={(e) => setNewPedido({ ...newPedido, ordemCarga: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
              />
            </div>
            {/* Field 9 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Data de Saída</span>
              <input
                type="date"
                value={newPedido.dataSaida}
                onChange={(e) => setNewPedido({ ...newPedido, dataSaida: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
              />
            </div>
            {/* Field 10 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Transportadora</span>
              <input
                type="text"
                placeholder="Ex. Braspress"
                value={newPedido.transportadora}
                onChange={(e) => setNewPedido({ ...newPedido, transportadora: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
              />
            </div>
            {/* Field 11 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">CTRC / CTE</span>
              <input
                type="text"
                placeholder="Ex. 12456"
                value={newPedido.ctrc}
                onChange={(e) => setNewPedido({ ...newPedido, ctrc: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
              />
            </div>
            {/* Field 12 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-[#e5c583] uppercase tracking-wide font-bold">Data de Entrega</span>
              <input
                type="date"
                value={newPedido.dataEntrega}
                onChange={(e) => setNewPedido({ ...newPedido, dataEntrega: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-gold font-bold font-mono"
              />
            </div>

            {/* Field 13 */}
            <div className="flex items-center gap-2 pt-4 sm:pt-6">
              <input
                type="checkbox"
                id="new-desistencia"
                checked={!!newPedido.desistencia}
                onChange={(e) => setNewPedido({ ...newPedido, desistencia: e.target.checked })}
                className="w-4.5 h-4.5 rounded bg-zinc-900 border-zinc-800 text-[#cba358] focus:ring-0 accent-gold cursor-pointer"
              />
              <label htmlFor="new-desistencia" className="text-[10px] font-black text-rose-400 uppercase tracking-wider cursor-pointer select-none">
                Desistência?
              </label>
            </div>

            {/* Field 14 */}
            <div className="flex flex-col">
              <span className="mb-1 text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Data Desistência</span>
              <input
                type="date"
                value={newPedido.dataDesistencia}
                onChange={(e) => setNewPedido({ ...newPedido, dataDesistencia: e.target.value })}
                className="bg-zinc-900/65 border border-zinc-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-gold/50 text-zinc-200"
                disabled={!newPedido.desistencia}
              />
            </div>

            {/* Submit */}
            <div className="flex items-end justify-end col-span-1 sm:col-span-3 md:col-span-5 lg:col-span-2">
              <button
                type="submit"
                className="w-full bg-[#cba358] hover:bg-gold text-zinc-950 font-black px-4 py-1.5 rounded cursor-pointer transition-colors text-xs shadow-md shadow-gold/15"
              >
                Lançar Registro
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Primary Table Output */}
      <div className="overflow-x-auto text-zinc-300">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-zinc-800 bg-zinc-950/40 text-zinc-400 font-bold select-none whitespace-nowrap">
              <th 
                onClick={() => handleSort('pedido')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center gap-1">
                  <span>Pedido</span>
                  {sortField === 'pedido' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th 
                onClick={() => handleSort('cliente')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center gap-1">
                  <span>Cliente</span>
                  {sortField === 'cliente' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th 
                onClick={() => handleSort('cidadeUf')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center gap-1">
                  <span>Cidade / UF</span>
                  {sortField === 'cidadeUf' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th 
                onClick={() => handleSort('nf')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center gap-1">
                  <span>NF</span>
                  {sortField === 'nf' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th 
                onClick={() => handleSort('faturamento')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center gap-1">
                  <span>Faturamento</span>
                  {sortField === 'faturamento' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th 
                onClick={() => handleSort('oc')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center gap-1">
                  <span>Ordem de Carga</span>
                  {sortField === 'oc' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th 
                onClick={() => handleSort('saida')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center gap-1">
                  <span>Data Saída</span>
                  {sortField === 'saida' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th className="py-3 px-4 uppercase text-[10px] tracking-wider text-center">Aguardando</th>
              <th 
                onClick={() => handleSort('controlePrazo')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider text-center cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center justify-center gap-1">
                  <span>Controle Prazo</span>
                  {sortField === 'controlePrazo' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th 
                onClick={() => handleSort('status')} 
                className="py-3 px-4 uppercase text-[10px] tracking-wider text-center cursor-pointer hover:bg-zinc-800/25 transition-colors"
              >
                <div className="flex items-center justify-center gap-1">
                  <span>Status Geral & Substatus</span>
                  {sortField === 'status' ? (
                    sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} /> : <ArrowDown className="w-3 h-3 text-gold" style={{ color: '#e5c583' }} />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-zinc-650 hover:text-zinc-400" />
                  )}
                </div>
              </th>
              <th className="py-3 px-4 uppercase text-[10px] tracking-wider text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/30">
            {paginatedItems.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-10 text-center text-zinc-550 font-medium">
                  Nenhum pedido atende aos filtros definidos.
                </td>
              </tr>
            ) : (
              paginatedItems.map((p) => {
                const isEditing = editingId === p.id;
                
                // Days counter & target style
                const dias = p.dataFaturamento ? getDaysCount(p.dataFaturamento, p.dataSaida, baseDate) : 0;
                const prazoInfo = p.dataFaturamento ? getPrazoStyle(dias) : null;
 
                // Color mapping:
                // - Concluído / Expedido -> VERDE
                // - Disponível para expedir (status FATURADO) -> AZUL
                // - Disponível para faturarPendente -> DOURADO
                let badgeColor = 'bg-zinc-950 text-zinc-400 border border-zinc-800/60';
                 if (p.desistencia) {
                   badgeColor = 'bg-red-500/15 text-red-400/90 border border-red-500/25';
                 }
                if (p.status === 'CONCLUÍDO') {
                  badgeColor = 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'; // VERDE
                } else if (p.status === 'FATURADO') {
                  badgeColor = 'bg-blue-500/10 text-sky-400 border border-blue-500/20'; // AZUL
                } else if (p.status === 'PENDENTE') {
                  badgeColor = 'bg-gold/15 gold-text border border-gold/25'; // DOURADO
                }
 
                return (
                  isEditing ? (
                    <tr key={p.id} className="bg-zinc-950/60 font-medium">
                      <td colSpan={11} className="p-4">
                        <div className="flex flex-col gap-3 max-w-2xl text-left bg-[#0c0c0e] rounded-xl p-5 border border-zinc-800/80 mx-auto">
                          <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                             <span className="text-xs font-black uppercase text-[#e5c583] tracking-widest flex items-center gap-1.5">
                               ✏️ Editar Detalhes do Pedido #{p.pedido}
                             </span>
                             <span className="text-[10px] text-zinc-500 font-mono">ID Histórico: {p.id}</span>
                          </div>
                          
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1 font-sans">
                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Cliente</label>
                               <input type="text" value={editFormData.cliente || ''} onChange={(e) => setEditFormData({ ...editFormData, cliente: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40" />
                             </div>
                             
                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Cidade</label>
                               <input type="text" value={editFormData.cidade || ''} onChange={(e) => setEditFormData({ ...editFormData, cidade: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40" />
                             </div>
                             
                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">UF</label>
                               <input type="text" maxLength={2} value={editFormData.uf || ''} onChange={(e) => setEditFormData({ ...editFormData, uf: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 font-mono uppercase focus:outline-none focus:border-gold/40" />
                             </div>
                             
                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Nota Fiscal (NF)</label>
                               <input type="text" value={editFormData.nf || ''} onChange={(e) => setEditFormData({ ...editFormData, nf: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 font-mono focus:outline-none focus:border-gold/40" />
                             </div>

                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Data Faturamento</label>
                               <input type="date" value={editFormData.dataFaturamento || ''} onChange={(e) => setEditFormData({ ...editFormData, dataFaturamento: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40" />
                             </div>

                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Ordem de Carga</label>
                               <input type="text" value={editFormData.ordemCarga || ''} onChange={(e) => setEditFormData({ ...editFormData, ordemCarga: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40" />
                             </div>

                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Data de Saída</label>
                               <input type="date" value={editFormData.dataSaida || ''} onChange={(e) => setEditFormData({ ...editFormData, dataSaida: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40" />
                             </div>

                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Valor NF (R$)</label>
                               <input type="number" step="0.01" value={editFormData.valorNf || ''} onChange={(e) => setEditFormData({ ...editFormData, valorNf: parseFloat(e.target.value) || 0 })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40 font-mono" />
                             </div>

                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Transportadora</label>
                               <input type="text" value={editFormData.transportadora || ''} onChange={(e) => setEditFormData({ ...editFormData, transportadora: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40" />
                             </div>

                             <div>
                               <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">CTRC / CTE</label>
                               <input type="text" value={editFormData.ctrc || ''} onChange={(e) => setEditFormData({ ...editFormData, ctrc: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 font-mono focus:outline-none focus:border-gold/40" />
                             </div>

                              <div>
                                <label className="text-[9px] uppercase font-[#e5c583] tracking-wider block mb-1 font-bold text-gold">Data Entrega Real</label>
                                <input type="date" value={editFormData.dataEntrega || ''} onChange={(e) => setEditFormData({ ...editFormData, dataEntrega: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-gold font-mono focus:outline-none focus:border-gold/40 font-bold" />
                              </div>

                              <div className="flex items-center gap-2 pt-4">
                                <input
                                  type="checkbox"
                                  id="edit-desistencia"
                                  checked={!!editFormData.desistencia}
                                  onChange={(e) => setEditFormData({ ...editFormData, desistencia: e.target.checked })}
                                  className="w-4.5 h-4.5 rounded bg-zinc-900 border-zinc-800 text-[#cba358] focus:ring-0 accent-gold cursor-pointer"
                                />
                                <label htmlFor="edit-desistencia" className="text-[10px] font-black text-rose-400 uppercase tracking-wider cursor-pointer select-none">
                                  Desistência?
                                </label>
                              </div>

                              <div>
                                <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Data Desistência</label>
                                <input
                                  type="date"
                                  value={editFormData.dataDesistencia || ''}
                                  onChange={(e) => setEditFormData({ ...editFormData, dataDesistencia: e.target.value })}
                                  className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40 font-mono"
                                  disabled={!editFormData.desistencia}
                                />
                              </div>

                              <div className="flex items-center gap-2 pt-4">
                                <input
                                  type="checkbox"
                                  id="edit-lancamentoManual"
                                  checked={!!editFormData.lancamentoManual}
                                  onChange={(e) => setEditFormData({ ...editFormData, lancamentoManual: e.target.checked })}
                                  className="w-4.5 h-4.5 rounded bg-zinc-900 border-zinc-800 text-amber-500 focus:ring-0 accent-amber-500 cursor-pointer"
                                />
                                <label htmlFor="edit-lancamentoManual" className="text-[10px] font-black text-amber-400 uppercase tracking-wider cursor-pointer select-none">
                                  Lançamento Manual?
                                </label>
                              </div>

                              <div className="col-span-2 sm:col-span-4 border-t border-zinc-800/60 pt-3 mt-1">
                                <span className="text-[10px] font-black uppercase text-amber-400/80 tracking-widest block mb-2">Acompanhamento do Transportador (Trânsito Atrasado / Ocorrências)</span>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Previsão de Entrega (Transportador)</label>
                                    <input type="date" value={editFormData.obsPrevisaoEntrega || ''} onChange={(e) => setEditFormData({ ...editFormData, obsPrevisaoEntrega: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40 font-mono" />
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Motivo do Atraso</label>
                                    <input type="text" placeholder="Ex: Quebra do veículo / Fiscalização" value={editFormData.obsMotivoAtraso || ''} onChange={(e) => setEditFormData({ ...editFormData, obsMotivoAtraso: e.target.value })} className="w-full bg-[#121214] border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40" />
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Observações Gerais da Transportadora</label>
                                    <textarea placeholder="Ex: Contatado motorista; aguardando liberação" value={editFormData.obsTransportadora || ''} onChange={(e) => setEditFormData({ ...editFormData, obsTransportadora: e.target.value })} className="w-full bg-[#121214] border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-gold/40 h-[38px] resize-none text-xs" />
                                  </div>
                                </div>
                              </div>

                          </div>

                          <div className="flex justify-end gap-3 pt-3 border-t border-zinc-800/60 mt-3">
                             <button
                               type="button"
                               onClick={() => setEditingId(null)}
                               className="px-3 py-1.5 text-xs font-bold text-zinc-400 hover:text-zinc-200 bg-zinc-900 rounded-lg border border-zinc-800 cursor-pointer"
                             >
                               Cancelar
                             </button>
                             <button
                               type="button"
                               onClick={() => handleSaveEdit(p.id)}
                               className="px-4 py-1.5 text-xs font-black bg-[#cba358] text-zinc-950 rounded-lg cursor-pointer hover:bg-gold transition-colors"
                             >
                               Confirmar Edição
                             </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr
                      key={p.id}
                      className={`hover:bg-zinc-800/15 transition-all duration-200 font-medium ${
                        p.lancamentoManual
                          ? 'bg-amber-500/[0.04] border-l-2 border-l-amber-500/50'
                          : ''
                      }`}
                    >
                    
                    {/* 1. Pedido */}
                    <td className="py-3.5 px-4 font-bold text-zinc-200">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editFormData.pedido || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, pedido: e.target.value })}
                          className="w-16 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50"
                        />
                      ) : (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>#{p.pedido}</span>
                          {p.lancamentoManual && (
                            <span
                              className="text-[9px] font-black tracking-wider px-1.5 py-0.5 bg-amber-500/20 text-amber-400 border border-amber-500/25 rounded-md leading-none select-none"
                              title="Pedido Lançado/Importado Manualmente"
                            >
                              MANUAL
                            </span>
                          )}
                        </div>
                      )}
                    </td>
 
                    {/* 2. Cliente */}
                    <td className="py-3.5 px-4 truncate max-w-[160px] text-zinc-300" title={p.cliente}>
                      {isEditing ? (
                        <input
                          type="text"
                          value={editFormData.cliente || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, cliente: e.target.value })}
                          className="w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-xs text-zinc-200 focus:outline-none focus:border-gold/50"
                        />
                      ) : (
                        <span>{p.cliente}</span>
                      )}
                    </td>
 
                    {/* 3. Cidade / UF */}
                    <td className="py-3.5 px-4 text-zinc-400">
                      {isEditing ? (
                        <div className="flex gap-1">
                          <input
                            type="text"
                            value={editFormData.cidade || ''}
                            onChange={(e) => setEditFormData({ ...editFormData, cidade: e.target.value })}
                            className="w-16 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-xs focus:outline-none focus:border-gold/50 text-zinc-200"
                          />
                          <input
                            type="text"
                            maxLength={2}
                            value={editFormData.uf || ''}
                            onChange={(e) => setEditFormData({ ...editFormData, uf: e.target.value })}
                            className="w-8 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-xs uppercase focus:outline-none focus:border-gold/50 text-zinc-200"
                          />
                        </div>
                      ) : (
                        <span>{p.cidade} / {p.uf}</span>
                      )}
                    </td>
 
                    {/* 4. NF */}
                    <td className="py-3.5 px-4 font-mono">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editFormData.nf || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, nf: e.target.value })}
                          className="w-20 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-xs font-mono focus:outline-none focus:border-gold/50 text-zinc-200"
                        />
                      ) : (
                        <span className={p.nf ? "text-zinc-300" : "text-zinc-550 italic text-[11px]"}>
                          {p.nf || 'Pendente'}
                        </span>
                      )}
                    </td>
 
                    {/* 5. Data Faturamento */}
                    <td className="py-3.5 px-4 text-zinc-400">
                      {isEditing ? (
                        <input
                          type="date"
                          value={editFormData.dataFaturamento || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, dataFaturamento: e.target.value })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-xs focus:outline-none focus:border-gold/50 text-zinc-200"
                        />
                      ) : (
                        <span>{p.dataFaturamento || '-'}</span>
                      )}
                    </td>
 
                    {/* 6. Ordem de Carga */}
                    <td className="py-3.5 px-4">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editFormData.ordemCarga || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, ordemCarga: e.target.value })}
                          className="w-20 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-xs focus:outline-none focus:border-gold/50 text-zinc-200"
                        />
                      ) : (
                        <span className={p.ordemCarga ? "text-emerald-400 font-bold" : "text-zinc-550"}>
                          {p.ordemCarga || '-'}
                        </span>
                      )}
                    </td>
 
                    {/* 7. Data Saída */}
                    <td className="py-3.5 px-4 text-zinc-400">
                      {isEditing ? (
                        <input
                          type="date"
                          value={editFormData.dataSaida || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, dataSaida: e.target.value })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-xs focus:outline-none focus:border-gold/50 text-zinc-200"
                        />
                      ) : (
                        <span>{p.dataSaida || '-'}</span>
                      )}
                    </td>
 
                    {/* 8. Dias Aguardando */}
                    <td className="py-3.5 px-4 text-center font-mono font-bold text-zinc-200">
                      {p.dataFaturamento ? `${dias}d` : '-'}
                    </td>
 
                    {/* 9. Controle de Prazo (Badge format) */}
                    <td className="py-3.5 px-4 text-center">
                      {prazoInfo ? (
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                          prazoInfo.cor === 'green' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                          prazoInfo.cor === 'yellow' ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20' :
                          prazoInfo.cor === 'orange' ? 'bg-orange-500/10 text-orange-400 border border-orange-500/20' :
                          'bg-red-500/10 text-red-500 border border-red-500/20' // ATRASADO
                        }`}>
                          {prazoInfo.categoria}
                        </span>
                      ) : (
                        <span className="text-zinc-550 font-mono text-[10px]">-</span>
                      )}
                    </td>
 
                    {/* 10. Status Geral & Substatus */}
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${badgeColor}`}>
                          {p.desistencia ? 'DESISTÊNCIA' : p.status}
                        </span>
                        <span className="text-[10px] text-zinc-500 tracking-tight leading-none uppercase font-bold">
                          {p.desistencia ? (p.dataDesistencia ? 'DATA: ' + p.dataDesistencia : 'COMPROVADA') : p.substatus}
                        </span>
                      </div>
                    </td>
 
                    {/* 11. Actions */}
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        {isEditing ? (
                          <button
                            onClick={() => handleSaveEdit(p.id)}
                            className="p-1 text-emerald-400 hover:bg-emerald-500/10 rounded transition-colors cursor-pointer"
                            title="Salvar alterações"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => handleStartEdit(p)}
                            className="p-1 text-zinc-400 hover:text-gold hover:bg-gold/10 rounded transition-colors cursor-pointer"
                            title="Editar manualmente"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteRow(p.id, p.pedido)}
                          className="p-1 text-zinc-400 hover:text-red-500 hover:bg-red-500/10 rounded transition-colors cursor-pointer"
                          title="Remover pedido permanentemente"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
 
                  </tr>
                ) );
              })
            )}
          </tbody>
          <tfoot className="border-t-2 border-zinc-800 bg-zinc-950/60 text-xs font-black uppercase text-gold whitespace-nowrap">
            <tr>
              <td className="py-3.5 px-4 text-gold">TOTAL GERAL ({totalItems} Ped.)</td>
              <td className="py-3.5 px-4"></td>
              <td className="py-3.5 px-4"></td>
              <td className="py-3.5 px-4 text-left font-mono text-gold font-black">
                {totalValorNf.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}
              </td>
              <td className="py-3.5 px-4"></td>
              <td className="py-3.5 px-4"></td>
              <td className="py-3.5 px-4"></td>
              <td className="py-3.5 px-4"></td>
              <td className="py-3.5 px-4"></td>
              <td className="py-3.5 px-4"></td>
              <td className="py-3.5 px-4"></td>
            </tr>
          </tfoot>
        </table>
      </div>
 
      {/* Pagination Footer */}
      <div className="p-4 bg-zinc-950/20 border-t border-zinc-800/80 flex items-center justify-between text-xs text-zinc-400">
        <div>
          Mostrando <strong>{startIndex + 1}</strong> a <strong>{endIndex}</strong> de <strong>{totalItems}</strong> registros
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
            disabled={currentPage === 1}
            className="p-1.5 rounded bg-zinc-800 text-zinc-200 disabled:opacity-35 disabled:hover:bg-zinc-800 hover:bg-zinc-700 transition cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          
          <span className="px-2 font-black text-zinc-200">
            {currentPage} de {totalPages}
          </span>
 
          <button
            onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage === totalPages}
            className="p-1.5 rounded bg-zinc-800 text-zinc-200 disabled:opacity-35 disabled:hover:bg-zinc-800 hover:bg-zinc-700 transition cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Modal de confirmação de deleção de pedido individual */}
      {deleteConfirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0b0b0d] border border-red-500/30 rounded-xl max-w-sm w-full p-6 shadow-2xl shadow-red-500/5 space-y-4">
            <h3 className="text-sm font-black text-red-500 uppercase tracking-wider flex items-center gap-2">
              Excluir Pedido Permanentemente?
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Deseja realmente remover o pedido <strong className="text-zinc-200">#{deleteConfirmation.pedidoNum}</strong> do sistema?
              Essa ação excluirá o histórico associado.
            </p>
            <div className="flex justify-end gap-3 pt-1">
              <button
                onClick={() => setDeleteConfirmation(null)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-850 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={executeDeleteRow}
                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-750 text-white rounded-lg shadow-md transition-all cursor-pointer"
              >
                Confirmar Exclusão
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Resultado da Conciliação de CSV */}
      {reconciliationResult?.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0b0b0d] border border-gold/30 rounded-xl max-w-md w-full p-6 shadow-2xl shadow-gold/5 space-y-5">
            {/* Header */}
            <div className="flex items-center gap-3 border-b border-zinc-800/65 pb-3">
              <div className="bg-gold/15 p-2 rounded-lg text-gold">
                <CheckSquare className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <h3 className="text-sm font-black text-gold uppercase tracking-wider">
                  Conciliação Concluída!
                </h3>
                <p className="text-[10px] text-zinc-500 font-mono">{reconciliationResult.filename}</p>
              </div>
            </div>

            {/* Content summary cards */}
            <div className="space-y-3">
              <p className="text-xs text-zinc-300 leading-relaxed">
                O arquivo de conciliação foi processado com sucesso. O sistema analisou as colunas e aplicou os seguintes resultados:
              </p>

              <div className="grid grid-cols-4 gap-2 pt-1">
                <div className="bg-zinc-900/60 border border-zinc-800/40 p-2 rounded-lg text-center">
                  <span className="text-[9px] uppercase font-black text-emerald-400 block mb-1">Novos</span>
                  <strong className="text-base text-emerald-400 font-mono tracking-tight font-black">+{reconciliationResult.novosCount}</strong>
                  <span className="text-[8px] text-zinc-500 block mt-0.5">Criados</span>
                </div>
                <div className="bg-zinc-900/60 border border-gold/20 p-2 rounded-lg text-center">
                  <span className="text-[9px] uppercase font-black text-gold block mb-1">Fechados</span>
                  <strong className="text-base text-gold font-mono tracking-tight font-black">{reconciliationResult.fechadosCount}</strong>
                  <span className="text-[8px] text-zinc-500 block mt-0.5">Finalizados</span>
                </div>
                <div className="bg-zinc-900/60 border border-zinc-800/40 p-2 rounded-lg text-center">
                  <span className="text-[9px] uppercase font-black text-sky-400 block mb-1">Mesclados</span>
                  <strong className="text-base text-sky-400 font-mono tracking-tight font-bold">{reconciliationResult.atualizadosCount}</strong>
                  <span className="text-[8px] text-zinc-500 block mt-0.5">Atualiz.</span>
                </div>
                <div className="bg-zinc-900/60 border border-red-550/20 p-2 rounded-lg text-center">
                  <span className="text-[9px] uppercase font-black text-red-400 block mb-1">Removidos</span>
                  <strong className="text-base text-red-400 font-mono tracking-tight font-black">-{reconciliationResult.removidosCount || 0}</strong>
                  <span className="text-[8px] text-zinc-500 block mt-0.5">Expurgados</span>
                </div>
              </div>

              {/* Functional Alert box */}
              <div className="flex gap-2 bg-zinc-900/40 border border-zinc-800/60 p-3 rounded-lg text-[11px] text-zinc-400 leading-snug">
                <AlertCircle className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                <div>
                  <strong className="text-zinc-300 font-bold">Base Sincronizada:</strong> Qualquer pedido anterior que não constava na planilha importada foi excluído do sistema para garantir o sincronismo, <strong className="text-amber-400">exceto lançamentos manuais</strong>, que foram totalmente preservados.
                </div>
              </div>
            </div>

            {/* Footer with closed action button */}
            <div className="flex justify-end pt-1 border-t border-zinc-900">
              <button
                onClick={() => setReconciliationResult(null)}
                className="px-5 py-2 text-xs font-black bg-gold hover:bg-gold/90 text-zinc-950 rounded-lg shadow-md transition-all cursor-pointer"
              >
                Concluir & Voltar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
