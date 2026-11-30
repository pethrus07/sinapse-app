async function post(url: string, body: unknown) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText || 'erro ao salvar');
  return j;
}

export function saveNote(payload: any) {
  return post('/api/note', payload);
}

export function setProgress(rel: string, progresso: string) {
  return post('/api/progress', { rel, progresso });
}

export function criarDaily(dia: string, body: string) {
  return post('/api/note', {
    rel: `01-DIARIO/${dia}.md`,
    tipo: 'daily',
    area: 'diario',
    tags: ['daily'],
    criado: dia,
    body,
  });
}

/** Põe (vaga=true) ou tira uma frente da vaga. Com as 3 ocupadas, `sai` diz quem dá lugar. */
export function trocarVaga(rel: string, vaga: boolean, sai?: string) {
  return post('/api/vaga', sai ? { rel, vaga, sai } : { rel, vaga });
}

/** Marca (ou desmarca) um compromisso das atas como feito. Estado local do app, fora do vault. */
export function marcarCompromisso(id: string, feito: boolean) {
  return post('/api/compromisso', { id, feito });
}

export function lancarFinanceiro(lancamento: unknown) {
  return post('/api/financeiro', { acao: 'lancar', lancamento });
}

/** acao: 'liquidar' | 'reabrir' | 'remover' */
export function acaoFinanceiro(acao: string, mes: string, id: string) {
  return post('/api/financeiro', { acao, mes, id });
}

/** Troca a categoria; `lembrar` grava a regra no regras.json LOCAL (fora do git). */
export function classificarFinanceiro(mes: string, id: string, categoria: string, lembrar: boolean) {
  return post('/api/financeiro', { acao: 'classificar', mes, id, categoria, lembrar });
}

/** Liga/desliga `pontual` (gasto que não se repete). */
export function pontualFinanceiro(mes: string, id: string, valor: boolean) {
  return post('/api/financeiro', { acao: 'pontual', mes, id, valor });
}

/** Natureza do gasto: 'fixo' | 'variavel' | 'pontual'; '' volta ao mapa da categoria. */
export function naturezaFinanceiro(mes: string, id: string, valor: string) {
  return post('/api/financeiro', { acao: 'natureza', mes, id, valor });
}

/** Grava o orçamento (teto por categoria e meta da reserva) em 04-NEGOCIO/financeiro/orcamento.md. */
export function salvarOrcamento(tetos: Record<string, number | string>, metaReserva?: number | string) {
  return post('/api/financeiro', { acao: 'orcamento', tetos, metaReserva });
}

/** Aion: { acao: 'observacao' | 'regra' | 'metas' | 'estudo', ... } (arquivos fixos em 04-NEGOCIO/financeiro). */
export function salvarAion(payload: Record<string, unknown>) {
  return post('/api/aion', payload);
}

/** Muda o estado de uma tarefa da nota de projeto (a linha é a chave). */
export function mudarTarefa(rel: string, linha: string, estado: string) {
  return post('/api/tarefa', { rel, linha, estado });
}

/** Acrescenta "- [ ] texto" na seção "## Tarefas" da nota. */
export function novaTarefa(rel: string, nova: string) {
  return post('/api/tarefa', { rel, nova });
}

export function lerDesenho(nota: string) {
  return get('/api/desenho?nota=' + encodeURIComponent(nota));
}

/** Gravar pelo app torna o desenho "do Pedro": o gerador não o sobrescreve mais. */
export function salvarDesenho(nota: string, cena: { elements: readonly unknown[]; appState?: unknown; files?: unknown }) {
  return post('/api/desenho?nota=' + encodeURIComponent(nota), cena);
}

async function get(url: string) {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText || 'erro ao ler');
  return j;
}

/** Indice vivo do vault. O JSON empacotado serve pro primeiro paint; a verdade vem daqui. */
export function buscarIndice() {
  return get('/api/indice');
}

export function buscarVersao(): Promise<{ versao: number }> {
  return get('/api/versao') as Promise<{ versao: number }>;
}

/** Quadros de planejamento (lousa livre): lista, desenho e gravação. */
export function lerQuadros(): Promise<{ quadros: import('../types').QuadroInfo[] }> {
  return get('/api/quadros') as Promise<{ quadros: import('../types').QuadroInfo[] }>;
}

export function lerCenaQuadro(id: string): Promise<{ cena: any; versao: string }> {
  return get('/api/quadro-cena?id=' + encodeURIComponent(id)) as Promise<{ cena: any; versao: string }>;
}

/** Grava o desenho; `versao` é a lida: se o arquivo mudou no disco, o servidor responde 409. */
export function salvarCenaQuadro(id: string, cena: { elements: readonly unknown[]; appState?: unknown; files?: unknown }, versao: string | null) {
  return post('/api/quadro-cena?id=' + encodeURIComponent(id), { ...cena, versao }) as Promise<{ versao: string }>;
}

export function novoQuadro(titulo: string, base?: string) {
  return post('/api/quadro', { titulo, base }) as Promise<{ id: string }>;
}
