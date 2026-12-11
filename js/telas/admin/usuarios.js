// Painel admin > aba Usuários.
// Criar contas com senha, escolher o perfil (cliente, colaborador, aluno ou administrador), // liberar/revogar CURSOS (com validade opcional), consultar o progresso, trocar senha, desativar/reativar e excluir.
// Tudo passa pelas funções do banco/painel-cursos.sql, que conferem no servidor se quem chama é administrador.
import { sb } from "../../config/supabase.js";
import { Store } from "../../nucleo/store.js";
import { Auth } from "../../nucleo/auth.js";
import { barraProgresso, STATUS } from "../../nucleo/progresso.js";
import { esc, plural, normTexto, porOrdem } from "../../nucleo/helpers.js";
import { ICONE, avisar, abrirJanela, confirmar, botaoIcone, estadoVazio, copiarTexto } from "./ui.js";

export const PAPEIS = {
  cliente: { rotulo: "Cliente", desc: "Vê só os cursos liberados" },
  colaborador: { rotulo: "Colaborador", desc: "Vê só os cursos liberados" },
  aluno: { rotulo: "Aluno (antigo)", desc: "Vê todos os cursos" },
  admin: { rotulo: "Administrador", desc: "Gerencia e vê tudo" }
};
export const COM_CURSOS = ["cliente", "colaborador"];   // perfis que só veem o que foi liberado

const FILTROS = {
  todos: { rotulo: "Todos", teste: () => true },
  cliente: { rotulo: "Clientes", teste: u => u.papel === "cliente" },
  colaborador: { rotulo: "Colaboradores", teste: u => u.papel === "colaborador" },
  aluno: { rotulo: "Alunos", teste: u => u.papel === "aluno" },
  admin: { rotulo: "Admins", teste: u => u.papel === "admin" },
  atencao: { rotulo: "Precisa de atenção", teste: u => precisaAtencao(u) }
};

const U = { corpo: null, lista: [], filtro: "todos", termo: "", curso: "" };

/* ================= DATAS ================= */
const hojeISO = () => new Date().toISOString().slice(0, 10);
const somarDias = (dias) => { const d = new Date(); d.setDate(d.getDate() + dias); return d.toISOString().slice(0, 10); };
export const dataBR = (iso) => iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "";

function tempoAtras(iso) {
  if (!iso) return "Nunca entrou";
  const seg = (Date.now() - new Date(iso).getTime()) / 1000;
  if (seg < 3600) return "Agora há pouco";
  if (seg < 86400) return "Hoje";
  const dias = Math.floor(seg / 86400);
  if (dias === 1) return "Ontem";
  if (dias < 30) return `Há ${dias} dias`;
  if (dias < 365) return `Há ${plural(Math.floor(dias / 30), "mês", "meses")}`;
  return `Há ${plural(Math.floor(dias / 365), "ano", "anos")}`;
}

// situação de um acesso: "ok", "vence" (em até 30 dias) ou "vencido"
export function situacaoAcesso(a) {
  if (!a.valido_ate) return "ok";
  if (a.valido_ate < hojeISO()) return "vencido";
  if (a.valido_ate <= somarDias(30)) return "vence";
  return "ok";
}

function precisaAtencao(u) {
  if (!u.papel) return true;   // sem perfil: não consegue entrar
  if (!COM_CURSOS.includes(u.papel) || !u.ativo) return false;
  return !u.cursos.length || u.cursos.some(a => situacaoAcesso(a) !== "ok");
}

export const nomeCurso = (id) => { const c = Store.achar("cursos", id); return c ? c.titulo : "Curso removido"; };


/* ================= ENTRADA ================= */
export async function desenharUsuarios(corpo) {
  U.corpo = corpo;
  corpo.addEventListener("click", aoClicar);
  corpo.addEventListener("input", (e) => {
    if (e.target.id === "usr-q") { U.termo = e.target.value; pintarLista(); }
    if (e.target.id === "usr-curso") { U.curso = e.target.value; pintarLista(); }
  });
  corpo.innerHTML = `<div class="adm-carregando"><span></span><span></span><span></span></div>`;
  await recarregar();
}

const faltaSql = (e) => /PGRST202|42883|42703/.test(String(e && e.code)) ||
  /could not find the function|does not exist/i.test(String(e && e.message));

