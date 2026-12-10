import type { ReactNode } from 'react';
import { FormulaBlock, type FormulaSpec } from './Math';

const formulas: FormulaSpec[] = [
  {
    id: 'eq16',
    tag: '16',
    label: 'Risk-neutral staleness threshold · Theorem 3',
    latex: String.raw`T_{\mathrm{neutral}} =
\left[\frac{\mu+1}{S T_b}\left(
\frac{R+\ell_{\mathrm{pay}}}{p_d}
-C_{\mathrm{op}}-[1-q(1-\alpha)]V(b(t_a))
\right)\right]^{\frac{1}{\mu+1}}.
\tag{16}`,
  },
  {
    id: 'eq19',
    tag: '19',
    label: 'Risk-averse staleness threshold · Theorem 4',
    latex: String.raw`T_{\mathrm{averse}}(\lambda) =
\left[\frac{\mu+1}{S T_b}\left(
\frac{R+\ell_{\mathrm{pay}}+\frac{\lambda}{2}\operatorname{SD}(\mathcal C_{\mathrm{rest}})}
{p_d-\frac{\lambda}{2}\sqrt{p_d(1-p_d)}}
-C_{\mathrm{op}}-[1-q(1-\alpha)]V(b(t_a))
\right)\right]^{\frac{1}{\mu+1}}.
\tag{19}`,
  },
  {
    id: 'eq10',
    tag: '10',
    label: 'Restoration-cost standard deviation used in Eq. (19)',
    latex: String.raw`\operatorname{SD}(\mathcal C_{\mathrm{rest}})=(1-\alpha)V(b(t_a))\sqrt{q(1-q)}.\tag{10}`,
  },
];

export function FormulaFooter({ sourceStatus }: { sourceStatus: ReactNode }) {
  return (
    <footer className="formula-footer" id="model-equations" aria-labelledby="model-equations-title">
      <div className="formula-footer-head">
        <h2 id="model-equations-title">Model equations</h2>
        {sourceStatus}
      </div>
      <div className="formula-grid">
        {formulas.map((spec) => <FormulaBlock key={spec.id} spec={spec} />)}
      </div>
      <p className="formula-note">
        B is the snapshot value. Eq. (8) uses the expected restoration cost if decryption fails. Eq. (13) uses the sum of the two standard deviations.
      </p>
    </footer>
  );
}
