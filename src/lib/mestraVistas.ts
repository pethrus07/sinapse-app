/* Sessão mestra: as três vistas do painel (Quadro, Mapa, Linha do dia). Só lógica pura, testada em
   mestraVistas.test.ts com dados falsos. Nenhuma frente, sessão ou cliente aqui: tudo vem do
   GET /api/mestra (o mapa mora no vault). */
import type { CartaoSessao, EventoMestra, FrenteMestra, PedidoMestra, PedidoPedro, SeloSessao } from './mestra.ts';

export type Vista = 'quadro' | 'mapa' | 'linha';
export const VISTAS: { id: Vista; rotulo: string }[] = [
  { id: 'quadro', rotulo: 'Quadro' },
  { id: 'mapa', rotulo: 'Mapa' },
  { id: 'linha', rotulo: 'Linha do dia' },
];
/** #/frentes/sessoes = Quadro; #/frentes/sessoes/mapa; #/frentes/sessoes/linha. */
export function vistaDoHash(hash: string): Vista {
  const m = /^#\/frentes\/sessoes\/(mapa|linha)\b/.exec(hash);
  return m ? (m[1] as Vista) : 'quadro';
}
export const hashDaVista = (v: Vista) => (v === 'quadro' ? '/frentes/sessoes' : `/frentes/sessoes/${v}`);

/* ---------- cores ---------- */

/** Estado das colunas e dos nós. Cores conferidas contra o fundo do tema (#0C0E14 e #11141C):
    âmbar 8,5:1, verde 8,3:1, cinza 5,0:1 contra #11141C (WCAG AA para texto). Número dentro do
    círculo de estado vai em #0C0E14 (8,9 / 8,7 / 5,2:1). Medido 16/12/2026.
    Kanban de 16/12/2026 (o Pedro: "colocar o que foi concluído, o que está em espera efetiva e o que depende de algo
    esperando outra coisa"): Aguardando terceiros em índigo #8C94FF, 6,83:1 contra #11141C e 7,16:1 contra #0C0E14
    (número dentro em #0C0E14, 7,16:1); Concluído hoje em verde-sálvia #7FA391, 6,62:1 contra #11141C e 6,94:1 contra
    #0C0E14. Nenhuma das duas está na paleta das frentes nem nos estados de antes. Medido 16/12/2026 (WCAG 2.x). */
export type Coluna = 'esperando' | 'andando' | 'aguardando' | 'parado' | 'concluido';
export const COR_ESTADO: Record<Coluna, string> = {
  esperando: '#E8A33D',
  andando: '#4CC38A',
  aguardando: '#8C94FF',
  parado: '#7E8595',
  concluido: '#7FA391',
};
export const ROTULO_COLUNA: Record<Coluna, string> = {
  esperando: 'Sua ação',
  andando: 'Andando',
  aguardando: 'Aguardando terceiros',
  parado: 'Parado',
  concluido: 'Concluído hoje',
};
/** As colunas do Quadro, nesta ordem. "Concluído hoje" fica recolhida até o Pedro abrir (escolha no localStorage). */
export const COLUNAS: Coluna[] = ['esperando', 'andando', 'aguardando', 'parado', 'concluido'];
/** Chave do localStorage com a escolha "Concluído hoje" aberta ("1") ou recolhida (padrão). */
export const CHAVE_CONCLUIDO_ABERTO = 'sinapse.mestra.concluidoAberto';
/** Itens à vista na coluna Concluído hoje aberta; o resto em "mais N". */
export const CONCLUIDOS_A_VISTA = 8;
/** Âmbar mais fraco: só pedidos respondidos há mais de 30 min que a sessão não executou. 5,6:1 contra #11141C;
    número dentro em #0C0E14, 5,8:1 (medido 16/12/2026). */