async function recarregar() {
  const { data, error } = await sb.rpc("portal_admin_listar_usuarios");
  if (!U.corpo || !U.corpo.isConnected) return;

  if (error) {
    console.error(error);
    U.corpo.innerHTML = faltaSql(error)
      ? estadoVazio(ICONE.usuarios, "Falta um passo no banco de dados",
          "Rode o arquivo <b>banco/treinamentos.sql</b> no Supabase (SQL Editor &gt; New query &gt; Run) e recarregue a página.")
      : estadoVazio(ICONE.alerta, "Não foi possível carregar os usuários", esc(error.message || ""));
    return;
  }

  U.lista = (data || []).map(u => ({
    ...u,
    acessos: Array.isArray(u.acessos) ? u.acessos : [],
    cursos: Array.isArray(u.cursos) ? u.cursos : []
  }));
  desenhar();
}

/* ================= TELA ================= */
function desenhar() {
  const L = U.lista;
  const comCursos = L.filter(u => COM_CURSOS.includes(u.papel));
  const vencendo = comCursos.filter(u => u.ativo && u.cursos.some(a => situacaoAcesso(a) !== "ok")).length;
  const inativas = L.filter(u => u.papel && !u.ativo).length;
  const atencao = L.filter(precisaAtencao).length;

  U.corpo.innerHTML = `
    <div class="adm-stats">
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.usuarios}</span><div><strong>${L.length}</strong><small>${L.length === 1 ? "Conta" : "Contas"}</small></div></div>
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.usuario}</span><div><strong>${comCursos.length}</strong><small>Clientes e colaboradores</small></div></div>
      <div class="adm-stat${vencendo ? " alerta" : ""}"><span class="adm-stat-ico">${ICONE.relogio}</span><div><strong>${vencendo}</strong><small>Acesso vencendo ou vencido</small></div></div>
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.bloquear}</span><div><strong>${inativas}</strong><small>${inativas === 1 ? "Desativada" : "Desativadas"}</small></div></div>
    </div>

    <div class="adm-ferramentas">
      <label class="adm-busca">${ICONE.busca}<input type="search" id="usr-q" placeholder="Buscar por nome ou e-mail" value="${esc(U.termo)}" autocomplete="off" aria-label="Buscar usuário"></label>
      <div class="adm-filtros" role="group" aria-label="Filtrar">
        ${Object.keys(FILTROS).map(k => {
          const n = k === "atencao" ? atencao : L.filter(FILTROS[k].teste).length;
          if (k === "atencao" && !n) return "";
          return `<button type="button" class="adm-chip${U.filtro === k ? " ativo" : ""}${k === "atencao" ? " atencao" : ""}" data-acao="filtro" data-filtro="${k}" aria-pressed="${U.filtro === k}">${FILTROS[k].rotulo}<span>${n}</span></button>`;
        }).join("")}
      </div>
      <label class="adm-filtro-curso"><span>Curso liberado</span>
        <select id="usr-curso" aria-label="Filtrar por curso liberado">
          <option value="">Todos os cursos</option>
          ${Store.todos("categorias").slice().sort(porOrdem).map(sis => {
            const cs = Store.todos("cursos").filter(c => c.categoria_id === sis.id).sort(porOrdem);
            return cs.length ? `<optgroup label="${esc(sis.nome)}">${cs.map(c => `<option value="${esc(c.id)}"${U.curso === String(c.id) ? " selected" : ""}>${esc(c.titulo)}</option>`).join("")}</optgroup>` : "";
          }).join("")}
        </select>
      </label>
      <button type="button" class="btn principal" data-acao="novo">${ICONE.mais}Novo usuário</button>
    </div>

    <div class="adm-usuarios" id="usr-lista"></div>`;

  pintarLista();
}

function pintarLista() {
  const alvo = document.getElementById("usr-lista");
  if (!alvo) return;
  if (U.filtro === "atencao" && !U.lista.some(precisaAtencao)) U.filtro = "todos";
  const termo = normTexto(U.termo.trim());
  const lista = U.lista
    .filter(FILTROS[U.filtro].teste)
    .filter(u => !U.curso || u.cursos.some(a => String(a.curso_id) === U.curso))
    .filter(u => !termo || normTexto((u.nome || "") + " " + (u.email || "")).includes(termo));

  if (!lista.length) {
    alvo.innerHTML = U.lista.length
      ? estadoVazio(ICONE.busca, "Ninguém encontrado", "Tente outro nome ou e-mail, ou mude o filtro.")
      : estadoVazio(ICONE.usuarios, "Nenhuma conta ainda", "Clique em <b>Novo usuário</b> para criar a primeira.");
    return;
  }

  alvo.innerHTML = `
    <div class="adm-usr adm-usr-cab" aria-hidden="true">
      <span></span><span>Pessoa</span><span>Perfil</span><span>Cursos liberados</span><span>Último acesso</span><span></span>
    </div>
    ${lista.map(linhaUsuario).join("")}`;
}

