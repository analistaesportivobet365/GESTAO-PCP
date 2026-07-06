import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc, setDoc, deleteDoc, disableNetwork, setLogLevel } from "firebase/firestore";
import { INITIAL_PEDIDOS, INITIAL_IMPORT_LOGS, INITIAL_ALTERACAO_LOGS } from "./src/data/mockData";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;
  const DB_PATH = path.join(process.cwd(), "src/data/db.json");

  // Support large file uploads for spreadsheets (up to 50MB)
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Local storage cache memory representation
  const QUOTA_STATUS_PATH = path.join(process.cwd(), "src/data/firestore_quota_status.json");

  function checkFirestoreQuotaExceeded(): boolean {
    if (fs.existsSync(QUOTA_STATUS_PATH)) {
      try {
        const raw = fs.readFileSync(QUOTA_STATUS_PATH, "utf-8");
        const status = JSON.parse(raw);
        if (status.isExceeded) {
          const now = Date.now();
          // Reset quota flag if 12 hours have passed
          if (now - status.timestamp < 12 * 60 * 60 * 1000) {
            return true;
          } else {
            try { fs.unlinkSync(QUOTA_STATUS_PATH); } catch (_) {}
          }
        }
      } catch (_) {}
    }
    return false;
  }

  // Initialize Firebase Firestore with local configuration
  let db: any = null;
  try {
    const firebaseConfigPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(firebaseConfigPath)) {
      const configRaw = fs.readFileSync(firebaseConfigPath, "utf-8");
      const firebaseConfig = JSON.parse(configRaw);
      const firebaseApp = initializeApp(firebaseConfig);
      
      // Silence noisy internal SDK background stream log error warnings
      try {
        setLogLevel("silent");
      } catch (logErr) {
        console.warn("Could not set Firestore log level to silent:", logErr);
      }
      
      db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
      console.log("Firebase Firestore successfully initialized on backend. ID:", firebaseConfig.firestoreDatabaseId);
      
      // If quota is already known to be exceeded, disable network immediately on start
      if (checkFirestoreQuotaExceeded()) {
        console.warn("Firestore quota is marked as exceeded. Disabling network immediately on start.");
        disableNetwork(db).catch(() => {});
      }
    } else {
      console.warn("No firebase-applet-config.json found. Backend running in offline local file mode.");
    }
  } catch (e) {
    console.error("Failed to bootstrap Firebase in server.ts, fallback activated:", e);
  }

  function markFirestoreQuotaExceeded() {
    try {
      const dir = path.dirname(QUOTA_STATUS_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(QUOTA_STATUS_PATH, JSON.stringify({
        isExceeded: true,
        timestamp: Date.now()
      }), "utf-8");
    } catch (_) {}
  }

  let localCacheDB: any = null;
  let lastLoadedPedidosChunks = 0;
  let lastLoadedImportLogsChunks = 0;
  let lastLoadedAlteracaoLogsChunks = 0;
  let firestoreSaveTimeout: NodeJS.Timeout | null = null;
  let isFirestoreQuotaExceeded = checkFirestoreQuotaExceeded();
  let quotaExceededTimestamp = isFirestoreQuotaExceeded ? Date.now() : 0;
  let isSavingToFirestore = false;
  let pendingSaveData: any = null;

  // Helper to load or initialize database (async supporting Firebase Firestore with split-document chunking)
  async function getDB(forceRefresh = false) {
    const readLocal = () => {
      if (fs.existsSync(DB_PATH)) {
        try {
          const fileContent = fs.readFileSync(DB_PATH, "utf-8");
          return JSON.parse(fileContent);
        } catch (e) {
          console.error("Error reading db.json, returning empty defaults", e);
        }
      }

      // Default template state using INITIAL mock data
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;
      const defaultBaseDate = (yyyy >= 2026 && yyyy < 2030) ? todayStr : "2026-06-08";
      const defaultSelectedMonth = (yyyy >= 2026 && yyyy < 2030) ? `${yyyy}-${mm}` : "2026-06";

      const defaults = {
        pedidos: INITIAL_PEDIDOS,
        importLogs: INITIAL_IMPORT_LOGS,
        alteracaoLogs: INITIAL_ALTERACAO_LOGS,
        baseDate: defaultBaseDate,
        selectedMonth: defaultSelectedMonth,
        excludedCarriers: [],
        carrierMappings: {},
        isFreshDefault: true
      };

      try {
        fs.writeFileSync(DB_PATH, JSON.stringify(defaults, null, 2), "utf-8");
      } catch (e) {
        console.error("Could not write initial db.json file", e);
      }

      return defaults;
    };

    // Return the cached database state immediately if already loaded and not forcing refresh
    if (localCacheDB && !forceRefresh) {
      return localCacheDB;
    }

    if (forceRefresh) {
      try {
        if (fs.existsSync(QUOTA_STATUS_PATH)) {
          fs.unlinkSync(QUOTA_STATUS_PATH);
        }
      } catch (_) {}
      isFirestoreQuotaExceeded = false;
      quotaExceededTimestamp = 0;
    }

    if (db && !checkFirestoreQuotaExceeded()) {
      try {
        const docRef = doc(db, "app_data", "main");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const remoteData = docSnap.data();

          // Reconstruct large arrays from chunk documents if indicators are present
          let pedidos: any[] = [];
          if (remoteData.pedidos_chunks && remoteData.pedidos_chunks > 0) {
            const chunkPromises = [];
            for (let i = 0; i < remoteData.pedidos_chunks; i++) {
              chunkPromises.push(getDoc(doc(db, "app_data", `pedidos_chunk_${i}`)));
            }
            const chunkSnaps = await Promise.all(chunkPromises);
            chunkSnaps.forEach(snap => {
              if (snap.exists() && snap.data().items) {
                pedidos = pedidos.concat(snap.data().items);
              }
            });
            lastLoadedPedidosChunks = remoteData.pedidos_chunks;
          } else {
            pedidos = remoteData.pedidos || [];
            lastLoadedPedidosChunks = 0;
          }

          let importLogs: any[] = [];
          if (remoteData.importLogs_chunks && remoteData.importLogs_chunks > 0) {
            const chunkPromises = [];
            for (let i = 0; i < remoteData.importLogs_chunks; i++) {
              chunkPromises.push(getDoc(doc(db, "app_data", `importLogs_chunk_${i}`)));
            }
            const chunkSnaps = await Promise.all(chunkPromises);
            chunkSnaps.forEach(snap => {
              if (snap.exists() && snap.data().items) {
                importLogs = importLogs.concat(snap.data().items);
              }
            });
            lastLoadedImportLogsChunks = remoteData.importLogs_chunks;
          } else {
            importLogs = remoteData.importLogs || [];
            lastLoadedImportLogsChunks = 0;
          }

          let alteracaoLogs: any[] = [];
          if (remoteData.alteracaoLogs_chunks && remoteData.alteracaoLogs_chunks > 0) {
            const chunkPromises = [];
            for (let i = 0; i < remoteData.alteracaoLogs_chunks; i++) {
              chunkPromises.push(getDoc(doc(db, "app_data", `alteracaoLogs_chunk_${i}`)));
            }
            const chunkSnaps = await Promise.all(chunkPromises);
            chunkSnaps.forEach(snap => {
              if (snap.exists() && snap.data().items) {
                alteracaoLogs = alteracaoLogs.concat(snap.data().items);
              }
            });
            lastLoadedAlteracaoLogsChunks = remoteData.alteracaoLogs_chunks;
          } else {
            alteracaoLogs = remoteData.alteracaoLogs || [];
            lastLoadedAlteracaoLogsChunks = 0;
          }

          const combinedData: any = {
            ...remoteData,
            pedidos,
            importLogs,
            alteracaoLogs
          };

          // Clean up internal keys before passing back to user/cache
          delete combinedData.pedidos_chunks;
          delete combinedData.importLogs_chunks;
          delete combinedData.alteracaoLogs_chunks;

          localCacheDB = combinedData;
          
          // Sync local filesystem backup just in case of future dropouts or dev audits
          try {
            fs.writeFileSync(DB_PATH, JSON.stringify(combinedData, null, 2), "utf-8");
          } catch (_) {}
          return combinedData;
        } else {
          // InitializeFirestore with local content if remote is missing
          const localData = readLocal();
          await saveDB(localData);
          return localData;
        }
      } catch (e: any) {
        const errorMsg = String(e);
        const isQuotaExceeded = errorMsg.includes("RESOURCE_EXHAUSTED") || 
                                errorMsg.includes("Quota limit exceeded") || 
                                (e.code && String(e.code).includes("resource-exhausted"));
        
        if (isQuotaExceeded) {
          console.warn("Firestore quota limit detected during load. Enabling offline local file backup fallback silently.");
          isFirestoreQuotaExceeded = true;
          quotaExceededTimestamp = Date.now();
          markFirestoreQuotaExceeded();
          if (db) {
            disableNetwork(db).catch(() => {});
          }
        } else {
          console.error("Error retrieving dashboard state from Firestore, standardizing to local disk:", e);
        }
      }
    }

    if (!localCacheDB) {
      localCacheDB = readLocal();
    }
    return localCacheDB;
  }

  async function saveDB(data: any) {
    localCacheDB = data;
    try {
      fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), "utf-8");
    } catch (e) {
      console.error("Failed to write to local db.json cache", e);
    }

    if (db) {
      // Check if Firestore quota is currently marked as exceeded
      if (isFirestoreQuotaExceeded || checkFirestoreQuotaExceeded()) {
        console.warn("Skipping Firestore sync: Firestore quota is exceeded. Running on local files only.");
        return;
      }

      // Debounce the Firestore writes to prevent rapid consecutive saves (e.g. from rapid keyboard inputs or multiple updates)
      if (firestoreSaveTimeout) {
        clearTimeout(firestoreSaveTimeout);
      }

      firestoreSaveTimeout = setTimeout(async () => {
        if (isSavingToFirestore) {
          // If a write is currently in progress, store this data as pending and defer execution
          pendingSaveData = data;
          console.log("Firestore write in progress. Deferring this state update to pending queue.");
          return;
        }

        const runSave = async (saveData: any) => {
          isSavingToFirestore = true;
          try {
            console.log("Executing scheduled batch upload to Firestore...");
            const docRef = doc(db, "app_data", "main");

            // Helper to chunk arrays
            const chunkArray = <T>(array: T[], size: number): T[][] => {
              const result: T[][] = [];
              for (let i = 0; i < array.length; i += size) {
                result.push(array.slice(i, i + size));
              }
              return result;
            };

            const pedidosList = saveData.pedidos || [];
            const importLogsList = saveData.importLogs || [];
            const alteracaoLogsList = saveData.alteracaoLogs || [];

            // Partition arrays into smaller size chunks (300 for pedidos, 200 for logs)
            const pedidosChunks = chunkArray(pedidosList, 300);
            const importLogsChunks = chunkArray(importLogsList, 200);
            const alteracaoLogsChunks = chunkArray(alteracaoLogsList, 200);

            // Save each chunk as a separate document sequentially to avoid queue congestion/exhaustion
            const writeOperations = [
              ...pedidosChunks.map((chunk, index) => ({
                ref: doc(db, "app_data", `pedidos_chunk_${index}`),
                data: { items: chunk }
              })),
              ...importLogsChunks.map((chunk, index) => ({
                ref: doc(db, "app_data", `importLogs_chunk_${index}`),
                data: { items: chunk }
              })),
              ...alteracaoLogsChunks.map((chunk, index) => ({
                ref: doc(db, "app_data", `alteracaoLogs_chunk_${index}`),
                data: { items: chunk }
              }))
            ];

            for (const op of writeOperations) {
              if (isFirestoreQuotaExceeded || checkFirestoreQuotaExceeded()) {
                console.warn("Stopping remaining Firestore writes: quota marked as exceeded.");
                return;
              }
              await setDoc(op.ref, op.data);
            }

            // Delete any obsolete chunks that exist from a previous larger state sequentially
            const deleteOperations: any[] = [];
            if (lastLoadedPedidosChunks > pedidosChunks.length) {
              for (let i = pedidosChunks.length; i < lastLoadedPedidosChunks; i++) {
                deleteOperations.push(doc(db, "app_data", `pedidos_chunk_${i}`));
              }
            }
            if (lastLoadedImportLogsChunks > importLogsChunks.length) {
              for (let i = importLogsChunks.length; i < lastLoadedImportLogsChunks; i++) {
                deleteOperations.push(doc(db, "app_data", `importLogs_chunk_${i}`));
              }
            }
            if (lastLoadedAlteracaoLogsChunks > alteracaoLogsChunks.length) {
              for (let i = alteracaoLogsChunks.length; i < lastLoadedAlteracaoLogsChunks; i++) {
                deleteOperations.push(doc(db, "app_data", `alteracaoLogs_chunk_${i}`));
              }
            }

            for (const ref of deleteOperations) {
              if (isFirestoreQuotaExceeded || checkFirestoreQuotaExceeded()) {
                console.warn("Stopping remaining Firestore deletes: quota marked as exceeded.");
                return;
              }
              await deleteDoc(ref);
            }

            // Update tracking variables
            lastLoadedPedidosChunks = pedidosChunks.length;
            lastLoadedImportLogsChunks = importLogsChunks.length;
            lastLoadedAlteracaoLogsChunks = alteracaoLogsChunks.length;

            // Build metadata/config payload (omit full arrays to fit within 1MB limit comfortably)
            const mainPayload = {
              ...saveData,
              pedidos_chunks: pedidosChunks.length,
              importLogs_chunks: importLogsChunks.length,
              alteracaoLogs_chunks: alteracaoLogsChunks.length
            };
            delete mainPayload.pedidos;
            delete mainPayload.importLogs;
            delete mainPayload.alteracaoLogs;

            await setDoc(docRef, mainPayload);
            console.log("Successfully committed chunked state to persistent cloud Firestore database.");
          } catch (e: any) {
            const errorMsg = String(e);
            const isQuotaExceeded = errorMsg.includes("RESOURCE_EXHAUSTED") || 
                                    errorMsg.includes("Quota limit exceeded") || 
                                    (e.code && String(e.code).includes("resource-exhausted"));
            
            if (isQuotaExceeded) {
              console.warn("Firestore quota has been EXHAUSTED! Falling back to local file storage and disabling further writes temporarily.");
              isFirestoreQuotaExceeded = true;
              quotaExceededTimestamp = Date.now();
              markFirestoreQuotaExceeded();
              if (db) {
                disableNetwork(db).catch(() => {});
              }
            } else {
              console.error("Error pushing state to Firestore cloud node:", e);
            }
          } finally {
            isSavingToFirestore = false;
            // If there's pending newer data waiting to be saved, run it now!
            if (pendingSaveData) {
              const nextData = pendingSaveData;
              pendingSaveData = null;
              console.log("Triggering deferred pending state upload to Firestore...");
              // We run it with a slight delay to allow the stream some breathing room
              setTimeout(() => {
                runSave(nextData);
              }, 2000);
            }
          }
        };

        await runSave(data);
      }, 8000); // 8-second debounce delay to bundle multiple close/fast operations
    }
  }

  // API Route: get full synced state
  app.get("/api/data", async (req, res) => {
    try {
      const force = req.query.force === "true";
      const data = await getDB(force);
      res.json(data);
    } catch (e) {
      console.error("Critical API fetch error:", e);
      res.status(500).json({ error: "failed to retrieve active state" });
    }
  });

  // API Route: update state with new values (full or partial sync)
  app.post("/api/data", async (req, res) => {
    try {
      const current = await getDB();
      const updated = {
        pedidos: req.body.pedidos !== undefined ? req.body.pedidos : current.pedidos,
        importLogs: req.body.importLogs !== undefined ? req.body.importLogs : current.importLogs,
        alteracaoLogs: req.body.alteracaoLogs !== undefined ? req.body.alteracaoLogs : current.alteracaoLogs,
        baseDate: req.body.baseDate !== undefined ? req.body.baseDate : current.baseDate,
        selectedMonth: req.body.selectedMonth !== undefined ? req.body.selectedMonth : current.selectedMonth,
        excludedCarriers: req.body.excludedCarriers !== undefined ? req.body.excludedCarriers : current.excludedCarriers,
        carrierMappings: req.body.carrierMappings !== undefined ? req.body.carrierMappings : current.carrierMappings,
        isFreshDefault: req.body.isFreshDefault !== undefined ? req.body.isFreshDefault : false
      };
      await saveDB(updated);
      res.json({ success: true, count: updated.pedidos ? updated.pedidos.length : 0 });
    } catch (e) {
      console.error("Critical API store error:", e);
      res.status(500).json({ error: "failed to store updated state" });
    }
  });

  // Webhook or Healthcheck endpoint
  app.get("/api/health", (req, res) => {
    res.json({ status: "healthy", timestamp: new Date().toISOString() });
  });

  // API Route: generate carrier SLA audit diagnostic via Gemini API
  app.post("/api/generate-ai-report", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(400).json({ 
          error: "Chave de API do Gemini não configurada. Por favor, adicione a variável de ambiente GEMINI_API_KEY nas Configurações (Settings > Secrets) ou no painel de controle." 
        });
      }

      const { stats, carrierSummary, delayedOrders, userInstructions } = req.body;

      const ai = new GoogleGenAI({
        apiKey: apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `
=== DADOS DO RELATÓRIO DE ENTREGAS & SLA ===
- Total de Pedidos Monitorados: ${stats.totalVolume}
- Pedidos Entregues: ${stats.totalEntregues}
- Entregues no Prazo: ${stats.totalNoPrazo}
- Entregues com Atraso (SLA > 13 dias): ${stats.totalAtrasado}
- SLA Geral Atual: ${stats.avgSla}%
- Média de Dias de Transporte Geral: ${stats.avgDias} dias

=== RESUMO DE PERFORMANCE POR TRANSPORTADORA ===
${(carrierSummary || []).map((c: any) => `- ${c.name}: ${c.totalVolume} pedidos, ${c.noPrazo} no prazo, ${c.totalAtrasadosGeral} atrasos. SLA: ${c.pontualidade}%. Tempo Médio-SLA: ${c.mediaDias} dias`).join('\n')}

=== PRINCIPAIS CASOS DE ATRASOS CRÍTICOS ===
${(delayedOrders || []).slice(0, 20).map((o: any) => `- Pedido: ${o.pedido} | Transportadora: ${o.transportadora} | UF: ${o.uf} | Cidade: ${o.cidade} | Dias de transporte: ${o.dias} dias | Valor NF: ${o.valorNf ? o.valorNf.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }) : 'N/A'}`).join('\n')}

=== INSTRUÇÕES ADICIONAIS DO USUÁRIO ===
${userInstructions || 'Análise padrão focada em reincidência por região, maior volume de atrasos por transportadora, impactos comerciais e argumentos duros baseados em fatos para forçar as transportadoras a cumprirem o prazo acordado de 13 dias.'}
`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          systemInstruction: "Você é um Diretor de Logística e Auditor de Suprimentos altamente rigoroso e analítico. Escreva em português brasileiro (pt-BR). Analise minuciosamente os dados fornecidos e retorne obrigatoriamente um objeto JSON com análises detalhadas, embasadas em dados, que deem argumentos duros de cobrança de SLA contratual nas transportadoras de baixo desempenho. Não use dados fictícios além dos que foram passados nas estatísticas, e aponte problemas por estado/UF se houver reincidências de atraso recorrentes.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              intro: { type: Type.STRING, description: "Introdução executiva resumindo o status de entregas do mês, pontualidade geral e gravidade do não-cumprimento de SLA" },
              carrierAnalysis: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    carrier: { type: Type.STRING, description: "Nome da transportadora analisada" },
                    performanceSummary: { type: Type.STRING, description: "Resumo objetivo e focado em dados da performance" },
                    regionalRecurrence: { type: Type.STRING, description: "Reincidência por região ou estados de destino (ex: SP, RJ, MG)" },
                    criticalOrders: { type: Type.STRING, description: "Casos mais críticos desta transportadora (citar número do pedido, cidade, UF, e dias de atraso)" },
                    argumentsForNegotiation: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: "Argumentos de cobrança baseados em fatos, perdas de vendas, prazos estourados ou ameaça de redistribuição de faturamento de frete"
                    }
                  },
                  required: ["carrier", "performanceSummary", "regionalRecurrence", "criticalOrders", "argumentsForNegotiation"]
                }
              },
              generalSlaWarnings: { type: Type.STRING, description: "Alertas estratégicos sobre a fidelidade do cliente final, custos invisíveis e quebra de nível de serviço (SLA)" },
              actionPlan: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "Recomendações e plano de ação imediato para o PCP e expedição"
              }
            },
            required: ["intro", "carrierAnalysis", "generalSlaWarnings", "actionPlan"]
          }
        },
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error("Não foi possível obter resposta em texto do Gemini");
      }

      res.json(JSON.parse(responseText.trim()));
    } catch (error: any) {
      console.error("Erro no processamento da IA de Diagnóstico SLA:", error);
      res.status(500).json({ error: error.message || "Falha ao gerar relatório de IA" });
    }
  });

  // Serve static assets or mount Vite hot-middleware depending on environment
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server fully operational on http://0.0.0.0:${PORT}`);
  });
}

startServer();
