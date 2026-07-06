import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { PedidoItem } from '../types';

// Helper to parse Excel Dates (handles serial numbers and standard date strings)
export function parseExcelDate(val: any): string {
  if (val === undefined || val === null || val === '') return '';
  
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, '0');
    const d = String(val.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  
  if (typeof val === 'number') {
    // Convert Excel serial number to date
    const date = new Date(Math.round((val - 25569) * 86400 * 1000));
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  
  if (typeof val === 'string') {
    const trimmed = val.trim();
    // YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.substring(0, 10);
    }
    // DD/MM/YYYY
    const matchDmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (matchDmy) {
      const day = matchDmy[1].padStart(2, '0');
      const month = matchDmy[2].padStart(2, '0');
      const year = matchDmy[3];
      return `${year}-${month}-${day}`;
    }

    // DD/MM/YY (2-digit year)
    const matchDmy2 = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/);
    if (matchDmy2) {
      const day = matchDmy2[1].padStart(2, '0');
      const month = matchDmy2[2].padStart(2, '0');
      const year = `20${matchDmy2[3]}`;
      return `${year}-${month}-${day}`;
    }
    
    const parsed = Date.parse(trimmed);
    if (!isNaN(parsed)) {
      const d = new Date(parsed);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  }
  
  return String(val).trim();
}

// Map column headers to standard key references
function normalizeKey(key: string): string {
  const normalized = key.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // remove accents
    .replace(/[^a-z0-9]/g, ""); // strip space and special chars
  
  if (
    normalized === "pedido" || 
    normalized === "numpedido" || 
    normalized === "idpedido" || 
    normalized === "codpedido" || 
    normalized === "nrofotus" || 
    normalized === "numeropedido" || 
    normalized === "nfotus" || 
    normalized === "numerofotus" || 
    normalized === "nofotus" || 
    normalized === "nºfotus" || 
    normalized === "codfotus" ||
    normalized === "nromunicipio" ||
    normalized === "id"
  ) {
    return "pedido";
  }
  if (
    normalized === "nf" || 
    normalized === "notafiscal" || 
    normalized === "numfe" || 
    normalized === "nfe" || 
    normalized === "numero" || 
    normalized === "nronota" ||
    normalized === "nrnota" ||
    normalized === "nota"
  ) {
    return "nf";
  }
  if (
    normalized === "datafaturamento" || 
    normalized === "datadefaturamento" || 
    normalized === "faturamento" || 
    normalized === "dtfat" || 
    normalized === "dtfaturamento" || 
    normalized === "dtdofaturamento" ||
    normalized === "datafat" ||
    normalized === "dtfaturamento"
  ) {
    return "dataFaturamento";
  }
  if (
    normalized === "cliente" || 
    normalized === "nomecliente" || 
    normalized === "razaosocial" || 
    normalized === "nomedoparceiro" || 
    normalized === "integrador"
  ) {
    return "cliente";
  }
  if (
    normalized === "cidade" || 
    normalized === "municipio" || 
    normalized === "nomecidade" || 
    normalized === "cidadedestino" ||
    normalized === "nomedacidade"
  ) {
    return "cidade";
  }
  if (
    normalized === "uf" || 
    normalized === "estado" || 
    normalized === "ufdoparceiro" || 
    normalized === "codufdedestino" || 
    normalized === "ufdestino"
  ) {
    return "uf";
  }
  if (
    normalized === "valornf" || 
    normalized === "valor" || 
    normalized === "valordafe" || 
    normalized === "valortotal" || 
    normalized === "vlrnota" || 
    normalized === "valornota" ||
    normalized === "valortotalnota"
  ) {
    return "valorNf";
  }
  if (
    normalized === "ordemdecarga" || 
    normalized === "ordemcarga" || 
    normalized === "oc" || 
    normalized === "carga" || 
    normalized === "ordem"
  ) {
    return "ordemCarga";
  }
  if (
    normalized === "datasaida" || 
    normalized === "datadesaida" || 
    normalized === "saida" || 
    normalized === "dtsaida" ||
    normalized === "dataembarque"
  ) {
    return "dataSaida";
  }
  if (
    normalized === "transportadora" || 
    normalized === "nometransportadora" || 
    normalized === "parceirotransportadora" ||
    normalized === "transp" ||
    normalized === "nomeparceiro"
  ) {
    return "transportadora";
  }
  if (normalized === "ctrc" || normalized === "conhecimento" || normalized === "numctrc") return "ctrc";
  if (normalized === "dtent" || normalized === "dataentrega" || normalized === "entregueem" || normalized === "dtentrega") return "dataEntrega";
  if (normalized === "situacao" || normalized === "situacaotransporte" || normalized === "statusentrega") return "situacao";
  if (normalized === "dtinicio" || normalized === "datainicio") return "dataInicio";
  
  return key;
}

