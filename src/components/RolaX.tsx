import type { ReactNode } from 'react';
import { useRolagem } from '../lib/useRolagem';

/**
 * Contêiner que rola de lado sem barra (UI/UX L4). Esmaece só o lado que tem mais e, com `setas`, mostra
 * ‹ › e "mais N <setas>" quando há o que rolar. Ex.: <RolaX className="pano-quadro" setas="colunas">…</RolaX>
 */
export function RolaX({
  className = '',
  setas,
  deps = [],
  children,
  testid,
  role,
  rotulo,
}: {
  className?: string;
  /** rótulo do "mais N" (ex.: "colunas"); sem ele não há setas, só o esmaecido */
  setas?: string;
  deps?: unknown[];
  children: ReactNode;
  testid?: string;
  role?: string;
  /** aria-label do contêiner */
  rotulo?: string;
}) {
  const r = useRolagem<HTMLDivElement>(deps);
  return (
    <>
      {setas && (r.antes || r.depois) && (
        <div className="rola-setas" data-testid="rola-setas">
          {r.escondidos > 0 && <span className="rola-mais">mais {r.escondidos} {r.escondidos === 1 ? setas.replace(/s$/, '') : setas}</span>}
          <button type="button" className="rola-seta" onClick={() => r.rolar(-1)} disabled={!r.antes} aria-label="Rolar para a esquerda">‹</button>
          <button type="button" className="rola-seta" onClick={() => r.rolar(1)} disabled={!r.depois} aria-label="Rolar para a direita">›</button>
        </div>
      )}
      <div ref={r.ref} className={'rola-x ' + className} data-testid={testid} role={role} aria-label={rotulo}>
        {children}
      </div>
    </>
  );
}
