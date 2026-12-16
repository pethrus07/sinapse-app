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
  /** a mestra abriu o pedido em nome de outra frente (relatar.mjs --para-frente X --origem mestra) */
  via?: 'mestra';
  /** o relato é de OUTRA frente que não a da sessão: o pedido aparece no cartão da frente dele (painel.mjs) */
  deFora?: boolean;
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
  /** aberto = sem resposta; respondido = o Pedro respondeu há menos de 30 min; vencido = respondeu há mais de
      30 min e a sessão não fechou com --resolvido (volta a esperar o Pedro). */
  situacao?: 'aberto' | 'respondido' | 'vencido';
  /** Cartão onde o pedido aparece: o de quem pediu, ou o da FRENTE do pedido quando veio pela mestra. */
  bloco?: string;
  /** Conta do cartão em que o pedido aparece (o "Abrir sessão" abre aquele). */
  blocoConta?: string;
  /** De onde veio o pedido (relatar.mjs --fonte): id de card, id de ata, whatsapp:<conversa> ou "sessão". */
  fonte?: string;
  /** A mestra abriu o pedido em nome desta frente: selo "pela mestra". */
  pelaMestra?: boolean;
  /** A última resposta do Pedro pelo painel (scripts/mestra/respostas.mjs); some com o --resolvido da sessão.
      `textoEditado`: ele ajustou o texto da mensagem antes de aprovar. */
  resposta?: { texto: string; ts: string; entregue: boolean; entregueTs?: string; textoEditado?: string };
  /** Pedido de envio (relatar.mjs --mensagem): o texto COMPLETO que a sessão vai mandar, para o Pedro ler e aprovar. */
  mensagem?: string;
  /** Pedido de envio: para quem e por onde ("quem · canal"). */
  para?: string;
  /** Pedido de envio que veio sem o texto: a gaveta marca "texto não anexado". */
  semTexto?: boolean;
  /** Permissão do Claude Code (hook de Notification ou sessão esperando aprovação): só se aprova NA ABA da sessão.
      O painel não responde (o servidor recusa) e mostra "Permissão pedida na aba". */
  permissao?: boolean;
  /** Nome da ferramenta que a sessão quer usar (quando a mensagem diz). */
  ferramenta?: string;
}

/** Os estados de um pedido do Pedro à mestra (scripts/mestra/pedido.mjs): só andam para a frente. */
export type EstadoPedidoPedro = 'enviado' | 'recebido' | 'andamento' | 'feito';

/** Um pedido que o Pedro escreveu na caixa "Pedir à mestra" (pedidos-pedro.jsonl). `frente` vazia = a mestra decide. */
export interface PedidoPedro {
  id: string;
  ts: string;
  texto: string;
  frente: string;
  link?: string;
  estado: EstadoPedidoPedro;
  estadoTs: string;
  /** A linha curta da mestra (em andamento / feito). */
  resposta?: string;
  respostaTs?: string;
}

/** Selo do bloco: "fazendo" = fazendo o que você pediu; "nao-executada" = sua resposta ainda não foi executada. */
export type SeloSessao = '' | 'fazendo' | 'nao-executada';

/** aguardando = depende de alguém de fora (relatar.mjs --estado aguardando --aguarda); concluida = terminou o que tinha
    (--estado concluida, ou parada/fechada há mais de 30 min sem pedido). */
export type EstadoSessao = 'trabalhando' | 'parada' | 'esperando' | 'aguardando' | 'concluida' | 'fechada';

/** O que a sessão espera de fora: quem/o quê e desde quando (o primeiro relato seguido com o mesmo texto). */
export interface AguardaSessao {
  texto: string;
  inteiro?: string;
  fonte?: string;
  desde: string;
}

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
  selo?: SeloSessao;
  agora: string;
  agoraInteiro: string;
  /** resposta/respostaTs: pedido que o Pedro respondeu e a sessão fechou (ts = hora do --resolvido). */
  feitoHoje: { texto: string; inteiro: string; ts: string; resposta?: string; respostaTs?: string }[];
  /** Pedidos fechados hoje sem resposta do Pedro pelo painel (--resolvido da sessão ou "Já resolvi"). */
  resolvidosHoje?: { id: string; texto: string; inteiro: string; ts: string }[];
  /** Estado "aguardando": quem/o quê a sessão espera de fora. */
  aguarda?: AguardaSessao[];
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
  /** esperando = sem resposta ou vencido; respondidos = respondido há menos de 30 min, ainda não fechado. */
  painel: { esperando: PedidoMestra[]; respondidos?: PedidoMestra[]; sessoes: CartaoSessao[] };
  /** Pedidos do Pedro à mestra dos últimos dias, o mais novo primeiro (servidor sem a caixa não manda). */
  pedidos?: PedidoPedro[];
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

export const MENSAGEM_MAX = 8000;

/** O Pedro responde um pedido; a sessão mestra entrega à sessão dona (respostas.mjs --vigiar).
    `textoEditado`: o texto da mensagem que ele ajustou na gaveta (só em pedido de envio com mensagem). */
export async function responderPedido(id: string, resposta: string, textoEditado?: string): Promise<void> {
  const r = await fetch('/api/mestra/responder', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, resposta, ...(textoEditado ? { texto_editado: textoEditado } : {}) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
}

/** O Pedro pede algo à mestra (caixa "Pedir à mestra"); a mestra lê com respostas.mjs --vigiar. */
export async function pedirAMestra(p: { texto: string; frente?: string; link?: string }): Promise<PedidoPedro> {
  const r = await fetch('/api/mestra/pedido', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(p),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  return j.pedido;
}

export const ROTULO_ESTADO: Record<EstadoSessao, string> = {
  trabalhando: 'trabalhando',
  parada: 'parada',
  esperando: 'esperando você',
  aguardando: 'aguardando terceiros',
  concluida: 'concluída',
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
