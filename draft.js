import { state } from "./state.js";
import { getDraft, saveDraft, clearDraft, getTecnicosPadrao, hojeLocal, saveData, arquivarRdo, listarArquivados } from "./storage.js";
import { getCurrentUser } from "./authLocalService.js";
import { renderList } from "./ui.js";

const toast = (msg) => window.GEO?.showToast?.(msg);

const HEADER_FIELDS = [
    "field-id", "current-date", "field-equipe", "field-tecnicos",
    "field-task", "field-incident", "field-endereco", "field-bairro",
    "field-cidade-uf", "field-obs-materiais"
];

const novoUid = () => globalThis.crypto?.randomUUID?.() ?? `rdo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

function collectDraft() {
    const draft = { fields: {}, checkedActivities: [], checkedMaterials: [], savedAt: new Date().toISOString() };

    HEADER_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) draft.fields[id] = el.value;
    });

    document.querySelectorAll(".activity-checkbox:checked").forEach(cb => {
        draft.checkedActivities.push(cb.dataset.name);
    });

    document.querySelectorAll(".material-checkbox:checked").forEach(cb => {
        const index = cb.id.split("-")[1];
        const qtyEl = document.getElementById(`qty-material-${index}`);
        draft.checkedMaterials.push({ name: cb.dataset.name, qty: qtyEl ? qtyEl.value : "" });
    });

    draft.uid = getDraft()?.uid || novoUid();
    const usuario = getCurrentUser();
    draft.usuario = usuario ? (usuario.name || usuario.username) : "";
    draft.details = {};
    draft.checkedActivities.forEach(nome => {
        const detalhe = state.dataStore.activityDetails?.[nome];
        if (detalhe) draft.details[nome] = detalhe;
    });

    return draft;
}

// Faixa fixa: o aviso de falha não pode sumir sozinho como um toast.
function avisarFalha(falhou) {
    let faixa = document.getElementById("aviso-gravacao");
    if (!falhou) { faixa?.remove(); return; }
    if (faixa) return;
    faixa = document.createElement("div");
    faixa.id = "aviso-gravacao";
    faixa.setAttribute("role", "alert");
    faixa.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:100;background:#b91c1c;color:#fff;padding:12px;text-align:center;font-weight:700";
    faixa.textContent = "⚠️ O RDO NÃO está sendo salvo neste aparelho. Copie ou gere o Excel antes de fechar.";
    document.body.appendChild(faixa);
}

export function saveDraftFromForm() {
    const ok = saveDraft(collectDraft());
    avisarFalha(!ok);
    return ok;
}

const CAMPOS_DE_CONTEUDO = ["field-task", "field-incident", "field-endereco", "field-bairro", "field-cidade-uf", "field-obs-materiais"];

// Arquiva o RDO da tela. Retorna false se havia conteúdo e não foi possível guardar.
async function arquivarAtual() {
    const atual = collectDraft();
    const temConteudo = atual.checkedActivities.length || atual.checkedMaterials.length ||
        CAMPOS_DE_CONTEUDO.some(id => (atual.fields[id] || "").trim());
    return !temConteudo || await arquivarRdo(atual);
}

export function restoreDraftToForm() {
    const draft = getDraft();
    if (!draft) return;

    // Item marcado que já saiu da lista volta para ela, em vez de sumir do RDO.
    let faltava = false;
    const garantir = (tipo, nome) => {
        if (state.dataStore[tipo].includes(nome)) return;
        state.dataStore[tipo].push(nome);
        faltava = true;
    };
    (draft.checkedActivities || []).forEach(nome => garantir("activities", nome));
    (draft.checkedMaterials || []).forEach(({ name }) => garantir("materials", name));
    if (draft.details) state.dataStore.activityDetails = { ...draft.details };
    if (faltava || draft.details) {
        saveData();
        renderList("activity");
        renderList("material");
    }

    HEADER_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (el && draft.fields && draft.fields[id] !== undefined && draft.fields[id] !== "") {
            el.value = draft.fields[id];
        }
    });

    (draft.checkedActivities || []).forEach(name => {
        const cb = document.querySelector(`.activity-checkbox[data-name="${CSS.escape(name)}"]`);
        if (!cb) return;
        cb.checked = true;
        const index = cb.id.split("-")[1];
        const wrap = document.getElementById(`detail-wrap-activity-${index}`);
        if (wrap) wrap.classList.remove("hidden");
    });

    (draft.checkedMaterials || []).forEach(({ name, qty }) => {
        const cb = document.querySelector(`.material-checkbox[data-name="${CSS.escape(name)}"]`);
        if (!cb) return;
        cb.checked = true;
        const index = cb.id.split("-")[1];
        const qtyEl = document.getElementById(`qty-material-${index}`);
        if (qtyEl && qty) qtyEl.value = qty;
    });

    if ((draft.checkedActivities?.length || draft.checkedMaterials?.length)) {
        toast("📝 Rascunho anterior restaurado.");
    }
}

export function setupDraftAutosave() {
    const area = document.getElementById("capture-area");
    if (!area) return;
    area.addEventListener("input", saveDraftFromForm);
    area.addEventListener("change", saveDraftFromForm);
}

let ocupado = false; // evita duplo toque enquanto grava

export async function startNewRdo() {
    if (ocupado) return;
    if (!confirm("Iniciar um novo RDO? O atual ficará guardado em RDOs anteriores.")) return;
    ocupado = true;
    const guardado = await arquivarAtual();
    ocupado = false;
    if (!guardado) {
        alert("Não foi possível arquivar o RDO atual. Nada foi apagado.");
        return;
    }
    limparTela();
    toast("🆕 Novo RDO iniciado.");
}

function limparTela() {

    clearDraft();
    state.dataStore.activityDetails = {};
    saveData();

    const idEl = document.getElementById("field-id");
    if (idEl) idEl.value = "1";
    const dateEl = document.getElementById("current-date");
    if (dateEl) dateEl.value = hojeLocal();
    const equipeEl = document.getElementById("field-equipe");
    if (equipeEl) equipeEl.value = "Equipe L";
    const tecEl = document.getElementById("field-tecnicos");
    if (tecEl) tecEl.value = getTecnicosPadrao();
    ["field-task", "field-incident", "field-endereco", "field-bairro", "field-cidade-uf", "field-obs-materiais"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
    });

    renderList("activity");
    renderList("material");
}

export async function reabrirRdo(uid) {
    const rdo = listarArquivados().find(r => r.uid === uid);
    if (!rdo || ocupado) return false;
    ocupado = true;
    const guardado = await arquivarAtual();
    ocupado = false;
    if (!guardado) {
        alert("Não foi possível arquivar o RDO atual. Nada foi alterado.");
        return false;
    }
    limparTela();
    HEADER_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = rdo.fields?.[id] ?? "";
    });
    avisarFalha(!saveDraft(rdo));
    restoreDraftToForm();
    saveDraftFromForm();
    return true;
}

export function abrirArquivo() {
    const lista = [...listarArquivados()].reverse();
    const alvo = document.getElementById("arquivo-lista");
    alvo.textContent = lista.length ? "" : "Nenhum RDO arquivado ainda.";
    lista.forEach(r => {
        const item = document.createElement("button");
        item.className = "block w-full text-left border rounded p-2 mb-2 text-sm";
        item.dataset.action = "reabrir-rdo";
        item.dataset.uid = r.uid;
        const data = (r.fields?.["current-date"] || "").split("-").reverse().join("/");
        item.textContent = `RDO ${r.fields?.["field-id"] || "?"} · ${data} · ${r.fields?.["field-endereco"] || "sem endereço"}`;
        alvo.appendChild(item);
    });
    document.getElementById("arquivo-modal").classList.remove("hidden");
}

export function fecharArquivo() {
    document.getElementById("arquivo-modal").classList.add("hidden");
}