export function iniciais(u) {
  const base = String(u.nome || u.email || "?").replace(/@.*/, "").trim();
  const partes = base.split(/[\s._-]+/).filter(Boolean);
  return ((partes[0] || "?")[0] + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
}

export function matiz(texto) {
  let h = 0;
  for (const ch of String(texto)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function pillsCursos(u) {
  if (!u.papel) return '<span class="adm-muda">—</span>';
  if (!COM_CURSOS.includes(u.papel)) return '<span class="adm-pill neutro">Todos os cursos</span>';
  if (!u.cursos.length) return '<span class="adm-pill vencido">Nenhum curso</span>';
  const pills = u.cursos.slice(0, 3).map(a => {
    const sit = situacaoAcesso(a);
    const dica = a.valido_ate ? (sit === "vencido" ? "Venceu em " : "Válido até ") + dataBR(a.valido_ate) : "Sem data de validade";
    const extra = sit === "vencido" ? " · vencido" : sit === "vence" ? " · até " + dataBR(a.valido_ate).slice(0, 5) : "";
    return `<span class="adm-pill${sit === "ok" ? "" : " " + sit}" title="${esc(dica)}">${esc(nomeCurso(a.curso_id))}${extra}</span>`;
  });
  if (u.cursos.length > 3) pills.push(`<span class="adm-pill neutro" title="${esc(u.cursos.slice(3).map(a => nomeCurso(a.curso_id)).join(", "))}">+${u.cursos.length - 3}</span>`);
  return pills.join("");
}

function linhaUsuario(u) {
  const eu = u.id === Auth.id();
  const base = `data-id="${esc(u.id)}"`;
  const rotuloPapel = (PAPEIS[u.papel] || {}).rotulo || u.papel;
  const papel = u.papel
    ? `<span class="adm-papel papel-${esc(u.papel)}">${esc(rotuloPapel)}</span>`
    : '<span class="adm-papel papel-sem" title="Esta conta existe no login, mas ainda não tem perfil no portal. Clique em Configurar.">Sem perfil</span>';

  return `
    <article class="adm-usr${u.papel && !u.ativo ? " inativo" : ""}">
      <span class="adm-avatar" style="--matiz:${matiz(u.email || u.id)}" aria-hidden="true">${esc(iniciais(u))}</span>
      <div class="adm-usr-id">
        <strong>${esc(u.nome || (u.email || "").replace(/@.*/, ""))}${eu ? ' <span class="adm-voce">você</span>' : ""}</strong>
        <small>${esc(u.email || "")}</small>
      </div>
      <div class="adm-usr-papel">${papel}${u.papel && !u.ativo ? '<span class="adm-badge">Desativada</span>' : ""}</div>
      <div class="adm-usr-sis">${pillsCursos(u)}</div>
      <div class="adm-usr-meta" title="${u.ultimo_acesso ? "Último login: " + esc(new Date(u.ultimo_acesso).toLocaleString("pt-BR")) : ""}">
        ${esc(tempoAtras(u.ultimo_acesso))}<small>Desde ${esc(dataBR(u.criado_em))}</small>
      </div>
      <div class="adm-acoes">
        <button type="button" class="adm-mini-btn destaque" data-acao="editar" ${base}>${ICONE.editar}${u.papel ? "Editar" : "Configurar"}</button>
        ${u.papel && u.papel !== "admin" ? `<button type="button" class="adm-mini-btn" data-acao="progresso" ${base}>${ICONE.grafico}Progresso</button>` : ""}
        ${botaoIcone("senha", ICONE.chave, "Trocar senha", base)}
        ${u.papel && !eu ? botaoIcone("alternar", u.ativo ? ICONE.bloquear : ICONE.ativar, u.ativo ? "Desativar conta" : "Reativar conta", base) : ""}
        ${!eu ? botaoIcone("excluir", ICONE.lixo, "Excluir conta", base, "perigo") : ""}
      </div>
    </article>`;
}

/* ================= AÇÕES ================= */
async function aoClicar(e) {
  const b = e.target.closest("[data-acao]");
  if (!b || !U.corpo.contains(b)) return;
  e.preventDefault();
  const acao = b.dataset.acao;

  if (acao === "filtro") {
    U.filtro = b.dataset.filtro;
    U.corpo.querySelectorAll(".adm-chip").forEach(c => {
      const ativo = c.dataset.filtro === U.filtro;
      c.classList.toggle("ativo", ativo);
      c.setAttribute("aria-pressed", ativo);
    });
    return pintarLista();
  }
  if (acao === "novo") return formularioUsuario(null);

  const u = U.lista.find(x => x.id === b.dataset.id);
  if (!u) return;
  try {
    if (acao === "editar") return formularioUsuario(u);
    if (acao === "progresso") return janelaProgresso(u);
    if (acao === "senha") return janelaSenha(u);
    if (acao === "excluir") return excluirUsuario(u);
    if (acao === "alternar") {
      const { error } = await sb.rpc("portal_admin_salvar_usuario", {
        p_user: u.id, p_nome: u.nome, p_papel: u.papel, p_ativo: !u.ativo, p_acessos: null,
        p_cursos: null
      });
      if (error) throw error;
      await recarregar();
      avisar(u.ativo ? "Conta desativada. A pessoa não consegue mais entrar." : "Conta reativada.");
    }
  } catch (err) {
    console.error(err);
    avisar(err.message || String(err), true);
  }
}

/* ================= SENHAS ================= */
function gerarSenha() {
  const letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const n = new Uint32Array(10);
  crypto.getRandomValues(n);
  return Array.from(n, x => letras[x % letras.length]).join("");
}

function campoSenha(id) {
  return `
    <label class="adm-campo" for="${id}"><span>Senha *</span>
      <div class="adm-senha">
        <input id="${id}" type="text" autocomplete="new-password" spellcheck="false" minlength="6">
        <button type="button" class="adm-mini-btn" data-gerar="${id}">${ICONE.gerar}Gerar</button>
      </div>
      <small>Pelo menos 6 caracteres. Use "Gerar" para criar uma senha forte.</small>
    </label>`;
}

function ligarGerador(form) {
  form.querySelectorAll("[data-gerar]").forEach(b => b.addEventListener("click", () => {
    const campo = form.querySelector("#" + b.dataset.gerar);
    campo.value = gerarSenha();
    campo.focus();
    campo.select();
  }));
}

// depois de criar a conta ou trocar a senha: mostra os dados para enviar à pessoa
function mostrarCredenciais(titulo, email, senha) {
  const texto = `Acesso ao portal da Teks Software\nE-mail: ${email}\nSenha: ${senha}\n${location.origin}${location.pathname}`;
  const j = abrirJanela({
    icone: ICONE.ok, titulo, semSalvar: true, textoCancelar: "Fechar",
    corpo: `
      <p class="adm-muda">Envie estes dados para a pessoa. Por segurança, a senha não fica salva em lugar nenhum para consulta depois.</p>
      <div class="adm-cred">
        <div><small>E-mail</small><strong>${esc(email)}</strong></div>
        <div><small>Senha</small><strong class="adm-mono">${esc(senha)}</strong></div>
      </div>
      <button type="button" class="btn principal adm-copiar" id="adm-copiar">${ICONE.copiar}Copiar dados de acesso</button>`
  });
  j.form.querySelector("#adm-copiar").addEventListener("click", async (e) => {
    try { await copiarTexto(texto); e.currentTarget.innerHTML = ICONE.ok + "Copiado!"; }
    catch (x) { j.mostrarErro("Não consegui copiar. Selecione o texto e copie manualmente."); }
  });
}

function janelaSenha(u) {
  abrirJanela({
    icone: ICONE.chave, titulo: "Trocar senha", subtitulo: u.nome ? `${u.nome} · ${u.email}` : u.email,
    textoSalvar: "Salvar nova senha",
    corpo: campoSenha("usr-senha") + '<p class="adm-muda adm-nota">A senha antiga deixa de funcionar na hora.</p>',
    aoAbrir: ligarGerador,
    async aoSalvar(form) {
      const senha = form.querySelector("#usr-senha").value.trim();
      if (senha.length < 6) throw new Error("A senha precisa ter pelo menos 6 caracteres.");
      const { error } = await sb.rpc("portal_admin_definir_senha", { p_user: u.id, p_senha: senha });
      if (error) throw error;
      setTimeout(() => mostrarCredenciais("Senha alterada", u.email, senha), 0);
    }
  });
}


/* ================= PROGRESSO ================= */
async function progressoDoUsuario(id) {
  // "*" para funcionar com ou sem a coluna "concluida": linha sem ela (ou com true) = aula concluída
  const { data, error } = await sb.from("progresso").select("*").eq("user_id", id).range(0, 9999);
  if (error) throw error;
  const feitas = {}, linhas = {};
  (data || []).forEach(r => { linhas[r.aula_id] = r; if (r.concluida !== false) feitas[r.aula_id] = true; });
  return { feitas, linhas };
}

// percentual do curso = aulas concluídas / total de aulas publicadas (a mesma conta que o aluno vê)
export function resumoCurso(cursoId, feitas) {
  const aulas = Store.aulasDoCurso(cursoId);
  const n = aulas.filter(a => feitas[a.id]).length;
  const pct = aulas.length ? Math.round(n * 100 / aulas.length) : 0;
  return { feitas: n, total: aulas.length, pct, status: n === 0 ? "nao-iniciado" : (n === aulas.length ? "concluido" : "andamento") };
}

const mmss = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const dataHoraBR = (ms) => ms ? new Date(ms).toLocaleDateString("pt-BR") : "";

// janela com o progresso da pessoa: percentual por curso e, dentro de cada curso, aula por aula
export async function janelaProgresso(u) {
  const j = abrirJanela({
    icone: ICONE.grafico, titulo: "Progresso", larga: true, semSalvar: true, textoCancelar: "Fechar",
    subtitulo: (u.nome ? u.nome + " · " : "") + u.email,
    corpo: '<div class="adm-carregando"><span></span><span></span><span></span></div>'
  });
  const alvo = j.form.querySelector(".adm-caixa-corpo");
  try {
    const { feitas, linhas } = await progressoDoUsuario(u.id);
    // cliente e colaborador: só os cursos liberados. Aluno (perfil antigo): todos os cursos publicados.
    const ids = COM_CURSOS.includes(u.papel)
      ? u.cursos.map(a => a.curso_id)
      : Store.todos("cursos").filter(c => c.ativo).map(c => c.id);
    const cursos = ids.map(id => Store.achar("cursos", id)).filter(Boolean);

    if (!cursos.length) {
      alvo.innerHTML = estadoVazio(ICONE.curso, "Nenhum curso liberado", "Libere cursos em <b>Editar</b> para acompanhar o progresso aqui.");
      return;
    }

    alvo.innerHTML = cursos.map(c => {
      const p = resumoCurso(c.id, feitas);
      const mods = Store.modulos(c.id).map(m => ({ m, aulas: Store.aulas(m.id) })).filter(x => x.aulas.length);
      const todas = mods.flatMap(x => x.aulas);
      const ultima = Math.max(0, ...todas.map(a => Date.parse((linhas[a.id] || {}).atualizado_em) || 0));
      const cat = Store.categoria(c.categoria_id);
      return `
        <details class="prg-curso">
          <summary>
            <span class="prg-tit"><strong>${esc(c.titulo)}</strong>
              <small>${esc(cat ? cat.nome + " · " : "")}${p.feitas} de ${plural(p.total, "aula", "aulas")} · ${ultima ? "última atividade em " + dataHoraBR(ultima) : "ainda não começou"}</small></span>
            <span class="status status-${p.status}">${STATUS[p.status]}</span>
            ${barraProgresso(p)}
          </summary>
          <div class="prg-aulas">
            ${mods.map(({ m, aulas }) => `
              <h4>${esc(m.titulo)}</h4>
              <ul>${aulas.map(a => {
                const l = linhas[a.id];
                const feita = !!feitas[a.id];
                const andando = !feita && l && l.posicao_seg > 5;
                return `<li class="${feita ? "prg-feita" : andando ? "prg-andamento" : "prg-pendente"}">
                  <span class="prg-marca">${feita ? ICONE.ok : ""}</span><span class="prg-nome">${esc(a.titulo)}</span>
                  <small>${feita ? "Concluída" : andando ? "Parou em " + mmss(l.posicao_seg) : "Pendente"}</small></li>`;
              }).join("")}</ul>`).join("")}
          </div>
        </details>`;
    }).join("");
  } catch (err) {
    console.error(err);
    alvo.innerHTML = estadoVazio(ICONE.alerta, "Não foi possível carregar o progresso", esc(err.message || ""));
  }
}

/* ================= CRIAR / EDITAR ================= */
// "Sistemas" (tabela acessos) servem ao assistente de IA e aos manuais: saem sozinhos dos cursos liberados
function acessosDosCursos(cursos) {
  const por = new Map();
  for (const x of cursos) {
    const curso = Store.achar("cursos", x.curso_id);
    if (!curso || !curso.categoria_id) continue;
    const k = String(curso.categoria_id), v = x.valido_ate || null;
    if (!por.has(k)) por.set(k, v);
    else { const atual = por.get(k); por.set(k, atual === null || v === null ? null : (v > atual ? v : atual)); }
  }
  return [...por].map(([categoria_id, valido_ate]) => ({ categoria_id, valido_ate }));
}

async function formularioUsuario(u) {
  const editando = !!u;
  const eu = editando && u.id === Auth.id();
  const papelAtual = (u && u.papel) || "cliente";
  const papeisPermitidos = Object.keys(PAPEIS);
  const meus = new Map(((u && u.cursos) || []).map(a => [String(a.curso_id), a.valido_ate || ""]));
  const sistemas = Store.todos("categorias").slice().sort(porOrdem);
  const sel = new Map(meus);   // curso -> validade ("" = sem prazo): o que está liberado nesta ficha (grava ao salvar)
  const sisInicial = (sistemas.find(x => Store.todos("cursos").some(c => c.categoria_id === x.id)) || sistemas[0] || {}).id || "";

  const rotuloPerfil = u && u.papel ? (PAPEIS[u.papel] || {}).rotulo || u.papel : "";
  const ficha = editando ? `
    <div class="adm-ficha">
      <span class="adm-avatar" style="--matiz:${matiz(u.email || u.id)}" aria-hidden="true">${esc(iniciais(u))}</span>
      <div class="adm-ficha-id"><strong>${esc(u.nome || (u.email || "").replace(/@.*/, ""))}</strong><small>${esc(u.email || "")}</small></div>
      <div class="adm-ficha-tags">
        ${u.papel ? `<span class="adm-papel papel-${esc(u.papel)}">${esc(rotuloPerfil)}</span>` : '<span class="adm-papel papel-sem">Sem perfil</span>'}
        <span class="adm-pill ${u.ativo ? "" : "vencido"}">${u.ativo ? "Conta ativa" : "Desativada"}</span>
        <span class="adm-pill neutro">${esc(tempoAtras(u.ultimo_acesso))}</span>
      </div>
    </div>` : "";

  const corpo = `
    ${ficha}
    <div class="adm-grade2">
      <label class="adm-campo" for="usr-nome"><span>Nome</span>
        <input id="usr-nome" type="text" value="${esc((u && u.nome) || "")}" autocomplete="off" placeholder="Ex.: Maria Souza">
      </label>
      ${editando
        ? `<div class="adm-campo"><span>E-mail</span><input type="text" value="${esc(u.email || "")}" readonly tabindex="-1" class="adm-readonly"></div>`
        : `<label class="adm-campo" for="usr-email"><span>E-mail *</span><input id="usr-email" type="email" autocomplete="off" placeholder="pessoa@empresa.com.br"></label>`}
    </div>
    ${editando ? "" : campoSenha("usr-senha")}

    <fieldset class="adm-campo adm-fieldset"${eu ? " disabled" : ""}>
      <legend>Perfil${eu ? " <small>(você não pode mudar o seu próprio perfil)</small>" : ""}</legend>
      <div class="adm-opcoes">
        ${papeisPermitidos.map(k => `
          <label class="adm-opcao">
            <input type="radio" name="usr-papel" value="${k}"${papelAtual === k ? " checked" : ""}>
            <strong>${PAPEIS[k].rotulo}</strong><small>${PAPEIS[k].desc}</small>
          </label>`).join("")}
      </div>
    </fieldset>

    <fieldset class="adm-campo adm-fieldset" id="usr-cursos-box">
      <legend>Cursos liberados</legend>
      ${sistemas.length ? `
        <label class="adm-campo" for="usr-sis"><span>1. Escolha o sistema (pasta)</span>
          <select id="usr-sis">${sistemas.map(x => `<option value="${esc(x.id)}"${x.id === sisInicial ? " selected" : ""}>${esc(x.nome)}</option>`).join("")}</select>
        </label>
        <div class="lab-passo">2. Marque os cursos desta pasta que a pessoa pode acessar <small>(liberar um curso não libera os outros)</small></div>
        <div class="adm-sistemas adm-cursos-lista" id="usr-pasta"></div>
        <div class="lab-passo">Já liberados para esta pessoa</div>
        <div class="adm-liberados" id="usr-liberados"></div>
        <small class="adm-dica">Salve para valer. Para revogar, clique em Revogar (ou desmarque o curso) e salve: o acesso é bloqueado na hora, até por link direto. Data vazia = sem prazo. O progresso fica guardado, caso o curso seja liberado de novo.</small>`
        : '<p class="adm-muda">Nenhum sistema cadastrado ainda. Crie os sistemas e cursos na aba Conteúdo.</p>'}
    </fieldset>

    <label class="adm-check adm-check-destaque"${eu ? ' hidden' : ""}><input type="checkbox" id="usr-ativo"${!editando || u.ativo || !u.papel ? " checked" : ""}> Conta ativa (pode entrar no portal)</label>`;

  abrirJanela({
    icone: editando ? ICONE.usuario : ICONE.mais,
    titulo: editando ? (u.papel ? "Editar usuário" : "Configurar conta") : "Novo usuário",
    subtitulo: editando ? u.email : "A conta já sai pronta para entrar, sem precisar confirmar e-mail.",
    larga: true,
    textoSalvar: editando ? "Salvar alterações" : "Criar conta",
    corpo,
    aoAbrir(form) {
      ligarGerador(form);
      const box = form.querySelector("#usr-cursos-box");
      const atualizarPapel = () => {
        const p = (form.querySelector("input[name=usr-papel]:checked") || {}).value;
        box.hidden = !COM_CURSOS.includes(p);
      };
      form.querySelectorAll("input[name=usr-papel]").forEach(r => r.addEventListener("change", atualizarPapel));
      atualizarPapel();
      // ----- cursos liberados: pasta (sistema) -> cursos da pasta; resumo do que já está liberado -----
      let feitasDoUsuario = null;
      const pasta = form.querySelector("#usr-pasta");
      const resumo = form.querySelector("#usr-liberados");
      const selSis = form.querySelector("#usr-sis");

      function pintarPasta() {
        if (!pasta) return;
        const cursos = Store.todos("cursos").filter(c => c.categoria_id === selSis.value).sort(porOrdem);
        pasta.innerHTML = cursos.map(c => {
          const tem = sel.has(String(c.id));
          return `
            <div class="adm-sis-linha${tem ? " marcado" : ""}">
              <label class="adm-check"><input type="checkbox" data-curso="${esc(c.id)}"${tem ? " checked" : ""}>
                <span>${esc(c.titulo)}${c.ativo ? "" : ' <span class="adm-badge">Rascunho</span>'}</span></label>
              <label class="adm-validade"><span>Válido até</span>
                <input type="date" data-validade="${esc(c.id)}" value="${esc(sel.get(String(c.id)) || "")}"${tem ? "" : " disabled"} aria-label="Válido até (${esc(c.titulo)})">
              </label>
            </div>`;
        }).join("") || '<p class="adm-muda" style="padding:12px 14px">Nenhum curso nesta pasta ainda. Cadastre na aba Conteúdo.</p>';
      }

      function pintarResumo() {
        if (!resumo) return;
        const itens = [...sel.keys()].map(id => Store.achar("cursos", id)).filter(Boolean);
        resumo.innerHTML = itens.map(c => {
          const sis = Store.categoria(c.categoria_id);
          let prog = "";
          if (feitasDoUsuario) { const p = resumoCurso(c.id, feitasDoUsuario); prog = p.total ? `${p.pct}% · ${p.feitas}/${p.total} aulas` : "Sem aulas"; }
          return `<div class="adm-lib"><span class="adm-lib-nome">📁 ${esc(sis ? sis.nome : "—")} → <strong>${esc(c.titulo)}</strong></span>
            ${prog ? `<span class="adm-pill neutro">${esc(prog)}</span>` : ""}
            <button type="button" class="adm-mini-btn" data-revogar="${esc(c.id)}">Revogar</button></div>`;
        }).join("") || '<p class="adm-muda">Nenhum curso liberado.</p>';
      }

      if (pasta) {
        selSis.addEventListener("change", pintarPasta);
        pasta.addEventListener("change", (e) => {
          const cb = e.target.closest("[data-curso]");
          const dt = e.target.closest("[data-validade]");
          if (cb) {
            if (cb.checked) sel.set(cb.dataset.curso, pasta.querySelector(`[data-validade="${CSS.escape(cb.dataset.curso)}"]`).value || "");
            else sel.delete(cb.dataset.curso);
            pintarPasta(); pintarResumo();
          } else if (dt && sel.has(dt.dataset.validade)) sel.set(dt.dataset.validade, dt.value || "");
        });
        resumo.addEventListener("click", (e) => {
          const b = e.target.closest("[data-revogar]");
          if (!b) return;
          sel.delete(b.dataset.revogar);
          pintarPasta(); pintarResumo();
        });
        pintarPasta(); pintarResumo();
      }

      // percentual de conclusão de cada curso liberado, na própria ficha
      if (editando && COM_CURSOS.includes(u.papel) && meus.size) {
        progressoDoUsuario(u.id).then(({ feitas }) => { feitasDoUsuario = feitas; pintarResumo(); })
          .catch((err) => console.warn("Progresso indisponível:", err && err.message));
      }
    },
    async aoSalvar(form) {
      const nome = form.querySelector("#usr-nome").value.trim();
      const papel = eu ? "admin" : (form.querySelector("input[name=usr-papel]:checked") || {}).value;
      const ativo = eu ? true : form.querySelector("#usr-ativo").checked;
      if (!papel) throw new Error("Escolha o perfil.");

      const cursos = COM_CURSOS.includes(papel)
        ? [...sel].map(([curso_id, validade]) => ({ curso_id, valido_ate: validade || null }))
        : null;
      const acessos = cursos ? acessosDosCursos(cursos) : null;

      if (editando) {
        const antes = new Set((u.cursos || []).map(a => String(a.curso_id)));
        const saindo = cursos ? [...antes].filter(id => !cursos.some(c => String(c.curso_id) === id)) : [];
        if (saindo.length && !window.confirm(
          `Você vai REVOGAR o acesso a: ${saindo.map(nomeCurso).join(", ")}.\n\nA pessoa deixa de ver esses cursos na hora (inclusive por link direto). O progresso dela fica guardado.\n\nConfirmar?`)) return false;
        const { error } = await sb.rpc("portal_admin_salvar_usuario", {
          p_user: u.id, p_nome: nome, p_papel: papel, p_ativo: ativo,
          p_acessos: acessos, p_cursos: cursos
        });
        if (error) throw error;
        await recarregar();
        const novos = cursos ? cursos.filter(c => !antes.has(String(c.curso_id))).length : 0;
        avisar(cursos
          ? `Salvo! ${novos ? novos + " liberado(s)" : "Nenhum curso novo"}${saindo.length ? ", " + saindo.length + " revogado(s)" : ""} · ${plural(cursos.length, "curso liberado", "cursos liberados")} no total.`
          : "Alterações salvas.");
        return;
      }

      const email = form.querySelector("#usr-email").value.trim().toLowerCase();
      const senha = form.querySelector("#usr-senha").value.trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error("Digite um e-mail válido.");
      if (senha.length < 6) throw new Error("A senha precisa ter pelo menos 6 caracteres.");
      if (cursos && !cursos.length &&
          !window.confirm("Nenhum curso foi marcado. A pessoa vai entrar, mas não verá nenhum curso. Criar assim mesmo?")) return false;

      const { error } = await sb.rpc("portal_admin_criar_usuario", {
        p_email: email, p_senha: senha, p_nome: nome, p_papel: papel, p_ativo: ativo,
        p_acessos: acessos || [], p_cursos: cursos || []
      });
      if (error) throw error;
      await recarregar();
      setTimeout(() => mostrarCredenciais("Conta criada", email, senha), 0);
    }
  });
}

/* ================= EXCLUIR ================= */
async function excluirUsuario(u) {
  const ok = await confirmar({
    titulo: "Excluir conta?",
    textoSalvar: "Excluir conta",
    texto: `<p><strong>${esc(u.nome || u.email)}</strong>${u.nome ? `<br><span class="adm-muda">${esc(u.email)}</span>` : ""}</p>
      <p>A pessoa perde o acesso e o login é apagado, junto com os cursos liberados, o progresso e as anotações dela.</p>
      <p class="adm-muda">Essa ação não pode ser desfeita. Se quiser só bloquear por um tempo, use <b>Desativar</b>.</p>`
  });
  if (!ok) return;
  try {
    const { error } = await sb.rpc("portal_admin_excluir_usuario", { p_user: u.id });
    if (error) throw error;
    await recarregar();
    avisar("Conta excluída.");
  } catch (err) {
    console.error(err);
    avisar(err.message || String(err), true);
  }
}
