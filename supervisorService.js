// Controle da O.S. do Supervisor: persistência (localStorage), auditoria, permissões e decisão.
import { getCurrentUser } from "./authLocalService.js";
import { getDraft, getDataStore } from "./storage.js";
import { ler as lerLista, alterar } from "./db.js";
import { validarOS, avaliarDecisao, STATUS_OS_TRAVADOS, STATUS_POSTE, STATUS_OS } from "./supervisorValidationService.js";

const KEY_OS = "geo_book_os_v1";
const KEY_CFG = "geo_book_cfg_v1";
const PERFIS_DECISAO = ["SUPERVISOR", "ADMIN"];

function ler(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); }
    catch (e) { console.warn("[GEO] Falha ao ler", key, e); return fallback; }
}
function gravar(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { console.error("[GEO] Falha ao gravar", key, e); return false; }
}

const usuario = () => getCurrentUser();
const nomeUsuario = (u) => (u ? (u.name || u.username) : "desconhecido");
const agora = () => new Date().toISOString();
export const podeDecidir = (u = usuario()) => Boolean(u && PERFIS_DECISAO.includes(String(u.profile).toUpperCase()));
export const osTravada = (os) => Boolean(os.cancelada) || STATUS_OS_TRAVADOS.includes(os.decisao?.status);

export function getConfig() { return { segregacao: false, ...ler(KEY_CFG, {}) }; }
export function setSegregacao(ativa) {
    const u = usuario();
    if (!u || String(u.profile).toUpperCase() !== "ADMIN") throw new Error("Somente administrador altera a segregação de funções.");
    return gravar(KEY_CFG, { ...getConfig(), segregacao: Boolean(ativa) });
}

export function listarOS() { return lerLista(KEY_OS); }
export function obterOS(id) { return listarOS().find((o) => o.id === id) || null; }

const novoId = (p) => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function dispositivo() {
    let id = ler("geo_device_id", null);
    if (!id) { id = novoId("ap"); gravar("geo_device_id", id); }
    return id;
}
function registrar(os, acao, de, para, obs = "") {
    const u = usuario();
    os.auditoria.push({ id: novoId("a"), em: agora(), por: nomeUsuario(u), porId: u?.id || "", perfil: u?.profile || "",
        dispositivo: dispositivo(), acao, de: de ?? "", para: para ?? "", obs });
}

// Compara a O.S. antes e depois e gera um registro por valor alterado.
const IGNORAR = ["id", "conferidoPor", "conferidoEm", "evidencia"];
const texto = (v) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
const resumo = (item) => Object.entries(item).filter(([k, v]) => !IGNORAR.includes(k) && texto(v) !== "").map(([k, v]) => `${k}: ${texto(v)}`).join("; ");
function auditarCampos(os, rotulo, antes = {}, depois = {}) {
    for (const k of new Set([...Object.keys(antes), ...Object.keys(depois)])) {
        if (!IGNORAR.includes(k) && texto(antes[k]) !== texto(depois[k]))
            registrar(os, `${rotulo}: ${k}`, texto(antes[k]), texto(depois[k]));
    }
}
function auditarItens(os, tipo, antes, depois) {
    const nome = (x, i) => `${tipo} ${x.nome || x.codigo || x.descricao || x.seq || i + 1}`;
    antes.forEach((a, i) => { if (!depois.some((d) => d.id === a.id)) registrar(os, `${tipo} REMOVIDO`, resumo(a), ""); });
    depois.forEach((d, i) => {
        const a = antes.find((x) => x.id === d.id);
        if (!a) registrar(os, `${tipo} ADICIONADO`, "", resumo(d));
        else auditarCampos(os, nome(a, i), a, d);
    });
}
// Materiais antigos não têm id; sem ele não dá para saber qual foi alterado ou removido.
const identificar = (os) => os.materiais.forEach((m) => { if (!m.id) m.id = novoId("m"); });