// Resilient direct CSV (semicolon-delimited) parser that filters metadata rows
export function parseCsvSpreadsheet(
  text: string,
  tipo: 'FATURAMENTO' | 'EXPEDIÇÃO'
): { success: boolean; data: any[]; errors: string[] } {
  try {
    // Remove BOM (Byte Order Mark) dynamically if present
    const cleanText = text.replace(/^\uFEFF/, "");
    const lines = cleanText.split(/\r?\n/);
    
    // Dynamic delimiter detection
    let delimiter = ';';
    let maxCols = 0;
    const testDelimiters = [';', ',', '\t'];
    
    // Check first 15 lines to see which delimiter yields the most consistent columns/fields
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

    let headerLineIndex = -1;
    
    // Find the header line containing columns, ignoring empty or metadata rows
    for (let i = 0; i < Math.min(lines.length, 25); i++) {
      const line = lines[i];
      const cleanLine = line.replace(/[,;\t]/g, "").trim();
      if (cleanLine === "") continue; // skip pure separator lines

      const lowerLine = line.toLowerCase();
      if (lowerLine.includes('empresa') && (lowerLine.includes('nro. nota') || lowerLine.includes('nota') || lowerLine.includes('nronota') || lowerLine.includes('nro nota'))) {
        headerLineIndex = i;
        break;
      }
      if (
        lowerLine.includes('pedido') || 
        lowerLine.includes('cliente') || 
        lowerLine.includes('nro. fotus') || 
        lowerLine.includes('nro fotus') || 
        lowerLine.includes('integrador') || 
        lowerLine.includes('coletado') ||
        lowerLine.includes('uf destino') || 
        lowerLine.includes('cidade destino') ||
        lowerLine.includes('faturamento') ||
        lowerLine.includes('nf')
      ) {
        const parts = line.split(delimiter);
        if (parts.length >= 3) {
          headerLineIndex = i;
          break;
        }
      }
    }
    
    if (headerLineIndex === -1) {
      // Fallback: assume first line with substantial delimiter tokens and actual non-empty text is the header
      for (let i = 0; i < Math.min(lines.length, 10); i++) {
        const parts = lines[i].split(delimiter);
        const nonEmptyParts = parts.filter(p => p.trim() !== '');
        if (parts.length > 3 && nonEmptyParts.length > 2) {
          headerLineIndex = i;
          break;
        }
      }
    }
    
    if (headerLineIndex === -1) {
      return { success: false, data: [], errors: ["Cabeçalho de colunas não identificado no arquivo CSV."] };
    }
    
    const headers = lines[headerLineIndex].split(delimiter).map(h => h.trim());
    const dataRows = lines.slice(headerLineIndex + 1);
    
    const parsedData: any[] = [];
    const emptySeparators = delimiter + delimiter + delimiter + delimiter;
    
    dataRows.forEach((line) => {
      const trimmedLine = line.trim();
      if (!trimmedLine || trimmedLine.startsWith(emptySeparators)) return; // skip empty or final metadata lines
      
      const values: string[] = [];
      let inQuotes = false;
      let currentToken = '';
      for (let j = 0; j < trimmedLine.length; j++) {
        const char = trimmedLine[j];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === delimiter && !inQuotes) {
          values.push(currentToken.trim());
          currentToken = '';
        } else {
          currentToken += char;
        }
      }
      values.push(currentToken.trim());
      
      // Pad values to match header length if needed
      while (values.length < headers.length) {
        values.push('');
      }
      
      const rowObj: any = {};
      headers.forEach((header, index) => {
        if (!header) return;
        const normalizedKey = normalizeKey(header);
        const val = values[index];
        if (val !== undefined && val !== null && val !== '') {
          rowObj[normalizedKey] = val;
        } else if (rowObj[normalizedKey] === undefined) {
          rowObj[normalizedKey] = '';
        }
      });
      
      // Direct alias fallback mappings
      if (!rowObj.pedido) {
        if (rowObj.nrofotus) {
          rowObj.pedido = rowObj.nrofotus;
        } else if (rowObj.numeropedido) {
          rowObj.pedido = rowObj.numeropedido;
        }
      }
      
      if (!rowObj.nf && rowObj.nronota) {
        rowObj.nf = rowObj.nronota;
      }
      
      if (!rowObj.dataFaturamento && rowObj.dtdofaturamento) {
        const dateStr = String(rowObj.dtdofaturamento).trim();
        const match = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (match) {
          const day = match[1].padStart(2, '0');
          const month = match[2].padStart(2, '0');
          const year = match[3];
          rowObj.dataFaturamento = `${year}-${month}-${day}`;
        } else {
          rowObj.dataFaturamento = dateStr;
        }
      }
      
      if (rowObj.dataliberacaoop && !rowObj.dataFaturamento) {
        const opStr = String(rowObj.dataliberacaoop).trim();
        const opDateParts = opStr.split(' ');
        if (opDateParts[0]) {
          rowObj.dataFaturamento = parseExcelDate(opDateParts[0]);
        }
      }

      if (!rowObj.dataFaturamento && rowObj.data) {
        rowObj.dataFaturamento = parseExcelDate(rowObj.data);
      }
      
      if (!rowObj.cliente && rowObj.nomedoparceiro) {
        rowObj.cliente = rowObj.nomedoparceiro;
      }
      if (!rowObj.cliente && rowObj.integrador) {
        rowObj.cliente = rowObj.integrador;
      }
      
      if (!rowObj.cidade && rowObj.nomecidade) {
        rowObj.cidade = rowObj.nomecidade;
      }
      if (!rowObj.cidade && rowObj.cidadedestino) {
        rowObj.cidade = rowObj.cidadedestino;
      }
      
      if (!rowObj.uf && rowObj.ufdoparceiro) {
        rowObj.uf = rowObj.ufdoparceiro;
      } else if (!rowObj.uf && rowObj.codufdedestino) {
        rowObj.uf = rowObj.codufdedestino;
      } else if (!rowObj.uf && rowObj.ufdestino) {
        rowObj.uf = rowObj.ufdestino;
      }
      
      if (!rowObj.valorNf && rowObj.vlrnota) {
        rowObj.valorNf = rowObj.vlrnota;
      }
      if (!rowObj.valorNf && rowObj.valornota) {
        rowObj.valorNf = rowObj.valornota;
      }
      
      if (!rowObj.ordemCarga && rowObj.ordemdecarga) {
        rowObj.ordemCarga = rowObj.ordemdecarga;
      }
      if (!rowObj.ordemCarga && rowObj.ordem) {
        rowObj.ordemCarga = rowObj.ordem;
      }
      
      if (rowObj.coletado) {
        rowObj.coletado = String(rowObj.coletado).trim();
      }
      
      if (rowObj.pedido) {
        parsedData.push(rowObj);
      }
    });
    
    return { success: true, data: parsedData, errors: [] };
  } catch (err: any) {
    return { success: false, data: [], errors: ["Erro ao processar CSV de faturamento: " + err.message] };
  }
}

