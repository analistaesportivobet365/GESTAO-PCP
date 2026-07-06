import React, { useState, useEffect } from 'react';
import { LayoutDashboard, Calendar, ClipboardList, RefreshCw, Settings, FileSpreadsheet, HelpCircle, HardDrive, Bell, BarChart3, Truck, Upload, Download, Menu, X, ChevronRight, AlertCircle, CheckCircle2, DollarSign, Briefcase, ChevronsLeft, ChevronsRight, ZoomIn, ZoomOut, Clock, AlertTriangle, TrendingUp, ArrowUp, ArrowDown, Package, Search, Brain, GitMerge } from 'lucide-react';
import { PedidoItem, ImportLog, AlteracaoLog } from './types';
import { INITIAL_PEDIDOS, INITIAL_IMPORT_LOGS, INITIAL_ALTERACAO_LOGS } from './data/mockData';
import KPICards from './components/KPICards';
import ExecutiveSummary from './components/ExecutiveSummary';
import ChartsSection from './components/ChartsSection';
import OperationalAlerts from './components/OperationalAlerts';
import DelayRankings from './components/DelayRankings';
import ImportPanel from './components/ImportPanel';
import PedidosTable from './components/PedidosTable';
import TransportAuditDashboard from './components/TransportAuditDashboard';
import AiSlaAdvisor from './components/AiSlaAdvisor';
import { getDaysCount } from './utils/excel';
import { safeLocalStorage } from './utils/storage';

const STORAGE_KEY_PEDIDOS = 'pcp_premium_pedidos_v1';
const STORAGE_KEY_IMPORTS = 'pcp_premium_imports_v1';
const STORAGE_KEY_MUTATIONS = 'pcp_premium_mutations_v1';
const STORAGE_KEY_BASEDATE = 'pcp_premium_basedate_v1';
const STORAGE_KEY_EXCLUDED_CARRIERS = 'pcp_premium_excluded_carriers_v1';
const STORAGE_KEY_SELECTED_MONTH = 'pcp_premium_selected_month_v1';

// Helper function to format month references dynamically
const formatMonthLabel = (ym: string) => {
  if (ym === 'ALL') return 'Exibir Todos os Meses';
  const meses = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];
  const parts = ym.split('-');
  if (parts.length < 2) return ym;
  const mesIdx = parseInt(parts[1], 10) - 1;
  return `${meses[mesIdx] || 'Mês'} de ${parts[0]}`;
};

// Auto delivery rule: Orders without a carrier (transportadora) that have both NF, Ordem de Carga, and Data Saída are treated as delivered.
// Also cleans and normalizes placeholder NFs (like "Falta faturar", "A faturar", "Estoque" etc.) to empty string, fixing status/substatus.
const cleanAndNormalizePedidos = (items: PedidoItem[]): PedidoItem[] => {
  return items.map(p => {
    let nf = p.nf ? String(p.nf).trim() : '';
    const normNf = nf.toLowerCase().trim();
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
    
    const cleanedNf = isPlaceholder ? '' : nf;
    
    let status = p.status;
    let substatus = p.substatus;
    
    // Normalize status based on whether the order has departed the CD (has dataSaida)
    const hasSaida = !!p.dataSaida && p.dataSaida.trim() !== '' && p.dataSaida.trim() !== '-';
    if (hasSaida) {
      status = 'CONCLUÍDO';
      substatus = 'EXPEDIDO';
    } else {
      // Has not departed the CD yet
      if (!cleanedNf) {
        status = 'PENDENTE';
        substatus = 'DISPONÍVEL PARA FATURAMENTO';
      } else {
        status = 'FATURADO';
        substatus = 'DISPONÍVEL PARA EXPEDIÇÃO';
      }
    }

    return {
      ...p,
      nf: cleanedNf,
      status,
      substatus
    };
  });
};

const applyAutoDeliveryRules = (items: PedidoItem[]): PedidoItem[] => {
  const cleaned = cleanAndNormalizePedidos(items);
  return cleaned.map(p => {
    if (p.entregaManual) return p;
    const transportadoraStr = p.transportadora ? String(p.transportadora).trim() : '';
    const nfStr = p.nf ? String(p.nf).trim() : '';
    const ordemCargaStr = p.ordemCarga ? String(p.ordemCarga).trim() : '';
    const dataSaidaStr = p.dataSaida ? String(p.dataSaida).trim() : '';

    const isSemParceiro = transportadoraStr === '';
    const hasNf = nfStr !== '' && nfStr !== '-';
    const hasOrdem = ordemCargaStr !== '' && ordemCargaStr !== '-';
    const hasSaida = dataSaidaStr !== '' && dataSaidaStr !== '-';
    
    if (isSemParceiro && hasNf && hasOrdem && hasSaida) {
      if (p.status !== 'CONCLUÍDO' || !p.dataEntrega || p.substatus !== 'EXPEDIDO') {
        return {
          ...p,
          status: 'CONCLUÍDO',
          substatus: 'EXPEDIDO',
          dataEntrega: p.dataEntrega || p.dataSaida,
          sitTransporteOriginal: p.sitTransporteOriginal || 'Coleta Direta CD'
        };
      }
    }
    return p;
  });
};

export const serializeState = (stateObj: {
  pedidos?: PedidoItem[];
  importLogs?: any[];
  alteracaoLogs?: any[];
  baseDate?: string;
  selectedMonth?: string;
  excludedCarriers?: string[];
  carrierMappings?: Record<string, string>;
}) => {
  return JSON.stringify({
    pedidos: (stateObj.pedidos || []).map(p => ({
      id: p.id,
      pedido: p.pedido,
      cliente: p.cliente,
      cidade: p.cidade,
      uf: p.uf,
      nf: p.nf,
      dataFaturamento: p.dataFaturamento,
      valorNf: p.valorNf,
      ordemCarga: p.ordemCarga,
      dataSaida: p.dataSaida,
      dataEntrega: p.dataEntrega,
      status: p.status,
      substatus: p.substatus,
      transportadora: p.transportadora,
      sitTransporteOriginal: p.sitTransporteOriginal,
      diasTransporte: p.diasTransporte,
      ctrc: p.ctrc,
      entregaManual: p.entregaManual,
      transportadoraManual: p.transportadoraManual,
      desistencia: p.desistencia,
      dataDesistencia: p.dataDesistencia,
      lancamentoManual: p.lancamentoManual,
      obsTransportadora: p.obsTransportadora,
      obsMotivoAtraso: p.obsMotivoAtraso,
      obsPrevisaoEntrega: p.obsPrevisaoEntrega
    })),
    importLogs: stateObj.importLogs || [],
    alteracaoLogs: stateObj.alteracaoLogs || [],
    baseDate: stateObj.baseDate || "",
    selectedMonth: stateObj.selectedMonth || "",
    excludedCarriers: stateObj.excludedCarriers || [],
    carrierMappings: stateObj.carrierMappings || {}
  });
};

