# Etapa 4B. Na raiz do projeto: python3 tests/teste_os.py (requer playwright + chromium)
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

with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(service_workers="block")
    c.route(lambda u: not u.startswith(B), lambda r: r.abort())
    g = c.new_page()
    erros, motivo = [], ["Aberta em duplicidade"]
    g.on("pageerror", lambda e: erros.append(str(e)))
    g.on("dialog", lambda d: d.accept(motivo[0]) if d.type == "prompt" else d.accept())
    g.goto(B + "login.html")
    g.fill("#username", "supervisor"); g.fill("#password", "1234"); g.click("#login-button")
    g.wait_for_url("**/index.html"); g.goto(B + "supervisor.html"); g.click("[data-act=new-blank]"); g.wait_for_timeout(500)
    S = lambda corpo: g.evaluate("async () => { const S = await import('./supervisorService.js'); const id = S.listarOS()[0].id; " + corpo + " }")
    trilha = lambda: S("return S.obterOS(id).auditoria;")

    n = len(trilha())
    S("""await S.atualizarOS(id, o => o.ident.os = '10'); await S.adicionarMaterial(id, {descricao: 'Fita', qtd: '1'});
         await S.atualizarMaterial(id, 0, {qtd: '99'}); await S.removerMaterial(id, 0);
         await S.adicionarPoste(id, {nome: 'P1', lat: 1, lon: 1}); await S.atualizarPoste(id, S.obterOS(id).postes[0].id, {lat: 2});""")
    novos = trilha()[n:]
    checar("6 alterações geram 6 registros", len(novos) == 6)
    checar("valor anterior e novo", any(a["de"] == "1" and a["para"] == "99" for a in novos) and any(a["de"] == "1" and a["para"] == "2" for a in novos))
    checar("usuário, perfil e aparelho", all(a["porId"] and a["perfil"] == "SUPERVISOR" and a["dispositivo"] for a in novos))
    n = len(trilha()); S("await S.atualizarOS(id, o => o.ident.os = '10');")
    checar("sem mudança, sem registro", len(trilha()) == n)

    antigo = S("return S.exportarBackup();")
    motivo[0] = "x"; g.reload(); g.click("[data-act=del-os]")
    checar("cancelar exige motivo", not S("return S.obterOS(id).cancelada;"))
    motivo[0] = "Aberta em duplicidade"; g.click("[data-act=del-os]"); g.wait_for_timeout(200)
    checar("cancelada continua guardada", S("return S.listarOS().length === 1 && !!S.obterOS(id).cancelada;"))
    checar("cancelada fica bloqueada", g.is_disabled('[data-f="ident.os"]'))
    checar("cancelada não aceita alteração", S("try { await S.atualizarOS(id, o => o.ident.os = '11'); return false; } catch { return true; }"))

    n = len(trilha())
    g.evaluate("async t => (await import('./supervisorService.js')).importarBackup(t)", antigo); g.wait_for_timeout(200)
    checar("backup antigo não reduz histórico nem desfaz cancelamento", len(trilha()) == n and S("return !!S.obterOS(id).cancelada;"))

    novo = json.loads(antigo); novo["os"][0]["atualizadoEm"] = "2099-01-01"; novo["os"][0]["auditoria"] = []
    g.evaluate("async t => (await import('./supervisorService.js')).importarBackup(t)", json.dumps(novo))
    checar("backup mais novo preserva o histórico", len(trilha()) == n + 1 and trilha()[-1]["acao"] == "SUBSTITUÍDA POR BACKUP")

    motivo[0] = "Aberta em duplicidade"; g.reload(); g.click("[data-act=del-os]"); g.wait_for_timeout(200)
    S("await S.decidir(id, 'EM CONFERÊNCIA');")
    checar("reativação registrada", not S("return S.obterOS(id).cancelada;") and any(a["acao"] == "O.S. REATIVADA" for a in trilha()))
    checar("sem erros de JavaScript", not erros)
    b.close()
srv.shutdown()
print("FALHAS:", falhas if falhas else "nenhuma")