export const COR_VENCIDO = '#A8885C';
/** Verde do "você respondeu" (o mesmo do Andando). */
export const COR_RESPONDIDO = COR_ESTADO.andando;
/** Pedido de permissão do Claude Code: só se aprova na aba da sessão (o painel não responde). */
export const ROTULO_PERMISSAO = 'Permissão pedida na aba';
export const DICA_PERMISSAO = 'aprove na própria aba';
/** "Permissão pedida na aba · Bash" (todo pedido do bloco é permissão) ou "2 permissões na aba". */
export function seloDePermissao(b: { pedidos: unknown[]; permissao: { total: number; ferramentas: string[] } }): string {
  const { total, ferramentas } = b.permissao;
  if (!total) return '';
  if (total === b.pedidos.length) return ROTULO_PERMISSAO + (ferramentas.length ? ' · ' + ferramentas.join(', ') : '');
  return `${total} ${total === 1 ? 'permissão' : 'permissões'} na aba`;
}
export const ROTULO_SELO: Record<Exclude<SeloSessao, ''>, string> = {
  fazendo: 'fazendo o que você pediu',
  'nao-executada': 'sua resposta ainda não foi executada',
};

type PainelVistas = { esperando: PedidoMestra[]; respondidos?: PedidoMestra[]; sessoes: CartaoSessao[] };

/** Paleta das frentes (cor fixa pela ordem da frente no mapa). Sem âmbar, verde puro e cinza, que são
    dos estados. Todas com contraste ≥ 6,6:1 contra os fundos do tema (medido 16/12/2026). */
export const PALETA_FRENTES = ['#6FA8F5', '#B4A6F7', '#EE7F9C', '#3FC9D6', '#C3D162', '#F08F6A', '#D58CE3', '#8FB3C9', '#D9B38C', '#7FD6C2'];
export const COR_SEM_FRENTE = '#9AA1B2';

export function corDaFrente(id: string, frentes: Pick<FrenteMestra, 'id'>[]): string {
  if (!id || id === 'sem-frente') return COR_SEM_FRENTE;
  const reais = frentes.filter((f) => f.id !== 'sem-frente');
  const i = reais.findIndex((f) => f.id === id);
  if (i >= 0) return PALETA_FRENTES[i % PALETA_FRENTES.length];
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETA_FRENTES[h % PALETA_FRENTES.length];
}