// Lê o RDO em edição (rascunho do app principal). Não altera nada.
export function lerRdoAtual() {
    const d = getDraft();
    if (!d || !d.fields) return null;
    const f = d.fields, det = (getDataStore() || {}).activityDetails || {};
    const atividades = (d.checkedActivities || []).map((nome) => ({ nome, detalhe: det[nome] || "" }));
    const materiais = (d.checkedMaterials || []).map(({ name, qty }) => {
        const m = /^\s*(\d{4,})\s*-\s*(.*)$/.exec(name || "");
        return { codigo: m ? m[1] : "", descricao: m ? m[2].trim() : String(name || ""), un: "", qtd: qty ?? "", preco: "" };
    });
    const endereco = [f["field-endereco"], f["field-bairro"], f["field-cidade-uf"]].map((s) => String(s || "").trim()).filter(Boolean).join(" - ");
    return {
        rdo: f["field-id"] || "", data: f["current-date"] || "", equipe: f["field-equipe"] || "", tecnicos: f["field-tecnicos"] || "",
        task: f["field-task"] || "", endereco, atividades, materiais
    };
}

export async function criarOS({ doRdo = false } = {}) {
    const u = usuario();
    if (!u) throw new Error("Sessão expirada.");
    const lista = listarOS();
    const ultima = lista[lista.length - 1]?.ident || {};
    const rdo = doRdo ? lerRdoAtual() : null;
    if (doRdo && !rdo) throw new Error("Não há RDO em edição para importar. Preencha o RDO na tela principal primeiro.");
    const os = {
        id: "os_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        criadoEm: agora(), criadoPor: u.id, criadoPorNome: nomeUsuario(u), atualizadoEm: agora(), atualizadoPor: nomeUsuario(u),
        origemRdo: rdo ? { rdo: rdo.rdo, importadoEm: agora() } : null,
        ident: {
            epo: ultima.epo || "", razao: ultima.razao || "", contrato: ultima.contrato || "",
            os: "", task: rdo?.task || "", tipoServico: "", ticketClaro: "", ticketExterno: "", dataDemanda: "",
            dataConclusao: rdo?.data || "", endereco: rdo?.endereco || "", equipe: rdo?.equipe || "", tecnicos: rdo?.tecnicos || ""
        },
        descricao: rdo ? rdo.atividades.map((a) => `• ${a.nome}${a.detalhe ? ": " + a.detalhe : ""}`).join("\n") : "",
        postes: [], materiais: rdo ? rdo.materiais : [], evidencias: [],
        decisao: { status: "EM CONFERÊNCIA", pendencias: "", justificativa: "", supervisor: "", re: "", data: "", validacao: "" },
        auditoria: []
    };
    registrar(os, "CRIADA", "", "EM CONFERÊNCIA", rdo ? `Importada do RDO nº ${rdo.rdo}` : "O.S. em branco");
    return alterar(KEY_OS, (atual) => { atual.push(os); return os; });
}

// Aplica uma alteração à O.S. e grava. Bloqueia O.S. já decidida (exceto reabertura via decidir()).
export async function atualizarOS(id, mutador) {
    const u = usuario();
    if (!u) throw new Error("Sessão expirada.");
    return alterar(KEY_OS, (lista) => {
    const os = lista.find((o) => o.id === id);
    if (!os) throw new Error("O.S. não encontrada.");
    if (osTravada(os)) throw new Error(`O.S. ${os.decisao.status}: reabra para "EM CONFERÊNCIA" para editar.`);
    identificar(os);
    const antes = structuredClone(os), total = os.auditoria.length;
    mutador(os);
    identificar(os);
    auditarCampos(os, "Identificação", antes.ident, os.ident);
    auditarCampos(os, "O.S.", { descricao: antes.descricao }, { descricao: os.descricao });
    auditarItens(os, "POSTE", antes.postes, os.postes);
    auditarItens(os, "MATERIAL", antes.materiais, os.materiais);
    if (os.auditoria.length === total) return os; // nada mudou
    os.atualizadoEm = agora(); os.atualizadoPor = nomeUsuario(u);
    return os;
    });
}

