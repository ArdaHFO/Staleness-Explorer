import katex from 'katex';
import { useMemo } from 'react';

export function MathInline({ latex, fallback }: { latex: string; fallback?: string }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, {
        displayMode: false,
        throwOnError: true,
        strict: 'error',
        output: 'html',
      });
    } catch {
      return '';
    }
  }, [latex]);
  if (!html) return <span className="math-fallback">{fallback ?? latex}</span>;
  return <span className="math-inline" dangerouslySetInnerHTML={{ __html: html }} />;
}

export interface FormulaSpec {
  id: string;
  latex: string;
  label: string;
  tag: string;
}

export function FormulaBlock({ spec }: { spec: FormulaSpec }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(spec.latex, {
        displayMode: true,
        throwOnError: true,
        strict: 'error',
        output: 'html',
      });
    } catch (error) {
      return `<span class="formula-error">Formula could not be typeset: ${
        error instanceof Error ? error.message.replace(/[<>&]/g, '') : 'unknown error'
      }</span>`;
    }
  }, [spec.latex]);
  return (
    <div className="formula-card" data-formula={spec.id}>
      <div className="formula-card-head">
        <span>{spec.label}</span>
      </div>
      <div
        className="formula-scroll"
        tabIndex={0}
        aria-label={`Equation ${spec.tag}`}
        data-formula-body={spec.id}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
