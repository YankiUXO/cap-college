import React, { useMemo } from 'react';
import { sanitizeRichText } from '../../core/sanitize';
import type { SvgAstNode } from '../../core/types';
import { renderSvgAst } from '../../engines/svg-builders';

interface RichTextProps {
  html: string;
  inlineFigs?: Record<string, SvgAstNode>;
  className?: string;
}

/**
 * Renders sanitized rich-text strings safely via `sanitizeRichText` (strict allowlist, zero XSS)
 * and resolves inline `[[FIG:<id>]]` AST SVG tokens with zero `eval`.
 */
export const RichText: React.FC<RichTextProps> = ({ html, inlineFigs, className = '' }) => {
  const safeHtml = useMemo(() => {
    let clean = sanitizeRichText(html || '');
    if (inlineFigs) {
      clean = clean.replace(/\[\[FIG:([A-Za-z0-9_-]+)\]\]/g, (_m, figId: string) => {
        const ast = inlineFigs[figId];
        if (!ast) return '';
        const svg = renderSvgAst(ast);
        return svg ? `<span class="inline-block align-middle mx-1 cap-svg-box">${svg}</span>` : '';
      });
    }
    return clean;
  }, [html, inlineFigs]);

  return (
    <div
      className={`cap-richtext ${className}`}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
};