// O.S. nunca é apagada: fica cancelada, com o histórico.
export async function cancelarOS(id, justificativa) {
    const u = usuario();
    if (!podeDecidir(u)) throw new Error("Somente Supervisor/Administrador cancela O.S.");
    const just = String(justificativa ?? "").trim();
    if (just.length < 5) throw new Error("Informe o motivo do cancelamento (mínimo 5 caracteres).");
    return alterar(KEY_OS, (lista) => {
    const os = lista.find((o) => o.id === id);
    if (!os) throw new Error("O.S. não encontrada.");
    if (osTravada(os)) throw new Error("O.S. decidida ou já cancelada. Reabra primeiro.");
    os.cancelada = { em: agora(), por: nomeUsuario(u), justificativa: just };
    os.atualizadoEm = agora(); os.atualizadoPor = nomeUsuario(u);
    registrar(os, "O.S. CANCELADA", os.decisao.status, "CANCELADA", just);
    return os;
    });
}

export async function registrarEvento(id, acao) {
    return alterar(KEY_OS, (lista) => {
    const os = lista.find((o) => o.id === id);
    if (!os) return;
    registrar(os, acao, "", "");
    });
}

export function novoPoste(seq) {
    return { id: "p_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), seq, nome: "", tipo: "", lat: "", lon: "", precisao: "",
             obs: "", status: "PENDENTE", evidencia: null, conferidoPor: "", conferidoEm: "" };
}
export function adicionarPoste(id, dados = {}) {
    return atualizarOS(id, (os) => { os.postes.push({ ...novoPoste(os.postes.length + 1), ...dados }); });
}
export function removerPoste(id, posteId) {
    return atualizarOS(id, (os) => { os.postes = os.postes.filter((p) => p.id !== posteId); os.postes.forEach((p, i) => { p.seq = i + 1; }); });
}
export function atualizarPoste(id, posteId, campos) {
    return atualizarOS(id, (os) => {
        const p = os.postes.find((x) => x.id === posteId); if (p) Object.assign(p, campos);
    });
}
export function definirStatusPoste(id, posteId, status) {
    if (!STATUS_POSTE.includes(status)) throw new Error("Status de poste inválido.");
    if (!podeDecidir()) throw new Error("Somente Supervisor/Administrador confere postes.");
    const u = usuario();
    return atualizarOS(id, (os) => {
        const p = os.postes.find((x) => x.id === posteId); if (!p) return;
        p.status = status;
        p.conferidoPor = status === "PENDENTE" ? "" : nomeUsuario(u);
        p.conferidoEm = status === "PENDENTE" ? "" : agora();
    });
}

export function adicionarMaterial(id, dados = {}) {
    return atualizarOS(id, (os) => { os.materiais.push({ codigo: "", descricao: "", un: "", qtd: "", preco: "", ...dados }); });
}
export function atualizarMaterial(id, idx, campos) {
    return atualizarOS(id, (os) => { if (os.materiais[idx]) Object.assign(os.materiais[idx], campos); });
}
export function removerMaterial(id, idx) {
    return atualizarOS(id, (os) => { os.materiais.splice(idx, 1); });
}

export function exportarBackup() {
    return JSON.stringify({ tipo: "geo-os-backup", versao: 1, exportadoEm: agora(), os: listarOS() }, null, 2);
}

