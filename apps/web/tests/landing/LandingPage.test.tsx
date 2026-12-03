import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import RootPage from "../../app/(app)/welcome/page";

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    width,
    height,
  }: {
    src: string;
    alt: string;
    width: number;
    height: number;
  }) => <img src={src} alt={alt} width={width} height={height} />,
}));

describe("Welcome page", () => {
  it("names the product in its h1", () => {
    render(<RootPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("araS 個人資產管理工具");
  });

  it("keeps the logo out of the accessibility tree (the h1 already names the brand)", () => {
    render(<RootPage />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it.each(["登入", "註冊", "訪客"])("renders the %s link", (name) => {
    render(<RootPage />);
    expect(screen.getByRole("link", { name })).toBeInTheDocument();
  });

  it("hides the decorative placeholder cards from assistive tech", () => {
    render(<RootPage />);
    expect(screen.getByText("NT$82,500").closest("[aria-hidden]")).not.toBeNull();
  });
});
