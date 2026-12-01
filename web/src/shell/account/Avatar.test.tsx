// The avatar: the person's picture with their name as its alt text, else their initials.
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Avatar } from "./Avatar";

test("a picture shows with the person's name as its alt text", () => {
  render(<Avatar name="Anna Martin" src="/api/v1/users/usr_1/avatar?v=3" />);
  const img = screen.getByRole("img", { name: "Anna Martin" });
  expect(img).toHaveAttribute("src", "/api/v1/users/usr_1/avatar?v=3");
  expect(screen.queryByText("AM")).toBeNull();
});

test("with no picture the initials show, hidden from a screen reader", () => {
  const { container } = render(<Avatar name="Anna Martin" />);
  expect(screen.getByText("AM")).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();
  expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
});

test("a picture that does not load falls back to the initials", () => {
  const { container } = render(<Avatar name="Anna Martin" src="/gone.png" />);
  fireEvent.error(container.querySelector("img")!);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("AM")).toBeInTheDocument();
});

test("a decorative picture has an empty alt: the name is written beside it", () => {
  const { container } = render(<Avatar name="Anna Martin" src="/a.png" decorative />);
  expect(container.querySelector("img")).toHaveAttribute("alt", "");
  expect(screen.queryByRole("img")).toBeNull();
});
