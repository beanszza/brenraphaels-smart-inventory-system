// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { SidebarEnterpriseHeader } from "@/components/shared/SidebarEnterpriseHeader";

// Show every System, so the CREOMS entry is in the menu whatever the Portal answers.
vi.mock("@/components/shared/use-visible-systems", async () => {
  const { systems } = await import("@/components/shared/SidebarNav");
  return { useVisibleSystems: () => systems };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), usePathname: () => "/" }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "" });
  return { Inter: font, Fraunces: font, Geist_Mono: font };
});
vi.mock("@/providers/LayoutProvider", () => ({ default: () => null }));

beforeAll(() => {
  // Radix and the sidebar read browser APIs jsdom leaves out.
  window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null, dispatchEvent: () => false,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
  })) as typeof window.matchMedia;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

afterEach(cleanup);

const renderSwitcher = () => render(<SidebarEnterpriseHeader isMobile={false} navigate={() => {}} />);

it("shows each System's full name and description without cutting them off", async () => {
  renderSwitcher();
  await userEvent.click(screen.getAllByText("Bren Raphael's")[0]);
  const menu = await screen.findByRole("menu");

  const name = within(menu).getByText("Customer Relation and Ecommerce Ordering Management System");
  const desc = within(menu).getByText("Customers, orders, tickets & feedback");
  for (const text of [name, desc]) {
    expect(text.className).not.toMatch(/\btruncate\b|line-clamp/);
    expect(text.className).toMatch(/\bwhitespace-normal\b/);
  }
});


it("picking another System starts the top loading bar before the browser leaves", async () => {
  const { getLoadingSnapshot, endAllLoading } = await import("@/lib/loading-bar/store");
  const navigate = vi.fn();
  render(<SidebarEnterpriseHeader isMobile={false} navigate={navigate} />);
  await userEvent.click(screen.getAllByText("Bren Raphael's")[0]);
  const menu = await screen.findByRole("menu");
  await userEvent.click(within(menu).getByText("Human Resource Management System"));
  expect(navigate).toHaveBeenCalled();
  expect(getLoadingSnapshot()).toMatchObject({ pending: 1, immediate: true });
  endAllLoading();
});
