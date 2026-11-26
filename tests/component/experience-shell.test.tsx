import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ExperienceShell } from "@/features/portfolio-3d/components/ExperienceShell";

describe("ExperienceShell room header", () => {
  it("uses the room title as a reset button", async () => {
    const user = userEvent.setup();
    const onRoomReset = vi.fn();

    render(
      <ExperienceShell
        webglStatus="supported"
        canvasSlot={<div data-testid="canvas-slot" />}
        fallbackSlot={null}
        navigationSlot={<button type="button">Overview</button>}
        assetProgress={{
          isCriticalComplete: true,
          loadedCriticalAssets: 1,
          totalCriticalAssets: 1,
          failedCriticalAssets: 0
        }}
        onRoomReset={onRoomReset}
      />
    );

    const titleButton = screen.getByRole("button", { name: "Ryan Hidayat" });
    expect(titleButton).toHaveClass("button-base", "button-secondary");
    expect(titleButton).toHaveAttribute("id", "portfolio-3d-scene-title");

    await user.click(titleButton);

    expect(onRoomReset).toHaveBeenCalledOnce();
  });

  it("shows a clean branded splash without action buttons while loading", () => {
    render(
      <ExperienceShell
        webglStatus="supported"
        canvasSlot={<div data-testid="canvas-slot" />}
        fallbackSlot={null}
        navigationSlot={<button type="button">Overview</button>}
        assetProgress={{
          isCriticalComplete: false,
          loadedCriticalAssets: 0,
          totalCriticalAssets: 1,
          failedCriticalAssets: 0
        }}
        onRoomReset={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Ryan Hidayat" })).toBeVisible();
    expect(screen.getByText("Full Stack Engineer × SDET")).toBeVisible();
    expect(screen.getByRole("status")).toHaveAttribute("id", "portfolio-3d-loading-status");
    expect(screen.queryByRole("link", { name: /Open Standard Portfolio/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Download CV/i })).toBeNull();
  });

  it("toggles the desktop studio console panel between expanded and collapsed states", async () => {
    const user = userEvent.setup();

    render(
      <ExperienceShell
        webglStatus="supported"
        canvasSlot={<div data-testid="canvas-slot" />}
        fallbackSlot={null}
        navigationSlot={<button type="button">Overview</button>}
        assetProgress={{
          isCriticalComplete: true,
          loadedCriticalAssets: 1,
          totalCriticalAssets: 1,
          failedCriticalAssets: 0
        }}
        onRoomReset={vi.fn()}
      />
    );

    const panel = document.getElementById("portfolio-3d-panel");
    const toggle = screen.getByRole("button", { name: "Collapse areas panel" });

    expect(panel).toHaveAttribute("data-collapsed", "false");
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await user.click(toggle);

    expect(panel).toHaveAttribute("data-collapsed", "true");
    expect(screen.getByRole("button", { name: "Expand areas panel" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
  });
});
