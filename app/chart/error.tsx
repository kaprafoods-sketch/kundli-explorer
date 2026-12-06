"use client";

/**
 * Route-level error boundary for the /chart/[id] segment (Next.js 16 file
 * convention). The root app/error.tsx loses the chart context; this one
 * keeps the user on the chart — retry the load, or go back home to the
 * wizard / saved profiles. `unstable_retry` re-fetches and re-renders
 * the segment, which recovers from transient failures.
 *
 * Self-contained inline styles: this must render even if the layout or
 * global CSS failed to load. Palette mirrors BRAND.md tokens (same as
 * the root boundary).
 */

import { useEffect } from "react";
import Link from "next/link";

export default function ChartError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("[chart/error] Uncaught chart-route error:", error);
  }, [error]);

  return (
    <main
      role="alert"
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "2rem",
        background:
          "radial-gradient(ellipse 80% 60% at 50% 40%, #0A0F24 0%, #060B18 70%)",
        color: "#E2E8F4",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: 480,
          textAlign: "center",
          background: "rgba(10,16,32,0.92)",
          border: "1px solid rgba(199,162,76,0.28)",
          borderRadius: 14,
          padding: "2.5rem 2rem",
        }}
      >
        <div style={{ fontSize: "2.5rem", lineHeight: 1 }} aria-hidden="true">
          ☉
        </div>
        <h1
          style={{
            margin: "1rem 0 0.5rem",
            fontSize: "1.5rem",
            fontFamily: "Georgia, serif",
            letterSpacing: "0.02em",
            color: "#ECE7D7",
          }}
        >
          This kundli couldn&apos;t be displayed
        </h1>
        <p style={{ color: "#8B96B2", fontSize: "0.95rem", lineHeight: 1.6 }}>
          Something went wrong while loading this chart. Your saved charts
          are safe — this is a display error, not a data loss.
        </p>
        <div
          style={{
            marginTop: "1.5rem",
            display: "flex",
            gap: "0.75rem",
            justifyContent: "center",
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            onClick={() => unstable_retry()}
            style={{
              padding: "0.7rem 2rem",
              fontSize: "0.95rem",
              fontWeight: 600,
              color: "#060B18",
              background: "#C7A24C",
              border: "none",
              borderRadius: 8,
              cursor: "pointer",
            }}
          >
            Retry chart
          </button>
          <Link
            href="/"
            style={{
              padding: "0.7rem 2rem",
              fontSize: "0.95rem",
              fontWeight: 600,
              color: "#C7A24C",
              background: "transparent",
              border: "1px solid rgba(199,162,76,0.4)",
              borderRadius: 8,
              textDecoration: "none",
            }}
          >
            ← Back to home
          </Link>
        </div>
      </div>
    </main>
  );
}
