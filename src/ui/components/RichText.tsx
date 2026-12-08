import React, { useId, useMemo } from 'react';
import { sanitizeInlineHtml, sanitizeRichText } from '../../core/sanitize';
import type { SvgAstNode } from '../../core/types';
import { renderSvgAst } from '../../engines/svg-builders';

export interface RichTextProps {
  html: string;
  as?: 'div' | 'span';
  inlineFigs?: Record<string, SvgAstNode>;
  className?: string;
}

/**
 * Renders sanitized rich-text strings safely via `sanitizeRichText` (or `sanitizeInlineHtml` when `as="span"`)
 * with strict allowlist, zero XSS, and unique per-instance SVG IDs for inline `[[FIG:<id>]]` AST tokens.
 */
export const RichText: React.FC<RichTextProps> = ({
  html,
  as = 'div',
  inlineFigs,
  className = '',
}) => {
  const reactId = useId();
  const idPrefix = useMemo(() => {
    const cleaned = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
    return `rt-${cleaned || '0'}`;
  }, [reactId]);

  const safeHtml = useMemo(() => {
    if (as === 'span') {
      return sanitizeInlineHtml(html || '');
    }
    let figCounter = 0;
    return sanitizeRichText(html || '', inlineFigs, {
      idPrefix,
      renderFig: (ast, opts) => {
        figCounter += 1;
        const base = opts?.idPrefix || idPrefix;
        const svg = renderSvgAst(ast, { idPrefix: `${base}-${figCounter}` });
        if (!svg) return '';
        if (svg.trimStart().startsWith('<div')) {
          return `<div class="my-2 cap-svg-box">${svg}</div>`;
        }
        return `<span class="inline-block align-middle mx-1 cap-svg-box">${svg}</span>`;
      },
    });
  }, [html, as, inlineFigs, idPrefix]);

  if (as === 'span') {
    return (
      <span
        className={`cap-richtext-inline ${className}`.trim()}
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
    );
  }

  return (
    <div
      className={`cap-richtext ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
};
