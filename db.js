// Armazenamento dos dados que crescem (RDOs arquivados e O.S.) em IndexedDB.
// Leitura é imediata (cache); gravação só resolve depois de confirmada pelo banco.
// A cópia que estava no localStorage não é apagada.
const CHAVES = ["carimbo_rdo_arquivo_v1", "geo_book_os_v1"];
const MARCA = "geo_idb_ok";
const cache = new Map();
let db = null, ultima = Promise.resolve();
const canal = globalThis.BroadcastChannel ? new BroadcastChannel("geo-dados") : null;

const lerLocal = (chave) => {
    const bruto = localStorage.getItem(chave);
    if (bruto === null) return [];
    const valor = JSON.parse(bruto);
    if (!Array.isArray(valor)) throw new Error("Dados ilegíveis no aparelho. Nada foi sobrescrito.");
    return valor;
};

// Junta a cópia antiga (se uma versão anterior do app gravou nela) sem perder nada.
function mesclar(atual, antigo) {
    const lista = [...atual];
    const quem = (o) => o.uid ?? o.id;
    const quando = (o) => String(o.atualizadoEm ?? o.arquivadoEm ?? "");
    for (const item of antigo) {
        const i = lista.findIndex((x) => quem(x) === quem(item));
        if (i < 0) { lista.push(item); continue; }
        const [novo, velho] = quando(item) > quando(lista[i]) ? [item, lista[i]] : [lista[i], item];
        const unir = (a = [], b = []) => [...new Map([...a, ...b].map((x) => [x.id ?? JSON.stringify(x), x])).values()];
        if (novo.auditoria) lista[i] = { ...novo, auditoria: unir(velho.auditoria, novo.auditoria) };
        else {
            const { versoes, ...anterior } = velho;
            const conteudo = (r) => JSON.stringify([r.fields, r.checkedActivities, r.checkedMaterials, r.details]);
            lista[i] = { ...novo, versoes: unir(unir(versoes, novo.versoes), conteudo(anterior) === conteudo(novo) ? [] : [anterior]) };
        }
    }
    return lista;
}

function abrir() {
    return new Promise((resolve, reject) => {
        const prazo = setTimeout(() => reject(new Error("IndexedDB não respondeu")), 4000);
        const pedido = indexedDB.open("geomine", 1);
        pedido.onupgradeneeded = () => pedido.result.createObjectStore("kv");
        pedido.onsuccess = () => { clearTimeout(prazo); resolve(pedido.result); };
        pedido.onerror = () => { clearTimeout(prazo); reject(pedido.error); };
    });
}

// Lê, altera e grava numa única transação: ou grava tudo, ou nada.
function transacao(chave, alterar) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("kv", "readwrite"), loja = tx.objectStore("kv");
        const valor = loja.get(chave), origem = loja.get(chave + ":origem");
        let lista, retorno, erro;
        origem.onsuccess = () => {
            try {
                lista = valor.result ?? [];
                const bruto = localStorage.getItem(chave);
                if (bruto !== null && bruto !== origem.result) {
                    let antigo = null;
                    try { antigo = lerLocal(chave); } catch (e) { if (valor.result === undefined) throw e; }
                    if (antigo) { lista = mesclar(lista, antigo); loja.put(bruto, chave + ":origem"); }
                }
                retorno = alterar?.(lista);
                loja.put(lista, chave);
            } catch (e) { erro = e; tx.abort(); }
        };
        tx.oncomplete = () => { cache.set(chave, lista); resolve(structuredClone(retorno)); };
        tx.onabort = tx.onerror = () => reject(erro || tx.error || new Error("Não foi possível gravar no aparelho."));
    });
}

export function ler(chave) {
    if (db) return structuredClone(cache.get(chave) ?? []);
    try { return lerLocal(chave); } catch (e) { console.warn("[GEO]", e); return []; }
}

export function alterar(chave, fn) {
    const p = (async () => {
        if (!db) {
            const lista = lerLocal(chave), retorno = fn(lista);
            localStorage.setItem(chave, JSON.stringify(lista));
            return structuredClone(retorno);
        }
        const retorno = await transacao(chave, fn);
        canal?.postMessage(chave);
        return retorno;
    })();
    ultima = p.catch(() => {});
    return p;
}

export const aguardarGravacoes = () => ultima;

async function iniciar() {
    try {
        db = await abrir();
        for (const chave of CHAVES) await transacao(chave);
        localStorage.setItem(MARCA, "1");
        navigator.storage?.persist?.().catch(() => {});
    } catch (e) {
        console.warn("[GEO] IndexedDB indisponível:", e);
        db = null;
        if (localStorage.getItem(MARCA)) alert("O banco de dados do aparelho não abriu. RDOs e O.S. recentes podem não aparecer. Feche e abra o app. Nada foi apagado.");
    }
}

canal?.addEventListener("message", async ({ data }) => {
    if (!db || !CHAVES.includes(data)) return;
    await transacao(data);
    window.dispatchEvent(new Event("geo:dados"));
});

await iniciar();
