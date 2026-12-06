import Link from "next/link";

/**
 * SiteFooter: the app-wide educational disclaimer + Privacy link.
 *
 * Rendered once from app/layout.tsx, in normal document flow after the page,
 * so it never covers content. Two pages put fixed UI at the bottom of the
 * viewport on phones (the chart tab bar and the "Ask GRAHA AI" dock button);
 * the :has() rules below add matching bottom padding so the footer text can
 * scroll clear of them. On the home page the 3D hero is position: fixed at
 * z-index 0, so the footer sits on its own opaque layer above it.
 */
export default function SiteFooter() {
  return (
    <footer className="site-footer" role="contentinfo">
      <style>{`
        .site-footer {
          position: relative;
          z-index: 10;
          flex-shrink: 0;
          border-top: 1px solid var(--line);
          background: var(--ink);
          padding-top: var(--sp-5);
          padding-bottom: calc(var(--sp-5) + var(--safe-bottom));
          padding-left: max(var(--sp-4), var(--safe-left));
          padding-right: max(var(--sp-4), var(--safe-right));
        }
        .site-footer-inner {
          max-width: 720px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--sp-2);
          text-align: center;
        }
        .site-footer-text {
          font-family: var(--font-ui);
          font-size: var(--text-2xs);
          line-height: 1.6;
          color: var(--muted);
          margin: 0;
        }
        .site-footer-link {
          font-family: var(--font-ui);
          font-size: var(--text-2xs);
          font-weight: 500;
          color: var(--sand-2);
          text-decoration: underline;
          text-decoration-color: var(--line);
          text-underline-offset: 3px;
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          padding: 0 var(--sp-3);
          transition: color var(--dur-normal) var(--ease-out);
        }
        .site-footer-link:hover { color: var(--accent-bright); text-decoration-color: currentColor; }

        /* Phones/tablets: clear the fixed bottom tab bar (56px) on chart pages,
           and the floating GRAHA AI button above it (bottom 84px, 52px tall). */
        @media (max-width: 1023px) {
          body:has(.ce-tabbar) .site-footer {
            padding-bottom: calc(56px + var(--sp-5) + var(--safe-bottom));
          }
          body:has(.dock-fab) .site-footer {
            padding-bottom: calc(84px + 52px + var(--sp-4) + var(--safe-bottom));
          }
        }
      `}</style>
      <div className="site-footer-inner">
        <p className="site-footer-text">
          GRAHA is an educational tool for learning Vedic astrology. It is not a
          prediction service and is not a substitute for medical, legal,
          financial or psychological advice.
        </p>
        <Link href="/privacy" className="site-footer-link">
          Privacy
        </Link>
      </div>
    </footer>
  );
}
