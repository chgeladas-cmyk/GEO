// Login e cadastro no Firebase. O SDK só é baixado quando o modo servidor está ligado.
import { CONFIG } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
const SESSAO = "geo_sessao_servidor_v1";
let pronto = null;

function sdk() {
    pronto ??= Promise.all(["app", "auth", "firestore"].map(m => import(`${SDK}firebase-${m}.js`)))
        .then(([A, U, F]) => {
            const app = A.initializeApp(CONFIG);
            return { A, U, F, auth: U.getAuth(app), db: F.getFirestore(app) };
        })
        .catch(e => { pronto = null; throw e; });
    return pronto;
}

export function sessaoLocal() {
    try { return JSON.parse(localStorage.getItem(SESSAO)); } catch { return null; }
}
const guardar = (s) => localStorage.setItem(SESSAO, JSON.stringify(s));
export const esquecerSessao = () => localStorage.removeItem(SESSAO);

function paraUsuario(uid, d, permissoesPadrao) {
    const profile = String(d.perfil || "TECNICO");
    return {
        id: uid, username: d.email || "", name: d.nome || "", profile, active: d.ativo === true,
        permissions: Array.isArray(d.permissoes) ? d.permissoes : permissoesPadrao(profile),
        shared: false, needsPasswordReset: false
    };
}

async function lerPerfil(uid, permissoesPadrao) {
    const { F, db } = await sdk();
    const doc = await F.getDocFromServer(F.doc(db, "usuarios", uid));
    return doc.exists() ? paraUsuario(uid, doc.data(), permissoesPadrao) : null;
}

const MENSAGENS = {
    "auth/invalid-credential": "E-mail ou senha inválidos.",
    "auth/invalid-email": "Informe um e-mail válido.",
    "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos.",
    "auth/network-request-failed": "Sem internet. O primeiro acesso precisa de conexão.",
    "auth/email-already-in-use": "Este e-mail já tem conta. Cadastre o perfil pelo console do Firebase.",
    "permission-denied": "O servidor recusou a operação.",
    "unavailable": "Sem conexão com o servidor."
};
const erro = (e) => new Error(MENSAGENS[e?.code] || e?.message || "Falha no servidor.");

export async function entrar(email, senha, permissoesPadrao) {
    try {
        const { U, auth } = await sdk();
        const { user } = await U.signInWithEmailAndPassword(auth, email, senha);
        const perfil = await lerPerfil(user.uid, permissoesPadrao);
        if (!perfil?.active) {
            await U.signOut(auth);
            return { ok: false, reason: "Conta sem acesso liberado. Fale com o administrador." };
        }
        guardar(perfil);
        return { ok: true, user: perfil };
    } catch (e) {
        return { ok: false, reason: erro(e).message };
    }
}

export async function sair() {
    esquecerSessao();
    try { const { U, auth } = await sdk(); await U.signOut(auth); } catch (e) { console.warn("[GEO]", e); }
}

// Confere a sessão guardada com o servidor. Sem conexão, mantém a que existe (uso em campo).
// Retorna "ok", "mudou" ou "encerrada".
export async function validarSessao(permissoesPadrao) {
    const antes = sessaoLocal();
    if (!antes) return "encerrada";
    try {
        const { auth } = await sdk();
        await auth.authStateReady();
        if (auth.currentUser?.uid !== antes.id) { esquecerSessao(); return "encerrada"; }
        const agora = await lerPerfil(antes.id, permissoesPadrao);
        if (!agora?.active) { await sair(); return "encerrada"; }
        if (JSON.stringify(agora) === JSON.stringify(antes)) return "ok";
        guardar(agora);
        return "mudou";
    } catch (e) {
        console.warn("[GEO] Sessão não conferida:", e.message);
        return "ok";
    }
}

export async function listar(permissoesPadrao) {
    try {
        const { F, db } = await sdk();
        const res = await F.getDocs(F.collection(db, "usuarios"));
        return res.docs.map(d => paraUsuario(d.id, d.data(), permissoesPadrao));
    } catch (e) { throw erro(e); }
}

const documento = (u) => ({ nome: u.name, email: u.username, perfil: u.profile, permissoes: u.permissions, ativo: u.active });

export async function criar(u) {
    const { A, U, F, auth, db } = await sdk();
    // Instância à parte: criar conta na principal derrubaria a sessão do ADMIN.
    const outra = A.initializeApp(CONFIG, "cadastro-" + Date.now());
    try {
        const auth2 = U.initializeAuth(outra, { persistence: U.inMemoryPersistence });
        const senha = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(36)).join("-");
        const { user } = await U.createUserWithEmailAndPassword(auth2, u.username, senha);
        try {
            await F.setDoc(F.doc(db, "usuarios", user.uid), documento(u));
        } catch (e) {
            await U.deleteUser(user); // não deixa conta sem perfil
            throw e;
        }
        await U.sendPasswordResetEmail(auth, u.username);
        return { ...u, id: user.uid };
    } catch (e) {
        throw erro(e);
    } finally {
        await A.deleteApp(outra);
    }
}

export async function atualizar(id, u) {
    try {
        const { F, db } = await sdk();
        await F.setDoc(F.doc(db, "usuarios", id), documento(u));
    } catch (e) { throw erro(e); }
}

export async function enviarSenha(email) {
    try {
        const { U, auth } = await sdk();
        await U.sendPasswordResetEmail(auth, email);
    } catch (e) { throw erro(e); }
}
