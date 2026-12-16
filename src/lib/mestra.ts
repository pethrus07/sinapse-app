/* Sessão mestra: o que o GET /api/mestra devolve (scripts/mestra/estado.mjs › coletar).
   O conteúdo (frentes, sessões, falas) vem só do servidor local: nada disso entra no bundle. */

export interface EventoMestra {
  ts: string;
  sessao: string;
  conta?: string;
  titulo?: string;
  grupo?: string;
  frente?: string;
  tipo: 'inicio' | 'parou' | 'espera-ok' | 'fim' | 'fez' | 'fazendo' | 'travou';
  texto?: string;
  pede?: string;
  ref?: string;
  origem?: 'hook' | 'relato';
}

export interface SessaoMestra {
  sessao: string;
  titulo: string;
  conta: string;
  ultimo: EventoMestra | null;
  ultimoRelato: EventoMestra | null;
  ultimoHook: EventoMestra | null;
  viva: { status: string; esperando: string; nome: string } | null;
  esperaOk: boolean;
  travada: boolean;
}

export interface FrenteMestra {
  id: string;
  nome: string;
  grupo: string;
  canal: string;
  dona: string;
  ultimo: EventoMestra | null;
  vivas: number;
  esperaOk: SessaoMestra[];
  travadas: SessaoMestra[];
  sessoes: SessaoMestra[];
}

/** Um "precisa" aberto: o que alguma sessão espera do Pedro (scripts/mestra/painel.mjs). */
export interface PedidoMestra {
  id: string;
  frente: string;
  frenteNome: string;
  sessao: string;
  sessaoNome: string;
  conta: string;
  texto: string;
  inteiro: string;
  ts: string;
  origem: 'relato' | 'relato-antigo' | 'hook' | 'viva';
  /** O que o Pedro respondeu pelo painel (scripts/mestra/respostas.mjs); some com o --resolvido da sessão. */
  resposta?: { texto: string; ts: string; entregue: boolean };
}

export type EstadoSessao = 'trabalhando' | 'parada' | 'esperando' | 'fechada';

/** Um cartão do painel: sessão viva ou com atividade hoje. */
export interface CartaoSessao {
  sessao: string;
  nome: string;
  titulo: string;
  frente: string;
  frenteNome: string;
  conta: string;
  viva: boolean;
  estado: EstadoSessao;
  agora: string;
  agoraInteiro: string;
  feitoHoje: { texto: string; inteiro: string; ts: string }[];
  ultimoTs: string;
  discreta: boolean;
}

export interface Mestra {
  versao: number;
  geradoEm: string;
  dias: number;
  eventos: EventoMestra[];
  vivas: unknown[];
  frentes: FrenteMestra[];
  painel: { esperando: PedidoMestra[]; sessoes: CartaoSessao[] };
}

export interface Aberto {
  frente: string;
  conta: string;
  sessao: string | null;
  nova: boolean;
  simulado: boolean;
  avisos: string[];
}

export async function lerMestra(): Promise<Mestra> {
  const r = await fetch('/api/mestra', { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  return j;
}

export async function abrirSessao(frente: string, sessao?: string, conta?: string): Promise<Aberto> {
  const r = await fetch('/api/mestra/abrir', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ frente, sessao, conta }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  return j;
}

/** Marca um "precisa" como resolvido (grava um evento `resolvido` no inbox da mestra). */
export async function resolverPedido(id: string): Promise<void> {
  const r = await fetch('/api/mestra/resolver', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
}

/** Respostas de um toque, além de Sim e Não. */
export const ATALHOS_RESPOSTA = ['manda', 'espera', 'depois da call'];
export const RESPOSTA_MAX = 500;

/** O Pedro responde um pedido; a sessão mestra entrega à sessão dona (respostas.mjs --vigiar). */
export async function responderPedido(id: string, resposta: string): Promise<void> {
  const r = await fetch('/api/mestra/responder', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, resposta }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
}

export const ROTULO_ESTADO: Record<EstadoSessao, string> = {
  trabalhando: 'trabalhando',
  parada: 'parada',
  esperando: 'esperando você',
  fechada: 'fechada',
};

const ROTULO: Record<string, string> = {
  inicio: 'abriu',
  parou: 'parou',
  'espera-ok': 'espera seu OK',
  fim: 'fechou',
  fez: 'fez',
  fazendo: 'fazendo',
  travou: 'travou',
};
export const rotuloTipo = (t: string) => ROTULO[t] || t;

/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 dias". */
export function fmtQuando(ts: string | undefined | null, agora = Date.now()): string {
  if (!ts) return 'sem registro';
  const min = Math.max(0, Math.round((agora - Date.parse(ts)) / 60000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

/** O que a sessão pede ao Pedro: o "pede" do relato, senão o texto do evento de espera. */
export function pedidoDe(s: SessaoMestra): string {
  if (s.ultimoRelato?.tipo === 'espera-ok') return s.ultimoRelato.pede || s.ultimoRelato.texto || '';
  if (s.ultimoHook?.tipo === 'espera-ok') return s.ultimoHook.texto || 'pedido de permissão';
  return s.viva?.esperando || '';
}

export const nomeDaSessao = (s: SessaoMestra) => s.titulo || s.viva?.nome || s.sessao.slice(0, 8);

/** Sessão de verdade (não o relato sem id): só essa dá para abrir por id. */
export const temId = (s: SessaoMestra) => /^[0-9a-f]{8}/i.test(s.sessao);
