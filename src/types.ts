export interface PedidoItem {
  id: string; // Pedido (unique number or key)
  pedido: string;
  nf?: string;
  dataFaturamento?: string; // YYYY-MM-DD
  cliente: string;
  cidade: string;
  uf: string;
  valorNf?: number;
  ordemCarga?: string;
  dataSaida?: string; // YYYY-MM-DD
  status: 'PENDENTE' | 'FATURADO' | 'CONCLUÍDO';
  substatus: 'DISPONÍVEL PARA FATURAMENTO' | 'DISPONÍVEL PARA EXPEDIÇÃO' | 'EXPEDIDO';
  
  // Transport delivery tracking fields
  transportadora?: string;
  ctrc?: string;
  dataEntrega?: string; // YYYY-MM-DD
  sitTransporteOriginal?: string; // "Trânsito - No prazo", "Trânsito - Fora do prazo", etc.
  diasTransporte?: number; // Number of days from dataSaida to dataEntrega (or baseDate if unresolved)
  entregaManual?: boolean; // Flag to preserve manual delivery dates
  transportadoraManual?: boolean; // Flag to preserve manual carrier assignments

  // Desistance (Cancellation) fields so they don't enter the dashboard
  desistencia?: boolean;
  dataDesistencia?: string; // YYYY-MM-DD

  // Indicator for manually added or imported orders
  lancamentoManual?: boolean;

  // Observation / Delay updates from carrier
  obsTransportadora?: string;
  obsMotivoAtraso?: string;
  obsPrevisaoEntrega?: string;
}

export interface ImportLog {
  id: string;
  timestamp: string; // ISO String
  tipo: 'FATURAMENTO' | 'EXPEDIÇÃO' | 'PRAZOS';
  nomeArquivo: string;
  registrosNovos: number;
  registrosAtualizados: number;
}

export interface AlteracaoLog {
  id: string;
  timestamp: string;
  pedido: string;
  campo: string;
  valorAnterior: string;
  valorNovo: string;
  usuario: string; // e.g. "Sistema (Importação)" or "Manual"
}

export interface PrazoMetric {
  pedido: string;
  nf?: string;
  dataFaturamento?: string;
  cliente: string;
  cidade: string;
  uf: string;
  dias: number;
  categoriaPrazo: 'NO PRAZO' | 'ATENÇÃO' | 'EXPEDIR HOJE' | 'ATRASADO';
  cor: 'green' | 'yellow' | 'orange' | 'red';
}
