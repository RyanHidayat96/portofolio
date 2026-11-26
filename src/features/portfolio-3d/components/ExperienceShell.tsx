"use client";

import { useState } from "react";
import { ArrowUpRight, LayoutGrid, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { profile } from "@/data/profile";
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
  const [isNavCollapsed, setIsNavCollapsed] = useState(false);
  const progressRatio =
    assetProgress && assetProgress.totalCriticalAssets > 0
      ? Math.min(100, Math.round((assetProgress.loadedCriticalAssets / assetProgress.totalCriticalAssets) * 100))
      : null;
  const navigationPanel = (
    <aside
      id="portfolio-3d-panel"
      data-collapsed={isNavCollapsed ? "true" : "false"}
      inert={isScreenFocusView}
      aria-hidden={isScreenFocusView}
      className={`portfolio-3d-shell portfolio-3d-glass-panel portfolio-3d-navigation-panel pointer-events-auto absolute bottom-5 left-5 z-20 max-h-[50dvh] w-[min(17.5rem,calc(100vw-2.5rem))] overflow-hidden p-3 sm:bottom-8 sm:left-8 sm:max-h-[56dvh] sm:w-[17.25rem] lg:left-10 transition-[opacity,transform] duration-500 ${isScreenFocusView ? "opacity-0 pointer-events-none -translate-x-10" : "opacity-100 translate-x-0"}`}
      aria-label="3D portfolio controls and section content"
    >
      <div className="portfolio-3d-console-header">
        <div className="portfolio-3d-console-title-group">
          <span className="portfolio-3d-console-led" aria-hidden="true" />
          <span className="portfolio-3d-console-title mono">
            {isNavCollapsed ? "Areas" : "Studio Console"}
          </span>
        </div>
        <button
          type="button"
          className="portfolio-3d-console-toggle"
          aria-expanded={!isNavCollapsed}
          aria-controls="portfolio-3d-nav-body"
          aria-label={isNavCollapsed ? "Expand areas panel" : "Collapse areas panel"}
          onClick={() => setIsNavCollapsed((prev) => !prev)}
        >
          {isNavCollapsed ? (
            <PanelLeftOpen size={14} aria-hidden="true" />
          ) : (
            <PanelLeftClose size={14} aria-hidden="true" />
          )}
        </button>
      </div>
      <div id="portfolio-3d-nav-body" className="portfolio-3d-navigation-scroll">
        {navigationSlot}
      </div>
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
                <div className="portfolio-3d-splash-header" aria-hidden="true">
                  <span className="portfolio-3d-console-title-group">
                    <span className="portfolio-3d-status-led" />
                    <span className="portfolio-3d-console-title">3D Studio // Boot</span>
                  </span>
                  <span className="portfolio-3d-brand-tag mono">SYS 00</span>
                </div>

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
                    <span className="portfolio-3d-splash-status-label mono">
                      <span className="portfolio-3d-splash-led" aria-hidden="true" />
                      {loadingLabel}
                    </span>
                    <span className="portfolio-3d-splash-percent mono">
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
                  <p className="portfolio-3d-splash-detail">{loadingDetail}</p>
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
                aria-label="Ryan Hidayat"
                className="button-base button-secondary portfolio-3d-brand-plate bg-[var(--surface-glass)] normal-case"
                onClick={onRoomReset}
              >
                <span className="portfolio-3d-status-led" aria-hidden="true" />
                <span className="portfolio-3d-brand-name">Ryan Hidayat</span>
                <span className="portfolio-3d-brand-divider" aria-hidden="true" />
                <span className="portfolio-3d-brand-tag mono" aria-hidden="true">
                  3D STUDIO
                </span>
              </button>
            </div>

            <div className="portfolio-3d-top-actions pointer-events-auto flex flex-wrap justify-end gap-2">
              <a
                className="button-base button-secondary portfolio-3d-action-pill bg-[var(--surface-glass)]"
                href={withPortfolio3dBasePath("/overview")}
              >
                <LayoutGrid size={14} className="portfolio-3d-action-icon" aria-hidden="true" />
                <span>Standard portfolio</span>
                <ArrowUpRight size={14} className="portfolio-3d-action-arrow" aria-hidden="true" />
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