// Calculates elapsed days between date of invoice and current date (or shipping date)
export function getDaysCount(dataFaturamento: string | undefined, dataSaida?: string, baseDateStr = '2026-06-02'): number {
  if (!dataFaturamento) return 0;
  
  const start = new Date(dataFaturamento + 'T12:00:00'); // Use mid-day to avoid TZ problems
  const end = dataSaida ? new Date(dataSaida + 'T12:00:00') : new Date(baseDateStr + 'T12:00:00');
  
  const diffTime = end.getTime() - start.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return isNaN(diffDays) ? 0 : Math.max(0, diffDays);
}

// Get deadline properties
export function getPrazoStyle(dias: number): { categoria: 'NO PRAZO' | 'ATENÇÃO' | 'EXPEDIR HOJE' | 'ATRASADO'; cor: 'green' | 'yellow' | 'orange' | 'red'; label: string } {
  if (dias <= 1) {
    return { categoria: 'NO PRAZO', cor: 'green', label: 'No Prazo (0-1d)' };
  } else if (dias === 2) {
    return { categoria: 'ATENÇÃO', cor: 'yellow', label: 'Atenção (2d)' };
  } else if (dias === 3) {
    return { categoria: 'EXPEDIR HOJE', cor: 'orange', label: 'Expedir Hoje (3d)' };
  } else {
    return { categoria: 'ATRASADO', cor: 'red', label: `Atrasado (+${dias}d)` };
  }
}