/** "Nome (detalhe, detalhe)" -> "Nome"; corta em `n` com "…". */
export function rotuloCurto(nome: string, n = 16): string {
  let t = String(nome || '').trim();
  const corte = t.search(/\s[(·—–]/);
  if (corte > 0) t = t.slice(0, corte).trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

/* ---------- Quadro ---------- */

export const colunaDoEstado = (e: CartaoSessao['estado']): Coluna =>
  e === 'esperando'
    ? 'esperando'
    : e === 'trabalhando'
      ? 'andando'
      : e === 'aguardando'
        ? 'aguardando'
        : e === 'concluida'
          ? 'concluido'
          : 'parado';

/** Cartão em que o pedido aparece: o de quem pediu, ou o da frente dele quando veio pela mestra. */
export const blocoDoPedido = (p: Pick<PedidoMestra, 'bloco' | 'sessao'>) => p.bloco || p.sessao;

export interface BlocoQuadro {
  sessao: CartaoSessao;
  /** o que espera o Pedro (sem resposta ou vencido) */
  pedidos: PedidoMestra[];
  /** respondidos há menos de 30 min, que a sessão ainda está fazendo */
  respondidos: PedidoMestra[];
  /** todos os pedidos que esperam são respostas vencidas: âmbar mais fraco, selo "não executada" */
  vencido: boolean;
  /** quantos dos pedidos do bloco (esperando + respondidos) a mestra abriu em nome desta frente: selo "pela mestra" */
  pelaMestra: number;
  /** permissões do Claude Code que esperam no bloco (só se aprovam na aba da sessão): quantas e quais ferramentas */
  permissao: { total: number; ferramentas: string[] };
}

/** Agrupa as sessões do painel nas 5 colunas. Pedido respondido não conta como "sua ação": a sessão sem outro
    pedido vai para Andando. Sua ação: os de pedido sem resposta antes dos vencidos, depois mais pedidos e mais
    antigo primeiro; Andando: mais recente primeiro; Aguardando terceiros: quem espera há mais tempo primeiro;
    Parado (parou no meio, há menos de 30 min): mais recente primeiro; Concluído (terminou, ou parada há mais de
    30 min sem pedido): mais recente primeiro. */
export function colunasDoQuadro(painel: PainelVistas): Record<Coluna, BlocoQuadro[]> {
  const out: Record<Coluna, BlocoQuadro[]> = { esperando: [], andando: [], aguardando: [], parado: [], concluido: [] };
  for (const s of painel.sessoes) {
    const pedidos = painel.esperando.filter((p) => blocoDoPedido(p) === s.sessao && p.situacao !== 'respondido');
    const respondidos = [...painel.esperando, ...(painel.respondidos || [])].filter((p) => blocoDoPedido(p) === s.sessao && p.situacao === 'respondido');
    const col: Coluna = pedidos.length
      ? 'esperando'
      : respondidos.length
        ? 'andando'
        : colunaDoEstado(s.estado === 'esperando' ? 'parada' : s.estado);
    const vencido = pedidos.length > 0 && pedidos.every((p) => p.situacao === 'vencido');
    const permissoes = pedidos.filter((p) => p.permissao);
    out[col].push({
      sessao: s, pedidos, respondidos, vencido,
      pelaMestra: [...pedidos, ...respondidos].filter((p) => p.pelaMestra).length,
      permissao: { total: permissoes.length, ferramentas: [...new Set(permissoes.map((p) => p.ferramenta || '').filter(Boolean))] },
    });
  }
  const ms = (t: string) => Date.parse(t || '') || 0;
  const maisAntigo = (b: BlocoQuadro) => Math.min(...b.pedidos.map((p) => ms(p.ts)));
  out.esperando.sort(
    (a, b) => Number(a.vencido) - Number(b.vencido) || b.pedidos.length - a.pedidos.length || maisAntigo(a) - maisAntigo(b),
  );
  out.andando.sort((a, b) => ms(b.sessao.ultimoTs) - ms(a.sessao.ultimoTs));
  const desde = (b: BlocoQuadro) => Math.min(...(b.sessao.aguarda || []).map((x) => ms(x.desde) || Infinity), ms(b.sessao.ultimoTs) || Infinity);
  out.aguardando.sort((a, b) => desde(a) - desde(b));
  out.parado.sort((a, b) => Number(a.sessao.discreta) - Number(b.sessao.discreta) || ms(b.sessao.ultimoTs) - ms(a.sessao.ultimoTs));
  out.concluido.sort((a, b) => ms(b.sessao.ultimoTs) - ms(a.sessao.ultimoTs));
  return out;
}

/** "aguarda fornecedor mandar o token" (sem repetir o verbo quando o texto já começa com ele). */
export function rotuloAguarda(texto: string): string {
  const t = String(texto || '').trim();
  return /^(aguarda|espera|esperando|aguardando)\b/i.test(t) ? t : 'aguarda ' + t;
}

/** Um item da coluna Concluído hoje. tipo: feito (--feito do relato, ou pedido respondido e fechado), resolvido
    (pedido fechado sem resposta pelo painel), sessao (sessão concluída sem nenhum item hoje) ou meu (pedido do Pedro
    à mestra que ela marcou feito). */
export interface ItemConcluido {
  chave: string;
  tipo: 'feito' | 'resolvido' | 'sessao' | 'meu';
  texto: string;
  inteiro: string;
  ts: string;
  /** cartão da sessão (a gaveta abre nele); vazio no pedido do Pedro */
  sessao: string;
  sessaoNome: string;
  frente: string;
  frenteNome: string;
  resposta?: string;
}

const hojeDe = (t: number, agora: number) => {
  const a = new Date(t);
  const b = new Date(agora);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
};

/** Tudo o que ficou pronto hoje, o mais recente primeiro: os feitos de cada sessão, os pedidos fechados, as sessões
    concluídas sem nenhum item (uma linha com o "agora" dela) e os pedidos do Pedro à mestra feitos hoje. */
export function concluidosDoQuadro(painel: PainelVistas, meus: PedidoPedro[] = [], agora = Date.now()): ItemConcluido[] {
  const out: ItemConcluido[] = [];
  const cols = colunasDoQuadro(painel);
  const concluidas = new Set(cols.concluido.map((b) => b.sessao.sessao));
  for (const s of painel.sessoes) {
    const base = { sessao: s.sessao, sessaoNome: s.nome, frente: s.frente, frenteNome: s.frenteNome };
    const antes = out.length;
    (s.feitoHoje || []).forEach((f, i) =>
      out.push({ ...base, chave: `f:${s.sessao}:${i}`, tipo: 'feito', texto: f.texto, inteiro: f.inteiro || '', ts: f.ts, ...(f.resposta ? { resposta: f.resposta } : {}) }),
    );
    for (const r of s.resolvidosHoje || []) out.push({ ...base, chave: 'r:' + r.id, tipo: 'resolvido', texto: r.texto, inteiro: r.inteiro || '', ts: r.ts });
    if (concluidas.has(s.sessao) && out.length === antes)
      out.push({ ...base, chave: 's:' + s.sessao, tipo: 'sessao', texto: s.agora || 'terminou o que tinha', inteiro: s.agoraInteiro || '', ts: s.ultimoTs });
  }
  for (const p of meus) {
    const t = p.estadoTs || p.ts;
    if (p.estado !== 'feito' || !hojeDe(Date.parse(t), agora)) continue;
    out.push({
      chave: 'm:' + p.id, tipo: 'meu', texto: p.texto, inteiro: '', ts: t, sessao: '', sessaoNome: '', frente: p.frente || '', frenteNome: '',
      ...(p.resposta ? { resposta: p.resposta } : {}),
    });
  }
  return out.sort((a, b) => (Date.parse(b.ts) || 0) - (Date.parse(a.ts) || 0));
}

/* ---------- Mapa ---------- */

export interface NoFrente {
  id: string;
  nome: string;
  estado: Coluna;
  pedidos: number;
  /** todos os pedidos do nó são respostas vencidas (âmbar mais fraco) */
  vencido: boolean;
  sessoes: { sessao: string; coluna: Coluna; vencido?: boolean }[];
  apagada: boolean;
}

/** Um nó por frente do mapa (na ordem do mapa, para o layout não mudar). "Sem frente" só entra se tiver
    sessão hoje. Estado do nó: algum pedido = esperando; alguma andando = andando; alguma aguardando terceiros =
    aguardando; alguma parada = parado; senão (só concluídas) concluido.
    Apagada = nenhuma sessão viva ou com atividade hoje. Pedido respondido não pinta o nó de âmbar. */
export function frentesDoMapa(frentes: Pick<FrenteMestra, 'id' | 'nome'>[], painel: PainelVistas): NoFrente[] {
  const cols = colunasDoQuadro(painel);
  const colDe = new Map<string, Coluna>();
  const vencidas = new Set<string>();
  for (const c of COLUNAS)
    for (const b of cols[c]) {
      colDe.set(b.sessao.sessao, c);
      if (b.vencido) vencidas.add(b.sessao.sessao);
    }
  const ids = frentes.map((f) => f.id);
  const extras = [...new Set(painel.sessoes.map((s) => s.frente))].filter((id) => !ids.includes(id));
  const todas = [...frentes, ...extras.map((id) => ({ id, nome: painel.sessoes.find((s) => s.frente === id)?.frenteNome || id }))];
  const nos: NoFrente[] = [];
  for (const f of todas) {
    const sessoes = painel.sessoes.filter((s) => s.frente === f.id).map((s) => ({ sessao: s.sessao, coluna: colDe.get(s.sessao) || 'parado', ...(vencidas.has(s.sessao) ? { vencido: true } : {}) }));
    if (f.id === 'sem-frente' && !sessoes.length) continue;
    const meus = painel.esperando.filter((p) => p.frente === f.id && p.situacao !== 'respondido');
    const pedidos = meus.length;
    const tem = (c: Coluna) => sessoes.some((s) => s.coluna === c);
    const estado: Coluna = pedidos || tem('esperando')
      ? 'esperando'
      : tem('andando')
        ? 'andando'
        : tem('aguardando')
          ? 'aguardando'
          : sessoes.length && !tem('parado')
            ? 'concluido'
            : 'parado';
    const vencido = pedidos > 0 && meus.every((p) => p.situacao === 'vencido');
    nos.push({ id: f.id, nome: f.nome, estado, pedidos, vencido, sessoes, apagada: sessoes.length === 0 && pedidos === 0 });
  }
  return nos;
}

export interface Ponto {
  x: number;
  y: number;
}

/** Posições fixas: o centro e `n` nós num círculo, começando no topo, sentido horário. Só depende de
    `n` e do tamanho: a cada atualização os nós ficam onde estavam. Em tela estreita o círculo vira uma
    elipse mais alta que larga, para os rótulos caberem. */
export function layoutMapa(n: number, largura: number, altura: number, margem = { x: 70, y: 56 }): { centro: Ponto; nos: Ponto[]; raio: { x: number; y: number } } {
  const centro = { x: largura / 2, y: altura / 2 };
  const raio = { x: Math.max(40, largura / 2 - margem.x), y: Math.max(40, altura / 2 - margem.y) };
  const nos: Ponto[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, n);
    nos.push({ x: round(centro.x + raio.x * Math.cos(a)), y: round(centro.y + raio.y * Math.sin(a)) });
  }
  return { centro, nos, raio };
}

/** Pontos das sessões em volta do nó (até 8; o resto vira "+N" no rótulo). */
export function orbita(k: number, raio: number, max = 8): Ponto[] {
  const n = Math.min(k, max);
  const out: Ponto[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + Math.PI / 4 + (2 * Math.PI * i) / Math.max(n, 6);
    out.push({ x: round(raio * Math.cos(a)), y: round(raio * Math.sin(a)) });
  }
  return out;
}

const round = (v: number) => Math.round(v * 10) / 10;

/* ---------- Linha do dia ---------- */

export interface FaixaSessao {
  sessao: string;
  nome: string;
  frente: string;
  frenteNome: string;
  blocos: { de: number; ate: number }[];
  esperas: number[];
  /** paradas sem começo conhecido (um "parou" solto): a sessão mexeu ali, mas não dá para saber desde quando */
  toques: number[];
  /** quando o Pedro respondeu um pedido desta sessão pelo painel */
  respostas: number[];
  /** quando a sessão passou a aguardar terceiros (relato --estado aguardando depois de outro estado) */
  aguardas: number[];
}
export interface LinhaDoDia {
  de: number;
  ate: number;
  agora: number;
  faixas: FaixaSessao[];
}

/** Entre dois "parou" com menos disto, a sessão estava trabalhando (o Pedro respondeu e ela seguiu). */
export const EMENDA_MS = 20 * 60_000;

const PARA = (e: EventoMestra) =>
  e.tipo === 'parou' || e.tipo === 'fim' || e.tipo === 'espera-ok' || e.tipo === 'fez' || e.tipo === 'travou' ||
  (e.origem === 'relato' && ['parada', 'esperando', 'aguardando', 'concluida'].includes((e as any).estado));
const ESPERA = (e: EventoMestra) => e.tipo === 'espera-ok' || ((e as any).precisa?.length ?? 0) > 0;

/** Faixa do dia: das 8h às 20h, alargada até o primeiro e o último evento e até agora. Uma linha por
    sessão do painel (na ordem do painel); blocos = de quando começou a trabalhar até parar; losango =
    quando passou a esperar o Pedro; marca de "respondido" = quando o Pedro respondeu pelo painel (dos pedidos
    abertos em `pedidos` e dos já fechados, no "feito hoje" da sessão). Sessão que está andando agora tem o
    último bloco aberto até agora. */
export function linhaDoDia(eventos: EventoMestra[], sessoes: CartaoSessao[], agora = Date.now(), pedidos: PedidoMestra[] = []): LinhaDoDia {
  const d = new Date(agora);
  const inicioDia = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const fimDia = inicioDia + 24 * 3600_000;
  let de = inicioDia + 8 * 3600_000;
  let ate = inicioDia + 20 * 3600_000;
  const hoje = eventos
    .map((e) => ({ e, t: Date.parse(e.ts) }))
    .filter(({ t }) => t >= inicioDia && t < fimDia)
    .sort((a, b) => a.t - b.t);

  const faixas: FaixaSessao[] = [];
  for (const s of sessoes) {
    // relato de OUTRA frente (a mestra pedindo em nome dela) não é trabalho desta sessão: o pedido está na faixa da frente dele
    const meus = hoje.filter(({ e }) => !e.deFora && (e.sessao || 'relato-' + (e.frente || 'sem-frente')) === s.sessao);
    const blocos: { de: number; ate: number }[] = [];
    const esperas: number[] = [];
    const toques: number[] = [];
    const aguardas: number[] = [];
    let estadoAntes = '';
    let aberto: number | null = null;
    let ultimaParada: number | null = null;
    for (const { e, t } of meus) {
      if (e.tipo === ('resolvido' as any)) continue;
      if (ESPERA(e)) esperas.push(t);
      if (e.origem === 'relato') {
        const est = String((e as any).estado || '');
        if (est === 'aguardando' && estadoAntes !== 'aguardando') aguardas.push(t);
        estadoAntes = est;
      }
      if (PARA(e)) {
        // a emenda só vale de um "parou" do hook a outro (o relato sai de dentro do trabalho)
        const hook = e.origem !== 'relato';
        const comeco = aberto ?? (hook && ultimaParada !== null && t - ultimaParada <= EMENDA_MS ? ultimaParada : null);
        if (comeco !== null) blocos.push({ de: comeco, ate: t });
        else if (!ESPERA(e)) toques.push(t);
        aberto = null;
        if (hook) ultimaParada = e.tipo === 'fim' ? null : t;
      } else if (aberto === null) aberto = t;
    }
    // pedido aberto pela mestra em nome da frente desta faixa: passou a esperar você na hora do pedido
    for (const p of pedidos) if (p.pelaMestra && blocoDoPedido(p) === s.sessao && p.situacao !== 'respondido') esperas.push(Date.parse(p.ts));
    esperas.sort((a, b) => a - b);
    const andando = s.estado === 'trabalhando';
    if (aberto !== null) blocos.push({ de: aberto, ate: andando ? Math.max(aberto, agora) : aberto });
    else if (andando && ultimaParada !== null) blocos.push({ de: ultimaParada, ate: agora });
    // emenda blocos encostados
    const juntos: { de: number; ate: number }[] = [];
    for (const b of blocos) {
      const u = juntos[juntos.length - 1];
      if (u && b.de <= u.ate) u.ate = Math.max(u.ate, b.ate);
      else juntos.push({ ...b });
    }
    const respostas = [
      ...new Set(
        [...pedidos.filter((p) => blocoDoPedido(p) === s.sessao).map((p) => p.resposta?.ts), ...(s.feitoHoje || []).map((f) => f.respostaTs)]
          .map((t) => Date.parse(t || ''))
          .filter((t) => t >= inicioDia && t < fimDia),
      ),
    ].sort((a, b) => a - b);
    faixas.push({ sessao: s.sessao, nome: s.nome, frente: s.frente, frenteNome: s.frenteNome, blocos: juntos, esperas, toques, respostas, aguardas });
  }
  const tempos = faixas.flatMap((f) => [...f.blocos.flatMap((b) => [b.de, b.ate]), ...f.esperas, ...f.toques, ...f.respostas, ...f.aguardas]);
  if (agora >= inicioDia && agora < fimDia) tempos.push(agora);
  if (tempos.length) {
    de = Math.min(de, Math.floor(Math.min(...tempos) / 3600_000) * 3600_000);
    ate = Math.max(ate, Math.ceil(Math.max(...tempos) / 3600_000) * 3600_000);
  }
  return { de, ate: Math.min(Math.max(ate, de + 3600_000), fimDia), agora, faixas };
}
