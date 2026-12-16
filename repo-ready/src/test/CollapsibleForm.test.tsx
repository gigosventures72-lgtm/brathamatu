import type { FormEvent } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CollapsibleForm } from "../components/ui";
import { FORM_SUBMISSION_SUCCESS_EVENT } from "../lib/form-events";

describe("CollapsibleForm", () => {
  it("opens a dialog and closes with a success notice after a successful submission", () => {
    const handleSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    render(
      <CollapsibleForm label="Add product">
        <form onSubmit={handleSubmit}>
          <label>
            Product name
            <input name="name" />
          </label>
          <button type="submit">Save</button>
        </form>
      </CollapsibleForm>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add product" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Product name" })).toBeInTheDocument();

    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    expect(handleSubmit).toHaveBeenCalledOnce();

    act(() => {
      window.dispatchEvent(new Event(FORM_SUBMISSION_SUCCESS_EVENT));
    });

    expect(
      screen.getByRole("button", { name: /Submitted successfully · Add product/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
