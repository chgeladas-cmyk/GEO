# Etapa 4C. Na raiz do projeto: python3 tests/teste_migracao.py (requer playwright + chromium)
import functools, http.server, json, pathlib, socketserver, threading
from playwright.sync_api import sync_playwright

class Silencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

raiz = pathlib.Path(__file__).resolve().parent.parent
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Silencioso, directory=str(raiz)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f"http://127.0.0.1:{srv.server_address[1]}/"
falhas = []

def checar(nome, ok):
    print(("OK    " if ok else "FALHA ") + nome, flush=True)
    if not ok: falhas.append(nome)

def os_(i, quando, nome):
    return {"id": i, "atualizadoEm": quando, "ident": {"os": nome}, "decisao": {"status": "EM CONFERÊNCIA"},
            "postes": [], "materiais": [], "auditoria": [{"id": "a_" + i + quando, "em": quando, "acao": "X"}]}

ANTIGAS = json.dumps([os_("os_1", "2026-01-01", "1"), os_("os_2", "2026-01-02", "2")])
RDOS = json.dumps([{"uid": "r1", "arquivadoEm": "2026-01-01", "fields": {"field-id": "5"}, "checkedActivities": [], "checkedMaterials": []}])

with sync_playwright() as p:
    b = p.chromium.launch()
    def nova(extra=""):
        c = b.new_context(service_workers="block")
        c.route(lambda u: not u.startswith(B), lambda r: r.abort())
        if extra: c.add_init_script(extra)
        g = c.new_page(); g.erros, g.avisos = [], []
        g.on("pageerror", lambda e: g.erros.append(str(e)))
        g.on("dialog", lambda d: (g.avisos.append(d.message), d.accept()))
        g.goto(B + "login.html")
        return g
    def entrar(g):
        g.fill("#username", "supervisor"); g.fill("#password", "1234"); g.click("#login-button")
        g.wait_for_url("**/index.html"); g.wait_for_selector("#activity-0")
    lista = lambda g: g.evaluate("async () => (await import('./supervisorService.js')).listarOS()")
    local = lambda g: g.evaluate("localStorage.getItem('geo_book_os_v1')")

    g = nova()
    g.evaluate("([a, r]) => { localStorage.setItem('geo_book_os_v1', a); localStorage.setItem('carimbo_rdo_arquivo_v1', r); }", [ANTIGAS, RDOS])
    entrar(g)
    checar("O.S. migradas", [o["id"] for o in lista(g)] == ["os_1", "os_2"])
    checar("RDOs arquivados migrados", g.evaluate("async () => (await import('./storage.js')).listarArquivados().length") == 1)
    checar("cópia antiga intacta", local(g) == ANTIGAS)
    g.reload(); g.wait_for_selector("#activity-0")
    checar("abrir de novo não duplica", len(lista(g)) == 2 and len(lista(g)[0]["auditoria"]) == 1)

    g.evaluate("""async () => { const S = await import('./supervisorService.js');
        await Promise.all([S.atualizarOS('os_1', o => o.ident.task = 'T'), S.atualizarOS('os_1', o => o.ident.equipe = 'E'), S.criarOS()]); }""")
    l = lista(g)
    checar("gravações simultâneas não se sobrescrevem", len(l) == 3 and l[0]["ident"].get("task") == "T" and l[0]["ident"].get("equipe") == "E")

    r = g.evaluate("""async () => { const S = await import('./supervisorService.js');
        try { await S.atualizarOS('os_2', o => { o.ident.os = 'meia'; throw new Error('interrompido'); }); return 'gravou'; } catch { return S.obterOS('os_2').ident.os; } }""")
    checar("gravação interrompida não grava pela metade", r == "2")

    # uma aba com a versão anterior grava no localStorage depois da migração
    velha = json.loads(ANTIGAS); velha.append(os_("os_velha", "2026-02-01", "9"))
    g.evaluate("v => localStorage.setItem('geo_book_os_v1', v)", json.dumps(velha)); g.reload(); g.wait_for_selector("#activity-0")
    l = lista(g)
    checar("dado gravado pela versão antiga é incorporado", "os_velha" in [o["id"] for o in l] and len(l) == 4)
    checar("e não desfaz o que é mais novo", [o for o in l if o["id"] == "os_1"][0]["ident"].get("task") == "T")
    checar("sem erros de JavaScript", not g.erros)

    g = nova("Object.defineProperty(window, 'indexedDB', { value: undefined });")
    g.evaluate("a => localStorage.setItem('geo_book_os_v1', a)", ANTIGAS); entrar(g)
    g.evaluate("async () => (await import('./supervisorService.js')).criarOS()")
    checar("sem IndexedDB o app continua no localStorage", len(json.loads(local(g))) == 3)

    g = nova()
    g.evaluate("localStorage.setItem('geo_book_os_v1', '{quebrado')"); entrar(g)
    checar("dado ilegível não é sobrescrito", local(g) == "{quebrado")
    b.close()
srv.shutdown()
print("FALHAS:", falhas if falhas else "nenhuma")
