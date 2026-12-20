import { features, rank, train, valid, type Model } from "./learning.ts";
import type { Project } from "./project.ts";
import type { Candidate } from "./symbol-decisions.ts";
const key = "fieldscale.rank.v1";
export function rankingPanel(p: Project, paint: () => void) {
  const ui = document.createElement("details");
  ui.id = "learning";
  ui.innerHTML = `<summary>Local learning · experimental</summary>
 <small>Ranks boxes for review only. Synthetic testing missed real matches. Template similarity remains the default.</small>
 <p id="modelState" role="status"></p>
 <label><input type="checkbox" id="useRank"> Show review order</label>
 <small>Train replaces the local model from this project's reviewed scope label. Saves the scope label, class averages, counts and PDF fingerprint in this browser. Reset removes the model. Review history stays in the project.</small>
 <div class="actions"><button data-learn="train">Train locally</button><button data-learn="reset">Reset</button></div>`;
  const search = document.getElementById("symbolSearch")!;
  const name = () => search.querySelector<HTMLInputElement>("[name=name]")!.value.trim().toLowerCase();
  search.append(ui);
  const state = ui.querySelector<HTMLElement>("#modelState")!;
  const use = ui.querySelector<HTMLInputElement>("#useRank")!;
  let model: (Model & { scope: string }) | undefined;
  function load() {
    model = undefined;
    use.checked = false;
    try {
      const raw = localStorage.getItem(key);
      const stored = JSON.parse(raw ?? "null");
      if (valid(stored) && "scope" in stored && typeof stored.scope === "string") {
        model = { ...stored, scope: stored.scope };
        state.textContent =
          "Model v1 · " +
          model.scope +
          " · " +
          model.counts.include +
          " included / " +
          model.counts.exclude +
          " rejected";
      } else
        state.textContent = raw
          ? "Incompatible model. Using template similarity."
          : "No model. Using template similarity.";
    } catch {
      state.textContent = "Model unavailable. Using template similarity.";
    }
    use.disabled = !model;
  }
  load();
  use.onchange = () => {
    if (model && model.scope !== name()) {
      state.textContent = "Choose scope " + model.scope + " to rank.";
      use.checked = false;
    }
    paint();
  };
  ui.querySelector<HTMLButtonElement>("[data-learn=train]")!.onclick = () => {
    try {
      const scope = name();
      // Keep the latest explicit choice at each position and skip unreviewed/manual evidence.
      const data = new Map<string, { x: number[]; include: boolean; source: string }>();
      for (const run of p.searches ?? []) {
        if (run.name.trim().toLowerCase() !== scope || run.revision !== p.revision) continue;
        for (const row of run.sheets) {
          const s = p.sheets[row.page];
          for (const m of row.items) {
            if (m.manual || m.state === "existing") continue;
            data.set(JSON.stringify([row.page, m.x, m.y, m.width, m.height]), {
              x: features(m, s.width, s.height),
              include: m.state === "included",
              source: p.hash,
            });
          }
        }
      }
      const trained = train([...data.values()]);
      localStorage.setItem(key, JSON.stringify({ ...trained, scope }));
      load();
      paint();
    } catch (e) {
      state.textContent = "Model unchanged. " + (e as Error).message;
    }
  };
  ui.querySelector<HTMLButtonElement>("[data-learn=reset]")!.onclick = () => {
    try {
      localStorage.removeItem(key);
      load();
      paint();
    } catch {
      state.textContent = "Reset failed. Check browser storage.";
    }
  };
  return (items: Candidate[], width: number, height: number) => {
    const ranks = new Map<Candidate, number>();
    if (!model || !use.checked || model.scope !== name()) return ranks;
    try {
      const scores = items
        .filter((m) => !m.manual)
        .map((m) => ({ m, score: rank(model!, features(m, width, height)) }));
      scores
        .sort((a, b) => b.score - a.score)
        .forEach(({ m }, i) => {
          ranks.set(m, i + 1);
        });
    } catch {
      use.checked = false;
      state.textContent = "Ranking unavailable. Using template similarity.";
    }
    return ranks;
  };
}
