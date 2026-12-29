import { state, migrateData, DATA_VERSION } from "./state.js";
import { defaultData } from "./default-data.js";
import { ler, alterar } from "./db.js";

const KEYS = Object.freeze({
  data: "carimbo_data_store",
  version: "carimbo_data_version",
  tecnicos: "tecnicos_padrao",
  draft: "carimbo_rascunho_v1",
  arquivo: "carimbo_rdo_arquivo_v1"
});

function readJSON(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (error) {
    console.warn(`[GEO] Falha ao ler ${key}:`, error);
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`[GEO] Falha ao gravar ${key}:`, error);
    return false;
  }
}

export function getDataStore() {
  return readJSON(KEYS.data, null);
}

export function saveData() {
    // Guarda à parte o que não é de fábrica, para não perder numa atualização das listas.
    const fora = (tipo) => state.dataStore[tipo].filter((item) => !defaultData[tipo].includes(item));
    state.dataStore.custom = { activities: fora("activities"), materials: fora("materials") };
  return writeJSON(KEYS.data, state.dataStore);
}

export function getPreference(key, fallback = "") {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch (error) {
    console.warn(`[GEO] Falha ao ler preferência ${key}:`, error);
    return fallback;
  }
}

export function setPreference(key, value) {
  try {
    localStorage.setItem(key, String(value ?? ""));
    return true;
  } catch (error) {
    console.error(`[GEO] Falha ao gravar preferência ${key}:`, error);
    return false;
  }
}

export function getTecnicosPadrao() {
  return getPreference(KEYS.tecnicos, "");
}

export function setTecnicosPadrao(value) {
  return setPreference(KEYS.tecnicos, value);
}

export function getDataVersion() {
  const value = Number.parseInt(getPreference(KEYS.version, "1"), 10);
  return Number.isFinite(value) ? value : 1;
}

export function setDataVersion(version) {
  return setPreference(KEYS.version, version);
}

export function initStorage() {
  const savedData = getDataStore();
  const savedVersion = getDataVersion();
  migrateData(savedVersion, savedData);
  setDataVersion(DATA_VERSION);
  if (!saveData()) {
    console.warn("[GEO] Os dados estão disponíveis apenas em memória nesta sessão.");
  }
}

export function getDraft() {
  return readJSON(KEYS.draft, null);
}

export function saveDraft(draft) {
  return writeJSON(KEYS.draft, draft);
}

export function clearDraft() {
  try {
    localStorage.removeItem(KEYS.draft);
    return true;
  } catch (error) {
    console.warn(`[GEO] Falha ao limpar rascunho:`, error);
    return false;
  }
}

// Data de hoje no fuso do aparelho (toISOString usa UTC e vira o dia às 21h no Brasil).
export function hojeLocal() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function listarArquivados() {
    return ler(KEYS.arquivo);
}

// Guarda o RDO no arquivo. O mesmo uid não duplica; a versão anterior fica em "versoes".
// Só retorna true depois de a gravação ser confirmada.
export async function arquivarRdo(rdo) {
    const conteudo = (r) => JSON.stringify([r.fields, r.checkedActivities, r.checkedMaterials, r.details]);
    try {
        await alterar(KEYS.arquivo, (lista) => {
            const i = lista.findIndex((r) => r.uid === rdo.uid);
            const novo = { ...rdo, arquivadoEm: new Date().toISOString() };
            if (i < 0) { lista.push(novo); return; }
            const { versoes = [], ...anterior } = lista[i];
            novo.versoes = conteudo(anterior) === conteudo(rdo) ? versoes : [...versoes, anterior];
            lista[i] = novo;
        });
        return true;
    } catch (error) {
        console.error("[GEO] Falha ao arquivar RDO:", error);
        return false;
    }
}

export { KEYS };
