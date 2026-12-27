const WETZEL_AUTH = (() => {
  const GOOGLE_CLIENT_ID = '41675326989-4r7rhj7k1tsvhqusmf1q3k46t62lgj2d.apps.googleusercontent.com';

  const GH_OWNER = 'Vailati101';
  const GH_REPO = 'dashboard-wetzel-dados';
  const GH_BRANCH = 'main';
  const GH_RAW_BASE = `https://raw.githubusercontent.com/${GH_OWNER}/${GH_REPO}/${GH_BRANCH}`;
  const GH_PAGES_BASE = `https://${GH_OWNER.toLowerCase()}.github.io/${GH_REPO}`;

  const SESSION_KEY = 'wetzel_google_session_v1';
  const MAX_SESSION_MS = 7 * 24 * 60 * 60 * 1000;

  const MODULOS_CATALOGO = [
    {
      id: 'manufatura',
      titulo: 'Manufatura',
      arquivo: 'modulos/manufatura.html',
      badge: 'Ativo',
      descricao: 'Geração (FSG, FSP, USI), refugos, entrada na expedição e exportação detalhada.'
    },
    {
      id: 'estoques',
      titulo: 'Estoques',
      arquivo: 'modulos/estoques.html',
      badge: 'Em construção',
      descricao: 'Saldos por depósito, cobertura e giro de materiais.'
    },
    {
      id: 'comercial',
      titulo: 'Comercial',
      arquivo: 'modulos/comercial.html',
      badge: 'Em construção',
      descricao: 'Carteira de pedidos, embarques, clientes e faturamento.'
    },
    {
      id: 'qualidade',
      titulo: 'Qualidade',
      arquivo: 'modulos/qualidade.html',
      badge: 'Em construção',
      descricao: 'Módulos de falha, devoluções, engenharia e indicadores de refugo.'
    }
  ];

  function urlPermissoes() {
    return `${GH_RAW_BASE}/assets/permissoes.txt`;
  }

  function urlHome() {
    return `${GH_PAGES_BASE}/index.html`;
  }

  function urlModulo(arquivoRelativoRaiz) {
    const limpo = String(arquivoRelativoRaiz || '').replace(/^\.?\//, '');
    return `${GH_PAGES_BASE}/${limpo}`;
  }

  function decodificarJwtPayload(token) {
    const parte = token.split('.')[1];
    if (!parte) throw new Error('Token JWT inválido');
    const base64 = parte.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(json);
  }

  function gravarStorageSeguro(storage, chave, valor) {
    try {
      storage.setItem(chave, valor);
    } catch {
      // Ignora bloqueios de storage em modo restrito
    }
  }

  function lerStorageSeguro(storage, chave) {
    try {
      return storage.getItem(chave);
    } catch {
      return null;
    }
  }

  function removerStorageSeguro(storage, chave) {
    try {
      storage.removeItem(chave);
    } catch {
      // Ignora bloqueios de storage
    }
  }

  function salvarSessao(payload) {
    const sessao = {
      email: String(payload.email || '').trim().toLowerCase(),
      nome: payload.name || payload.email || 'Usuário',
      picture: payload.picture || '',
      exp: Date.now() + MAX_SESSION_MS
    };
    const serializada = JSON.stringify(sessao);
    gravarStorageSeguro(localStorage, SESSION_KEY, serializada);
    gravarStorageSeguro(sessionStorage, SESSION_KEY, serializada);
    return sessao;
  }

  function obterSessao() {
    const raw =
      lerStorageSeguro(localStorage, SESSION_KEY) ||
      lerStorageSeguro(sessionStorage, SESSION_KEY);

    if (!raw) return null;

    try {
      const sessao = JSON.parse(raw);
      if (!sessao?.email || !sessao?.exp || Date.now() > sessao.exp) {
        limparSessaoLocal();
        return null;
      }
      gravarStorageSeguro(localStorage, SESSION_KEY, JSON.stringify(sessao));
      gravarStorageSeguro(sessionStorage, SESSION_KEY, JSON.stringify(sessao));
      return sessao;
    } catch {
      limparSessaoLocal();
      return null;
    }
  }

  function limparSessaoLocal() {
    removerStorageSeguro(localStorage, SESSION_KEY);
    removerStorageSeguro(sessionStorage, SESSION_KEY);
  }

  function sair() {
    limparSessaoLocal();
    if (window.google?.accounts?.id?.disableAutoSelect) {
      window.google.accounts.id.disableAutoSelect();
    }
    window.location.href = urlHome();
  }

  function parsePermissoesTxt(texto) {
    const mapa = {};
    const linhas = String(texto || '').split(/\r?\n/);

    for (const linhaOriginal of linhas) {
      const linha = linhaOriginal.trim();
      if (!linha || linha.startsWith('#')) continue;

      const partes = linha.split(';').map(p => p.trim());
      let email = (partes[0] || '').toLowerCase();
      if (!email) continue;

      let bloqueado = false;
      if (email.startsWith('!')) {
        bloqueado = true;
        email = email.slice(1).trim();
      }

      const nome = partes[1] || email;
      const modulosRaw = (partes[2] || '').toLowerCase();
      const modulos = modulosRaw
        ? modulosRaw.split('+').map(m => m.trim()).filter(Boolean)
        : [];

      const ativo = !bloqueado && modulos.length > 0;
      mapa[email] = { nome, ativo, modulos };
    }

    return mapa;
  }

  async function carregarPermissoes() {
    const resp = await fetch(`${urlPermissoes()}?t=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`Falha ao carregar permissoes.txt (HTTP ${resp.status})`);
    }
    const texto = await resp.text();
    return parsePermissoesTxt(texto);
  }

  function aguardarGoogleIdentity(timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      if (window.google?.accounts?.id) return resolve();
      const inicio = Date.now();
      const timer = setInterval(() => {
        if (window.google?.accounts?.id) {
          clearInterval(timer);
          resolve();
        } else if (Date.now() - inicio > timeoutMs) {
          clearInterval(timer);
          reject(new Error('Google Identity Services não carregou.'));
        }
      }, 100);
    });
  }

  function clientIdConfigurado() {
    return (
      typeof GOOGLE_CLIENT_ID === 'string' &&
      GOOGLE_CLIENT_ID.endsWith('.apps.googleusercontent.com') &&
      !GOOGLE_CLIENT_ID.startsWith('SEU_CLIENT_ID')
    );
  }

  async function renderizarBotaoGoogle(containerId, onCredential) {
    const el = document.getElementById(containerId);
    if (!el) return;

    if (!clientIdConfigurado()) {
      el.innerHTML =
        '<div style="color:#fca5a5;font-size:0.82rem;">Configure um GOOGLE_CLIENT_ID válido em assets/auth.js.</div>';
      return;
    }

    await aguardarGoogleIdentity();
    el.innerHTML = '';

    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      auto_select: false,
      callback: resp => {
        if (!resp?.credential) return;
        const payload = decodificarJwtPayload(resp.credential);
        const sessao = salvarSessao(payload);
        if (typeof onCredential === 'function') {
          onCredential(sessao);
        }
      }
    });

    window.google.accounts.id.renderButton(el, {
      theme: 'filled_blue',
      size: 'large',
      text: 'signin_with',
      shape: 'pill'
    });
  }

  async function avaliarAcesso(moduloId = null) {
    const sessao = obterSessao();
    if (!sessao) {
      return { status: 'unauthenticated', sessao: null, permissao: null, permitido: false };
    }

    const permissoes = await carregarPermissoes();
    const permissao = permissoes[sessao.email] || null;

    if (!permissao || !permissao.ativo) {
      return { status: 'forbidden', sessao, permissao, permitido: false };
    }

    const alvo = moduloId ? String(moduloId).trim().toLowerCase() : 'index';
    const permitido =
      permissao.modulos.includes('*') ||
      permissao.modulos.includes('todos') ||
      permissao.modulos.includes(alvo);

    return {
      status: permitido ? 'ok' : 'forbidden_module',
      sessao,
      permissao,
      permitido
    };
  }

  return {
    MODULOS_CATALOGO,
    GH_RAW_BASE,
    GH_PAGES_BASE,
    urlHome,
    urlModulo,
    obterSessao,
    sair,
    renderizarBotaoGoogle,
    avaliarAcesso
  };
})();