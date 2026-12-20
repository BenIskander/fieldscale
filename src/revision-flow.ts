import { unpack } from "./archive.ts";
import { alignSheets } from "./revision-view.ts";
import { verifySheets } from "./verify-sheets.ts";
import { transfer } from "./transfer.ts";
import type { Session } from "./session.ts";
import type { Registration } from "./registration.ts";

type Choice = "retain" | "retrace" | "retire";

/** Review one previous sheet against the currently displayed revised sheet. */
export async function reviewRevision(app: Session, file: File): Promise<void> {
  const target = app.project;
  const targetPage = app.viewer.page;
  const dialog = document.createElement("dialog");
  dialog.style.width = "min(560px, 94vw)";
  dialog.innerHTML = `<form>
    <h2>Review drawing revision</h2>
    <p data-intro>Loading and checking the previous project…</p>
    <div data-fields></div>
    <p data-error role="alert" style="color:#aa3521"></p>
    <div class="actions"><button type="button" data-back hidden>Back</button>
      <button type="button" data-cancel>Cancel</button>
      <button type="submit" class="primary" data-next disabled>Align sheets</button></div>
  </form>`;
  document.body.append(dialog);
  const find = <T extends Element>(selector: string) => dialog.querySelector<T>(selector)!;
  const intro = find<HTMLElement>("[data-intro]");
  const fields = find<HTMLElement>("[data-fields]");
  const error = find<HTMLElement>("[data-error]");
  const next = find<HTMLButtonElement>("[data-next]");
  const back = find<HTMLButtonElement>("[data-back]");
  const cancel = find<HTMLButtonElement>("[data-cancel]");
  let busy = false;
  let finished = false;
  let step: "select" | "review" = "select";
  let registration: Registration | null = null;
  let oldPage = 0;
  let revision = "";
  let previous: Awaited<ReturnType<typeof unpack>>;
  const choices: Record<string, Choice> = {};
  // Keep workspace shortcuts from changing the drawing while either modal is active.
  const isolateKeys = (event: KeyboardEvent) => {
    if (dialog.open && (event.target as Element | null)?.closest("dialog")) event.stopPropagation();
  };
  document.addEventListener("keydown", isolateKeys);

  function guard() {
    if (app.project !== target || app.viewer.page !== targetPage)
      throw Error("The current drawing changed. Start the revision review again.");
  }
  function option(select: HTMLSelectElement, value: string, label: string) {
    const item = document.createElement("option");
    item.value = value;
    item.textContent = label;
    select.append(item);
  }
  function selection() {
    step = "select";
    registration = null;
    fields.replaceChildren();
    intro.textContent =
      "Select the previous traced sheet to align with the current sheet, " +
      target.sheets[targetPage].label +
      ".";
    const pageLabel = document.createElement("label");
    pageLabel.textContent = "Previous sheet";
    const select = document.createElement("select");
    select.required = true;
    for (const sheet of Object.values(previous.project.sheets).sort((a, b) => a.page - b.page)) {
      if (sheet.items.length)
        option(
          select,
          String(sheet.page),
          sheet.label + " · page " + sheet.page + " · " + sheet.items.length + " traces",
        );
    }
    if (oldPage) select.value = String(oldPage);
    pageLabel.append(select);
    const revisionLabel = document.createElement("label");
    revisionLabel.textContent = "New revision ID";
    const name = document.createElement("input");
    name.required = true;
    name.maxLength = 100;
    name.placeholder = "e.g. Addendum 02";
    name.value = revision || (target.revision !== "Original" ? target.revision : "");
    name.readOnly = target.revision !== "Original";
    revisionLabel.append(name);
    fields.append(pageLabel, revisionLabel);
    back.hidden = true;
    next.textContent = "Align sheets";
    next.disabled = !select.options.length;
    error.textContent = select.options.length ? "" : "The previous project has no traced sheets.";
  }
  function review() {
    step = "review";
    fields.replaceChildren();
    intro.textContent =
      "Alignment verified. Choose what happens to each previous trace. Retrace leaves the item unresolved for later review.";
    const list = document.createElement("div");
    list.style.maxHeight = "42vh";
    list.style.overflow = "auto";
    for (const trace of previous.project.sheets[oldPage].items) {
      const label = document.createElement("label");
      label.textContent = trace.name + " · " + trace.kind;
      const select = document.createElement("select");
      select.required = true;
      option(select, "", "Choose an action");
      option(select, "retain", "Retain aligned trace");
      option(select, "retrace", "Retrace on new sheet");
      option(select, "retire", "Retire trace");
      select.value = choices[trace.id] ?? "";
      select.onchange = () => {
        if (select.value) choices[trace.id] = select.value as Choice;
        else delete choices[trace.id];
      };
      label.append(select);
      list.append(label);
    }
    fields.append(list);
    back.hidden = false;
    next.textContent = "Apply review";
    next.disabled = false;
    error.textContent = "";
  }
  return new Promise<void>((resolve, reject) => {
    function end(problem?: unknown) {
      if (finished) return;
      finished = true;
      document.removeEventListener("keydown", isolateKeys);
      dialog.close();
      dialog.remove();
      if (problem) reject(problem);
      else resolve();
    }
    cancel.onclick = () => {
      if (!busy) end();
    };
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!busy) end();
    });
    back.onclick = () => {
      if (!busy) selection();
    };
    find<HTMLFormElement>("form").onsubmit = async (event) => {
      event.preventDefault();
      if (busy) return;
      error.textContent = "";
      try {
        guard();
        if (step === "select") {
          oldPage = Number(find<HTMLSelectElement>("[data-fields] select").value);
          revision = find<HTMLInputElement>("[data-fields] input").value.trim();
          if (!oldPage || !revision || revision === previous.project.revision || revision === "Original")
            throw Error("Enter a new revision ID and choose a traced sheet.");
          if (target.revision !== "Original" && revision !== target.revision)
            throw Error("Use the current project revision ID.");
          busy = true;
          next.disabled = true;
          cancel.disabled = true;
          registration = await alignSheets(previous.pdf, app.bytes, oldPage, targetPage);
          guard();
          if (registration?.pass) {
            for (const key of Object.keys(choices)) delete choices[key];
            review();
          }
        } else {
          if (!registration?.pass) throw Error("Align the sheets before reviewing traces.");
          for (const trace of previous.project.sheets[oldPage].items)
            if (!choices[trace.id]) throw Error("Choose an action for every trace.");
          busy = true;
          next.disabled = true;
          cancel.disabled = true;
          await transfer(app, previous.project, oldPage, revision, registration, choices);
          end();
        }
      } catch (problem) {
        error.textContent = (problem as Error).message;
      } finally {
        busy = false;
        next.disabled = false;
        cancel.disabled = false;
      }
    };
    dialog.showModal();
    void (async () => {
      try {
        previous = await unpack(new Uint8Array(await file.arrayBuffer()));
        if (previous.project.hash === target.hash)
          throw Error("Choose a project from a different drawing revision.");
        await verifySheets(previous.project, previous.pdf);
        if (finished) return;
        guard();
        selection();
      } catch (problem) {
        end(problem);
      }
    })();
  });
}
