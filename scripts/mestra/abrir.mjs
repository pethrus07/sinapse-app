// Abre (ou acorda) no VS Code a sessão dona de uma frente, na janela da conta certa.
//
//   node abrir.mjs --frente <id> [--sessao <uuid ou 8 caracteres>] [--conta principal|conta2]
//                  [--prompt "texto"] [--nova] [--simular]
//
// Monta  vscode://anthropic.claude-code/open?session=<uuid>&prompt=<texto>  (sem session = sessão
// nova) e entrega ao Code.exe com --open-url; a conta 2 vai com --user-data-dir da janela dela.
// O prompt fica só preenchido no painel (o Pedro manda). Sessão já aberta: o VS Code foca e o prompt
// é descartado (por isso a mestra fala com sessão viva por SendMessage, não por aqui).
// Sessão: --sessao > `dona` da frente no MESTRA.md > nova. Conta: --conta > CLAUDE_CONFIG_DIR de
// quem chamou > `conta_padrao` do mapa. NUNCA retoma headless (`claude -p --resume`).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lerMapa, contaDe, dadosDaConta, uuidDaSessao, expandir } from './nucleo.mjs';
import { lerArgs } from './relatar.mjs';

export const URI_BASE = 'vscode://anthropic.claude-code/open';

export function caminhoCode(mapa, env = process.env) {
  if (env.SINAPSE_MESTRA_CODE) return env.SINAPSE_MESTRA_CODE;
  if (mapa?.vscode_exe) return expandir(mapa.vscode_exe);
  const local = env.LOCALAPPDATA || join(env.USERPROFILE || '', 'AppData', 'Local');
  return join(local, 'Programs', 'Microsoft VS Code', 'Code.exe');
}

export function montarUri(uuid, prompt) {
  const q = [];
  if (uuid) q.push('session=' + encodeURIComponent(uuid));
  if (prompt) q.push('prompt=' + encodeURIComponent(prompt));
  return URI_BASE + (q.length ? '?' + q.join('&') : '');
}

export function promptPadrao(f) {
  if (!f) return '';
  const partes = [];
  if (f.skill) partes.push('/' + f.skill);
  partes.push(
    `Sessão da frente ${f.nome}${f.nome_fixo ? ' (' + f.nome_fixo + ')' : ''}.` +
      (f.canal ? ` Leia o canal ${f.canal} e` : '') +
      ' espere o pacote da mestra. Ao fim de cada ação relevante, relate com relatar.mjs.',
  );
  return partes.join(' ');
}

/** O que fazer, sem fazer. Exportado para teste e para o endpoint do app. */
export function planoAbrir(a, mapa, env = process.env) {
  const f = (mapa.frentes || []).find((x) => x.id === a.frente);
  if (!f) throw new Error(`frente "${a.frente}" não está no MESTRA.md`);
  const conta = a.conta || (env.CLAUDE_CONFIG_DIR ? contaDe(env.CLAUDE_CONFIG_DIR) : mapa.conta_padrao || 'principal');
  if (!['principal', 'conta2'].includes(conta)) throw new Error('--conta tem de ser principal ou conta2');
  const avisos = [];
  let uuid = null;
  const pedida = a.nova ? '' : a.sessao || f.dona || '';
  if (pedida) {
    uuid = uuidDaSessao(pedida, mapa);
    if (!uuid) avisos.push(`sessão ${pedida} não achada no pool: abre uma nova`);
  }
  const prompt = a.prompt || (uuid ? '' : promptPadrao(f));
  const uri = montarUri(uuid, prompt);
  const exe = caminhoCode(mapa, env);
  const { vscodeUserData } = dadosDaConta(mapa, conta);
  const args = conta === 'conta2' && vscodeUserData ? ['--user-data-dir', vscodeUserData, '--open-url', uri] : ['--open-url', uri];
  return { frente: f.id, conta, sessao: uuid, nova: !uuid, uri, exe, args, avisos };
}

/** Dispara o VS Code (sem esperar, sem janela de console). simular = só devolve o plano. */
export function executarPlano(plano, { simular = false } = {}) {
  if (simular || process.env.SINAPSE_MESTRA_SIMULAR === '1') return { ...plano, disparado: false, simulado: true };
  if (!existsSync(plano.exe)) throw new Error('Code.exe não achado em ' + plano.exe);
  const filho = spawn(plano.exe, plano.args, { detached: true, stdio: 'ignore', windowsHide: true });
  filho.unref();
  return { ...plano, disparado: true, simulado: false };
}

const direto = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (direto) {
  try {
    const a = lerArgs(process.argv.slice(2));
    const r = executarPlano(planoAbrir({ ...a, nova: a.nova === 'true' }, lerMapa()), { simular: a.simular === 'true' });
    for (const av of r.avisos) console.log('aviso: ' + av);
    console.log(`${r.simulado ? '[simulado] abriria' : 'abri'} ${r.nova ? 'sessão NOVA' : 'a sessão ' + r.sessao} da frente ${r.frente} na conta ${r.conta}`);
    console.log(`  ${r.exe} ${r.args.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(' ')}`);
  } catch (e) {
    console.error('abrir: ' + e.message);
    process.exit(1);
  }
}