// Junta o backup com o que já existe. Nunca apaga; na mesma O.S. vale a alteração mais recente.
export async function importarBackup(texto) {
    if (!podeDecidir()) throw new Error("Somente Supervisor/Administrador restaura backup.");
    let dados;
    try { dados = JSON.parse(texto); } catch { throw new Error("Arquivo inválido."); }
    const idOk = (v) => typeof v === "string" && /^[\w-]+$/.test(v);
    const osOk = (o) => o && idOk(o.id) && o.ident && o.decisao && [o.postes, o.materiais, o.auditoria].every(Array.isArray) && o.postes.every((p) => p && idOk(p.id));
    if (dados?.tipo !== "geo-os-backup" || !Array.isArray(dados.os) || !dados.os.every(osOk))
        throw new Error("Este arquivo não é um backup de O.S. do GEO.");
    return alterar(KEY_OS, (lista) => {
    
    let novas = 0, atualizadas = 0;
    for (const o of dados.os) {
        const i = lista.findIndex((x) => x.id === o.id);
        if (i < 0) { registrar(o, "RESTAURADA DE BACKUP", "", o.decisao.status); lista.push(o); novas++; continue; }
        const atual = lista[i];
        const chave = (a) => a.id || [a.em, a.porId, a.acao, a.de, a.para].join("|");
        const historico = new Map([...atual.auditoria, ...o.auditoria].map((a) => [chave(a), a]));
        const auditoria = [...historico.values()].sort((a, b) => String(a.em).localeCompare(String(b.em)));
        if (String(o.atualizadoEm) > String(atual.atualizadoEm)) {
            lista[i] = { ...o, auditoria };
            registrar(lista[i], "SUBSTITUÍDA POR BACKUP", atual.decisao.status, o.decisao.status);
            atualizadas++;
        } else atual.auditoria = auditoria;
    }
    return { novas, atualizadas };
    });
}

// Decisão do Supervisor. Faz todas as checagens de perfil, segregação e regras de aprovação.
export async function decidir(id, novoStatus, { justificativa = "", pendencias = "", re = "", validacao = "" } = {}) {
    const u = usuario();
    if (!podeDecidir(u)) throw new Error("Somente Supervisor ou Administrador pode decidir a O.S.");
    if (!STATUS_OS.includes(novoStatus)) throw new Error("Status de O.S. inválido.");
    return alterar(KEY_OS, (lista) => {
    const os = lista.find((o) => o.id === id);
    if (!os) throw new Error("O.S. não encontrada.");
    const anterior = os.decisao.status, decisaoAntes = { ...os.decisao };
    if (os.cancelada && novoStatus !== "EM CONFERÊNCIA") throw new Error("O.S. cancelada: reative em \"EM CONFERÊNCIA\" antes de decidir.");
    const aprovando = novoStatus === "APROVADA" || novoStatus === "APROVADA COM PENDÊNCIA";
    if (aprovando && getConfig().segregacao && os.criadoPor === u.id)
        throw new Error("Segregação de funções: quem registrou a O.S. não pode aprová-la.");
    const v = validarOS(os);
    if (novoStatus !== "EM CONFERÊNCIA") {
        const r = avaliarDecisao(novoStatus, v, justificativa);
        if (!r.ok) throw new Error(r.erro);
    }
    os.decisao = {
        status: novoStatus, pendencias: String(pendencias || "").trim(), justificativa: String(justificativa || "").trim(),
        supervisor: novoStatus === "EM CONFERÊNCIA" ? "" : nomeUsuario(u), re: String(re || "").trim(),
        data: novoStatus === "EM CONFERÊNCIA" ? "" : agora(), validacao: String(validacao || "").trim()
    };
    os.atualizadoEm = agora(); os.atualizadoPor = nomeUsuario(u);
    if (os.cancelada) { registrar(os, "O.S. REATIVADA", "CANCELADA", novoStatus); delete os.cancelada; }
    const { status: _a, data: _b, ...antesD } = decisaoAntes, { status: _c, data: _d, ...depoisD } = os.decisao;
    auditarCampos(os, "Decisão", antesD, depoisD);
    registrar(os, "STATUS DA O.S.", anterior, novoStatus,
        [justificativa, v.pendencias ? `${v.pendencias} pendência(s) no ato` : ""].filter(Boolean).join(" | "));
    return os;
    });
}