// Parse uploaded excel file
export function parseExcelSpreadsheet(
  file: File,
  tipo: 'FATURAMENTO' | 'EXPEDIÇÃO'
): Promise<{ success: boolean; data: any[]; errors: string[] }> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        if (!data) {
          resolve({ success: false, data: [], errors: ["Falha ao ler conteúdo do arquivo."] });
          return;
        }
        
        const workbook = XLSX.read(data, { type: 'binary', cellDates: false });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        
        // Convert sheet to json coordinates
        const rawRows = XLSX.utils.sheet_to_json<any>(worksheet);
        
        if (rawRows.length === 0) {
          resolve({ success: false, data: [], errors: ["A planilha está vazia."] });
          return;
        }

        // Normalize rows key and map properties
        const records = rawRows.map((rawRow) => {
          const mappedRow: any = {};
          Object.keys(rawRow).forEach((origKey) => {
            const normalizedKey = normalizeKey(origKey);
            const val = rawRow[origKey];
            if (val !== undefined && val !== null && val !== '') {
              mappedRow[normalizedKey] = val;
            } else if (mappedRow[normalizedKey] === undefined) {
              mappedRow[normalizedKey] = '';
            }
          });
          return mappedRow;
        });

        resolve({ success: true, data: records, errors: [] });
      } catch (err: any) {
        resolve({ success: false, data: [], errors: [err?.message || "Erro desconhecido ao processar planilha."] });
      }
    };
    reader.onerror = () => {
      resolve({ success: false, data: [], errors: ["Falha na leitura do arquivo."] });
    };
    reader.readAsBinaryString(file);
  });
}

