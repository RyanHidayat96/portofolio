"use client";

import { ArrowRight, Download } from "lucide-react";
import { profile } from "@/data/profile";
import { isPortfolioValueConfigured } from "@/lib/portfolio-values";
import { withPortfolio3dBasePath } from "../asset-url";
import type { WebGLSupportStatus } from "../hooks/useWebGLSupport";
import type { Portfolio3dLoadingProgress } from "../types";

export function ExperienceShell({
  webglStatus,
  canvasSlot,
  fallbackSlot,
  navigationSlot,
  sectionPanelSlot,
  focusControlsSlot,
  assetProgress,
  isScreenFocusView = false,
  onRoomReset
}: Readonly<{
  webglStatus: WebGLSupportStatus;
  canvasSlot: React.ReactNode;
  fallbackSlot: React.ReactNode;
  navigationSlot: React.ReactNode;
  sectionPanelSlot?: React.ReactNode;
  focusControlsSlot?: React.ReactNode;
  assetProgress?: Portfolio3dLoadingProgress;
  isScreenFocusView?: boolean;
  onRoomReset: () => void;
}>): React.ReactElement {
  const isLoadingCritical =
    webglStatus === "supported" ? !assetProgress || !assetProgress.isCriticalComplete : false;
  const isWaitingForRuntime = webglStatus === "checking" || isLoadingCritical;
  const hasCriticalAssetFailure = Boolean(
    assetProgress && assetProgress.isCriticalComplete && assetProgress.failedCriticalAssets > 0
  );
  const loadingLabel =
    webglStatus === "checking" ? "Initializing WebGL studio" : "Preparing 3D engineering room";
  const loadingDetail = assetProgress
    ? `${assetProgress.loadedCriticalAssets}/${assetProgress.totalCriticalAssets} room stage assets ready${
        assetProgress.failedCriticalAssets > 0
          ? `, ${assetProgress.failedCriticalAssets} failed`
          : ""
      }.`
    : "Preparing the progressive 3D runtime.";
  const hasCv = isPortfolioValueConfigured(profile.contact.cv.href);
  const progressRatio =
    assetProgress && assetProgress.totalCriticalAssets > 0
      ? Math.min(100, Math.round((assetProgress.loadedCriticalAssets / assetProgress.totalCriticalAssets) * 100))
      : null;
  const navigationPanel = (
    <aside
      id="portfolio-3d-panel"
      inert={isScreenFocusView}
      aria-hidden={isScreenFocusView}
      className={`portfolio-3d-shell portfolio-3d-glass-panel portfolio-3d-navigation-panel pointer-events-auto absolute bottom-5 left-5 z-20 max-h-[50dvh] w-[min(19rem,calc(100vw-2.5rem))] overflow-hidden p-3 sm:bottom-8 sm:left-8 sm:max-h-[56dvh] sm:w-[19rem] lg:left-10 transition-[opacity,transform] duration-500 ${isScreenFocusView ? "opacity-0 pointer-events-none -translate-x-10" : "opacity-100 translate-x-0"}`}
      aria-label="3D portfolio controls and section content"
    >
      <div className="portfolio-3d-navigation-scroll">{navigationSlot}</div>
    </aside>
  );

  if (webglStatus === "unsupported") {
    return <>{fallbackSlot}</>;
  }

  return (
    <main
      className="portfolio-3d-shell relative min-h-screen overflow-x-hidden bg-[var(--background)] text-[var(--text-primary)]"
      style={{ minHeight: "100dvh" }}
    >
      <a href="#portfolio-3d-panel" className="skip-link">
        Skip to portfolio controls
      </a>

      <section
        id="portfolio-3d-content"
        className="relative min-h-screen overflow-x-hidden"
        style={{ minHeight: "100dvh" }}
        aria-busy={isWaitingForRuntime}
      >
        <div
          className="absolute inset-0 z-0 bg-[var(--background)]"
          aria-labelledby="portfolio-3d-scene-title"
          aria-describedby={
            isWaitingForRuntime
              ? "portfolio-3d-canvas-description portfolio-3d-loading-status"
              : "portfolio-3d-canvas-description"
          }
        >
          <p id="portfolio-3d-canvas-description" className="sr-only">
            The 3D canvas is visual navigation. Equivalent keyboard controls and readable content
            are available in the portfolio controls panel.
          </p>
          {canvasSlot}

          {isWaitingForRuntime ? (
            <div className="portfolio-3d-splash-backdrop absolute inset-0 z-30 grid place-items-center bg-[var(--surface-deep-92)] px-5 py-6 backdrop-blur-sm">
              <div className="portfolio-3d-splash-card">
                <p className="portfolio-3d-splash-eyebrow mono">{profile.headline}</p>
                <h1 className="portfolio-3d-splash-title">{profile.name}</h1>
                <p className="portfolio-3d-splash-tagline">{profile.tagline}</p>

                <div
                  id="portfolio-3d-loading-status"
                  className="portfolio-3d-splash-status"
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  <div className="portfolio-3d-splash-status-row">
                    <span className="mono text-xs uppercase tracking-[0.18em] text-[var(--accent)]">
                      {loadingLabel}
                    </span>
                    <span className="mono text-xs text-[var(--text-secondary)]">
                      {progressRatio !== null ? `${progressRatio}%` : "..."}
                    </span>
                  </div>
                  <div className="portfolio-3d-splash-track" aria-hidden="true">
                    <span
                      className={
                        progressRatio === null
                          ? "portfolio-3d-splash-fill portfolio-3d-splash-fill--indeterminate"
                          : "portfolio-3d-splash-fill"
                      }
                      style={progressRatio !== null ? { width: `${Math.max(18, progressRatio)}%` } : undefined}
                    />
                  </div>
                  <p className="mt-2 text-xs text-[var(--text-muted)]">{loadingDetail}</p>
                </div>

                <div className="portfolio-3d-splash-actions">
                  <a
                    className="button-base button-primary"
                    href={withPortfolio3dBasePath("/overview")}
                  >
                    <span>Open Standard Portfolio</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </a>
                  {hasCv ? (
                    <a
                      className="button-base button-secondary"
                      href={profile.contact.cv.href}
                      download="cv.pdf"
                    >
                      <Download size={16} aria-hidden="true" />
                      <span>Download CV</span>
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          ) : hasCriticalAssetFailure ? (
            <div className="absolute bottom-5 right-5 z-30 max-w-[340px] rounded-[var(--radius-panel)] border border-[var(--warning)] bg-[var(--surface-elevated)]/88 p-3 shadow-[var(--shadow-soft)] backdrop-blur-md">
              <p className="text-xs leading-5 text-[var(--text-muted)]">
                Some room assets failed. Use controls or open the HTML portfolio view.
              </p>
              <div className="mt-2 flex flex-wrap gap-3">
                <a
                  className="mono inline-flex text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]"
                  href="#portfolio-3d-panel"
                >
                  Open controls
                </a>
                <a
                  className="mono inline-flex text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]"
                  href={withPortfolio3dBasePath("/overview")}
                >
                  HTML portfolio
                </a>
              </div>
            </div>
          ) : null}
        </div>

        <header
          inert={isScreenFocusView}
          aria-hidden={isScreenFocusView}
          className={`portfolio-3d-scene-header pointer-events-none absolute left-0 top-0 z-20 w-full px-5 pt-6 sm:px-8 sm:pt-8 lg:px-10 lg:pt-10 transition-opacity duration-500 ${isScreenFocusView ? "opacity-0 pointer-events-none" : "opacity-100"}`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="portfolio-3d-top-actions pointer-events-auto flex max-w-[390px] flex-wrap justify-start gap-2">
              <button
                id="portfolio-3d-scene-title"
                type="button"
                className="button-base button-secondary bg-[var(--surface-glass)] normal-case backdrop-blur-md"
                onClick={onRoomReset}
              >
                Ryan Hidayat
              </button>
            </div>

            <div className="portfolio-3d-top-actions pointer-events-auto flex flex-wrap justify-end gap-2">
              <a
                className="button-base button-secondary bg-[var(--surface-glass)] backdrop-blur-md"
                href={withPortfolio3dBasePath("/overview")}
              >
                Standard portfolio
              </a>
            </div>
          </div>
        </header>

        {navigationPanel}

        {focusControlsSlot}

        {sectionPanelSlot ? (
          <section className="portfolio-3d-section-popover pointer-events-auto relative z-20 mx-4 mt-[100dvh] p-4 lg:absolute lg:bottom-5 lg:right-5 lg:mx-0 lg:mt-0 lg:max-h-[42dvh] lg:w-[min(28rem,calc(100vw-2.5rem))] lg:overflow-y-auto">
            {sectionPanelSlot}
          </section>
        ) : null}
      </section>
    </main>
  );
}