export default function App() {
  // Load State from LocalStorage with fallbacks to high-quality mock data for instant sub-second boot
  const [pedidos, setPedidosBase] = useState<PedidoItem[]>(() => {
    try {
      const saved = safeLocalStorage.getItem(STORAGE_KEY_PEDIDOS);
      const parsed = saved ? JSON.parse(saved) : INITIAL_PEDIDOS;
      return applyAutoDeliveryRules(parsed);
    } catch (e) {
      console.error("Failed to parse cached orders on init:", e);
      return applyAutoDeliveryRules(INITIAL_PEDIDOS);
    }
  });

  const setPedidos = React.useCallback((value: React.SetStateAction<PedidoItem[]>) => {
    setPedidosBase((prev) => {
      const next = typeof value === 'function' ? (value as any)(prev) : value;
      return applyAutoDeliveryRules(next);
    });
  }, []);

  const [importLogs, setImportLogs] = useState<ImportLog[]>(() => {
    try {
      const saved = safeLocalStorage.getItem(STORAGE_KEY_IMPORTS);
      return saved ? JSON.parse(saved) : INITIAL_IMPORT_LOGS;
    } catch (e) {
      console.error("Failed to parse cached imports on init:", e);
      return INITIAL_IMPORT_LOGS;
    }
  });

  const [alteracaoLogs, setAlteracaoLogs] = useState<AlteracaoLog[]>(() => {
    try {
      const saved = safeLocalStorage.getItem(STORAGE_KEY_MUTATIONS);
      return saved ? JSON.parse(saved) : INITIAL_ALTERACAO_LOGS;
    } catch (e) {
      console.error("Failed to parse cached mutations on init:", e);
      return INITIAL_ALTERACAO_LOGS;
    }
  });

  // Allowed flexible adjustment of control milestone date (defaults dynamically to today's active date)
  const [baseDate, setBaseDate] = useState<string>(() => {
    const saved = safeLocalStorage.getItem(STORAGE_KEY_BASEDATE);
    if (saved && saved !== '2026-06-02') return saved;
    
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;
    
    return (yyyy >= 2026 && yyyy < 2030) ? todayStr : '2026-06-08';
  });

  // State to store the selected reference month for comparison
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const saved = safeLocalStorage.getItem(STORAGE_KEY_SELECTED_MONTH);
    return saved || '2026-06';
  });

  // Local state to store excluded carrier names
  const [excludedCarriers, setExcludedCarriers] = useState<string[]>(() => {
    try {
      const saved = safeLocalStorage.getItem(STORAGE_KEY_EXCLUDED_CARRIERS);
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      console.error("Failed to parse cached excluded carriers on init:", e);
      return [];
    }
  });

  // Local state to store persistent carrier group/alias mappings (uppercase-source -> uppercase-target)
  const [carrierMappings, setCarrierMappings] = useState<Record<string, string>>(() => {
    try {
      const saved = safeLocalStorage.getItem('pcp_premium_carrier_mappings_v1');
      return saved ? JSON.parse(saved) : {};
    } catch (_) {
      return {};
    }
  });

  // State for active tab in desktop left sidebar & responsive menu state
  const [activeTab, setActiveTab] = useState<'dashboard' | 'import-faturamento' | 'import-expedicao' | 'prazos-entrega' | 'pedidos' | 'alertas' | 'relatorios' | 'configuracoes'>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // Zoom Level scale for view optimization
  const [zoomLevel, setZoomLevel] = useState<number>(() => {
    const saved = safeLocalStorage.getItem('pcp_premium_zoom_level');
    return saved ? Number(saved) : 100;
  });

  const changeZoomLevel = (zoom: number) => {
    const clamped = Math.min(100, Math.max(50, zoom));
    setZoomLevel(clamped);
    safeLocalStorage.setItem('pcp_premium_zoom_level', String(clamped));
  };

  // Desktop sidebar collapse option
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    const saved = safeLocalStorage.getItem('pcp_premium_sidebar_collapsed');
    return saved === 'true';
  });

  const toggleSidebarCollapse = () => {
    const newVal = !isSidebarCollapsed;
    setIsSidebarCollapsed(newVal);
    safeLocalStorage.setItem('pcp_premium_sidebar_collapsed', String(newVal));
  };

  // Modal confirm states
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showWipeConfirm, setShowWipeConfirm] = useState(false);
  const [showDelayedModal, setShowDelayedModal] = useState(false);
  const [showFaturarModal, setShowFaturarModal] = useState(false);
  const [showTotalCDModal, setShowTotalCDModal] = useState(false);
  const [totalCDSortField, setTotalCDSortField] = useState<string>('pedido');
  const [totalCDSortDirection, setTotalCDSortDirection] = useState<'asc' | 'desc'>('asc');
  const [faturarSortField, setFaturarSortField] = useState<string>('pedido');
  const [faturarSortDirection, setFaturarSortDirection] = useState<'asc' | 'desc'>('asc');
  const [expedirSortField, setExpedirSortField] = useState<string>('pedido');
  const [expedirSortDirection, setExpedirSortDirection] = useState<'asc' | 'desc'>('asc');
  const [showTotalExpedidoModal, setShowTotalExpedidoModal] = useState(false);
  const [selectedExpedidoDate, setSelectedExpedidoDate] = useState<string | null>(null);
  const [expedidoSearchText, setExpedidoSearchText] = useState<string>('');
  const [showExpedirModal, setShowExpedirModal] = useState(false);
  const [showExpedirHojeModal, setShowExpedirHojeModal] = useState(false);
  const [showTransitModal, setShowTransitModal] = useState(false);
  const [showTransitDelayedModal, setShowTransitDelayedModal] = useState(false);
  const [showCompletedDelayedModal, setShowCompletedDelayedModal] = useState(false);
  const [expandedDelayedId, setExpandedDelayedId] = useState<string | null>(null);
  const [delayedFormData, setDelayedFormData] = useState<{ obsPrevisaoEntrega?: string; obsMotivoAtraso?: string; obsTransportadora?: string }>({});
  const [forceAtrasadoFleg, setForceAtrasadoFleg] = useState(false);
  const [forceStatusFilter, setForceStatusFilter] = useState<string>('TODOS');
  const [forcePedidoFilter, setForcePedidoFilter] = useState<string>('');

  // Audio & Visual notification states for dispatch delays (>3 days in CD faturado)
  const [activeToasts, setActiveToasts] = useState<Array<{
    id: string;
    orderNum: string;
    cliente: string;
    diasAtraso: number;
    transportadora?: string;
  }>>([]);

  const [audioAlertEnabled, setAudioAlertEnabled] = useState<boolean>(() => {
    const saved = safeLocalStorage.getItem('pcp_premium_audio_alert');
    return saved !== null ? saved === 'true' : true;
  });

  const [visualAlertEnabled, setVisualAlertEnabled] = useState<boolean>(() => {
    const saved = safeLocalStorage.getItem('pcp_premium_visual_alert');
    return saved !== null ? saved === 'true' : true;
  });

  const [alertSoundTone, setAlertSoundTone] = useState<'simple' | 'alert' | 'harmony'>(() => {
    const saved = safeLocalStorage.getItem('pcp_premium_sound_tone');
    return (saved as any) || 'harmony';
  });

  useEffect(() => {
    safeLocalStorage.setItem('pcp_premium_audio_alert', String(audioAlertEnabled));
  }, [audioAlertEnabled]);

  useEffect(() => {
    safeLocalStorage.setItem('pcp_premium_visual_alert', String(visualAlertEnabled));
  }, [visualAlertEnabled]);

  useEffect(() => {
    safeLocalStorage.setItem('pcp_premium_sound_tone', alertSoundTone);
  }, [alertSoundTone]);

  // Premium Web Audio API Synth Generator
  const playSynthTone = React.useCallback((toneType: 'simple' | 'alert' | 'harmony') => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const playTone = (freq: number, start: number, duration: number, oscType: OscillatorType = 'sine') => {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        osc.type = oscType;
        osc.frequency.setValueAtTime(freq, start);
        
        gainNode.gain.setValueAtTime(0, start);
        gainNode.gain.linearRampToValueAtTime(0.18, start + 0.03);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        
        osc.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + duration);
      };

      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }

      if (toneType === 'simple') {
        playTone(784, audioCtx.currentTime, 0.3, 'sine'); // G5
      } else if (toneType === 'alert') {
        playTone(830.61, audioCtx.currentTime, 0.1, 'triangle'); // G#5
        playTone(830.61, audioCtx.currentTime + 0.15, 0.1, 'triangle');
      } else if (toneType === 'harmony') {
        playTone(523.25, audioCtx.currentTime, 0.2, 'sine'); // C5
        playTone(659.25, audioCtx.currentTime + 0.1, 0.2, 'sine'); // E5
        playTone(783.99, audioCtx.currentTime + 0.2, 0.35, 'sine'); // G5
      }
    } catch (e) {
      console.warn("AudioContext playback not initiated or blocked by browser gesture policies:", e);
    }
  }, []);

  const triggerDelayedNotification = React.useCallback((newDelayed: PedidoItem[]) => {
    // 1. Auditory Alert Trigger
    if (audioAlertEnabled) {
      playSynthTone(alertSoundTone);
    }

    // 2. Translucent Toast stack triggers
    if (visualAlertEnabled) {
      newDelayed.forEach((p, idx) => {
        const dias = getDaysCount(p.dataFaturamento, undefined, baseDate);
        const uniqueId = `toast-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`;
        const toastItem = {
          id: uniqueId,
          orderNum: p.pedido,
          cliente: p.cliente,
          diasAtraso: dias > 0 ? dias : 4, // Make sure it shows delayed value larger than 3 by default
          transportadora: p.transportadora || 'Não Atribuída'
        };

        setActiveToasts(prev => [toastItem, ...prev]);

        // Automatically dismiss in 15 seconds
        setTimeout(() => {
          setActiveToasts(prev => prev.filter(t => t.id !== uniqueId));
        }, 15000);
      });
    }
  }, [audioAlertEnabled, visualAlertEnabled, alertSoundTone, playSynthTone, baseDate]);

  // States for sync monitoring and manual refreshing
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>(() => {
    return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  });

  // Track whether initial server load completed to activate auto-syncing mutations back to server
  const initialLoaded = React.useRef(false);
  // Ref to prevent reactive loop writes back to server during a download transition
  const isUpdatingFromServer = React.useRef(false);
  // Reference value of the last known synchronized state string from/to server to prevent duplicate posts and loops
  const lastServerSyncString = React.useRef<string>("");

  // Dual replication engine: keep safeLocalStorage updated offline
  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEY_PEDIDOS, JSON.stringify(pedidos));
  }, [pedidos]);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEY_IMPORTS, JSON.stringify(importLogs));
  }, [importLogs]);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEY_MUTATIONS, JSON.stringify(alteracaoLogs));
  }, [alteracaoLogs]);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEY_BASEDATE, baseDate);
  }, [baseDate]);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEY_SELECTED_MONTH, selectedMonth);
  }, [selectedMonth]);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEY_EXCLUDED_CARRIERS, JSON.stringify(excludedCarriers));
  }, [excludedCarriers]);

  useEffect(() => {
    safeLocalStorage.setItem('pcp_premium_carrier_mappings_v1', JSON.stringify(carrierMappings));
  }, [carrierMappings]);

  // Primary boot-loader: Fetch the entire synchronized database from server
  useEffect(() => {
    async function loadInitialDatabase() {
      setIsSyncing(true);
      try {
        // Read local storage to see if we have custom records
        const savedRaw = safeLocalStorage.getItem(STORAGE_KEY_PEDIDOS);
        let savedPedidos = null;
        try {
          savedPedidos = savedRaw ? JSON.parse(savedRaw) : null;
        } catch (e) {
          console.error("Failed to parse cached local orders:", e);
        }

        // Determine if local storage actually holds custom imported user data or just default template
        const isCustom = Array.isArray(savedPedidos) && savedPedidos.length > 0 && (
          savedPedidos.length !== INITIAL_PEDIDOS.length ||
          savedPedidos[0]?.pedido !== INITIAL_PEDIDOS[0]?.pedido
        );

        const res = await fetch('/api/data');
        if (res.ok) {
          const data = await res.json();

          // HEALING TRIGGER: If the server database is fresh/initialized with defaults OR has been reset to mock data,
          // BUT the client's local storage contains older custom loaded records (which would be destroyed),
          // we force the server to receive the client's cached state right away!
          const isServerDeplated = !data.pedidos || data.pedidos.length === 0 || (
            data.pedidos.length <= INITIAL_PEDIDOS.length && 
            savedPedidos && savedPedidos.length > data.pedidos.length
          );

          if ((data.isFreshDefault || isServerDeplated) && isCustom && savedPedidos) {
            console.log("Client has custom imported records while server is on fresh default. Splicing browser storage context to backend server.");
            
            let localImports = INITIAL_IMPORT_LOGS;
            try {
              const rawImports = safeLocalStorage.getItem(STORAGE_KEY_IMPORTS);
              if (rawImports) localImports = JSON.parse(rawImports);
            } catch (e) {
              console.error("Failed to parse cached local imports:", e);
            }

            let localMutations = INITIAL_ALTERACAO_LOGS;
            try {
              const rawMutations = safeLocalStorage.getItem(STORAGE_KEY_MUTATIONS);
              if (rawMutations) localMutations = JSON.parse(rawMutations);
            } catch (e) {
              console.error("Failed to parse cached local mutations:", e);
            }

            const localBaseDate = safeLocalStorage.getItem(STORAGE_KEY_BASEDATE) || baseDate;
            const localSelectedMonth = safeLocalStorage.getItem(STORAGE_KEY_SELECTED_MONTH) || selectedMonth;
            
            let localExcluded = [];
            try {
              const rawExcluded = safeLocalStorage.getItem(STORAGE_KEY_EXCLUDED_CARRIERS);
              if (rawExcluded) localExcluded = JSON.parse(rawExcluded);
            } catch (e) {
              console.error("Failed to parse cached local excluded carriers:", e);
            }

            let localMappings = {};
            try {
              const savedMap = safeLocalStorage.getItem('pcp_premium_carrier_mappings_v1');
              localMappings = savedMap ? JSON.parse(savedMap) : {};
            } catch (_) {}

            initialLoaded.current = false;
            isUpdatingFromServer.current = true;
            setPedidosBase(applyAutoDeliveryRules(savedPedidos));
            setImportLogs(localImports);
            setAlteracaoLogs(localMutations);
            setBaseDate(localBaseDate);
            setSelectedMonth(localSelectedMonth);
            setExcludedCarriers(localExcluded);
            setCarrierMappings(localMappings);

            const initialPayload = {
              pedidos: savedPedidos,
              importLogs: localImports,
              alteracaoLogs: localMutations,
              baseDate: localBaseDate,
              selectedMonth: localSelectedMonth,
              excludedCarriers: localExcluded,
              carrierMappings: localMappings
            };

            lastServerSyncString.current = serializeState(initialPayload);

            // PUT context back to the file system
            await fetch('/api/data', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...initialPayload,
                isFreshDefault: false
              })
            });

            initialLoaded.current = true;
          } else {
            // Standard fetch sequence: use the server authority
            initialLoaded.current = false;
            isUpdatingFromServer.current = true;
            if (data.pedidos !== undefined && data.pedidos !== null) setPedidosBase(applyAutoDeliveryRules(data.pedidos));
            if (data.importLogs !== undefined && data.importLogs !== null) setImportLogs(data.importLogs);
            if (data.alteracaoLogs !== undefined && data.alteracaoLogs !== null) setAlteracaoLogs(data.alteracaoLogs);

            const today = new Date();
            const yyyy = today.getFullYear();
            const mm = String(today.getMonth() + 1).padStart(2, '0');
            const dd = String(today.getDate()).padStart(2, '0');
            const todayStr = `${yyyy}-${mm}-${dd}`;

            let finalBase = data.baseDate;
            let finalMonth = data.selectedMonth;

            // Auto-advance if the saved baseDate on the server is earlier than actual today's calendar date
            if (data.baseDate && data.baseDate < todayStr && (yyyy >= 2026 && yyyy < 2030)) {
              console.log(`Auto-advancing stale server baseDate ${data.baseDate} to physical clock today: ${todayStr}`);
              finalBase = todayStr;
              finalMonth = `${yyyy}-${mm}`;
            }

            setBaseDate(finalBase);
            setSelectedMonth(finalMonth);
            if (data.excludedCarriers !== undefined && data.excludedCarriers !== null) setExcludedCarriers(data.excludedCarriers);
            if (data.carrierMappings !== undefined && data.carrierMappings !== null) setCarrierMappings(data.carrierMappings);
            
            // Sync mutated state back as server authority
            const updatedData = {
              ...data,
              baseDate: finalBase,
              selectedMonth: finalMonth
            };
            lastServerSyncString.current = serializeState(updatedData);
            initialLoaded.current = true;

            if (finalBase !== data.baseDate) {
              fetch('/api/data', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...data,
                  baseDate: finalBase,
                  selectedMonth: finalMonth,
                  isFreshDefault: false
                })
              }).catch(err => console.error("Auto-advance server mutation failed", err));
            }
          }
          setLastSyncTime(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        }
      } catch (err) {
        console.error("Error loading server database: ", err);
      } finally {
        setIsSyncing(false);
      }
    }
    
    loadInitialDatabase();

    // Background time pooling interval (5 seconds in milliseconds for real-time warehouse sync)
    const pollInterval = setInterval(async () => {
      try {
        const res = await fetch('/api/data');
        if (res.ok) {
          const data = await res.json();
          
          // Safeguard: do not overwrite active states if the user is typing fields to avoid focus loss
          const tag = document.activeElement?.tagName?.toLowerCase();
          const isTyping = tag === 'input' || tag === 'textarea';

          if (!isTyping) {
            const serverSerialized = serializeState(data);
            if (serverSerialized !== lastServerSyncString.current) {
              console.log("Server state changed! Updating local state from poll...");

              // Detect if any order is newly delayed on expedition (> 3 days in CD)
              const currentBaseDate = safeLocalStorage.getItem(STORAGE_KEY_BASEDATE) || '2026-06-08';
              const previousDelayedIds = new Set(
                pedidos
                  .filter(p => p.status === 'FATURADO' && !p.dataSaida)
                  .filter(p => getDaysCount(p.dataFaturamento, undefined, currentBaseDate) > 3)
                  .map(p => p.id)
              );

              const incomingPedidos = data.pedidos || [];
              const incomingBaseDate = data.baseDate || currentBaseDate;
              const incomingDelayed = incomingPedidos.filter((p: PedidoItem) => {
                if (p.status !== 'FATURADO' || p.dataSaida) return false;
                const dias = getDaysCount(p.dataFaturamento, undefined, incomingBaseDate);
                return dias > 3;
              });

              const brandNewDelayed = incomingDelayed.filter((p: PedidoItem) => !previousDelayedIds.has(p.id));

              // Trigger visual / sound optional alerts (making sure this is not the initial load)
              if (brandNewDelayed.length > 0 && lastServerSyncString.current !== "") {
                console.log("Brand new delay detected in background sync:", brandNewDelayed);
                triggerDelayedNotification(brandNewDelayed);
              }

              initialLoaded.current = false; // block trigger loop
              isUpdatingFromServer.current = true;
              if (data.pedidos) setPedidosBase(applyAutoDeliveryRules(data.pedidos));
              if (data.importLogs) setImportLogs(data.importLogs);
              if (data.alteracaoLogs) setAlteracaoLogs(data.alteracaoLogs);
              if (data.baseDate) setBaseDate(data.baseDate);
              if (data.selectedMonth) setSelectedMonth(data.selectedMonth);
              if (data.excludedCarriers) setExcludedCarriers(data.excludedCarriers);
              if (data.carrierMappings) setCarrierMappings(data.carrierMappings);
              
              lastServerSyncString.current = serverSerialized;
              initialLoaded.current = true; // allow syncing again
              setLastSyncTime(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          }
        }
      } catch (e) {
        console.warn("Real-time database sync poll offline/restruct (expected during rebuilds):", e);
      }
    }, 5000); // 5 seconds (5 * 1000) for instant multi-device replication

    return () => clearInterval(pollInterval);
  }, []);

  // Manual trigger to force synchronizing the entire database with the server
  const forceSyncNow = async () => {
    setIsSyncing(true);
    try {
      const res = await fetch('/api/data?force=true');
      if (res.ok) {
        const data = await res.json();
        initialLoaded.current = false;
        isUpdatingFromServer.current = true;
        if (data.pedidos !== undefined && data.pedidos !== null) setPedidosBase(applyAutoDeliveryRules(data.pedidos));
        if (data.importLogs !== undefined && data.importLogs !== null) setImportLogs(data.importLogs);
        if (data.alteracaoLogs !== undefined && data.alteracaoLogs !== null) setAlteracaoLogs(data.alteracaoLogs);
        if (data.baseDate !== undefined && data.baseDate !== null) setBaseDate(data.baseDate);
        if (data.selectedMonth !== undefined && data.selectedMonth !== null) setSelectedMonth(data.selectedMonth);
        if (data.excludedCarriers !== undefined && data.excludedCarriers !== null) setExcludedCarriers(data.excludedCarriers);
        if (data.carrierMappings !== undefined && data.carrierMappings !== null) setCarrierMappings(data.carrierMappings);
        
        lastServerSyncString.current = serializeState(data);
        initialLoaded.current = true;
        setLastSyncTime(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      }
    } catch (e) {
      console.error("Manual sync failed: ", e);
    } finally {
      setIsSyncing(false);
    }
  };

  // Post back state mutations to `/api/data` whenever any local state properties change
  useEffect(() => {
    if (!initialLoaded.current) return;

    // Check if current state matches the last saved state from server to prevent loopbacks
    const currentSerialized = serializeState({
      pedidos,
      importLogs,
      alteracaoLogs,
      baseDate,
      selectedMonth,
      excludedCarriers,
      carrierMappings
    });

    if (currentSerialized === lastServerSyncString.current) {
      console.log("Skipping server write because state matches last synchronizer state exactly.");
      return;
    }

    if (isUpdatingFromServer.current) {
      console.log("Skipping server write because state change was triggered by a server download.");
      isUpdatingFromServer.current = false;
      return;
    }

    const timer = setTimeout(async () => {
      try {
        console.log("Uploading direct user mutation to server...");
        lastServerSyncString.current = currentSerialized;

        await fetch('/api/data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pedidos,
            importLogs,
            alteracaoLogs,
            baseDate,
            selectedMonth,
            excludedCarriers,
            carrierMappings
          })
        });
      } catch (e) {
        console.error("Mutation sync to server database failed:", e);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [pedidos, importLogs, alteracaoLogs, baseDate, selectedMonth, excludedCarriers]);

  // Case-insensitive verification if a carrier name is inside excluded list
  const isCarrierExcluded = React.useCallback((carrierName?: any) => {
    if (!carrierName) return false;
    const nameNorm = String(carrierName).trim().toUpperCase();
    return excludedCarriers.some(c => String(c).trim().toUpperCase() === nameNorm);
  }, [excludedCarriers]);

  // Extract list of all unique months present in the orders data faturamento
  const uniqueMonths = React.useMemo(() => {
    const monthsSet = new Set<string>();
    
    // Always include current basedate month
    if (baseDate && typeof baseDate === 'string') {
      monthsSet.add(baseDate.slice(0, 7));
    }
    
    pedidos.forEach(p => {
      if (typeof p.dataFaturamento === 'string' && p.dataFaturamento.length >= 7) {
        monthsSet.add(p.dataFaturamento.slice(0, 7));
      }
    });
    
    return Array.from(monthsSet).sort((a, b) => b.localeCompare(a));
  }, [pedidos, baseDate]);

  // Filter orders dynamically based on selectedMonth
  const pedidosFiltrados = React.useMemo(() => {
    if (selectedMonth === 'ALL') return pedidos;
    return pedidos.filter(p => {
      // 1. Billed in the selected month
      if (typeof p.dataFaturamento === 'string' && p.dataFaturamento.startsWith(selectedMonth)) {
        return true;
      }
      // 2. Shipped in the selected month
      if (typeof p.dataSaida === 'string' && p.dataSaida.startsWith(selectedMonth)) {
        return true;
      }
      // 3. Currently active in the CD (has not left yet)
      if (!p.dataSaida) {
        return true;
      }
      // 4. Pending delivery from a previous month (shipped but not delivered yet)
      if (typeof p.dataSaida === 'string' && p.dataSaida && !p.dataEntrega) {
        const dispatchMonth = p.dataSaida.slice(0, 7);
        if (dispatchMonth < selectedMonth) {
          return true;
        }
      }
      return false;
    });
  }, [pedidos, selectedMonth]);

  // Clean subset of orders that excludes those belonging to a dropped carrier or marked as desistance, and filtered by month
  const pedidosAtivos = React.useMemo(() => {
    return pedidosFiltrados.filter(p => !isCarrierExcluded(p.transportadora) && !p.desistencia);
  }, [pedidosFiltrados, isCarrierExcluded]);

  // Helper to calculate days between two dates YYYY-MM-DD
  const calculateDays = React.useCallback((startStr: string, endStr: string): number => {
    if (!startStr || !endStr) return 0;
    const s = new Date(startStr + 'T12:00:00');
    const e = new Date(endStr + 'T12:00:00');
    const diff = e.getTime() - s.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    return isNaN(days) ? 0 : Math.max(0, days);
  }, []);

  const transitMetrics = React.useMemo(() => {
    // Only count orders that have been dispatched (has dataSaida)
    const auditados = pedidosAtivos.filter(p => p.dataSaida);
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

    emTransito.forEach(p => {
      const dias = calculateDays(p.dataSaida!, baseDate);
      if (dias <= 13) {
        transitoNoPrazo++;
      } else {
        transitoAtrasado++;
      }
    });

    const totalConcluidoAuditado = entregues.length;
    const taxaPontualidade = totalConcluidoAuditado 
      ? Math.round((entreguesNoPrazo / totalConcluidoAuditado) * 100) 
      : 100; // default to 100% when there are no deliveries yet to maintain clean metrics

    return {
      coletasAuditadas: auditados.length,
      entreguesNoPrazo,
      entregasEmAtraso: entreguesComAtraso,
      emTransitoOk: transitoNoPrazo,
      emTransitoAtrasado: transitoAtrasado,
      taxaPontualidade,
      auditadosList: auditados,
      entreguesList: entregues,
      emTransitoList: emTransito,
    };
  }, [pedidosAtivos, baseDate, calculateDays]);

  const totalCDList = React.useMemo(() => {
    const list = pedidosAtivos.filter(p => !p.dataSaida);
    
    return [...list].sort((a, b) => {
      let valA: any = '';
      let valB: any = '';

      if (totalCDSortField === 'pedido') {
        valA = String(a.pedido || '');
        valB = String(b.pedido || '');
        return totalCDSortDirection === 'asc'
          ? valA.localeCompare(valB, undefined, { numeric: true })
          : valB.localeCompare(valA, undefined, { numeric: true });
      } else if (totalCDSortField === 'cliente') {
        valA = String(a.cliente || '').toLowerCase();
        valB = String(b.cliente || '').toLowerCase();
      } else if (totalCDSortField === 'cidade') {
        valA = String(a.cidade || '').toLowerCase();
        valB = String(b.cidade || '').toLowerCase();
      } else if (totalCDSortField === 'nf') {
        valA = String(a.nf || '');
        valB = String(b.nf || '');
        return totalCDSortDirection === 'asc'
          ? valA.localeCompare(valB, undefined, { numeric: true })
          : valB.localeCompare(valA, undefined, { numeric: true });
      } else if (totalCDSortField === 'tipo') {
        valA = a.nf ? 'EXPEDIR' : 'FATURAR';
        valB = b.nf ? 'EXPEDIR' : 'FATURAR';
      } else if (totalCDSortField === 'tempo') {
        valA = a.dataFaturamento ? getDaysCount(a.dataFaturamento, undefined, baseDate) : 0;
        valB = b.dataFaturamento ? getDaysCount(b.dataFaturamento, undefined, baseDate) : 0;
        return totalCDSortDirection === 'asc' ? valA - valB : valB - valA;
      }

      if (valA < valB) return totalCDSortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return totalCDSortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [pedidosAtivos, totalCDSortField, totalCDSortDirection, baseDate]);

  // Method to export the list of active orders in CD as a CSV file
  const handleExportCDListCsv = () => {
    const headers = [
      'Pedido',
      'Nota Fiscal (NF)',
      'Data Faturamento',
      'Cliente',
      'Cidade',
      'UF',
      'Valor NF',
      'Transportadora',
      'Ordem Carga',
      'Data Saida',
      'CTRC',
      'Data Entrega',
      'Status',
      'Substatus',
      'Dias no CD'
    ].join(';');

    const rows = totalCDList.map(p => {
      const tempoCD = p.dataFaturamento ? getDaysCount(p.dataFaturamento, undefined, baseDate) : 0;
      return [
        p.pedido || '',
        p.nf || '',
        p.dataFaturamento || '',
        p.cliente || '',
        p.cidade || '',
        p.uf || '',
        p.valorNf !== undefined ? String(p.valorNf) : '',
        p.transportadora || '',
        p.ordemCarga || '',
        p.dataSaida || '',
        p.ctrc || '',
        p.dataEntrega || '',
        p.status || '',
        p.substatus || '',
        tempoCD
      ].map(val => {
        const cleanVal = String(val).replace(/;/g, ',');
        return `"${cleanVal}"`;
      }).join(';');
    });

    const csvContent = '\uFEFF' + [headers, ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Carteira_Geral_CD_${baseDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const faturarList = React.useMemo(() => {
    const list = pedidosAtivos.filter(p => !p.nf && !p.dataSaida);
    
    return [...list].sort((a, b) => {
      let valA: any = '';
      let valB: any = '';

      if (faturarSortField === 'pedido') {
        valA = String(a.pedido || '');
        valB = String(b.pedido || '');
        return faturarSortDirection === 'asc'
          ? valA.localeCompare(valB, undefined, { numeric: true })
          : valB.localeCompare(valA, undefined, { numeric: true });
      } else if (faturarSortField === 'cliente') {
        valA = String(a.cliente || '').toLowerCase();
        valB = String(b.cliente || '').toLowerCase();
      } else if (faturarSortField === 'cidade') {
        valA = String(a.cidade || '').toLowerCase();
        valB = String(b.cidade || '').toLowerCase();
      } else if (faturarSortField === 'valor') {
        valA = Number(a.valorNf || 0);
        valB = Number(b.valorNf || 0);
        return faturarSortDirection === 'asc' ? valA - valB : valB - valA;
      }

      if (valA < valB) return faturarSortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return faturarSortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [pedidosAtivos, faturarSortField, faturarSortDirection]);

  const expedirList = React.useMemo(() => {
    const list = pedidosAtivos.filter(p => p.nf && !p.dataSaida);
    
    return [...list].sort((a, b) => {
      let valA: any = '';
      let valB: any = '';

      if (expedirSortField === 'pedido') {
        valA = String(a.pedido || '');
        valB = String(b.pedido || '');
        return expedirSortDirection === 'asc'
          ? valA.localeCompare(valB, undefined, { numeric: true })
          : valB.localeCompare(valA, undefined, { numeric: true });
      } else if (expedirSortField === 'cliente') {
        valA = String(a.cliente || '').toLowerCase();
        valB = String(b.cliente || '').toLowerCase();
      } else if (expedirSortField === 'cidade') {
        valA = String(a.cidade || '').toLowerCase();
        valB = String(b.cidade || '').toLowerCase();
      } else if (expedirSortField === 'nf') {
        valA = String(a.nf || '');
        valB = String(b.nf || '');
        return expedirSortDirection === 'asc'
          ? valA.localeCompare(valB, undefined, { numeric: true })
          : valB.localeCompare(valA, undefined, { numeric: true });
      } else if (expedirSortField === 'tempo') {
        valA = a.dataFaturamento ? getDaysCount(a.dataFaturamento, undefined, baseDate) : 0;
        valB = b.dataFaturamento ? getDaysCount(b.dataFaturamento, undefined, baseDate) : 0;
        return expedirSortDirection === 'asc' ? valA - valB : valB - valA;
      } else if (expedirSortField === 'valor') {
        valA = Number(a.valorNf || 0);
        valB = Number(b.valorNf || 0);
        return expedirSortDirection === 'asc' ? valA - valB : valB - valA;
      }

      if (valA < valB) return expedirSortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return expedirSortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [pedidosAtivos, expedirSortField, expedirSortDirection, baseDate]);

  const handleExportFaturarListCsv = () => {
    const headers = [
      'Pedido',
      'Cliente',
      'Cidade',
      'UF',
      'Valor NF',
      'Status',
      'Substatus'
    ].join(';');

    const rows = faturarList.map(p => {
      return [
        p.pedido || '',
        p.cliente || '',
        p.cidade || '',
        p.uf || '',
        p.valorNf !== undefined ? String(p.valorNf) : '',
        p.status || '',
        p.substatus || ''
      ].map(val => {
        const cleanVal = String(val).replace(/;/g, ',');
        return `"${cleanVal}"`;
      }).join(';');
    });

    const csvContent = '\uFEFF' + [headers, ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Pedidos_A_Faturar_${baseDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportExpedirListCsv = () => {
    const headers = [
      'Pedido',
      'Nota Fiscal (NF)',
      'Data Faturamento',
      'Cliente',
      'Cidade',
      'UF',
      'Valor NF',
      'Transportadora',
      'Status',
      'Substatus',
      'Dias no CD'
    ].join(';');

    const rows = expedirList.map(p => {
      const tempoCD = p.dataFaturamento ? getDaysCount(p.dataFaturamento, undefined, baseDate) : 0;
      return [
        p.pedido || '',
        p.nf || '',
        p.dataFaturamento || '',
        p.cliente || '',
        p.cidade || '',
        p.uf || '',
        p.valorNf !== undefined ? String(p.valorNf) : '',
        p.transportadora || '',
        p.status || '',
        p.substatus || '',
        tempoCD
      ].map(val => {
        const cleanVal = String(val).replace(/;/g, ',');
        return `"${cleanVal}"`;
      }).join(';');
    });

    const csvContent = '\uFEFF' + [headers, ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Pedidos_A_Expedir_${baseDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Method to insert a modification log entry
  const addSystemLog = (pedidoId: string, campo: string, vAnterior: string, vNovo: string) => {
    const mutation: AlteracaoLog = {
      id: `alt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      pedido: pedidoId,
      campo: campo,
      valorAnterior: vAnterior,
      valorNovo: vNovo,
      usuario: "Sistema PCP"
    };
    setAlteracaoLogs(prev => [mutation, ...prev]);
  };

  // Factory reset back to initial mock values
  const handleResetToFactory = () => {
    setShowResetConfirm(true);
  };

  const executeResetToFactory = () => {
    setPedidos(INITIAL_PEDIDOS);
    setImportLogs(INITIAL_IMPORT_LOGS);
    setAlteracaoLogs(INITIAL_ALTERACAO_LOGS);
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;
    setBaseDate((yyyy >= 2026 && yyyy < 2030) ? todayStr : '2026-06-08');
    setSelectedMonth('2026-06');
    safeLocalStorage.removeItem(STORAGE_KEY_PEDIDOS);
    safeLocalStorage.removeItem(STORAGE_KEY_IMPORTS);
    safeLocalStorage.removeItem(STORAGE_KEY_MUTATIONS);
    safeLocalStorage.removeItem(STORAGE_KEY_BASEDATE);
    safeLocalStorage.removeItem(STORAGE_KEY_SELECTED_MONTH);
    setShowResetConfirm(false);
  };

  // Completely wipe state for custom production use
  const handleWipeData = () => {
    setShowWipeConfirm(true);
  };

  const executeWipeData = async () => {
    safeLocalStorage.setItem(STORAGE_KEY_PEDIDOS, JSON.stringify([]));
    safeLocalStorage.setItem(STORAGE_KEY_IMPORTS, JSON.stringify([]));
    safeLocalStorage.setItem(STORAGE_KEY_MUTATIONS, JSON.stringify([]));
    setPedidos([]);
    setImportLogs([]);
    setAlteracaoLogs([]);
    setShowWipeConfirm(false);

    // Hard wipe server database instantly
    try {
      await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pedidos: [],
          importLogs: [],
          alteracaoLogs: [],
          baseDate,
          selectedMonth,
          excludedCarriers
        })
      });
    } catch (e) {
      console.error("Instant clean server sync failed: ", e);
    }
  };

  return (
    <div className="min-h-screen bg-[#050506] text-zinc-100 flex flex-col md:flex-row font-sans selection:bg-[#cba358] selection:text-zinc-950">
      
      {/* Mobile Top Navigation Header */}
      <div className="md:hidden sticky top-0 z-35 bg-[#0a0a0c] border-b border-zinc-800 p-4 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-2">
          <div className="bg-gradient-to-tr from-[#cba358] to-[#e5c583] p-1.5 rounded-lg text-zinc-950">
            <LayoutDashboard className="w-4 h-4 font-black" />
          </div>
          <div>
            <span className="font-extrabold text-[#e5c583] text-sm uppercase tracking-wider">PCP & EXPEDIÇÃO</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={forceSyncNow}
            disabled={isSyncing}
            className="p-2 text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
            title="Sincronizar Agora"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-gold' : 'text-zinc-400'}`} />
          </button>
          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-2 text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
            title="Abrir Menu Alternativo"
          >
            {isSidebarOpen ? <X className="w-5 h-5 text-gold" /> : <Menu className="w-5 h-5 text-zinc-300" />}
          </button>
        </div>
      </div>

      {/* Elegant Sidebar View */}
      <aside className={`
        fixed inset-y-0 left-0 z-40 bg-[#08080a] flex flex-col transition-all duration-300 transform border-zinc-850
        ${isSidebarCollapsed 
          ? 'md:w-0 md:opacity-0 md:pointer-events-none md:overflow-hidden md:border-r-0 md:-translate-x-64' 
          : 'w-64 border-r md:w-64 md:opacity-100 md:pointer-events-auto md:static md:h-screen sticky md:top-0'
        }
        h-full shrink-0
        ${isSidebarOpen ? 'translate-x-0 w-64 border-r' : '-translate-x-full md:translate-x-0'}
      `}>
        {/* Sidebar Brand header card */}
        <div className="p-5 border-b border-zinc-850 flex items-center justify-between bg-zinc-950/20">
          <div className="flex items-center gap-2.5">
            <div className="bg-gradient-to-tr from-[#cba358] to-[#e5c583] p-1.5 rounded-lg text-zinc-950 shadow-lg shadow-gold/20 flex items-center justify-center">
              <ClipboardList className="w-4.5 h-4.5 font-bold" />
            </div>
            <div>
              <div className="flex items-center gap-1">
                <span className="text-xs font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-[#e5c583] via-[#cba358] to-[#b3893e]">
                  GESTÃO PCP
                </span>
                <span className="bg-gold/15 text-gold text-[8px] font-black tracking-widest px-1 py-0.5 rounded border border-gold/20">
                  PREMIUM
                </span>
              </div>
              <p className="text-[9px] text-zinc-500 font-bold uppercase tracking-widest">EXPEDIÇÃO DIÁRIA</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button 
              className="hidden md:flex p-1.5 text-zinc-500 hover:text-white rounded hover:bg-zinc-900 transition-colors cursor-pointer"
              onClick={toggleSidebarCollapse}
              title="Recolher Menu"
            >
              <ChevronsLeft className="w-4 h-4 text-zinc-400" />
            </button>
            <button className="md:hidden p-1 text-zinc-400 hover:text-white" onClick={() => setIsSidebarOpen(false)}>
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* List of side links */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto font-sans">
          {(() => {
            const countAtrasadosTransporte = pedidos.filter(p => {
              if (!p.dataSaida) return false;
              const start = new Date(p.dataSaida + 'T12:00:00');
              const end = p.dataEntrega ? new Date(p.dataEntrega + 'T12:00:00') : new Date(baseDate + 'T12:00:00');
              const diffDays = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
              return !isNaN(diffDays) && diffDays > 13;
            }).length;

            return [
              { id: 'dashboard', label: 'Painel Geral Dashboard', icon: LayoutDashboard },
              { id: 'import-faturamento', label: 'Importar Faturamento', icon: Upload },
              { id: 'import-expedicao', label: 'Importar Expedição', icon: Truck },
              { id: 'prazos-entrega', label: 'Auditoria de Transportadora', icon: Calendar, count: countAtrasadosTransporte },
              { id: 'ai-diagnostico', label: 'Consultor IA de SLA', icon: Brain },
              { id: 'pedidos', label: 'Lista de Pedidos', icon: ClipboardList, count: pedidos.length },
              { id: 'alertas', label: 'Alarmes & Ociosidade', icon: Bell, count: pedidos.filter(p => p.status !== 'CONCLUÍDO' && p.nf).length },
              { id: 'relatorios', label: 'Relatórios Estatísticos', icon: BarChart3 },
              { id: 'configuracoes', label: 'Configurações', icon: Settings },
            ];
          })().map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id as any);
                  setForceAtrasadoFleg(false);
                  setIsSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold transition-all text-left cursor-pointer ${
                  isActive 
                    ? 'bg-zinc-900 border-l-2 border-gold text-gold font-extrabold shadow-sm shadow-black/45 shadow' 
                    : 'text-zinc-400 hover:bg-zinc-900/40 hover:text-zinc-200'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-gold font-black' : 'text-zinc-500'}`} />
                  <span>{item.label}</span>
                </div>
                {item.count !== undefined && item.count > 0 && (
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono shrink-0 ${
                    item.id === 'prazos-entrega' ? 'bg-rose-500/15 text-rose-455 text-rose-400 border border-rose-500/10' :
                    isActive ? 'bg-gold/15 text-gold border border-gold/10' : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                  }`}>
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Semaforos / Indicator color status explanation */}
        <div className="border-t border-zinc-850 p-4 bg-[#070709] shrink-0">
          <h4 className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-2.5">Indicador de Prazos</h4>
          <div className="space-y-1.5 text-[10px] font-medium text-zinc-400">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 block shrink-0 border border-emerald-950"></span>
              <span>No Prazo (Até 1 dia CD)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-yellow-500 block shrink-0 border border-yellow-950"></span>
              <span>Atenção (2 dias CD)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-500 block shrink-0 border border-orange-950"></span>
              <span>Expedir Hoje (3 dias CD)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-400 block shrink-0 border border-red-950"></span>
              <span>Atrasado (&gt; 3 dias CD)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#cba358] block shrink-0 border border-[#b3893e]"></span>
              <span>SLA Carrier (Limite 13 dias)</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main viewport with active content screen views */}
      <div className="flex-1 flex flex-col min-w-0">
        
        {/* Top Active tab tracking strip */}
        <header className="hidden md:flex bg-[#0a0a0c]/50 border-b border-zinc-850 px-8 py-4 items-center justify-between">
          <div className="flex items-center gap-3 text-zinc-400 text-xs">
            <button
              onClick={toggleSidebarCollapse}
              className="p-1.5 text-zinc-400 hover:text-gold bg-zinc-900 border border-zinc-800 hover:border-[#cba358]/40 rounded-lg cursor-pointer transition-all flex items-center justify-center font-sans font-bold"
              title={isSidebarCollapsed ? "Expandir Menu" : "Recolher Menu"}
            >
              {isSidebarCollapsed ? (
                <ChevronsRight className="w-4 h-4 text-gold animate-pulse" />
              ) : (
                <ChevronsLeft className="w-4 h-4 text-zinc-400" />
              )}
            </button>
            <div className="flex items-center gap-2">
              <span>Visão Ativa:</span>
              <span className="font-extrabold text-gold tracking-widest uppercase bg-gold/10 px-2.5 py-0.5 rounded text-[10px] border border-gold/15 font-mono">
                {activeTab === 'dashboard' ? 'Painel Executivo Dashboard' :
                 activeTab === 'import-faturamento' ? 'Faturamento CSV' :
                 activeTab === 'import-expedicao' ? 'Expedição CSV/XLSX' :
                 activeTab === 'prazos-entrega' ? 'Auditoria de Transportadora' :
                 activeTab === 'ai-diagnostico' ? 'Consultor IA de SLA & Diagnósticos' :
                 activeTab === 'pedidos' ? 'Gestão de Pedidos' :
                 activeTab === 'alertas' ? 'Alertas e Direção CD' :
                 activeTab === 'relatorios' ? 'Relatórios Financeiros / Auditoria' : 'Configurações'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono">
            {/* Elegant Zoom option to customize view scale */}
            <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-850 rounded px-2 py-1 font-sans text-xs">
              <span className="text-zinc-500 font-bold uppercase text-[9px] mr-1 hidden sm:inline">Zoom:</span>
              <button
                onClick={() => changeZoomLevel(zoomLevel - 5)}
                className="hover:text-gold text-zinc-400 font-black px-1.5 py-0.5 cursor-pointer text-xs leading-none"
                title="Diminuir Escala (Zoom Out)"
              >
                -
              </button>
              <select
                value={zoomLevel}
                onChange={(e) => changeZoomLevel(Number(e.target.value))}
                className="bg-transparent border-none text-zinc-200 font-extrabold focus:outline-none focus:ring-0 cursor-pointer text-xs p-0 w-12 text-center"
              >
                <option value={100} className="bg-zinc-950 text-zinc-350">100%</option>
                <option value={95} className="bg-zinc-950 text-zinc-350">95%</option>
                <option value={90} className="bg-zinc-950 text-zinc-350">90%</option>
                <option value={85} className="bg-zinc-950 text-zinc-350">85%</option>
                <option value={80} className="bg-zinc-950 text-zinc-350">80%</option>
                <option value={75} className="bg-zinc-950 text-zinc-350">75%</option>
                <option value={70} className="bg-zinc-950 text-zinc-350">70%</option>
                <option value={60} className="bg-zinc-950 text-zinc-350">60%</option>
                <option value={50} className="bg-zinc-950 text-zinc-350">50%</option>
              </select>
              <button
                onClick={() => changeZoomLevel(zoomLevel + 5)}
                className="hover:text-gold text-zinc-400 font-black px-1.5 py-0.5 cursor-pointer text-xs leading-none"
                title="Aumentar Escala (Zoom In)"
              >
                +
              </button>
            </div>

            {lastSyncTime && (
              <span className="text-zinc-500 text-[10px] hidden lg:inline">Sincronizado: {lastSyncTime}</span>
            )}
            <button
              onClick={forceSyncNow}
              disabled={isSyncing}
              className="flex items-center gap-1.5 px-3 py-1 bg-zinc-900 border border-zinc-800 hover:border-gold/40 hover:text-gold rounded text-[11px] font-sans font-bold transition-all disabled:opacity-50 cursor-pointer text-zinc-300"
              title="Sincronizar dados em tempo real com o servidor de forma instantânea"
            >
              <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin text-gold' : 'text-zinc-400'}`} />
              Sincronizar Agora
            </button>
            <span className="text-zinc-500 font-bold">CONTROLADORIA PREMIUM</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse shrink-0"></span>
            <span className="text-emerald-400 font-bold">CONECTADO</span>
          </div>
        </header>

        {/* View Layout container */}
        <main className="flex-1 p-3 sm:p-5 space-y-4" style={{ zoom: `${zoomLevel}%` } as React.CSSProperties}>
          
          {/* Unified Reference Month Filter Bar */}
          <div className="bg-zinc-950/60 border border-zinc-900/80 rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-4 shadow-xl backdrop-blur-md">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-gold/10 text-[#cba358] rounded-lg border border-gold/15">
                <Calendar className="w-5 h-5 text-gold" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-black uppercase text-zinc-300 tracking-wider">Período de Referência</h3>
                  <span className="bg-gold/15 text-[#cba358] text-[8px] font-black tracking-wider px-1.5 py-0.5 rounded uppercase border border-gold/20 font-mono">
                    Filtro Geral
                  </span>
                </div>
                <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wide mt-0.5 animate-fade-in">
                  Visualizando: <span className="text-[#e5c583] font-extrabold">{selectedMonth === 'ALL' ? 'TODOS OS MESES' : formatMonthLabel(selectedMonth)}</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3.5 w-full md:w-auto">
              <button
                onClick={() => setSelectedMonth('ALL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  selectedMonth === 'ALL'
                    ? 'bg-gold/15 text-gold border border-gold/30 font-extrabold'
                    : 'bg-zinc-950/40 text-zinc-400 border border-zinc-800/60 hover:bg-zinc-900/50 hover:text-zinc-200'
                }`}
              >
                Todos os Meses
              </button>
              
              <button
                onClick={() => setSelectedMonth(baseDate.slice(0, 7))}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  selectedMonth === baseDate.slice(0, 7)
                    ? 'bg-gold/15 text-gold border border-gold/30 font-extrabold'
                    : 'bg-zinc-950/40 text-zinc-400 border border-zinc-800/60 hover:bg-zinc-900/50 hover:text-zinc-200'
                }`}
              >
                Mês Base ({baseDate.slice(5, 7)}/{baseDate.slice(0, 4)})
              </button>

              <div className="flex items-center gap-2 bg-zinc-950/65 border border-zinc-850 rounded-lg px-2.5 py-1.5 focus-within:border-gold/45 transition-colors">
                <Calendar className="w-3.5 h-3.5 text-gold shrink-0" />
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mr-1">Hoje (Simulação):</span>
                <input
                  type="date"
                  value={baseDate}
                  onChange={(e) => setBaseDate(e.target.value)}
                  className="bg-transparent border-none text-xs font-bold font-sans text-gold focus:outline-none focus:ring-0 cursor-pointer"
                />
              </div>

              <div className="flex items-center gap-2 bg-zinc-950/65 border border-zinc-850 rounded-lg px-2.5 py-1.5 min-w-[180px] focus-within:border-gold/45 transition-colors">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mr-1">Filtrar:</span>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-transparent border-none text-xs font-bold font-sans text-zinc-200 focus:outline-none focus:ring-0 cursor-pointer w-full"
                >
                  <option value="ALL" className="bg-zinc-950 text-zinc-350 font-sans font-bold">Todos os Meses</option>
                  {uniqueMonths.map(ym => (
                    <option key={ym} value={ym} className="bg-zinc-950 text-gold font-sans font-bold">
                      {formatMonthLabel(ym)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Active Navigation Screen Render Router */}
          {activeTab === 'dashboard' && (
            <>
              {/* Dynamic notification and state trigger base */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-zinc-900/40 border border-zinc-800/80 p-4 rounded-xl text-xs font-sans">
                <div className="flex gap-2.5">
                  <div className="p-1.5 bg-gold/10 rounded-lg text-gold shrink-0">
                    <HelpCircle className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-zinc-250">Visão Geral PCP & CD:</span>
                    <p className="text-zinc-400 mt-0.5 leading-snug">
                      Veja abaixo o percentual de ociosidade, faturamento médio e rankings do pátio logístico calculados para a data ativa.
                    </p>
                  </div>
                </div>
                <span className="bg-zinc-850/80 text-zinc-400 font-mono px-2 py-1 rounded text-[10px] uppercase shrink-0 font-bold border border-zinc-800/60 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block"></span>
                  Data Ativa: {baseDate}
                </span>
              </div>

              {/* KPICards Component */}
              <KPICards 
                pedidos={pedidosAtivos} 
                baseDate={baseDate} 
                onDelayedClick={() => {
                  setForceAtrasadoFleg(false);
                  setForceStatusFilter('TODOS');
                  setShowDelayedModal(true);
                }} 
                onFaturarClick={() => {
                  setForceAtrasadoFleg(false);
                  setForceStatusFilter('TODOS');
                  setShowFaturarModal(true);
                }}
                onExpedirClick={() => {
                  setForceAtrasadoFleg(false);
                  setForceStatusFilter('TODOS');
                  setShowExpedirModal(true);
                }}
                onTotalCDClick={() => {
                  setShowTotalCDModal(true);
                }}
                onTotalExpedidoClick={() => {
                  setShowTotalExpedidoModal(true);
                }}
              />

              {/* Transit Audit and SLA Section */}
              <div className="mt-2 mb-2 p-1 bg-zinc-950/20 border border-zinc-900/60 rounded-xl">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                  
                  {/* Card 1: COLETAS AUDITADAS */}
                  <div id="kpi-coletas-auditadas" className="relative group overflow-hidden rounded-xl glass-panel p-4 border border-zinc-900 bg-zinc-950/50">
                    <div className="absolute top-0 right-0 w-16 h-16 bg-zinc-500/5 rounded-full blur-xl"></div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-black text-zinc-400 tracking-wider uppercase">COLETAS AUDITADAS</span>
                      <div className="p-1.5 bg-zinc-900 rounded-lg text-zinc-400 border border-zinc-800/80">
                        <Clock className="w-3.5 h-3.5" />
                      </div>
                    </div>
                    <div className="flex items-baseline mt-2">
                      <span className="text-3xl font-black text-zinc-100 tracking-tight font-sans">{transitMetrics.coletasAuditadas}</span>
                    </div>
                    <p className="text-[10px] text-zinc-500 mt-2 leading-tight">Pedidos com saída registrada no CD.</p>
                  </div>

                  {/* Card 2: ENTREGUES NO PRAZO */}
                  <div id="kpi-entregues-prazo" className="relative group overflow-hidden rounded-xl glass-panel p-4 border border-zinc-900 bg-zinc-950/50">
                    <div className="absolute top-0 right-0 w-16 h-16 bg-emerald-500/5 rounded-full blur-xl"></div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-black text-emerald-400/90 tracking-wider uppercase">ENTREGUES NO PRAZO</span>
                      <div className="p-1.5 bg-emerald-950/10 text-emerald-400 rounded-lg border border-emerald-900/10">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </div>
                    </div>
                    <div className="flex items-baseline mt-2">
                      <span className="text-3xl font-black text-emerald-450 text-emerald-400 tracking-style font-sans">{transitMetrics.entreguesNoPrazo}</span>
                    </div>
                    <p className="text-[10px] text-zinc-500 mt-2 leading-tight">≤ 13 dias para entregar.</p>
                  </div>

                   {/* Card 3: ENTREGAS FORA DO PRAZO */}
                  <button 
                    id="kpi-entregas-atraso"
                    onClick={() => setShowCompletedDelayedModal(true)}
                    className="relative group overflow-hidden rounded-xl glass-panel p-4 border border-rose-950/50 hover:border-rose-500/40 bg-zinc-950/50 hover:bg-zinc-900/60 text-left transition-all duration-300 cursor-pointer shadow-sm hover:shadow-rose-950/10 group-all select-none"
                    title="Clique para ver detalhes das entregas fora do prazo"
                  >
                    <div className="absolute top-0 right-0 w-16 h-16 bg-rose-500/5 rounded-full blur-xl group-hover:bg-rose-500/10 transition-colors"></div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-black text-rose-400/90 tracking-wider uppercase">ENTREGAS FORA DO PRAZO</span>
                      <div className="p-1.5 bg-rose-955/10 text-rose-500 rounded-lg border border-rose-900/10">
                        <AlertCircle className="w-3.5 h-3.5" />
                      </div>
                    </div>
                    <div className="flex items-baseline mt-2 gap-1.5">
                      <span className="text-3xl font-black text-rose-455 text-rose-500 tracking-style font-sans">{transitMetrics.entregasEmAtraso}</span>
                      <span className="text-[8px] bg-rose-950/60 border border-rose-800/40 text-rose-400 px-1 py-0.5 rounded uppercase tracking-wider font-extrabold opacity-0 group-hover:opacity-100 transition-opacity">Ver lista</span>
                    </div>
                    <p className="text-[10px] text-zinc-500 mt-2 leading-tight">Excederam o SLA de 13 dias corridos.</p>
                  </button>

                  {/* Card 4: EM TRÂNSITO (OK) */}
                  <button 
                    id="kpi-em-transito-ok"
                    onClick={() => setShowTransitModal(true)}
                    className="relative group overflow-hidden rounded-xl glass-panel p-4 border border-[#0d5c75]/40 hover:border-cyan-500/40 bg-zinc-950/50 hover:bg-zinc-900/60 text-left transition-all duration-300 cursor-pointer shadow-sm hover:shadow-cyan-950/10 group-all select-none"
                    title="Clique para ver detalhes dos pedidos em trânsito no prazo"
                  >
                    <div className="absolute top-0 right-0 w-16 h-16 bg-cyan-500/5 rounded-full blur-xl group-hover:bg-cyan-500/10 transition-colors"></div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-black text-cyan-400 tracking-wider uppercase">EM TRÂNSITO (OK)</span>
                      <div className="p-1.5 bg-cyan-950/10 text-cyan-455 rounded-lg border border-cyan-900/10">
                        <Truck className="w-3.5 h-3.5" />
                      </div>
                    </div>
                    <div className="flex items-baseline mt-2 gap-1.5">
                      <span className="text-3xl font-black text-cyan-400 tracking-style font-sans">{transitMetrics.emTransitoOk}</span>
                      <span className="text-[8px] bg-cyan-950/60 border border-cyan-800/40 text-cyan-400 px-1 py-0.5 rounded uppercase tracking-wider font-extrabold opacity-0 group-hover:opacity-100 transition-opacity">Ver lista</span>
                    </div>
                    <p className="text-[10px] text-zinc-500 mt-2 leading-tight">Em trânsito com tempo ≤ 13d.</p>
                  </button>

                  {/* Card 5: EM TRÂNSITO ATRASADO */}
                  <button 
                    id="kpi-em-transito-atrasado"
                    onClick={() => setShowTransitDelayedModal(true)}
                    className="relative group overflow-hidden rounded-xl glass-panel p-4 border border-[#78350f]/50 hover:border-amber-500/40 bg-zinc-950/50 hover:bg-zinc-900/60 text-left transition-all duration-300 cursor-pointer shadow-sm hover:shadow-amber-955/10 group-all select-none"
                    title="Clique para ver detalhes dos pedidos em trânsito atrasado"
                  >
                    <div className="absolute top-0 right-0 w-16 h-16 bg-amber-500/5 rounded-full blur-xl group-hover:bg-amber-500/10 transition-colors"></div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-black text-amber-500 tracking-wider uppercase">EM TRÂNSITO ATRASADO</span>
                      <div className="p-1.5 bg-amber-955/10 text-amber-500 rounded-lg border border-amber-900/10">
                        <AlertTriangle className="w-3.5 h-3.5" />
                      </div>
                    </div>
                    <div className="flex items-baseline mt-2 gap-1.5">
                      <span className="text-3xl font-black text-amber-500 tracking-style font-sans">{transitMetrics.emTransitoAtrasado}</span>
                      <span className="text-[8px] bg-amber-950/60 border border-amber-800/40 text-amber-500 px-1 py-0.5 rounded uppercase tracking-wider font-extrabold opacity-0 group-hover:opacity-100 transition-opacity">Ver lista</span>
                    </div>
                    <p className="text-[10px] text-zinc-500 mt-2 leading-tight">Ainda sem entrega, com &gt; 13d do CD.</p>
                  </button>

                  {/* Card 6: PONTUALIDADE GERAL (SLA) */}
                  <div id="kpi-pontualidade-geral" className="relative group overflow-hidden rounded-xl glass-panel p-4 border border-zinc-900 bg-zinc-950/50">
                    <div className="absolute top-0 right-0 w-16 h-16 bg-emerald-500/5 rounded-full blur-xl"></div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-black text-emerald-400 tracking-wider uppercase">PONTUALIDADE GERAL (SLA)</span>
                      <div className="p-1.5 bg-emerald-950/10 text-emerald-400 rounded-lg border border-emerald-900/10">
                        <TrendingUp className="w-3.5 h-3.5" />
                      </div>
                    </div>
                    <div className="flex items-baseline mt-2 gap-1">
                      <span className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-tr from-emerald-400 to-teal-400 tracking-tight font-sans">
                        {transitMetrics.taxaPontualidade}%
                      </span>
                      <span className="text-[8px] text-zinc-500 font-bold uppercase tracking-wider font-mono">OTIF SLA</span>
                    </div>
                    <div className="w-full bg-zinc-900 border border-zinc-850 rounded-full h-1.5 overflow-hidden mt-2.5">
                      <div className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full rounded-full" style={{ width: `${transitMetrics.taxaPontualidade}%` }}></div>
                    </div>
                    <p className="text-[10px] text-zinc-500 mt-2 leading-tight">Total matched entregues no prazo.</p>
                  </div>
                  
                </div>
              </div>

              {/* Resumo executivo mensal */}
              <ExecutiveSummary pedidos={pedidosAtivos} baseDate={baseDate} selectedMonth={selectedMonth} onAtrasadosClick={() => setShowDelayedModal(true)} onExpedirHojeClick={() => setShowExpedirHojeModal(true)} />

              {/* Visual control charts */}
              <ChartsSection pedidos={pedidosAtivos} baseDate={baseDate} />
            </>
          )}

          {activeTab === 'import-faturamento' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-black text-transparent bg-clip-text bg-gradient-to-r from-[#e5c583] to-[#cba358] uppercase tracking-wider font-sans">Faturamento Premium</h2>
                <p className="text-xs text-zinc-500 font-sans">Módulo exclusivo para leitura e carregamento das planilhas ou arquivos de faturamento comercial.</p>
              </div>

              <ImportPanel
                pedidos={pedidos}
                setPedidos={setPedidos}
                importLogs={importLogs}
                setImportLogs={setImportLogs}
                alteracaoLogs={alteracaoLogs}
                setAlteracaoLogs={setAlteracaoLogs}
                addSystemLog={addSystemLog}
                focusModule="FATURAMENTO"
                excludedCarriers={excludedCarriers}
                carrierMappings={carrierMappings}
              />
            </div>
          )}

          {activeTab === 'import-expedicao' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-black text-[#e5c583] uppercase tracking-wider font-sans">Expedição / CD Logístico</h2>
                <p className="text-xs text-zinc-500 font-sans">Faça o upload do faturamento de expedição, conferindo a liberação das ordens de cargas e despache imediato.</p>
              </div>

              <ImportPanel
                pedidos={pedidos}
                setPedidos={setPedidos}
                importLogs={importLogs}
                setImportLogs={setImportLogs}
                alteracaoLogs={alteracaoLogs}
                setAlteracaoLogs={setAlteracaoLogs}
                addSystemLog={addSystemLog}
                focusModule="EXPEDIÇÃO"
                excludedCarriers={excludedCarriers}
                carrierMappings={carrierMappings}
              />
            </div>
          )}

          {activeTab === 'prazos-entrega' && (
            <TransportAuditDashboard
              pedidos={pedidos}
              selectedMonth={selectedMonth}
              setPedidos={setPedidos}
              baseDate={baseDate}
              addSystemLog={addSystemLog}
              excludedCarriers={excludedCarriers}
              setExcludedCarriers={setExcludedCarriers}
              carrierMappings={carrierMappings}
              setCarrierMappings={setCarrierMappings}
            />
          )}

          {activeTab === 'ai-diagnostico' && (
            <AiSlaAdvisor
              pedidos={pedidos}
              baseDate={baseDate}
            />
          )}

          {activeTab === 'pedidos' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-black text-[#e5c583] uppercase tracking-wider font-sans">Mesa de Operações de Pedidos</h2>
                <p className="text-xs text-zinc-500 font-sans">Filtre, edite e acompanhe os pedidos faturados. Modifique valores ou datas usando gatilhos manuais diretos.</p>
              </div>

              <PedidosTable
                pedidos={pedidosFiltrados}
                setPedidos={setPedidos}
                baseDate={baseDate}
                addSystemLog={addSystemLog}
                excludedCarriers={excludedCarriers}
                initialFilterAtrasadoExpedir={forceAtrasadoFleg}
                initialFilterStatus={forceStatusFilter}
                initialFilterPedido={forcePedidoFilter}
                carrierMappings={carrierMappings}
              />
            </div>
          )}

          {activeTab === 'alertas' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-black text-[#e5c583] uppercase tracking-wider font-sans">Central de Alertas & Gargalos</h2>
                <p className="text-xs text-zinc-500 font-sans">Sinalização de ociosidade operacional e semáforos de atraso no desembaraço.</p>
              </div>

              <OperationalAlerts pedidos={pedidosAtivos} baseDate={baseDate} />
              <DelayRankings pedidos={pedidosAtivos} baseDate={baseDate} />
            </div>
          )}

          {activeTab === 'relatorios' && (
            <div className="space-y-6 font-sans">
              <div>
                <h2 className="text-lg font-black text-[#e5c583] uppercase tracking-wider">Auditoria Analítica e Relatórios</h2>
                <p className="text-xs text-zinc-500">Estatísticas consolidadas mensais e auditoria completa de modificações realizadas no sistema.</p>
              </div>

              {/* Monthly totals summary */}
              <ExecutiveSummary pedidos={pedidosAtivos} baseDate={baseDate} selectedMonth={selectedMonth} onAtrasadosClick={() => setShowDelayedModal(true)} onExpedirHojeClick={() => setShowExpedirHojeModal(true)} />

              {/* Monthly charts */}
              <ChartsSection pedidos={pedidosAtivos} baseDate={baseDate} />

              {/* System logs view */}
              <ImportPanel
                pedidos={pedidos}
                setPedidos={setPedidos}
                importLogs={importLogs}
                setImportLogs={setImportLogs}
                alteracaoLogs={alteracaoLogs}
                setAlteracaoLogs={setAlteracaoLogs}
                addSystemLog={addSystemLog}
                focusModule="TODOS"
                excludedCarriers={excludedCarriers}
              />
            </div>
          )}

          {activeTab === 'configuracoes' && (
            <div className="space-y-6 font-sans">
              <div>
                <h2 className="text-lg font-black text-[#e5c583] uppercase tracking-wider">Parâmetros de Sistema e Diagnóstico</h2>
                <p className="text-xs text-zinc-500">Painel de ferramentas avançadas do pátio logístico e simulador de data ativa.</p>
              </div>

              <div className="glass-panel rounded-xl p-6 border border-zinc-800/80 max-w-2xl space-y-6">
                <div>
                  <h3 className="font-bold text-xs uppercase text-zinc-300 tracking-wider mb-1 font-mono">1. Simulador de Data Operacional</h3>
                  <p className="text-[11px] text-zinc-400">Mude a Data Base para recalcular automaticamente prazos, semáforos, alertas e ociosidade.</p>
                </div>

                <div className="p-4 bg-zinc-950/20 border border-zinc-900 rounded-lg space-y-3">
                  <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 p-2.5 rounded-lg w-full sm:w-80">
                    <Calendar className="w-4 h-4 text-gold shrink-0" />
                    <input
                      type="date"
                      value={baseDate}
                      onChange={(e) => setBaseDate(e.target.value)}
                      className="bg-transparent border-none text-gold font-bold font-mono focus:outline-none w-full text-xs"
                    />
                  </div>
                </div>

                <div className="border-t border-zinc-800/50 pt-5">
                  <h3 className="font-bold text-xs uppercase text-zinc-300 tracking-wider mb-1 font-mono">2. Transportadoras Excluídas</h3>
                  <p className="text-[11px] text-zinc-400">Transportadoras excluídas que de fato não operam mais. Pedidos vinculados a elas serão escondidos das estatísticas do Dashboard.</p>
                </div>

                <div className="p-4 bg-zinc-950/20 border border-zinc-900 rounded-lg space-y-4">
                  {/* Form to manually add carrier name */}
                  <form onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const input = form.elements.namedItem('carrierName') as HTMLInputElement;
                    const val = input.value.trim();
                    if (val && !excludedCarriers.some(c => c.toUpperCase() === val.toUpperCase())) {
                      setExcludedCarriers([...excludedCarriers, val]);
                      input.value = '';
                    }
                  }} className="flex gap-2">
                    <input
                      name="carrierName"
                      type="text"
                      placeholder="Ex: TNT, BRASPRESS, CARRIER_EXCLUDE..."
                      className="bg-zinc-900 border border-zinc-800 p-2 rounded-lg text-zinc-200 text-xs focus:outline-none flex-1 focus:border-[#cba358]/30 font-bold"
                    />
                    <button type="submit" className="bg-[#cba358] hover:bg-[#e5c583] text-zinc-950 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer">
                      Excluir
                    </button>
                  </form>

                  {/* Excluded Tag list */}
                  {excludedCarriers.length === 0 ? (
                    <div className="text-[11px] text-zinc-500 italic">
                      Nenhuma transportadora excluída atualmente. Você também pode excluí-las no painel de Auditoria.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {excludedCarriers.map((carrier, idx) => (
                        <div key={idx} className="flex items-center gap-1.5 bg-red-950/20 border border-red-950/45 text-red-400 text-xs px-2.5 py-1 rounded-lg">
                          <span className="font-extrabold font-mono tracking-wide uppercase">{carrier}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setExcludedCarriers(excludedCarriers.filter(c => c !== carrier));
                            }}
                            className="bg-red-900/30 text-red-300 hover:text-white px-1 ml-1 rounded text-[10px] font-black cursor-pointer"
                            title="Restaurar transportadora"
                          >
                            X
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-zinc-800/50 pt-5">
                  <h3 className="font-bold text-xs uppercase text-zinc-300 tracking-wider mb-1 font-mono">3. Recuperação & Manutenção</h3>
                  <p className="text-[11px] text-zinc-400">Restaurar registros padrão simulados do PCP faturamento e expedição.</p>
                </div>

                <div className="p-4 bg-zinc-950/20 border border-zinc-900 rounded-lg flex flex-wrap gap-3">
                  <button
                    onClick={handleResetToFactory}
                    className="flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-300 hover:text-gold border border-[#cba358]/20 px-4 py-2.5 rounded-lg transition-colors cursor-pointer font-bold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Restaurar Dados Demo Iniciais
                  </button>

                  <button
                    onClick={handleWipeData}
                    className="flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 hover:text-red-400 text-xs text-zinc-400 border border-zinc-850 px-4 py-2.5 rounded-lg transition-colors cursor-pointer font-bold"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    Limpar Armazenamento (Zerar Banco)
                  </button>
                </div>

                <div className="border-t border-zinc-800/50 pt-5">
                  <h3 className="font-bold text-xs uppercase text-zinc-300 tracking-wider mb-1 font-mono">4. Alertas Sonoros e Visuais (Tempo Real)</h3>
                  <p className="text-[11px] text-zinc-400">Configure avisos imediatos quando novos atrasos de expedição sobem de outros computadores.</p>
                </div>

                <div className="p-4 bg-zinc-950/20 border border-zinc-900 rounded-lg space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-900/60 p-3 rounded-lg border border-zinc-850">
                    <div>
                      <span className="text-xs font-bold text-zinc-200 block">Notificação Visual Flutuante</span>
                      <span className="text-[10px] text-zinc-500 block">Exibir toast dinâmico no canto da tela ao detectar novo pedido faturado há mais de 3 dias sem saída.</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={visualAlertEnabled} 
                        onChange={(e) => setVisualAlertEnabled(e.target.checked)}
                        className="sr-only peer" 
                      />
                      <div className="w-9 h-5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-zinc-400 after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-gold peer-checked:after:bg-zinc-950 peer-checked:after:border-zinc-800"></div>
                    </label>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-900/60 p-3 rounded-lg border border-zinc-850">
                    <div>
                      <span className="text-xs font-bold text-zinc-200 block">Alerta Sonoro (Sintetizador)</span>
                      <span className="text-[10px] text-zinc-500 block">Tocar um som sintonizado dinamicamente via Web Audio API do navegador.</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={audioAlertEnabled} 
                        onChange={(e) => setAudioAlertEnabled(e.target.checked)}
                        className="sr-only peer" 
                      />
                      <div className="w-9 h-5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-zinc-400 after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-gold peer-checked:after:bg-zinc-950 peer-checked:after:border-zinc-800"></div>
                    </label>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-900/60 p-3 rounded-lg border border-zinc-850">
                    <div>
                      <span className="text-xs font-bold text-zinc-200 block">Estilo de Tom de Som</span>
                      <span className="text-[10px] text-zinc-500 block">Escolha as sequências de notas do sinalizador acústico.</span>
                    </div>
                    <select
                      value={alertSoundTone}
                      onChange={(e) => setAlertSoundTone(e.target.value as any)}
                      className="bg-zinc-950 border border-zinc-800 text-gold font-bold p-2 px-3 rounded-lg text-xs focus:outline-none focus:border-gold/40"
                    >
                      <option value="simple">Bip Sutil</option>
                      <option value="alert">Duplo Alerta</option>
                      <option value="harmony">Melodia Harmônica</option>
                    </select>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        playSynthTone(alertSoundTone);
                        const mockOrder: PedidoItem = {
                          id: `mock-${Date.now()}`,
                          pedido: String(Math.floor(Math.random() * 900000) + 100000),
                          cliente: "DISTRIBUIDORA DE TESTE OPERACIONAL",
                          cidade: "ITAJAÍ",
                          uf: "SC",
                          nf: "10554",
                          dataFaturamento: "2026-06-01",
                          status: "FATURADO",
                          substatus: "DISPONÍVEL PARA EXPEDIÇÃO",
                          transportadora: "TESTE RAPIDO"
                        };
                        triggerDelayedNotification([mockOrder]);
                      }}
                      className="w-full flex items-center justify-center gap-2 bg-gradient-to-tr from-[#cba358] to-[#e5c583] hover:from-[#e5c583] hover:to-[#f3daab] text-zinc-950 px-4 py-2.5 rounded-lg text-xs font-black transition-all cursor-pointer shadow-md"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      Testar Disparo e Alerta (Audio & Balão)
                    </button>
                  </div>
                </div>

                <div className="border-t border-zinc-800/50 pt-5">
                  <h3 className="font-bold text-xs uppercase text-zinc-300 tracking-wider mb-1 font-mono">5. Mesclar &amp; Unificar Transportadoras</h3>
                  <p className="text-[11px] text-zinc-400">Padronize nomes com grafias diferentes (ex: CLICK LOG RJ e CLICK LOG SP) para o mesmo nome único para manter o dashboard limpo.</p>
                </div>

                <div className="p-4 bg-zinc-950/20 border border-zinc-900 rounded-lg space-y-4">
                  <div className="text-[11px] text-zinc-400 leading-relaxed bg-[#cba358]/10 border border-[#cba358]/20 p-3 rounded-lg flex items-start gap-2.5">
                    <GitMerge className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                    <span>
                      Você pode mesclar qualquer transportadora diretamente clicando sobre o nome dela no ranking de performance do painel de <strong>Auditoria de Transportadora</strong>. Isso corrigirá de forma automática e em lote todos os pedidos correspondentes.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

        </main>

        {/* System Footer information */}
        <footer className="bg-[#08080a] border-t border-zinc-850/60 py-5 px-8 text-center text-xs text-zinc-500">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="font-medium text-zinc-400 tracking-tight">
              Gestão PCP &amp; Expedição Premium &copy; {new Date().getFullYear()} &bull; Painel estilo Power BI
            </div>
            <div className="flex gap-4 font-mono text-[10px] text-zinc-500 font-bold">
              <span>MÓDULO DE PERSISTÊNCIA: LOCAL_STORAGE</span>
              <span>LICENÇA: CORPORATIVA_PREMIUM</span>
            </div>
          </div>
        </footer>

      </div>

      {/* Modal de Confirmação: Reset Factory */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0b0b0d] border border-gold/30 rounded-xl max-w-md w-full p-6 shadow-2xl shadow-gold/5 space-y-4">
            <h3 className="text-sm font-black text-[#e5c583] uppercase tracking-wider">Restaurar Dados Originais?</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Deseja redefinir o sistema com os dados de simulação iniciais do PCP? Isso irá sobrescrever as suas alterações recentes.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setShowResetConfirm(false)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={executeResetToFactory}
                className="px-4 py-2 text-xs font-bold bg-gradient-to-tr from-[#cba358] to-[#e5c583] text-zinc-950 rounded-lg shadow-md hover:opacity-90 transition-all cursor-pointer font-sans"
              >
                Confirmar Redefinição
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação: Wipe Data */}
      {showWipeConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0b0b0d] border border-red-500/30 rounded-xl max-w-md w-full p-6 shadow-2xl shadow-red-500/5 space-y-4">
            <h3 className="text-sm font-black text-red-500 uppercase tracking-wider flex items-center gap-2">
              Limpar Armazenamento (Zerar Banco)?
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Atenção! Deseja limpar <strong>TODOS</strong> os pedidos, planilhas e logs cadastrados para iniciar com banco limpo? Esta ação não pode ser desfeita.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setShowWipeConfirm(false)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={executeWipeData}
                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-lg shadow-md transition-all cursor-pointer"
              >
                Limpar Banco de Dados
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Detalhes dos Pedidos para Expedir Hoje (Crítico) */}
      {showExpedirHojeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0a0a0c] border border-orange-500/30 rounded-xl max-w-4xl w-full p-6 shadow-2xl shadow-orange-950/20 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-orange-500/10 rounded-lg text-orange-500">
                  <Briefcase className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Relatório: Pedidos para Expedir Hoje</h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Pedidos faturados e retidos no CD que atingem hoje exatamente 3 dias de prazo (Prazo Crítico de Carregamento)</p>
                </div>
              </div>
              <button 
                onClick={() => setShowExpedirHojeModal(false)}
                className="text-zinc-400 hover:text-[#e5c583] transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                title="Fechar Relatório"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* List Table Container */}
            <div className="overflow-y-auto my-4 flex-1 border border-zinc-800/80 rounded-lg bg-zinc-950/40 divide-y divide-zinc-850">
              {(() => {
                const expedirHoje = pedidosAtivos.filter(p => p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento && getDaysCount(p.dataFaturamento, undefined, baseDate) === 3);
                if (expedirHoje.length === 0) {
                  return (
                    <div className="text-center py-12 text-zinc-400 font-sans">
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-505">Nenhum Pedido para Expedir Hoje!</p>
                      <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto">Operação está sob controle. Nenhum pedido ativo está exatamente a 3 dias no CD.</p>
                    </div>
                  );
                }

                return (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-900/60 text-[10px] text-zinc-400 uppercase font-black tracking-wider border-b border-zinc-800">
                        <th className="py-3 px-4">Pedido</th>
                        <th className="py-3 px-4">Nota Fiscal</th>
                        <th className="py-3 px-4">Cliente</th>
                        <th className="py-3 px-4">Destino</th>
                        <th className="py-3 px-4">Transportadora</th>
                        <th className="py-3 px-4">Faturamento</th>
                        <th className="py-3 px-4 text-center">Tempo no CD</th>
                        <th className="py-3 px-4 text-center">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/50">
                      {expedirHoje.map((p) => {
                        const tempoDias = getDaysCount(p.dataFaturamento, undefined, baseDate);
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/20 transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-orange-400">#{p.pedido}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-zinc-300">{p.nf}</td>
                            <td className="py-3 px-4 font-bold text-zinc-200 uppercase tracking-tight truncate max-w-[150px]">{p.cliente}</td>
                            <td className="py-3 px-4 text-zinc-400 text-[11px]">{p.cidade} - {p.uf}</td>
                            <td className="py-3 px-4 text-zinc-350">{p.transportadora || <span className="text-zinc-650 text-[10px] italic">Não Definida</span>}</td>
                            <td className="py-3 px-4 text-zinc-400">{p.dataFaturamento ? p.dataFaturamento.split('-').reverse().join('/') : '-'}</td>
                            <td className="py-3 px-4 text-center">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-orange-950/40 text-orange-400 border border-orange-900/25 animate-pulse">
                                {tempoDias} dias (Crítico)
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <button
                                onClick={() => {
                                  setForceAtrasadoFleg(false);
                                  setForceStatusFilter('FATURADO');
                                  setActiveTab('pedidos');
                                  setShowExpedirHojeModal(false);
                                }}
                                className="px-2.5 py-1 bg-orange-950/25 hover:bg-orange-955/50 text-orange-400 hover:text-orange-350 border border-orange-900/30 rounded text-[10px] font-black tracking-wide transition-all uppercase cursor-pointer"
                              >
                                Tratar Pedido
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
              <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                Total para Expedir Hoje: <strong className="text-orange-400">{pedidosAtivos.filter(p => p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento && getDaysCount(p.dataFaturamento, undefined, baseDate) === 3).length}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowExpedirHojeModal(false)}
                  className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
                {pedidosAtivos.filter(p => p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento && getDaysCount(p.dataFaturamento, undefined, baseDate) === 3).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setForceAtrasadoFleg(false);
                      setForceStatusFilter('FATURADO');
                      setActiveTab('pedidos');
                      setShowExpedirHojeModal(false);
                    }}
                    className="px-4 py-2 text-xs font-bold bg-orange-500 hover:bg-orange-450 text-zinc-950 rounded-lg shadow-md transition-all font-sans cursor-pointer flex items-center gap-1"
                  >
                    <span>Abrir na Mesa de Pedidos</span>
                    <ChevronRight className="w-3.5 h-3.5 font-bold" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Detalhes dos Pedidos em Atraso para Expedição */}
      {showDelayedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0a0a0c] border border-red-500/30 rounded-xl max-w-4xl w-full p-6 shadow-2xl shadow-red-950/20 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-red-500/10 rounded-lg text-red-500">
                  <AlertCircle className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Relatório: Pedidos em Atraso de Expedição</h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Pedidos faturados e retidos no CD há mais de 3 dias comerciais (Atrasados para Carregamento)</p>
                </div>
              </div>
              <button 
                onClick={() => setShowDelayedModal(false)}
                className="text-zinc-400 hover:text-[#e5c583] transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                title="Fechar Relatório"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* List Table Container */}
            <div className="overflow-y-auto my-4 flex-1 border border-zinc-800/80 rounded-lg bg-zinc-950/40 divide-y divide-zinc-850">
              {(() => {
                const atrasados = pedidosAtivos.filter(p => p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento && getDaysCount(p.dataFaturamento, undefined, baseDate) > 3);
                if (atrasados.length === 0) {
                  return (
                    <div className="text-center py-12 text-zinc-400 font-sans">
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-505">Nenhum Pedido em Atraso!</p>
                      <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto">Toda a operação faturada está expedida ou dentro do limite de 3 dias úteis normais do CD.</p>
                    </div>
                  );
                }

                return (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-900/60 text-[10px] text-zinc-400 uppercase font-black tracking-wider border-b border-zinc-800">
                        <th className="py-3 px-4">Pedido</th>
                        <th className="py-3 px-4">Nota Fiscal</th>
                        <th className="py-3 px-4">Cliente</th>
                        <th className="py-3 px-4">Destino</th>
                        <th className="py-3 px-4">Transportadora</th>
                        <th className="py-3 px-4">Faturamento</th>
                        <th className="py-3 px-4 text-center">Tempo no CD</th>
                        <th className="py-3 px-4 text-center">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/50">
                      {atrasados.map((p) => {
                        const tempoDias = getDaysCount(p.dataFaturamento, undefined, baseDate);
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/20 transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-red-400">#{p.pedido}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-zinc-300">{p.nf}</td>
                            <td className="py-3 px-4 font-bold text-zinc-200 uppercase tracking-tight truncate max-w-[150px]">{p.cliente}</td>
                            <td className="py-3 px-4 text-zinc-400 text-[11px]">{p.cidade} - {p.uf}</td>
                            <td className="py-3 px-4 text-zinc-350">{p.transportadora || <span className="text-zinc-650 text-[10px] italic">Não Definida</span>}</td>
                            <td className="py-3 px-4 text-zinc-400">{p.dataFaturamento ? p.dataFaturamento.split('-').reverse().join('/') : '-'}</td>
                            <td className="py-3 px-4 text-center">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-950/40 text-red-400 border border-red-900/25">
                                {tempoDias} dias
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <button
                                onClick={() => {
                                  setForceAtrasadoFleg(true);
                                  setForceStatusFilter('FATURADO');
                                  setActiveTab('pedidos');
                                  setShowDelayedModal(false);
                                }}
                                className="px-2.5 py-1 bg-red-950/25 hover:bg-red-950/50 text-red-400 hover:text-red-300 border border-red-900/30 rounded text-[10px] font-black tracking-wide transition-all uppercase cursor-pointer"
                              >
                                Tratar Pedido
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
              <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                Total Atrasados CD: <strong className="text-red-400">{pedidosAtivos.filter(p => p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento && getDaysCount(p.dataFaturamento, undefined, baseDate) > 3).length}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowDelayedModal(false)}
                  className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
                {pedidosAtivos.filter(p => p.status === 'FATURADO' && !p.dataSaida && p.dataFaturamento && getDaysCount(p.dataFaturamento, undefined, baseDate) > 3).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setForceAtrasadoFleg(true);
                      setForceStatusFilter('FATURADO');
                      setActiveTab('pedidos');
                      setShowDelayedModal(false);
                    }}
                    className="px-4 py-2 text-xs font-bold bg-red-500 hover:bg-red-450 text-zinc-950 rounded-lg shadow-md transition-all font-sans cursor-pointer flex items-center gap-1"
                  >
                    <span>Abrir na Mesa de Pedidos</span>
                    <ChevronRight className="w-3.5 h-3.5 font-bold" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Pedidos em Trânsito (SLA OK) */}
      {showTransitModal && (
        <div id="modal-transit-ok" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0a0a0c] border border-cyan-500/30 rounded-xl max-w-4xl w-full p-6 shadow-2xl shadow-cyan-950/20 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-cyan-500/10 rounded-lg text-cyan-400">
                  <Truck className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Relatório: Pedidos em Trânsito (SLA OK)</h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Pedidos expedidos e ativos em trânsito com tempo ≤ 13 dias corridos do CD (Dentro do acordado)</p>
                </div>
              </div>
              <button 
                id="btn-close-transit-ok"
                onClick={() => setShowTransitModal(false)}
                className="text-zinc-400 hover:text-cyan-400 transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                title="Fechar Relatório"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* List Table Container */}
            <div className="overflow-y-auto my-4 flex-1 border border-zinc-800/80 rounded-lg bg-zinc-950/40 divide-y divide-zinc-850">
              {(() => {
                const transitList = pedidosAtivos.filter(p => p.dataSaida && !p.dataEntrega && calculateDays(p.dataSaida, baseDate) <= 13);
                if (transitList.length === 0) {
                  return (
                    <div className="text-center py-12 text-zinc-400 font-sans">
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-505">Nenhum Pedido em Trânsito no Prazo!</p>
                      <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto">Não há cargas despachadas recentemente que estejam trafegando.</p>
                    </div>
                  );
                }

                return (
                  <table id="table-transit-ok-list" className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-900/60 text-[10px] text-zinc-400 uppercase font-black tracking-wider border-b border-zinc-800">
                        <th className="py-3 px-4">Pedido</th>
                        <th className="py-3 px-4">Nota Fiscal</th>
                        <th className="py-3 px-4">Cliente</th>
                        <th className="py-3 px-4">Destino</th>
                        <th className="py-3 px-4">Transportadora</th>
                        <th className="py-3 px-4">Expedição</th>
                        <th className="py-3 px-4 text-center">Dias decorridos</th>
                        <th className="py-3 px-4 text-center">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/50">
                      {transitList.map((p) => {
                        const tempoDias = calculateDays(p.dataSaida!, baseDate);
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/20 transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-cyan-400">#{p.pedido}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-zinc-300">{p.nf || '-'}</td>
                            <td className="py-3 px-4 font-bold text-zinc-200 uppercase tracking-tight truncate max-w-[150px]">{p.cliente}</td>
                            <td className="py-3 px-4 text-zinc-400 text-[11px]">{p.cidade} - {p.uf}</td>
                            <td className="py-3 px-4 text-zinc-350">{p.transportadora || <span className="text-zinc-650 text-[10px] italic">Não Definida</span>}</td>
                            <td className="py-3 px-4 text-zinc-400">{p.dataSaida ? p.dataSaida.split('-').reverse().join('/') : '-'}</td>
                            <td className="py-3 px-4 text-center">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-950/40 text-cyan-400 border border-cyan-900/25">
                                {tempoDias} dias
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <button
                                id={`btn-treat-transit-ok-${p.id}`}
                                onClick={() => {
                                  setForceAtrasadoFleg(false);
                                  setForceStatusFilter('TODOS');
                                  setActiveTab('pedidos');
                                  setShowTransitModal(false);
                                }}
                                className="px-2.5 py-1 bg-cyan-950/25 hover:bg-cyan-950/50 text-cyan-450 hover:text-cyan-300 border border-cyan-900/30 rounded text-[10px] font-black tracking-wide transition-all uppercase cursor-pointer"
                              >
                                Tratar Pedido
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
              <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                Total Trânsito SLA OK: <strong className="text-cyan-400">{pedidosAtivos.filter(p => p.dataSaida && !p.dataEntrega && calculateDays(p.dataSaida, baseDate) <= 13).length}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  id="btn-close-window-transit-ok"
                  type="button"
                  onClick={() => setShowTransitModal(false)}
                  className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Mercadorias em Trânsito com Atraso (SLA Estourado) */}
      {showTransitDelayedModal && (
        <div id="modal-transit-delayed" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0a0a0c] border border-amber-500/30 rounded-xl max-w-4xl w-full p-6 shadow-2xl shadow-amber-950/20 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-500/10 rounded-lg text-amber-500">
                  <AlertTriangle className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Relatório: Trânsito em Atraso (Estouro SLA)</h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Pedidos expedidos e sem registro de entrega após mais de 13 dias corridos do CD</p>
                </div>
              </div>
              <button 
                id="btn-close-transit-delayed"
                onClick={() => setShowTransitDelayedModal(false)}
                className="text-zinc-400 hover:text-amber-500 transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                title="Fechar Relatório"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* List Table Container */}
            <div className="overflow-y-auto my-4 flex-1 border border-zinc-800/80 rounded-lg bg-zinc-950/40 divide-y divide-zinc-850">
              {(() => {
                const delayedTransitList = pedidosAtivos.filter(p => p.dataSaida && !p.dataEntrega && calculateDays(p.dataSaida, baseDate) > 13);
                if (delayedTransitList.length === 0) {
                  return (
                    <div className="text-center py-12 text-zinc-400 font-sans">
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-505">Nenhuma Mercadoria em Atraso de Transporte!</p>
                      <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto">Parabéns! Todas as cargas em trânsito estão dentro da tolerância de tolerância de 13 dias.</p>
                    </div>
                  );
                }

                return (
                  <table id="table-transit-delayed" className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-900/60 text-[10px] text-zinc-400 uppercase font-black tracking-wider border-b border-zinc-800">
                        <th className="py-3 px-4">Pedido</th>
                        <th className="py-3 px-4">Nota Fiscal</th>
                        <th className="py-3 px-4">Cliente</th>
                        <th className="py-3 px-4">Destino</th>
                        <th className="py-3 px-4">Transportadora</th>
                        <th className="py-3 px-4">Expedição</th>
                        <th className="py-3 px-4 text-center">Dias decorridos</th>
                        <th className="py-3 px-4 text-center">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/50">
                      {delayedTransitList.map((p) => {
                        const tempoDias = calculateDays(p.dataSaida!, baseDate);
                        const temObs = p.obsPrevisaoEntrega || p.obsMotivoAtraso || p.obsTransportadora;
                        return (
                          <React.Fragment key={p.id}>
                            <tr className={`hover:bg-zinc-900/20 transition-colors border-l-2 ${temObs ? 'border-amber-400 bg-amber-500/[0.01]' : 'border-amber-500/40'}`}>
                              <td className="py-3 px-4 font-mono font-bold text-amber-500">#{p.pedido}</td>
                              <td className="py-3 px-4 font-mono font-semibold text-zinc-300">{p.nf || '-'}</td>
                              <td className="py-3 px-4 font-bold text-zinc-200 uppercase tracking-tight truncate max-w-[150px]">
                                <div>{p.cliente}</div>
                                {temObs && (
                                  <div className="text-[10px] text-amber-400 font-sans mt-0.5 font-normal lowercase italic truncate max-w-[150px]" title={`Motivo: ${p.obsMotivoAtraso || '-'} | Obs: ${p.obsTransportadora || '-'}`}>
                                    ⚠️ {p.obsMotivoAtraso || p.obsTransportadora}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 text-zinc-400 text-[11px]">{p.cidade} - {p.uf}</td>
                              <td className="py-3 px-4 text-zinc-350">{p.transportadora || <span className="text-zinc-650 text-[10px] italic">Não Definida</span>}</td>
                              <td className="py-3 px-4 text-zinc-400">{p.dataSaida ? p.dataSaida.split('-').reverse().join('/') : '-'}</td>
                              <td className="py-3 px-4 text-center">
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950/40 text-amber-500 border border-amber-900/25">
                                  {tempoDias} dias
                                </span>
                              </td>
                              <td className="py-3 px-4 text-center">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    onClick={() => {
                                      if (expandedDelayedId === p.id) {
                                        setExpandedDelayedId(null);
                                      } else {
                                        setExpandedDelayedId(p.id);
                                        setDelayedFormData({
                                          obsPrevisaoEntrega: p.obsPrevisaoEntrega,
                                          obsMotivoAtraso: p.obsMotivoAtraso,
                                          obsTransportadora: p.obsTransportadora
                                        });
                                      }
                                    }}
                                    className={`px-2 py-1 text-[10px] font-bold border rounded transition-all cursor-pointer flex items-center gap-1 ${
                                      expandedDelayedId === p.id
                                        ? 'bg-amber-500 text-zinc-950 border-amber-500'
                                        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:bg-zinc-800'
                                    }`}
                                    title="Adicionar ou editar observações e previsões da transportadora"
                                  >
                                    💬 Obs
                                  </button>
                                  <button
                                    id={`btn-treat-transit-delayed-${p.id}`}
                                    onClick={() => {
                                      setForceAtrasadoFleg(false);
                                      setForceStatusFilter('TODOS');
                                      setActiveTab('pedidos');
                                      setShowTransitDelayedModal(false);
                                    }}
                                    className="px-2 py-1 bg-amber-950/25 hover:bg-amber-950/50 text-amber-450 hover:text-amber-300 border border-amber-900/30 rounded text-[10px] font-black tracking-wide transition-all uppercase cursor-pointer"
                                  >
                                    Tratar
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {temObs && (
                              <tr className="bg-amber-500/[0.02] border-l-2 border-amber-400">
                                <td colSpan={8} className="py-2 px-4 text-left border-b border-zinc-900/40">
                                  <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs">
                                    {p.obsPrevisaoEntrega && (
                                      <div className="flex items-center gap-2">
                                        <span className="text-[10px] font-extrabold uppercase text-amber-400 bg-amber-950/60 border border-amber-500/20 px-1.5 py-0.5 rounded tracking-wide">
                                          Previsão:
                                        </span>
                                        <span className="text-amber-200 font-mono font-bold">
                                          {p.obsPrevisaoEntrega.split('-').reverse().join('/')}
                                        </span>
                                      </div>
                                    )}
                                    {p.obsMotivoAtraso && (
                                      <div className="flex items-center gap-2">
                                        <span className="text-[10px] font-extrabold uppercase text-amber-400 bg-amber-950/60 border border-amber-500/20 px-1.5 py-0.5 rounded tracking-wide">
                                          Motivo:
                                        </span>
                                        <span className="text-zinc-200 font-medium">
                                          {p.obsMotivoAtraso}
                                        </span>
                                      </div>
                                    )}
                                    {p.obsTransportadora && (
                                      <div className="flex items-center gap-2">
                                        <span className="text-[10px] font-extrabold uppercase text-amber-400 bg-amber-950/60 border border-amber-500/20 px-1.5 py-0.5 rounded tracking-wide">
                                          Obs. Transportadora:
                                        </span>
                                        <span className="text-zinc-300 font-medium italic">
                                          "{p.obsTransportadora}"
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                            
                            {expandedDelayedId === p.id && (
                              <tr className="bg-zinc-950/80">
                                <td colSpan={8} className="p-4 border-b border-zinc-800/80">
                                  <div className="bg-[#0f0f13] border border-amber-500/20 rounded-lg p-4 space-y-3 text-left">
                                    <div className="flex items-center justify-between border-b border-zinc-800/60 pb-2">
                                      <span className="text-[10px] font-black uppercase text-amber-400 tracking-wider">Acompanhamento do Transportador - Pedido #{p.pedido}</span>
                                      <span className="text-[9px] text-zinc-500 uppercase font-bold">Histórico de Contato</span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                      <div>
                                        <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Previsão de Entrega</label>
                                        <input
                                          type="date"
                                          value={delayedFormData.obsPrevisaoEntrega || ''}
                                          onChange={(e) => setDelayedFormData({ ...delayedFormData, obsPrevisaoEntrega: e.target.value })}
                                          className="w-full bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-amber-500/40 font-mono text-xs font-bold"
                                        />
                                      </div>
                                      <div>
                                        <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Motivo do Atraso</label>
                                        <input
                                          type="text"
                                          placeholder="Ex: Quebra de veículo, fiscalização"
                                          value={delayedFormData.obsMotivoAtraso || ''}
                                          onChange={(e) => setDelayedFormData({ ...delayedFormData, obsMotivoAtraso: e.target.value })}
                                          className="w-full bg-[#121214] border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-amber-500/40 text-xs font-bold"
                                        />
                                      </div>
                                      <div>
                                        <label className="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Observações da Transportadora</label>
                                        <textarea
                                          placeholder="Ex: Motorista informou que aguarda balsa..."
                                          value={delayedFormData.obsTransportadora || ''}
                                          onChange={(e) => setDelayedFormData({ ...delayedFormData, obsTransportadora: e.target.value })}
                                          className="w-full bg-[#121214] border border-zinc-800 px-2.5 py-1.5 rounded text-zinc-200 focus:outline-none focus:border-amber-500/40 h-[38px] resize-none text-xs font-bold"
                                        />
                                      </div>
                                    </div>
                                    <div className="flex justify-end gap-2 pt-1">
                                      <button
                                        type="button"
                                        onClick={() => setExpandedDelayedId(null)}
                                        className="px-3 py-1.5 text-[10px] font-bold text-zinc-400 hover:text-zinc-200 bg-zinc-900 rounded-md border border-zinc-800 cursor-pointer"
                                      >
                                        Cancelar
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const updatedPedidos = pedidos.map(item => {
                                            if (item.id === p.id) {
                                              return {
                                                ...item,
                                                obsPrevisaoEntrega: delayedFormData.obsPrevisaoEntrega || undefined,
                                                obsMotivoAtraso: delayedFormData.obsMotivoAtraso || undefined,
                                                obsTransportadora: delayedFormData.obsTransportadora || undefined,
                                              };
                                            }
                                            return item;
                                          });
                                          setPedidos(updatedPedidos);
                                          addSystemLog(p.pedido, 'Observação Transportadora', p.obsTransportadora || '-', delayedFormData.obsTransportadora || 'Atualizado');
                                          setExpandedDelayedId(null);
                                        }}
                                        className="px-3 py-1.5 text-[10px] font-black bg-amber-500 text-zinc-950 rounded-md hover:bg-amber-400 transition-colors cursor-pointer"
                                      >
                                        Salvar Observações
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
              <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                Total Trânsito Atrasado: <strong className="text-amber-500">{pedidosAtivos.filter(p => p.dataSaida && !p.dataEntrega && calculateDays(p.dataSaida, baseDate) > 13).length}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  id="btn-close-window-transit-delayed"
                  type="button"
                  onClick={() => setShowTransitDelayedModal(false)}
                  className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Entregas Realizadas Fora do Prazo (Estouro SLA 13 Dias) */}
      {showCompletedDelayedModal && (
        <div id="modal-completed-delayed" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0a0a0c] border border-rose-500/30 rounded-xl max-w-4xl w-full p-6 shadow-2xl shadow-rose-950/20 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-rose-500/10 rounded-lg text-rose-500">
                  <AlertCircle className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Relatório: Entregas Fora do Prazo (Estouro SLA)</h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Pedidos entregues que excederam o SLA de 13 dias corridos do CD</p>
                </div>
              </div>
              <button 
                id="btn-close-completed-delayed"
                onClick={() => setShowCompletedDelayedModal(false)}
                className="text-zinc-400 hover:text-rose-400 transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                title="Fechar Relatório"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* List Table Container */}
            <div className="overflow-y-auto my-4 flex-1 border border-zinc-800/80 rounded-lg bg-zinc-950/40 divide-y divide-zinc-850">
              {(() => {
                const completedDelayedList = pedidosAtivos.filter(p => {
                  if (!p.dataSaida || !p.dataEntrega) return false;
                  const dias = (p.dataSaida && p.dataEntrega) ? calculateDays(p.dataSaida, p.dataEntrega) : (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida, p.dataEntrega));
                  return dias > 13;
                });
                
                if (completedDelayedList.length === 0) {
                  return (
                    <div className="text-center py-12 text-zinc-400 font-sans">
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-505">Nenhuma Entrega em Atraso!</p>
                      <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto">Parabéns! Todas as entregas concluídas foram feitas dentro do SLA de 13 dias.</p>
                    </div>
                  );
                }

                return (
                  <table id="table-completed-delayed-list" className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-900/60 text-[10px] text-zinc-400 uppercase font-black tracking-wider border-b border-zinc-800">
                        <th className="py-3 px-4">Pedido</th>
                        <th className="py-3 px-4">Nota Fiscal</th>
                        <th className="py-3 px-4">Cliente</th>
                        <th className="py-3 px-4">Destino</th>
                        <th className="py-3 px-4">Transportadora</th>
                        <th className="py-3 px-4 font-normal">Saída CD</th>
                        <th className="py-3 px-4 font-normal">Entrega</th>
                        <th className="py-3 px-4 text-center">Tempo de Transporte</th>
                        <th className="py-3 px-4 text-center">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/50">
                      {completedDelayedList.map((p) => {
                        const tempoDias = (p.dataSaida && p.dataEntrega) ? calculateDays(p.dataSaida, p.dataEntrega) : (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida!, p.dataEntrega!));
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/20 transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-rose-400">#{p.pedido}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-zinc-300">{p.nf || '-'}</td>
                            <td className="py-3 px-4 font-bold text-zinc-200 uppercase tracking-tight truncate max-w-[150px]">{p.cliente}</td>
                            <td className="py-3 px-4 text-zinc-400 text-[11px]">{p.cidade} - {p.uf}</td>
                            <td className="py-3 px-4 text-zinc-350">{p.transportadora || <span className="text-zinc-650 text-[10px] italic">Não Definida</span>}</td>
                            <td className="py-3 px-4 text-zinc-400">{p.dataSaida ? p.dataSaida.split('-').reverse().join('/') : '-'}</td>
                            <td className="py-3 px-4 text-zinc-400">{p.dataEntrega ? p.dataEntrega.split('-').reverse().join('/') : '-'}</td>
                            <td className="py-3 px-4 text-center">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-955/40 text-rose-400 border border-rose-900/25">
                                {tempoDias} dias
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <button
                                id={`btn-treat-completed-delayed-${p.id}`}
                                onClick={() => {
                                  setForceAtrasadoFleg(false);
                                  setForceStatusFilter('TODOS');
                                  setForcePedidoFilter(p.pedido ? String(p.pedido) : '');
                                  setActiveTab('pedidos');
                                  setShowCompletedDelayedModal(false);
                                }}
                                className="px-2.5 py-1 bg-rose-950/25 hover:bg-rose-950/50 text-rose-400 hover:text-rose-350 border border-rose-900/30 rounded text-[10px] font-black tracking-wide transition-all uppercase cursor-pointer"
                              >
                                Ver Detalhes
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
              <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                Total de Entregas Fora do Prazo: <strong className="text-rose-400">{pedidosAtivos.filter(p => p.dataSaida && p.dataEntrega && ((p.dataSaida && p.dataEntrega) ? calculateDays(p.dataSaida, p.dataEntrega) : (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida, p.dataEntrega))) > 13).length}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  id="btn-close-window-completed-delayed"
                  type="button"
                  onClick={() => setShowCompletedDelayedModal(false)}
                  className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Total no CD */}
      {showTotalCDModal && (
        <div id="modal-total-cd" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0a0a0c] border border-blue-500/30 rounded-xl max-w-5xl w-full p-6 shadow-2xl shadow-blue-950/20 flex flex-col max-h-[85vh]">
            
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-500/10 rounded-lg text-blue-400">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Relatório: Carteira Geral no CD</h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Todos os pedidos ativos que estão localizados fisicamente ou virtualmente no CD</p>
                </div>
              </div>
              <button 
                id="btn-close-total-cd"
                onClick={() => setShowTotalCDModal(false)}
                className="text-zinc-400 hover:text-blue-400 transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                title="Fechar Relatório"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Metrics Bar within modal */}
            <div className="grid grid-cols-3 gap-3 my-3">
              <div className="bg-blue-950/15 border border-blue-900/30 rounded-lg p-2.5 flex flex-col justify-between">
                <span className="text-[9px] font-bold text-blue-400/80 uppercase tracking-wider">TOTAL NO CD</span>
                <span className="text-xl font-black text-blue-400 mt-1">{totalCDList.length} <span className="text-[10px] text-zinc-500 font-normal">pedidos</span></span>
              </div>
              <div className="bg-[#cba358]/5 border border-[#cba358]/20 rounded-lg p-2.5 flex flex-col justify-between">
                <span className="text-[9px] font-bold text-[#e5c583]/80 uppercase tracking-wider">A EXPEDIR (FATURADOS)</span>
                <span className="text-xl font-black text-[#e5c583] mt-1">{totalCDList.filter(p => p.nf).length} <span className="text-[10px] text-zinc-500 font-normal font-sans">NF emitida</span></span>
              </div>
              <div className="bg-amber-950/15 border border-amber-900/30 rounded-lg p-2.5 flex flex-col justify-between">
                <span className="text-[9px] font-bold text-amber-400/80 uppercase tracking-wider">A FATURAR (PENDENTES)</span>
                <span className="text-xl font-black text-amber-400 mt-1">{totalCDList.filter(p => !p.nf).length} <span className="text-[10px] text-zinc-500 font-normal font-sans">sem NF</span></span>
              </div>
            </div>

            {/* Interactive Sorting Panel inside modal */}
            <div className="bg-zinc-950/50 p-3 rounded-lg border border-zinc-900 flex flex-col sm:flex-row items-center justify-between gap-3 mb-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold text-zinc-450 uppercase tracking-wider">Ordenar por:</span>
                {[
                  { id: 'pedido', label: 'Nº Pedido' },
                  { id: 'cliente', label: 'Cliente' },
                  { id: 'cidade', label: 'Destino' },
                  { id: 'nf', label: 'Nota Fiscal' },
                  { id: 'tipo', label: 'Tipo' },
                  { id: 'tempo', label: 'Tempo no CD' },
                ].map((opt) => {
                  const isActive = totalCDSortField === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (isActive) {
                          setTotalCDSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setTotalCDSortField(opt.id);
                          setTotalCDSortDirection('asc');
                        }
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        isActive 
                          ? 'bg-blue-900/20 text-blue-400 border border-blue-500/30' 
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-zinc-200 hover:bg-zinc-800'
                      }`}
                    >
                      {opt.label}
                      {isActive && (
                        totalCDSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Direção:</span>
                <div className="inline-flex rounded-md bg-zinc-900 border border-zinc-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setTotalCDSortDirection('asc')}
                    className={`px-2 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer ${
                      totalCDSortDirection === 'asc' 
                        ? 'bg-blue-500 text-zinc-950 font-black' 
                        : 'text-zinc-450 hover:text-zinc-200'
                    }`}
                  >
                    Crescente
                  </button>
                  <button
                    type="button"
                    onClick={() => setTotalCDSortDirection('desc')}
                    className={`px-2 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer ${
                      totalCDSortDirection === 'desc' 
                        ? 'bg-blue-500 text-zinc-950 font-black' 
                        : 'text-zinc-450 hover:text-zinc-200'
                    }`}
                  >
                    Decrescente
                  </button>
                </div>
              </div>
            </div>

            {/* List Table Container */}
            <div className="overflow-y-auto flex-1 border border-zinc-800/80 rounded-lg bg-zinc-950/40 divide-y divide-zinc-850">
              {totalCDList.length === 0 ? (
                <div className="text-center py-12 text-zinc-400 font-sans">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-500">Nenhum Pedido no CD!</p>
                  <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto">Parabéns! Todos os pedidos da carteira foram expedidos.</p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-zinc-900/60 text-[10px] text-zinc-400 uppercase font-black tracking-wider border-b border-zinc-800 select-none">
                      <th className="py-2.5 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setTotalCDSortField('pedido'); setTotalCDSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                        <div className="flex items-center gap-1">
                          <span>Pedido</span>
                          {totalCDSortField === 'pedido' && (totalCDSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />)}
                        </div>
                      </th>
                      <th className="py-2.5 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setTotalCDSortField('cliente'); setTotalCDSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                        <div className="flex items-center gap-1">
                          <span>Cliente</span>
                          {totalCDSortField === 'cliente' && (totalCDSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />)}
                        </div>
                      </th>
                      <th className="py-2.5 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setTotalCDSortField('cidade'); setTotalCDSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                        <div className="flex items-center gap-1">
                          <span>Destino</span>
                          {totalCDSortField === 'cidade' && (totalCDSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />)}
                        </div>
                      </th>
                      <th className="py-2.5 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setTotalCDSortField('nf'); setTotalCDSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                        <div className="flex items-center gap-1">
                          <span>Nota Fiscal</span>
                          {totalCDSortField === 'nf' && (totalCDSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />)}
                        </div>
                      </th>
                      <th className="py-2.5 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setTotalCDSortField('tipo'); setTotalCDSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                        <div className="flex items-center gap-1">
                          <span>Tipo</span>
                          {totalCDSortField === 'tipo' && (totalCDSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />)}
                        </div>
                      </th>
                      <th className="py-2.5 px-4 text-center cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setTotalCDSortField('tempo'); setTotalCDSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                        <div className="flex items-center justify-center gap-1">
                          <span>Dias no CD</span>
                          {totalCDSortField === 'tempo' && (totalCDSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />)}
                        </div>
                      </th>
                      <th className="py-2.5 px-4 text-center">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900/50">
                    {totalCDList.map((p) => {
                      const tempoCD = p.dataFaturamento ? getDaysCount(p.dataFaturamento, undefined, baseDate) : 0;
                      const isFaturado = !!p.nf;
                      return (
                        <tr key={p.id} className="hover:bg-zinc-900/20 transition-colors border-l-2 border-transparent hover:border-blue-500/40">
                          <td className="py-2.5 px-4 font-mono font-bold text-blue-400">#{p.pedido}</td>
                          <td className="py-2.5 px-4 font-bold text-zinc-100 uppercase tracking-tight truncate max-w-[150px]">{p.cliente}</td>
                          <td className="py-2.5 px-4 text-zinc-400 text-[11px]">{p.cidade} - {p.uf}</td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-zinc-300">{p.nf || <span className="text-zinc-600 italic text-[10px]">Pendente</span>}</td>
                          <td className="py-2.5 px-4">
                            {isFaturado ? (
                              <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-blue-950/40 text-blue-400 border border-blue-900/20">
                                A EXPEDIR
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-amber-950/40 text-[#e5c583] border border-amber-900/20">
                                A FATURAR
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            {p.dataFaturamento ? (
                              <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold font-mono border ${
                                tempoCD > 3 
                                  ? 'bg-rose-950/40 text-rose-400 border-rose-900/20' 
                                  : 'bg-emerald-950/40 text-emerald-400 border-emerald-900/20'
                              }`}>
                                {tempoCD} {tempoCD === 1 ? 'dia' : 'dias'}
                              </span>
                            ) : (
                              <span className="text-zinc-600 italic text-[10px]">Aguard. Fat</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <button
                              onClick={() => {
                                setForceAtrasadoFleg(false);
                                setForceStatusFilter('TODOS');
                                setActiveTab('pedidos');
                                setShowTotalCDModal(false);
                              }}
                              className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 text-blue-400 hover:text-white border border-zinc-800 rounded text-[9px] font-black tracking-wide transition-all uppercase cursor-pointer"
                            >
                              Tratar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-zinc-800 mt-2">
              <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                Total registrado no CD: <strong className="text-blue-400">{totalCDList.length}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowTotalCDModal(false)}
                  className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
                <button
                  type="button"
                  onClick={handleExportCDListCsv}
                  className="px-4 py-2 text-xs font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                  title="Exportar listagem atual do CD para validação manual"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar CSV CD</span>
                </button>
                {totalCDList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setForceAtrasadoFleg(false);
                      setForceStatusFilter('TODOS');
                      setActiveTab('pedidos');
                      setShowTotalCDModal(false);
                    }}
                    className="px-4 py-2 text-xs font-bold bg-blue-500 hover:bg-blue-450 text-zinc-950 rounded-lg shadow-md transition-all font-sans cursor-pointer flex items-center gap-1"
                  >
                    <span>Abrir Mesa GERAL</span>
                    <ChevronRight className="w-3.5 h-3.5 font-bold" />
                  </button>
                )}
              </div>
            </div>
            
          </div>
        </div>
      )}

      {/* Modal: Total Expedido (Histórico de Saídas por Dia) */}
      {showTotalExpedidoModal && (() => {
        // Find all orders that have exited (has dataSaida)
        const listSaidas = (pedidosAtivos || []).filter(p => p.dataSaida && p.dataSaida.trim() !== '' && p.dataSaida.trim() !== '-');
        
        // Group by departure date (dataSaida)
        const groups: { [key: string]: PedidoItem[] } = {};
        listSaidas.forEach(p => {
          const date = p.dataSaida!;
          if (!groups[date]) {
            groups[date] = [];
          }
          groups[date].push(p);
        });

        // Sorted list of dates descending (most recent date first)
        const sortedDates = Object.keys(groups).sort((a, b) => b.localeCompare(a));

        // Auto selection if selectedExpedidoDate is not set or not valid anymore
        let activeDate = selectedExpedidoDate;
        if (!activeDate && sortedDates.length > 0) {
          activeDate = sortedDates[0];
        } else if (activeDate && !sortedDates.includes(activeDate)) {
          activeDate = sortedDates[0] || null;
        }

        // Filtered orders for the selected activeDate
        const ordersForDate = activeDate ? groups[activeDate] || [] : [];
        
        // Apply search query filter
        const filteredOrdersForDate = ordersForDate.filter(p => {
          const query = expedidoSearchText.toLowerCase();
          return (
            p.pedido.toLowerCase().includes(query) ||
            p.cliente.toLowerCase().includes(query) ||
            (p.nf && p.nf.toLowerCase().includes(query)) ||
            (p.cidade && p.cidade.toLowerCase().includes(query)) ||
            (p.uf && p.uf.toLowerCase().includes(query)) ||
            (p.transportadora && p.transportadora.toLowerCase().includes(query))
          );
        });

        return (
          <div id="modal-total-expedido" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
            <div className="bg-[#0a0a0c] border border-green-500/30 rounded-xl max-w-6xl w-full p-6 shadow-2xl shadow-green-950/20 flex flex-col h-[85vh]">
              
              {/* Header */}
              <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-green-500/10 rounded-lg text-green-400">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Painel: Pedidos Expedidos</h3>
                    <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Histórico diário de expedição e carregamentos concluídos no CD</p>
                  </div>
                </div>
                <button 
                  id="btn-close-total-expedido"
                  onClick={() => {
                    setShowTotalExpedidoModal(false);
                    setExpedidoSearchText('');
                  }}
                  className="text-zinc-400 hover:text-green-400 transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                  title="Fechar Janela"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Total Summary Row within modal */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 my-3">
                <div className="bg-green-950/15 border border-green-900/30 rounded-lg p-3 flex flex-col justify-between">
                  <span className="text-[9px] font-bold text-green-400/80 uppercase tracking-wider">TOTAL HISTÓRICO EXPEDIDO</span>
                  <span className="text-2xl font-black text-green-400 mt-1">{listSaidas.length} <span className="text-xs text-zinc-500 font-normal">pedidos concluídos</span></span>
                </div>
                <div className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-3 flex flex-col justify-between">
                  <span className="text-[9px] font-bold text-zinc-400/80 uppercase tracking-wider">DIAS COM EXPEDIÇÃO</span>
                  <span className="text-2xl font-black text-zinc-200 mt-1">{sortedDates.length} <span className="text-xs text-zinc-500 font-normal">datas registradas</span></span>
                </div>
                <div className="bg-emerald-950/10 border border-emerald-900/20 rounded-lg p-3 flex flex-col justify-between">
                  <span className="text-[9px] font-bold text-emerald-400/80 uppercase tracking-wider">MÉDIA DIÁRIA</span>
                  <span className="text-2xl font-black text-emerald-400 mt-1">
                    {sortedDates.length > 0 ? (listSaidas.length / sortedDates.length).toFixed(1) : '0'} 
                    <span className="text-xs text-zinc-555 font-normal font-sans"> ped/dia</span>
                  </span>
                </div>
              </div>

              {/* Main Workspace: Split columns */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0 overflow-hidden">
                
                {/* Left Side: Calendar dates */}
                <div className="lg:col-span-4 flex flex-col h-full min-h-0">
                  <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-2 select-none">Selecione uma Data de Saída</h4>
                  
                  <div className="overflow-y-auto flex-1 border border-zinc-850 rounded-lg bg-zinc-950/40 divide-y divide-zinc-900/60 p-1.5 space-y-1">
                    {sortedDates.length === 0 ? (
                      <div className="text-center py-12 text-zinc-500 font-sans">
                        <Truck className="w-8 h-8 text-zinc-650 mx-auto mb-2 animate-bounce" />
                        <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">Sem saídas registradas</p>
                        <p className="text-[10px] text-zinc-650 mt-1 max-w-[200px] mx-auto">Insira a data de saída nos pedidos para registrar expedições.</p>
                      </div>
                    ) : (
                      sortedDates.map(date => {
                        const count = groups[date].length;
                        const isSelected = activeDate === date;
                        return (
                          <button
                            key={date}
                            type="button"
                            onClick={() => {
                              setSelectedExpedidoDate(date);
                              setExpedidoSearchText('');
                            }}
                            className={`w-full flex items-center justify-between p-2.5 rounded-lg text-left transition-all border outline-none cursor-pointer ${
                              isSelected
                                ? 'bg-green-950/30 border-green-500/40 text-green-400 font-extrabold shadow-sm'
                                : 'bg-zinc-900/30 hover:bg-zinc-900 border-transparent text-zinc-300 hover:text-white'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <Calendar className={`w-4 h-4 ${isSelected ? 'text-green-400' : 'text-zinc-500'}`} />
                              <span className="text-sm font-mono tracking-tight font-bold">
                                {date.split('-').reverse().join('/')}
                              </span>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold font-mono ${
                              isSelected
                                ? 'bg-green-500 text-zinc-950 font-black'
                                : 'bg-zinc-800 text-zinc-450'
                            }`}>
                              {count} {count === 1 ? 'ped' : 'peds'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Side: Detailed orders table */}
                <div className="lg:col-span-8 flex flex-col h-full min-h-0 bg-zinc-950/50 border border-zinc-850 rounded-lg p-3.5">
                  {activeDate ? (
                    <div className="flex flex-col h-full min-h-0 font-sans">
                      
                      {/* Subheader context with Search filter */}
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-zinc-850 mb-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-black text-zinc-100 uppercase tracking-wider">
                              Saídas de {activeDate.split('-').reverse().join('/')}
                            </h4>
                            <span className="bg-green-500/10 text-green-400 border border-green-500/20 text-[10px] font-bold font-mono px-2 py-0.5 rounded-full">
                              {ordersForDate.length} pedidos expedidos
                            </span>
                          </div>
                          <p className="text-[10px] text-zinc-500 mt-0.5">Lista de produtos carregados e liberados pelo CD nesta data</p>
                        </div>

                        {/* Search Input inside date detail block */}
                        {ordersForDate.length > 0 && (
                          <div className="relative max-w-xs w-full">
                            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                            <input
                              type="text"
                              value={expedidoSearchText}
                              onChange={(e) => setExpedidoSearchText(e.target.value)}
                              placeholder="Buscar nesta data..."
                              className="w-full bg-[#0e0e11] border border-zinc-800 rounded-lg py-1 px-3 text-xs pl-8 text-zinc-200 placeholder-zinc-550 outline-none focus:border-green-500/50 focus:ring-1 focus:ring-green-500/20 transition-all font-sans"
                            />
                            {expedidoSearchText && (
                              <button
                                onClick={() => setExpedidoSearchText('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white transition-colors cursor-pointer text-[10px]"
                                title="Limpar Filtro"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Orders table */}
                      <div className="overflow-y-auto flex-1 border border-zinc-900 bg-zinc-950/60 rounded-lg">
                        {filteredOrdersForDate.length === 0 ? (
                          <div className="text-center py-16 text-zinc-500 font-sans">
                            <Search className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
                            <p className="text-xs font-bold uppercase tracking-wider text-zinc-550">Nenhum pedido encontrado</p>
                            <p className="text-[10px] text-zinc-650 mt-1">Experimente outro termo de busca ou mude de data.</p>
                          </div>
                        ) : (
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-zinc-900/50 text-[10px] text-zinc-500 uppercase font-bold tracking-wider border-b border-zinc-850 select-none">
                                <th className="py-2.5 px-3">Pedido</th>
                                <th className="py-2.5 px-3">Cliente</th>
                                <th className="py-2.5 px-3">Destino</th>
                                <th className="py-2.5 px-3">NF</th>
                                <th className="py-2.5 px-3">Ordem Carga</th>
                                <th className="py-2.5 px-3">Transportadora</th>
                                <th className="py-2.5 px-3 text-center">Ações</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-900/50">
                              {filteredOrdersForDate.map((p) => (
                                <tr key={p.id} className="hover:bg-zinc-900/20 transition-colors border-l-2 border-transparent hover:border-green-500/40">
                                  <td className="py-2 px-3 font-mono font-black text-green-400">#{p.pedido}</td>
                                  <td className="py-2 px-3 font-bold text-zinc-200 uppercase tracking-tight truncate max-w-[120px]" title={p.cliente}>
                                    {p.cliente}
                                  </td>
                                  <td className="py-2 px-3 text-zinc-400 text-[10px] truncate max-w-[100px]" title={`${p.cidade} - ${p.uf}`}>
                                    {p.cidade} - {p.uf}
                                  </td>
                                  <td className="py-2 px-3 font-mono font-semibold text-zinc-300">{p.nf || '-'}</td>
                                  <td className="py-2 px-3 font-mono text-zinc-400">{p.ordemCarga || '-'}</td>
                                  <td className="py-2 px-3 text-zinc-450 font-sans truncate max-w-[100px]" title={p.transportadora || '-'}>
                                    {p.transportadora || '-'}
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setForcePedidoFilter(p.pedido);
                                        setForceAtrasadoFleg(false);
                                        setForceStatusFilter('TODOS');
                                        setActiveTab('pedidos');
                                        setShowTotalExpedidoModal(false);
                                        setExpedidoSearchText('');
                                      }}
                                      className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 text-green-400 hover:text-white border border-zinc-800 rounded text-[9px] font-black tracking-wide transition-all uppercase cursor-pointer"
                                      title="Localizar pedido na planilha principal para edição ou auditoria"
                                    >
                                      Tratar
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-zinc-500">
                      <Calendar className="w-10 h-10 text-zinc-800 mb-3 animate-pulse" />
                      <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">Nenhuma data selecionada</p>
                      <p className="text-[10px] text-zinc-600 mt-1 max-w-[250px]">Selecione uma data na lista lateral para carregar os respectivos pedidos despachados.</p>
                    </div>
                  )}
                </div>

              </div>

              {/* Footer */}
              <div className="flex items-center justify-between pt-3 border-t border-zinc-800 mt-3 select-none">
                <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                  Data ativa selecionada: <strong className="text-green-400">{activeDate ? activeDate.split('-').reverse().join('/') : 'Nenhuma'}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowTotalExpedidoModal(false);
                    setExpedidoSearchText('');
                  }}
                  className="px-4 py-2 text-xs font-bold bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
              </div>

            </div>
          </div>
        );
      })()}

      {/* Modal: A Faturar */}
      {showFaturarModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0a0a0c] border border-amber-500/30 rounded-xl max-w-4xl w-full p-6 shadow-2xl shadow-amber-950/20 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-500/10 rounded-lg text-amber-500">
                  <DollarSign className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Relatório: Pedidos A Faturar</h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Pedidos ativos no CD que ainda aguardam a emissão da Nota Fiscal (Status: PENDENTE)</p>
                </div>
              </div>
              <button 
                onClick={() => setShowFaturarModal(false)}
                className="text-zinc-400 hover:text-amber-550 transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                title="Fechar Relatório"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Interactive Sorting Panel & Export inside modal */}
            <div className="bg-zinc-950/50 p-3 rounded-lg border border-zinc-900 flex flex-col sm:flex-row items-center justify-between gap-3 my-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Ordenar por:</span>
                {[
                  { id: 'pedido', label: 'Nº Pedido' },
                  { id: 'cliente', label: 'Cliente' },
                  { id: 'cidade', label: 'Destino' },
                  { id: 'valor', label: 'Valor NF' },
                ].map((opt) => {
                  const isActive = faturarSortField === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (isActive) {
                          setFaturarSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setFaturarSortField(opt.id);
                          setFaturarSortDirection('asc');
                        }
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        isActive 
                          ? 'bg-amber-900/20 text-amber-400 border border-amber-500/30' 
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-zinc-200 hover:bg-zinc-800'
                      }`}
                    >
                      {opt.label}
                      {isActive && (
                        faturarSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-amber-400" /> : <ArrowDown className="w-3 h-3 text-amber-400" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Direção:</span>
                  <div className="inline-flex rounded-md bg-zinc-900 border border-zinc-800 p-0.5">
                    <button
                      type="button"
                      onClick={() => setFaturarSortDirection('asc')}
                      className={`px-2 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer ${
                        faturarSortDirection === 'asc' 
                          ? 'bg-amber-500 text-zinc-950 font-black' 
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Crescente
                    </button>
                    <button
                      type="button"
                      onClick={() => setFaturarSortDirection('desc')}
                      className={`px-2 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer ${
                        faturarSortDirection === 'desc' 
                          ? 'bg-amber-500 text-zinc-950 font-black' 
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Decrescente
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleExportFaturarListCsv}
                  className="px-2.5 py-1 text-[11px] font-bold bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded flex items-center gap-1 transition-all cursor-pointer font-sans"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar CSV</span>
                </button>
              </div>
            </div>

            {/* List Table Container */}
            <div className="overflow-y-auto my-2 flex-1 border border-zinc-800/80 rounded-lg bg-zinc-950/40 divide-y divide-zinc-850">
              {(() => {
                if (faturarList.length === 0) {
                  return (
                    <div className="text-center py-12 text-zinc-400 font-sans">
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-505">Nenhum Pedido Pendente de Faturamento!</p>
                      <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto">Toda a carteira ativa está faturada ou despachada.</p>
                    </div>
                  );
                }

                return (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-900/60 text-[10px] text-zinc-400 uppercase font-black tracking-wider border-b border-zinc-800 select-none">
                        <th className="py-3 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setFaturarSortField('pedido'); setFaturarSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                          <div className="flex items-center gap-1">
                            <span>Pedido</span>
                            {faturarSortField === 'pedido' && (faturarSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-amber-400" /> : <ArrowDown className="w-3 h-3 text-amber-400" />)}
                          </div>
                        </th>
                        <th className="py-3 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setFaturarSortField('cliente'); setFaturarSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                          <div className="flex items-center gap-1">
                            <span>Cliente</span>
                            {faturarSortField === 'cliente' && (faturarSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-amber-400" /> : <ArrowDown className="w-3 h-3 text-amber-400" />)}
                          </div>
                        </th>
                        <th className="py-3 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setFaturarSortField('cidade'); setFaturarSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                          <div className="flex items-center gap-1">
                            <span>Destino</span>
                            {faturarSortField === 'cidade' && (faturarSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-amber-400" /> : <ArrowDown className="w-3 h-3 text-amber-400" />)}
                          </div>
                        </th>
                        <th className="py-3 px-4 font-medium">Situação</th>
                        <th className="py-3 px-4 text-center">Status</th>
                        <th className="py-3 px-4 text-center">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/50">
                      {faturarList.map((p) => {
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/20 transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-amber-400">#{p.pedido}</td>
                            <td className="py-3 px-4 font-bold text-zinc-200 uppercase tracking-tight truncate max-w-[200px]">{p.cliente}</td>
                            <td className="py-3 px-4 text-zinc-400 text-[11px]">{p.cidade} - {p.uf}</td>
                            <td className="py-3 px-4 text-[11px] text-zinc-400 italic">Aguardando Faturamento PCP</td>
                            <td className="py-3 px-4 text-center">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950/40 text-amber-400 border border-amber-900/25">
                                PENDENTE
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <button
                                onClick={() => {
                                  setForceAtrasadoFleg(false);
                                  setForceStatusFilter('PENDENTE');
                                  setActiveTab('pedidos');
                                  setShowFaturarModal(false);
                                }}
                                className="px-2.5 py-1 bg-amber-950/25 hover:bg-amber-950/50 text-amber-400 hover:text-amber-300 border border-amber-900/30 rounded text-[10px] font-black tracking-wide transition-all uppercase cursor-pointer"
                              >
                                Tratar Pedido
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
              <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                Total A Faturar: <strong className="text-amber-400">{pedidosAtivos.filter(p => !p.nf && !p.dataSaida).length}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowFaturarModal(false)}
                  className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
                {pedidosAtivos.filter(p => !p.nf && !p.dataSaida).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setForceAtrasadoFleg(false);
                      setForceStatusFilter('PENDENTE');
                      setActiveTab('pedidos');
                      setShowFaturarModal(false);
                    }}
                    className="px-4 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-450 text-zinc-950 rounded-lg shadow-md transition-all font-sans cursor-pointer flex items-center gap-1"
                  >
                    <span>Abrir na Mesa de Pedidos</span>
                    <ChevronRight className="w-3.5 h-3.5 font-bold" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: A Expedir */}
      {showExpedirModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0a0a0c] border border-sky-500/30 rounded-xl max-w-4xl w-full p-6 shadow-2xl shadow-sky-950/20 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-sky-500/10 rounded-lg text-sky-500">
                  <Truck className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-100 uppercase tracking-widest">Relatório: Pedidos A Expedir</h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">Pedidos já faturados que aguardam carregamento e saída do pátio / CD (Status: FATURADO)</p>
                </div>
              </div>
              <button 
                onClick={() => setShowExpedirModal(false)}
                className="text-zinc-400 hover:text-sky-500 transition-colors p-1 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                title="Fechar Relatório"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Interactive Sorting Panel & Export inside modal */}
            <div className="bg-zinc-950/50 p-3 rounded-lg border border-zinc-900 flex flex-col sm:flex-row items-center justify-between gap-3 my-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Ordenar por:</span>
                {[
                  { id: 'pedido', label: 'Nº Pedido' },
                  { id: 'nf', label: 'Nota Fiscal' },
                  { id: 'cliente', label: 'Cliente' },
                  { id: 'cidade', label: 'Destino' },
                  { id: 'tempo', label: 'Dias no CD' },
                  { id: 'valor', label: 'Valor NF' },
                ].map((opt) => {
                  const isActive = expedirSortField === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (isActive) {
                          setExpedirSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setExpedirSortField(opt.id);
                          setExpedirSortDirection('asc');
                        }
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        isActive 
                          ? 'bg-sky-900/20 text-sky-400 border border-sky-500/30' 
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-zinc-200 hover:bg-zinc-800'
                      }`}
                    >
                      {opt.label}
                      {isActive && (
                        expedirSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-sky-400" /> : <ArrowDown className="w-3 h-3 text-sky-400" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Direção:</span>
                  <div className="inline-flex rounded-md bg-zinc-900 border border-zinc-800 p-0.5">
                    <button
                      type="button"
                      onClick={() => setExpedirSortDirection('asc')}
                      className={`px-2 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer ${
                        expedirSortDirection === 'asc' 
                          ? 'bg-sky-500 text-zinc-950 font-black' 
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Crescente
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpedirSortDirection('desc')}
                      className={`px-2 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer ${
                        expedirSortDirection === 'desc' 
                          ? 'bg-sky-500 text-zinc-950 font-black' 
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Decrescente
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleExportExpedirListCsv}
                  className="px-2.5 py-1 text-[11px] font-bold bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 rounded flex items-center gap-1 transition-all cursor-pointer font-sans"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar CSV</span>
                </button>
              </div>
            </div>

            {/* List Table Container */}
            <div className="overflow-y-auto my-2 flex-1 border border-zinc-800/80 rounded-lg bg-zinc-950/40 divide-y divide-zinc-850">
              {(() => {
                if (expedirList.length === 0) {
                  return (
                    <div className="text-center py-12 text-zinc-400 font-sans">
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-505">Nenhum Pedido Pendente de Expedição!</p>
                      <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto">Toda a carteira ativa faturada já foi devidamente expedida e saiu do CD.</p>
                    </div>
                  );
                }

                return (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-900/60 text-[10px] text-zinc-400 uppercase font-black tracking-wider border-b border-zinc-800 font-sans select-none">
                        <th className="py-3 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setExpedirSortField('pedido'); setExpedirSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                          <div className="flex items-center gap-1">
                            <span>Pedido</span>
                            {expedirSortField === 'pedido' && (expedirSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-sky-400" /> : <ArrowDown className="w-3 h-3 text-sky-400" />)}
                          </div>
                        </th>
                        <th className="py-3 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setExpedirSortField('nf'); setExpedirSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                          <div className="flex items-center gap-1">
                            <span>Nota Fiscal</span>
                            {expedirSortField === 'nf' && (expedirSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-sky-400" /> : <ArrowDown className="w-3 h-3 text-sky-400" />)}
                          </div>
                        </th>
                        <th className="py-3 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setExpedirSortField('cliente'); setExpedirSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                          <div className="flex items-center gap-1">
                            <span>Cliente</span>
                            {expedirSortField === 'cliente' && (expedirSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-sky-400" /> : <ArrowDown className="w-3 h-3 text-sky-400" />)}
                          </div>
                        </th>
                        <th className="py-3 px-4 cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setExpedirSortField('cidade'); setExpedirSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                          <div className="flex items-center gap-1">
                            <span>Destino</span>
                            {expedirSortField === 'cidade' && (expedirSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-sky-400" /> : <ArrowDown className="w-3 h-3 text-sky-400" />)}
                          </div>
                        </th>
                        <th className="py-3 px-4">Transportadora</th>
                        <th className="py-3 px-4">Faturamento</th>
                        <th className="py-3 px-4 text-center cursor-pointer hover:bg-zinc-805 hover:text-white transition-colors" onClick={() => { setExpedirSortField('tempo'); setExpedirSortDirection(prev => prev === 'asc' ? 'desc' : 'asc'); }}>
                          <div className="flex items-center gap-1 justify-center">
                            <span>Dias no CD</span>
                            {expedirSortField === 'tempo' && (expedirSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-sky-400" /> : <ArrowDown className="w-3 h-3 text-sky-400" />)}
                          </div>
                        </th>
                        <th className="py-3 px-4 text-center">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/50">
                      {expedirList.map((p) => {
                        const tempoDias = p.dataFaturamento ? getDaysCount(p.dataFaturamento, undefined, baseDate) : 0;
                        const isAtrasado = tempoDias > 3;
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/20 transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-sky-400">#{p.pedido}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-zinc-300">{p.nf}</td>
                            <td className="py-3 px-4 font-bold text-zinc-200 uppercase tracking-tight truncate max-w-[150px]">{p.cliente}</td>
                            <td className="py-3 px-4 text-zinc-400 text-[11px]">{p.cidade} - {p.uf}</td>
                            <td className="py-3 px-4 text-zinc-350">{p.transportadora || <span className="text-zinc-650 text-[10px] italic">Não Definida</span>}</td>
                            <td className="py-3 px-4 text-zinc-400">{p.dataFaturamento ? p.dataFaturamento.split('-').reverse().join('/') : '-'}</td>
                            <td className="py-3 px-4 text-center">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${isAtrasado ? 'bg-red-950/40 text-red-400 border border-red-900/25' : 'bg-green-950/40 text-green-400 border border-green-900/25'}`}>
                                {tempoDias} dias
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <button
                                onClick={() => {
                                  setForceAtrasadoFleg(false);
                                  setForceStatusFilter('FATURADO');
                                  setActiveTab('pedidos');
                                  setShowExpedirModal(false);
                                }}
                                className="px-2.5 py-1 bg-sky-950/25 hover:bg-sky-950/50 text-sky-400 hover:text-sky-300 border border-sky-900/30 rounded text-[10px] font-black tracking-wide transition-all uppercase cursor-pointer"
                              >
                                Tratar Pedido
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
              <span className="text-[10px] text-zinc-500 font-bold font-mono uppercase">
                Total A Expedir: <strong className="text-sky-400">{pedidosAtivos.filter(p => p.nf && !p.dataSaida).length}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowExpedirModal(false)}
                  className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar Janela
                </button>
                {pedidosAtivos.filter(p => p.nf && !p.dataSaida).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setForceAtrasadoFleg(false);
                      setForceStatusFilter('FATURADO');
                      setActiveTab('pedidos');
                      setShowExpedirModal(false);
                    }}
                    className="px-4 py-2 text-xs font-bold bg-sky-500 hover:bg-sky-450 text-zinc-950 rounded-lg shadow-md transition-all font-sans cursor-pointer flex items-center gap-1"
                  >
                    <span>Abrir na Mesa de Pedidos</span>
                    <ChevronRight className="w-3.5 h-3.5 font-bold" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating stackable toast alerts for newly detected dispatch delays */}
      {activeToasts.length > 0 && (
        <div className="fixed bottom-6 right-6 z-55 flex flex-col gap-3 font-sans max-w-sm w-full animate-fade-in">
          {activeToasts.map((toast) => (
            <div
              key={toast.id}
              className="relative bg-zinc-950/95 text-zinc-100 p-4 rounded-xl border border-red-500/40 shadow-[0_10px_30px_rgba(0,0,0,0.8)] shadow-red-950/20 backdrop-blur-md flex flex-col gap-2.5 transition-all duration-300 animate-slide-in hover:border-red-500/60"
            >
              {/* Alert Ribbon Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 bg-red-950/60 border border-red-900/35 px-2 py-0.5 rounded text-[9px] font-black tracking-widest text-red-400 uppercase animate-pulse">
                  <AlertCircle className="w-2.5 h-2.5" />
                  <span>Atraso Crítico CD</span>
                </div>
                <button
                  onClick={() => setActiveToasts(prev => prev.filter(t => t.id !== toast.id))}
                  className="text-zinc-500 hover:text-white transition-colors cursor-pointer"
                  title="Dispensar Alerta"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Toast Narrative Panel */}
              <div className="flex items-start gap-2.5">
                <Bell className="w-5 h-5 text-red-400 shrink-0 mt-0.5 animate-bounce" />
                <div>
                  <h4 className="text-xs font-black text-white leading-tight">
                    Pedido #{toast.orderNum}
                  </h4>
                  <p className="text-[10px] text-zinc-400 font-bold uppercase truncate max-w-[240px] mt-0.5">
                    {toast.cliente}
                  </p>
                  <p className="text-[10px] text-zinc-400 mt-1">
                    No pátio há <strong className="text-red-400 font-extrabold">{toast.diasAtraso} dias</strong> faturado sem saída.
                  </p>
                  <p className="text-[9px] text-zinc-500 mt-0.5">
                    Tptr: <span className="font-semibold text-zinc-300">{toast.transportadora}</span>
                  </p>
                </div>
              </div>

              {/* Action Trigger Buttons */}
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => {
                    setForceAtrasadoFleg(true);
                    setForceStatusFilter('FATURADO');
                    setActiveTab('pedidos');
                    setActiveToasts(prev => prev.filter(t => t.id !== toast.id));
                  }}
                  className="flex-1 bg-red-950/20 hover:bg-red-950/40 border border-red-900/40 text-red-400 hover:text-red-350 py-1.5 px-3 rounded-lg text-[10px] font-black uppercase tracking-wide transition-colors cursor-pointer text-center"
                >
                  Abrir Mesa e Tratar
                </button>
                <button
                  onClick={() => setActiveToasts(prev => prev.filter(t => t.id !== toast.id))}
                  className="bg-zinc-900 hover:bg-zinc-850 px-3 py-1.5 rounded-lg text-[10px] font-bold text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  Dispensar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}



    </div>
  );
}