// Export data to Excel
export function exportPedidosToExcelFile(pedidos: PedidoItem[], baseDateStr = '2026-06-02') {
  const dataToExport = pedidos.map((p) => {
    const dias = p.dataFaturamento ? getDaysCount(p.dataFaturamento, p.dataSaida, baseDateStr) : 0;
    const prazo = p.dataFaturamento ? getPrazoStyle(dias).categoria : '-';
    
    return {
      'Pedido': p.pedido,
      'Cliente': p.cliente,
      'Cidade': p.cidade,
      'UF': p.uf,
      'NF': p.nf || 'Pendente',
      'Data Faturamento': p.dataFaturamento || '-',
      'Valor NF (R$)': p.valorNf ? p.valorNf.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '-',
      'Ordem de Carga': p.ordemCarga || '-',
      'Data Saída': p.dataSaida || '-',
      'Dias no CD / Aguardando': dias,
      'Status': p.status,
      'Substatus': p.substatus,
      'Controle de Prazo': prazo
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(dataToExport);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Gestão de PCP');
  
  // Save Excel file output
  XLSX.writeFile(workbook, `Gestao_PCP_Expedicao_${new Date().toISOString().slice(0,10)}.xlsx`);
}

// Export data to CSV for billing/claiming carriers
export function exportPedidosToCobrançaCsv(pedidos: PedidoItem[], baseDateStr = '2026-06-02') {
  const calculateDays = (startStr: string, endStr: string): number => {
    if (!startStr || !endStr) return 0;
    const s = new Date(startStr + 'T12:00:00');
    const e = new Date(endStr + 'T12:00:00');
    const diff = e.getTime() - s.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    return isNaN(days) ? 0 : Math.max(0, days);
  };

  const dataToExport = pedidos.map((p) => {
    const isDispatched = !!p.dataSaida;
    const isDelivered = !!p.dataEntrega;
    const dias = (p.dataSaida && p.dataEntrega)
      ? calculateDays(p.dataSaida, p.dataEntrega)
      : (isDelivered 
        ? (p.diasTransporte && p.diasTransporte > 0 ? p.diasTransporte : calculateDays(p.dataSaida!, p.dataEntrega!))
        : (isDispatched ? calculateDays(p.dataSaida!, baseDateStr) : 0));
    const excedeuSla = dias > 13;
    const precisaCobranca = isDispatched && !isDelivered && dias > 5;

    let situacaoSla = 'Aguardando Coleta';
    if (isDispatched) {
      if (isDelivered) {
        situacaoSla = excedeuSla ? 'Entregue com Atraso' : 'Entregue no Prazo';
      } else {
        situacaoSla = excedeuSla ? 'Atrasado em Trânsito' : 'Em Trânsito (No Prazo)';
      }
    }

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
      'Tempo em Trânsito (Dias)': dias,
      'SLA Limite Excedido?': excedeuSla ? 'SIM (>13d)' : 'NÃO',
      'Status do Prazo': situacaoSla,
      'Cobrança Necessária?': precisaCobranca ? 'COBRAR (Mais de 5 dias em trânsito)' : 'NÃO'
    };
  });

  if (dataToExport.length === 0) {
    return;
  }

  const headers = Object.keys(dataToExport[0]);
  const csvRows = [
    headers.join(';'), // Use Semicolon separator, standard for Excel in Brazil / Europe
    ...dataToExport.map(row => 
      headers.map(fieldName => {
        const value = row[fieldName as keyof typeof row];
        const stringified = value !== undefined && value !== null ? String(value) : '';
        // Escape quotes and wrap in quotes if contains semi-colon, newline or quote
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
  link.setAttribute('download', `Cobranca_Transportadoras_${dateStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// Export document list to beautifully formatted PDF report
export function exportPedidosToPdfFile(pedidos: PedidoItem[], baseDateStr = '2026-06-02') {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  // Color constants
  const primaryBg = [15, 23, 42]; // slate-900
  const headerText = [248, 250, 252]; // slate-50
  const accentGold = [217, 119, 6]; // amber-600

  // Title section
  doc.setFillColor(primaryBg[0], primaryBg[1], primaryBg[2]);
  doc.rect(0, 0, 297, 40, 'F');

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(255, 255, 255);
  doc.text('GESTÃO PCP & EXPEDIÇÃO PREMIUM', 15, 18);

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(156, 163, 175); // gray-400
  doc.text(`Relatório Executivo de PCP e Atividades. Gerado em: ${new Date().toLocaleString('pt-BR')}`, 15, 26);
  doc.text(`Data Base de Controle: ${baseDateStr}`, 15, 32);

  // Status statistics summarization banner
  const total = pedidos.length;
  const cdCount = pedidos.filter(p => p.status !== 'CONCLUÍDO').length;
  const faturar = pedidos.filter(p => !p.nf).length;
  const expedir = pedidos.filter(p => p.nf && !p.ordemCarga).length;
  const expedido = pedidos.filter(p => p.status === 'CONCLUÍDO').length;

  doc.setFillColor(255, 255, 255);
  doc.rect(15, 48, 267, 18, 'F');
  doc.setDrawColor(226, 232, 240); // border-slate-200
  doc.rect(15, 48, 267, 18, 'S');

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105); // slate-600
  doc.text('ESTATÍSTICAS GERAIS: ', 20, 58);

  doc.setFont('Helvetica', 'normal');
  doc.text(`Total CD: ${cdCount}  |  Aguardando NF: ${faturar}  |  Aguardando Expedição: ${expedir}  |  Expedido: ${expedido}`, 70, 58);

  // Table header
  let y = 76;
  doc.setFillColor(30, 41, 59); // slate-800
  doc.rect(15, y, 267, 8, 'F');

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(headerText[0], headerText[1], headerText[2]);
  
  doc.text('PEDIDO', 18, y + 5);
  doc.text('CLIENTE', 35, y + 5);
  doc.text('CIDADE/UF', 95, y + 5);
  doc.text('NF', 140, y + 5);
  doc.text('FATURAMENTO', 160, y + 5);
  doc.text('VALOR NF', 190, y + 5);
  doc.text('ORDEM CARGA', 215, y + 5);
  doc.text('DIAS', 245, y + 5);
  doc.text('STATUS/SUBSTATUS', 255, y + 5);

  // Table Rows
  y += 8;
  doc.setFont('Helvetica', 'normal');
  doc.setTextColor(51, 65, 85); // slate-700
  
  pedidos.forEach((p, idx) => {
    // Page boundary check
    if (y > 185) {
      doc.addPage();
      y = 15;
      // Re-draw table header
      doc.setFillColor(30, 41, 59);
      doc.rect(15, y, 267, 8, 'F');
      doc.setFont('Helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      doc.text('PEDIDO', 18, y + 5);
      doc.text('CLIENTE', 35, y + 5);
      doc.text('CIDADE/UF', 95, y + 5);
      doc.text('NF', 140, y + 5);
      doc.text('FATURAMENTO', 160, y + 5);
      doc.text('VALOR NF', 190, y + 5);
      doc.text('ORDEM CARGA', 215, y + 5);
      doc.text('DIAS', 245, y + 5);
      doc.text('STATUS/SUBSTATUS', 255, y + 5);
      y += 8;
      doc.setFont('Helvetica', 'normal');
    }

    // Row zebra stripes background
    if (idx % 2 === 0) {
      doc.setFillColor(248, 250, 252); // slate-50
      doc.rect(15, y, 267, 7, 'F');
    }

    doc.setTextColor(15, 23, 42); // slate-900
    doc.setFont('Helvetica', 'bold');
    doc.text(p.pedido, 18, y + 5);
    
    doc.setFont('Helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    
    // Trim client name to avoid overlap
    const clientName = p.cliente.length > 28 ? p.cliente.substring(0, 26) + '..' : p.cliente;
    doc.text(clientName, 35, y + 5);
    
    const location = `${p.cidade} / ${p.uf}`;
    const locationTrimmed = location.length > 20 ? location.substring(0, 18) + '..' : location;
    doc.text(locationTrimmed, 95, y + 5);
    
    doc.text(p.nf || 'Pendente', 140, y + 5);
    doc.text(p.dataFaturamento || '-', 160, y + 5);
    
    const valueStr = p.valorNf ? p.valorNf.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
    doc.text(valueStr, 190, y + 5);
    
    doc.text(p.ordemCarga || '-', 215, y + 5);
    
    const dias = p.dataFaturamento ? getDaysCount(p.dataFaturamento, p.dataSaida, baseDateStr) : 0;
    doc.text(String(dias), 245, y + 5);

    // Apply color to status text
    if (p.status === 'CONCLUÍDO') {
      doc.setTextColor(16, 185, 129); // green-500
      doc.text('CONCLUIDO (EXP)', 255, y + 5);
    } else if (p.status === 'FATURADO') {
      doc.setTextColor(56, 189, 248); // sky-400
      doc.text('FATURADO (DISP)', 255, y + 5);
    } else {
      doc.setTextColor(217, 119, 6); // amber-600
      doc.text('PENDENTE (FAT)', 255, y + 5);
    }

    y += 7;
  });

  // Footer text
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184); // slate-400
  doc.text('Gestão PCP & Expedição Premium - Todos os direitos reservados.', 15, 200);

  doc.save(`Relatorio_PCP_Premium_${new Date().toISOString().slice(0,10)}.pdf`);
}

// Parses Brazilian and standard foreign floats resiliently
export function parseSystemFloat(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return val;
  
  let str = String(val).trim();
  if (str.includes(',')) {
    str = str.replace(/\./g, ''); // Remove thousands separator dot
    str = str.replace(',', '.'); // Replace decimal separator comma with dot
  } else if (str.split('.').length > 2) {
    // Has multiple dots and no comma (e.g. "48.055.55" due to formatting error)
    str = str.replace(/\./g, '');
  }
  return parseFloat(str) || 0;
}
