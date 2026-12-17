/**
 * "mais N" (UI/UX L7, 16/12/2026): lista longa mostra os primeiros e um botão com o que falta. Sem barra de
 * rolagem no app, a lista não pode depender de rolar para dizer que tem mais; e renderizar centenas de cartões
 * pesa (o Sinapse roda junto com o Ágora e várias sessões).
 */
export function MaisN({ restantes, aberto, onAlternar, rotulo = '' }: { restantes: number; aberto: boolean; onAlternar: () => void; rotulo?: string }) {
  if (!aberto && restantes <= 0) return null;
  return (
    <button type="button" className="mais-n" aria-expanded={aberto} onClick={onAlternar}>
      {aberto ? 'Mostrar menos' : `mais ${restantes}${rotulo ? ' ' + rotulo : ''}`}
    </button>
  );
}
