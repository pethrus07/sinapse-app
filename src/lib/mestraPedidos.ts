/* Sessão mestra: a caixa "Pedir à mestra" (pedidos do Pedro) e o texto da mensagem de um pedido de envio.
   Só lógica pura, testada em mestraPedidos.test.ts com dados falsos. O conteúdo dos pedidos vem só do
   servidor local (GET /api/mestra › pedidos); nada disso entra no bundle. */
import type { EstadoPedidoPedro, PedidoPedro } from './mestra.ts';

export const PEDIDO_MAX = 2000;
export const LINK_MAX = 500;
/** Mesmo limite do servidor (scripts/mestra/relatar.mjs › MENSAGEM_MAX). */
export const MENSAGEM_LIMITE = 8000;

export const ESTADOS_PEDIDO: EstadoPedidoPedro[] = ['enviado', 'recebido', 'andamento', 'feito'];
export const ROTULO_PEDIDO: Record<EstadoPedidoPedro, string> = {
  enviado: 'enviado',
  recebido: 'a mestra recebeu',
  andamento: 'em andamento',
  feito: 'feito',
};
/** Etapa 1 a 4 (quantos traços da barrinha ficam acesos). */
export const etapaDoPedido = (e: EstadoPedidoPedro): number => ESTADOS_PEDIDO.indexOf(e) + 1;

const mesmoDia = (a: number, b: number) => {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
};
const dois = (n: number) => String(n).padStart(2, '0');

/** "14:32" hoje; "ontem 14:32"; "15/12 14:32" antes disso. */
export function horaDoPedido(ts: string, agora = Date.now()): string {
  const t = Date.parse(ts);
  if (!t) return '';
  const d = new Date(t);
  const hm = `${dois(d.getHours())}:${dois(d.getMinutes())}`;
  if (mesmoDia(t, agora)) return hm;
  if (mesmoDia(t, agora - 86_400_000)) return `ontem ${hm}`;
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${hm}`;
}

/**
 * O que a lista "Seus pedidos à mestra" mostra: os de hoje e, de dias anteriores, só os que ainda não estão feitos
 * (pedido aberto não some da vista do Pedro). O mais novo primeiro.
 */
export function pedidosVisiveis(pedidos: PedidoPedro[] | undefined, agora = Date.now()): PedidoPedro[] {
  return (pedidos || [])
    .filter((p) => Date.parse(p.ts) && (mesmoDia(Date.parse(p.ts), agora) || p.estado !== 'feito'))
    .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}

/**
 * Os pedidos do Pedro como cartões do Quadro (pedido do Pedro, 16/12/2026: "os pedidos que faço à mestra devem entrar
 * na visualização também, no quadro"). Em aberto (enviado, recebido, em andamento) vão para Andando, o mais antigo
 * primeiro; feitos hoje vão para Concluído hoje (kanban de 16/12/2026), o mais recente primeiro. Nada vai para "Sua
 * ação": pedido do Pedro espera a mestra, não ele.
 */
export function pedidosDoQuadro(pedidos: PedidoPedro[] | undefined, agora = Date.now()): { andando: PedidoPedro[]; concluido: PedidoPedro[] } {
  const vis = pedidosVisiveis(pedidos, agora);
  const quando = (p: PedidoPedro) => Date.parse(p.estadoTs || p.ts) || 0;
  return {
    andando: vis.filter((p) => p.estado !== 'feito').sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)),
    concluido: vis.filter((p) => p.estado === 'feito' && mesmoDia(quando(p), agora)).sort((a, b) => quando(b) - quando(a)),
  };
}

/** Evento que abre a gaveta "Pedir à mestra" de fora dela (o cartão do pedido no Quadro). */
export const EVENTO_ABRIR_PEDIDOS = 'mestra:abrir-pedidos';

/** Uma linha só, cortada em `n` com "…" (o texto inteiro vai no `title`). */
export function textoCurto(texto: string, n = 160): string {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

/** Só link http(s) vira link clicável; o servidor confere de novo. */
export const linkSeguro = (s: string | undefined): s is string => !!s && /^https?:\/\/\S+$/i.test(s) && s.length <= LINK_MAX;

/** "exemplo.com/caminho" a partir do link, para a lista não ficar com uma URL gigante. */
export function linkCurto(link: string, n = 36): string {
  try {
    const u = new URL(link);
    const t = (u.hostname.replace(/^www\./, '') + (u.pathname === '/' ? '' : u.pathname)).replace(/\/$/, '');
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
  } catch {
    return textoCurto(link, n);
  }
}

/** Confere o que vai ser enviado. '' = ok; senão a frase para a tela. */
export function validarPedido(texto: string, link: string): string {
  const t = texto.trim();
  if (!t) return 'Escreva o pedido.';
  if (t.length > PEDIDO_MAX) return `O pedido passa de ${PEDIDO_MAX} caracteres.`;
  const l = link.trim();
  if (l && !linkSeguro(l)) return 'O link precisa começar com http:// ou https:// e não ter espaço.';
  return '';
}

/** O Pedro mexeu no texto da mensagem? (compara sem diferença de fim de linha nem espaço nas pontas) */
export const mensagemEditada = (original: string, atual: string): boolean =>
  atual.replace(/\r\n?/g, '\n').trim() !== original.replace(/\r\n?/g, '\n').trim();
