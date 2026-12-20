import { askText } from "./text-dialog.ts";
import { template, applyAssembly, saveAssembly } from "./assemblies.ts";
import {
  makeLine,
  approve,
  basisOptions,
  ledger,
  handoff,
  type Layout,
  sampleBook,
  emptyBook,
  snapshot,
  type Line,
  type Book,
} from "./estimate.ts";
import { esc, el, val } from "./shell.ts";
import { fmt } from "./inspector.ts";
import { csv, workbook } from "./export.ts";
import { editLine } from "./line-editor.ts";
import type { Session } from "./session.ts";
import "./estimate.css";
export async function download(data: string | Uint8Array, filename: string, type: string) {
  if (window.fieldscale)
    return window.fieldscale.save(filename, typeof data === "string" ? new TextEncoder().encode(data) : data);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([typeof data === "string" ? data : new Uint8Array(data)], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function action(cmd: string, text: string, index = 0, disabled = false) {
  return (
    '<button data-action="' +
    cmd +
    '" data-index="' +
    index +
    '" ' +
    (disabled ? "disabled" : "") +
    ">" +
    esc(text) +
    "</button>"
  );
}
export function showEstimate(
  app: Session,
  sample: boolean,
  select: (page: number, id: string) => Promise<void>,
  close: () => void,
) {
  const box = document.createElement("dialog");
  box.id = "estimate";
  document.body.append(box);
  box.addEventListener("close", () => {
    box.remove();
    close();
  });
  let revision = -1;
  let layout: Layout = "trade";
  function change(label: string, fn: (b: Book) => void) {
    app.change(label, (_, p) => {
      p.book ??= emptyBook();
      fn(p.book);
    });
    render();
  }
  function render() {
    const p = app.project;
    const b = p.book ?? emptyBook();
    const l = ledger(p);
    const prior = b.revisions[revision];
    const traces = Object.values(p.sheets).flatMap((s) => s.items.map((t) => ({ s, t })));
    const blocked =
      l.unresolved.length + l.unmapped.length + l.queue.length + Number(!!b.outstanding?.trim());
    box.innerHTML = `<div class="bar"><div><small>${esc(p.label)} / ${esc(p.revision)}</small><h1>Quantity review</h1></div><div class="grow"></div>
  ${action("snapshot", "Save comparison")}${action("notes", "Scope & issue")}${action("close", "Back to drawing")}</div>
  <div class="metrics"><div>Base lines<strong id="working">${l.working}</strong></div><div>Approved base<strong id="approved">${l.approved}</strong></div><div>Alternates<strong>${l.alternate}</strong></div><div class="bidstate">${l.ready ? "Ready to export" : "Incomplete · " + blocked + " to resolve"}</div></div>
  <div class="bar"><select id="source" aria-label="Measurement">${traces.map(({ t, s }, i) => '<option value="' + i + '">' + esc(s.label + " · " + t.name) + "</option>").join("")}</select>${action("add", "Add quantity", 0, !traces.length)}
  ${action("saveAssembly", "Save assembly", 0, !l.entries.length)}
  ${b.assemblies?.length ? '<select id="assemblies" aria-label="Assembly">' + b.assemblies.map((a, i) => '<option value="' + i + '">' + esc(a.label) + " v" + a.version + " (" + a.components.length + ")</option>").join("") + "</select>" + action("applyAssembly", "Apply assembly", 0, !traces.length) : ""}
  ${sample && !l.entries.length && p.sheets[1]?.items[0]?.kind === "area" && p.sheets[1]?.items[1]?.kind === "count" ? action("example", "Load sample quantities") : ""}
  <div class="grow"></div>${b.revisions.length ? '<select id="compare" aria-label="Compare version"><option value="-1">Current quantities</option>' + b.revisions.map((r, i) => '<option value="' + i + '" ' + (revision === i ? "selected" : "") + ">Compare " + esc(r.label) + "</option>").join("") + "</select>" : ""}</div>
  <div class="scroll"><table><thead><tr>${["Scope / trade", "Source", "Measured", "Adjusted quantity", "Status", "Actions"].map((h) => "<th>" + h + "</th>").join("")}</tr></thead>
  <tbody>${l.entries
    .map((e, i) => {
      const x = e.line;
      const previous = prior?.lines.find((y) => y.id === x.id);
      const delta = previous
        ? "Previously " + fmt(previous.quantity) + " " + previous.unit + " · " + previous.scope
        : "Added";
      return `<tr><td><b>${esc(x.name)}</b><small>${esc([x.trade, x.section, x.detail, x.code, x.bid, x.scope, x.exclusion, x.component].filter(Boolean).join(" · "))}</small>${prior ? "<small>" + esc(delta) + "</small>" : ""}</td>
   <td>${action("source", e.sheet.label, i)}<small>${esc(e.t.name)}</small></td>
   <td>${fmt(e.measured)} ${e.unit}<small>${esc(x.basis)}${x.override ? " · Override " + fmt(x.override.amount) : ""}</small></td>
   <td><span>${fmt(e.purchased)} ${esc(x.outputUnit)}</span><small>${x.pack ? fmt(e.packs) + " packs · " : ""}${esc(x.waste)}% waste</small></td>
<td class="${e.approved ? "ok" : "pending"}">${esc(e.state)}</td>
   <td><div class="bar">${action("edit", "Edit", i)}${action("approve", e.approved ? "Revoke" : "Approve", i, !!e.problem || x.scope === "excluded")}${action("delete", "Remove", i)}</div></td></tr>`;
    })
    .join("")}</tbody></table></div>
  <div id="issues">${b.outstanding?.trim() ? "<p>Outstanding scope · " + esc(b.outstanding) + "</p>" : ""}${l.queue.map((r, i) => "<p>Retrace · Page " + r.page + " · " + esc(r.name) + " · Draw a new " + esc(r.kind) + " and select its prior measurement. " + action("retire", "Retire", i) + "</p>").join("")}${l.unmapped.map((t) => "<p>Unlinked trace · " + esc(t.name) + "</p>").join("")}
  ${
    prior
      ? prior.lines
          .filter((x) => !b.lines.some((l) => l.id === x.id))
          .map((x) => "<p>Removed · " + esc(x.name) + " · " + fmt(x.quantity) + " " + esc(x.unit) + "</p>")
          .join("")
      : ""
  }
  ${b.notes ? "<p>Qualifications · " + esc(b.notes) + "</p>" : ""}</div>
  <p role="alert" id="estimateError"></p>
  <div class="bar bottom"><small>Export approved quantities only</small><div class="grow"></div>
  ${action("csv", "Approved CSV", 0, !l.entries.some((e) => e.approved))}
  <select aria-label="Excel layout" id="layout"><option value="trade">Trade workbook</option><option value="boq">Consolidated BOQ</option></select>
  ${action("final", "Export Excel", 0, !l.ready)}</div>`;
    el<HTMLSelectElement>("layout").value = layout;
    el("layout").onchange = () => {
      layout = val("layout") as Layout;
    };
    if (el("compare"))
      el("compare").onchange = () => {
        revision = Number(val("compare"));
        render();
      };
  }
  async function editor(line: Line, existing: boolean) {
    const edited = await editLine(app.project, structuredClone(line));
    if (!edited) return;
    const x = edited.line;
    delete x.approval;
    const audit = x.override
      ? " · " + JSON.stringify(x.override)
      : line.override
        ? " · Restored measured value"
        : "";
    change((existing ? "Edited " : "Added ") + x.name + audit, (b) => {
      if (existing) b.lines[b.lines.findIndex((l) => l.id === x.id)] = x;
      else b.lines.push(x);
      if (edited.saveTemplate) b.library.push(template(x));
    });
  }
  async function handle(cmd: string, i: number) {
    const p = app.project;
    const e = ledger(p).entries[i];
    if (cmd === "retire") {
      const r = ledger(p).queue[i];
      if (confirm("Retire " + r.name + " from this revision?"))
        app.change("Retired " + r.name, (_, p) => {
          p.reviews![app.project.reviews!.indexOf(r)].choice = "retire";
        });
      render();
    }
    if (cmd === "close") box.close();
    if (cmd === "source") {
      box.close();
      await select(e.sheet.page, e.t.id);
    }
    if (cmd === "example") {
      const [slab, lights] = p.sheets[1].items;
      change("Loaded sample scope", (b) => {
        b.lines = sampleBook(slab, lights).lines;
      });
    }
    if (cmd === "saveAssembly" || cmd === "applyAssembly") {
      const t = Object.values(p.sheets).flatMap((s) => s.items)[Number(val("source"))];
      if (cmd === "saveAssembly") {
        const name = (
          await askText(
            "Name this versioned assembly for " + t.name + " (all components, without overrides)",
            t.name,
          )
        )?.trim();
        if (name) change("Saved assembly " + name, (b) => saveAssembly(b, t, name));
      } else {
        const i = Number(val("assemblies"));
        const a = p.book!.assemblies![i];
        if (
          confirm(
            "Add these unapproved components to " +
              t.name +
              "? Review deductions, units and source references.\n" +
              a.components.map((x) => x.name + " / " + x.basis + " / " + x.outputUnit).join("\n"),
          )
        )
          change("Applied " + a.label + " v" + a.version, (b) => applyAssembly(b, t, i));
      }
    }
    if (cmd === "add") {
      const t = Object.values(p.sheets).flatMap((s) => s.items)[Number(val("source"))];
      await editor(makeLine(t, basisOptions(t)[0]), false);
    }
    if (cmd === "edit") await editor(e.line, true);
    if (cmd === "delete" && confirm("Remove " + e.line.name + " from the takeoff?"))
      change("Removed " + e.line.name, (b) => b.lines.splice(i, 1));
    if (cmd === "approve") {
      app.change((e.approved ? "Revoked " : "Approved ") + e.line.name, (_, next) => {
        if (e.approved) delete next.book!.lines[i].approval;
        else approve(next, e.line.id);
      });
      render();
    }
    if (cmd === "notes") {
      const panel = document.createElement("dialog");
      const book = p.book ?? emptyBook();
      panel.innerHTML = `<form method="dialog" class="issueForm"><h2>Scope & issue</h2>
        <label>Package<input name="package" value="${esc(book.package ?? "")}"></label>
        <label>Issue date<input name="issueDate" type="date" value="${esc(book.issueDate ?? "")}"></label>
        <label>Approved assumptions<textarea name="notes">${esc(book.notes)}</textarea></label>
        <label>Outstanding scope or conflicts<textarea name="outstanding" placeholder="Reference a sheet or detail. Clear once resolved.">${esc(book.outstanding ?? "")}</textarea></label>
        <small>Open questions block final export. Changed assumptions require new approvals.</small>
        <div><button value="cancel">Cancel</button><button value="save">Save scope</button></div></form>`;
      box.append(panel);
      panel.onclick = (e) => e.stopPropagation();
      panel.showModal();
      await new Promise((resolve) => (panel.onclose = resolve));
      const values = new FormData(panel.querySelector("form")!);
      panel.remove();
      if (panel.returnValue === "save")
        change("Updated scope and issue", (b) => {
          if (b.notes !== values.get("notes")) for (const line of b.lines) delete line.approval;
          Object.assign(b, Object.fromEntries(values));
        });
    }
    if (cmd === "snapshot") {
      const label = await askText("Name this quantity comparison");
      if (label?.trim())
        change("Saved comparison " + label, (b) =>
          b.revisions.push({ label, date: new Date().toISOString(), lines: snapshot(p) }),
        );
    }
    if (cmd === "csv") {
      const rows = ledger(p)
        .entries.filter((e) => e.approved && e.line.scope !== "excluded")
        .map((e, index) => [
          index + 1,
          e.line.trade,
          e.line.name,
          e.purchased,
          e.line.outputUnit,
          [
            e.line.scope,
            e.sheet.label,
            p.revision,
            e.line.detail || "Not listed",
            e.line.notes,
            e.line.basis + " " + e.measured + " " + e.unit,
            e.t.id,
          ].join(" · "),
        ]);
      if (!rows.length) throw Error("Approve at least one quantity first.");
      await download(
        "\ufeff" + csv([["Item #", "Category", "Description", "Quantity", "Unit", "Notes"], ...rows]),
        "Approved quantities.csv",
        "text/csv",
      );
    }
    if (cmd === "final") {
      const data = handoff(p, layout);
      box.inert = true;
      try {
        const bytes = await workbook(data);
        if (p !== app.project) throw Error("Project changed. Check the quantities again.");
        await download(
          bytes,
          "Takeoff.xlsx",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        );
      } finally {
        box.inert = false;
      }
    }
  }
  box.onclick = (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>("button[data-action]");
    if (!btn) return;
    el("estimateError").textContent = "";
    handle(btn.dataset.action!, Number(btn.dataset.index)).catch((error) => {
      el("estimateError").textContent = error.message;
    });
  };
  render();
  box.showModal();
}
