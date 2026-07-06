import { PedidoItem, ImportLog, AlteracaoLog } from '../types';

export const INITIAL_PEDIDOS: PedidoItem[] = [
  // CD - Disponível para Expedir - No Prazo (0 a 1 dia)
  {
    id: "1001",
    pedido: "1001",
    nf: "55041",
    dataFaturamento: "2026-06-02",
    cliente: "AMAZON BRASIL LTDA",
    cidade: "Cajamar",
    uf: "SP",
    valorNf: 12540.50,
    status: "FATURADO",
    substatus: "DISPONÍVEL PARA EXPEDIÇÃO"
  },
  {
    id: "1002",
    pedido: "1002",
    nf: "55042",
    dataFaturamento: "2026-06-01",
    cliente: "LOJAS AMERICANAS S.A.",
    cidade: "Serra",
    uf: "ES",
    valorNf: 8750.00,
    status: "FATURADO",
    substatus: "DISPONÍVEL PARA EXPEDIÇÃO"
  },
  // CD - Disponível para Expedir - Atenção (2 dias)
  {
    id: "1003",
    pedido: "1003",
    nf: "55043",
    dataFaturamento: "2026-05-31",
    cliente: "MAGAZINE LUIZA S/A",
    cidade: "Franca",
    uf: "SP",
    valorNf: 14200.90,
    status: "FATURADO",
    substatus: "DISPONÍVEL PARA EXPEDIÇÃO"
  },
  // CD - Disponível para Expedir - Expedir Hoje (3 dias)
  {
    id: "1004",
    pedido: "1004",
    nf: "55044",
    dataFaturamento: "2026-05-30",
    cliente: "VIVARA PARTICIPAÇÕES",
    cidade: "Manaus",
    uf: "AM",
    valorNf: 31050.00,
    status: "FATURADO",
    substatus: "DISPONÍVEL PARA EXPEDIÇÃO"
  },
  // CD - Disponível para Expedir - Atrasado (> 3 dias)
  {
    id: "1005",
    pedido: "1005",
    nf: "55038",
    dataFaturamento: "2026-05-28",
    cliente: "CASAS BAHIA GROUP",
    cidade: "Volta Redonda",
    uf: "RJ",
    valorNf: 19800.00,
    status: "FATURADO",
    substatus: "DISPONÍVEL PARA EXPEDIÇÃO"
  },
  {
    id: "1006",
    pedido: "1006",
    nf: "55035",
    dataFaturamento: "2026-05-26",
    cliente: "MERCADO LIVRE S.R.L.",
    cidade: "Lauro de Freitas",
    uf: "BA",
    valorNf: 45600.00,
    status: "FATURADO",
    substatus: "DISPONÍVEL PARA EXPEDIÇÃO"
  },
  // CD - Disponível para Faturar (Pendente, sem NF)
  {
    id: "1007",
    pedido: "1007",
    cliente: "CENTAURO ESPORTES",
    cidade: "Belo Horizonte",
    uf: "MG",
    status: "PENDENTE",
    substatus: "DISPONÍVEL PARA FATURAMENTO"
  },
  {
    id: "1008",
    pedido: "1008",
    cliente: "RENNER DEPARTAMENTOS",
    cidade: "Porto Alegre",
    uf: "RS",
    status: "PENDENTE",
    substatus: "DISPONÍVEL PARA FATURAMENTO"
  },
  {
    id: "1009",
    pedido: "1009",
    cliente: "ALPARGATAS S.A.",
    cidade: "Campina Grande",
    uf: "PB",
    status: "PENDENTE",
    substatus: "DISPONÍVEL PARA FATURAMENTO"
  },
  // CD - Concluidos (Total Expedido)
  {
    id: "1010",
    pedido: "1010",
    nf: "55030",
    dataFaturamento: "2026-05-25",
    cliente: "AMAZON BRASIL LTDA",
    cidade: "Cajamar",
    uf: "SP",
    valorNf: 54300.00,
    ordemCarga: "OC-44901",
    dataSaida: "2026-05-27",
    status: "CONCLUÍDO",
    substatus: "EXPEDIDO"
  },
  {
    id: "1011",
    pedido: "1011",
    nf: "55031",
    dataFaturamento: "2026-05-26",
    cliente: "MAGAZINE LUIZA S/A",
    cidade: "Franca",
    uf: "SP",
    valorNf: 22400.00,
    ordemCarga: "OC-44902",
    dataSaida: "2026-05-27",
    status: "CONCLUÍDO",
    substatus: "EXPEDIDO"
  },
  {
    id: "1012",
    pedido: "1012",
    nf: "55032",
    dataFaturamento: "2026-05-28",
    cliente: "CASAS BAHIA GROUP",
    cidade: "Volta Redonda",
    uf: "RJ",
    valorNf: 9900.00,
    ordemCarga: "OC-44903",
    dataSaida: "2026-05-30",
    status: "CONCLUÍDO",
    substatus: "EXPEDIDO"
  },
  {
    id: "1013",
    pedido: "1013",
    nf: "55033",
    dataFaturamento: "2026-05-29",
    cliente: "CARREFOUR COMERCIO",
    cidade: "São Paulo",
    uf: "SP",
    valorNf: 15300.00,
    ordemCarga: "OC-44904",
    dataSaida: "2026-05-31",
    status: "CONCLUÍDO",
    substatus: "EXPEDIDO"
  }
];

export const INITIAL_IMPORT_LOGS: ImportLog[] = [
  {
    id: "log-1",
    timestamp: "2026-06-02T10:15:00Z",
    tipo: "FATURAMENTO",
    nomeArquivo: "faturamento_0206.xlsx",
    registrosNovos: 6,
    registrosAtualizados: 0
  },
  {
    id: "log-2",
    timestamp: "2026-06-02T11:30:00Z",
    tipo: "EXPEDIÇÃO",
    nomeArquivo: "expedicao_0206.xlsx",
    registrosNovos: 0,
    registrosAtualizados: 4
  }
];

export const INITIAL_ALTERACAO_LOGS: AlteracaoLog[] = [
  {
    id: "alt-1",
    timestamp: "2026-06-02T10:15:00Z",
    pedido: "1001",
    campo: "Criado",
    valorAnterior: "-",
    valorNovo: "Pedido faturado",
    usuario: "Sistema (Importação)"
  },
  {
    id: "alt-2",
    timestamp: "2026-06-02T11:30:00Z",
    pedido: "1010",
    campo: "Ordem de Carga",
    valorAnterior: "-",
    valorNovo: "OC-44901",
    usuario: "Sistema (Importação)"
  }
];
