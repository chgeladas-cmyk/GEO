import { requireAuth, getCurrentUser, logout, hasPermission, getProfilePermissions } from "./authLocalService.js";
import { modoServidor } from "./firebase-config.js";
import { validarSessao } from "./servidorAuth.js";

export function initAuthUI({ permission = null } = {}) {
    // O perfil guardado no aparelho é conferido no servidor a cada abertura.
    if (modoServidor() && getCurrentUser()) {
        validarSessao(getProfilePermissions).then(estado => {
            if (estado === "mudou") location.reload();
            if (estado === "encerrada") location.replace("./login.html");
        });
    }
    const user = requireAuth({ permission });
    if (!user) return null;
    // Troca de senha pendente: só a tela principal (onde fica o formulário).
    if (user.needsPasswordReset && permission !== "atividades") {
        location.replace("./index.html");
        return null;
    }

    const name = document.getElementById("auth-user-name");
    if (name) name.textContent = `${user.name || user.username} · ${user.profile}`;

    const adminLink = document.getElementById("auth-users-link");
    if (adminLink) adminLink.classList.toggle("hidden", !hasPermission("usuarios"));

    document.querySelectorAll("[data-permission]").forEach(el => {
        el.classList.toggle("hidden", !hasPermission(el.dataset.permission));
    });

    document.querySelectorAll("[data-action='logout']").forEach(btn => {
        btn.addEventListener("click", () => {
            Promise.resolve(logout()).finally(() => location.replace("./login.html"));
        });
    });

    return getCurrentUser();
}
