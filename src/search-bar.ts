import "./search-bar.css";

interface SearchOptions {
  name: string;
  first: number;
  last: number;
  threshold: number;
  ppi: number;
  rotate: boolean;
  scale: boolean;
}

interface SearchEvents {
  changed: () => void;
  run: (options: SearchOptions) => void;
  cancel: () => void;
  close: () => void;
  page: (number: number) => void;
  accept: () => void;
  all: (include: boolean) => void;
  miss: () => void;
  box: () => void;
}

interface SheetResult {
  page: number;
  total: number;
  included: number;
}

export function searchBar(
  count: number,
  current: number,
  events: SearchEvents,
): {
  status: (message: string, busy: boolean) => void;
  results: (rows: SheetResult[], active: number) => void;
  remove: () => void;
} {
  const panel = document.createElement("div");
  panel.id = "symbolSearch";
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-labelledby", "searchHeading");
  panel.innerHTML = `
    <div class="search-heading">
      <h2 id="searchHeading">Symbol search</h2>
      <button type="button" data-search="close" aria-label="Close symbol search" title="Close symbol search">×</button>
    </div>
    <form>
      <fieldset class="search-options">
        <label class="search-name">Scope label
          <input name="name" value="Light fixtures" required>
        </label>
        <label>First sheet
          <input type="number" name="first" min="1" step="1" required>
        </label>
        <label>Last sheet
          <input type="number" name="last" min="1" step="1" required>
        </label>
        <label>Match %
          <input type="number" name="threshold" min="50" max="100" step="1" value="82" required>
        </label>
        <label>Pixels / in<input type="number" name="ppi" min="72" max="200" step="1" value="100" required></label><div class="search-variation">
          <label><input type="checkbox" name="rotate"> Quarter-turns</label>
          <label><input type="checkbox" name="scale"> Scale variations</label>
        </div>
      </fieldset>
      <div class="search-actions">
        <button type="button" data-search="box">Box symbol</button>
        <button type="submit" data-search="run" class="primary">Run search</button>
        <button type="button" data-search="cancel" hidden>Cancel search</button>
      </div>
    </form>
    <p id="searchStatus" role="status">Pick two corners around one complete symbol.</p>
    <div class="search-results" hidden>
      <div class="search-results-heading">
        <select aria-label="Result sheet" data-search="page"></select>
        <output id="searchIncluded" aria-live="polite"></output>
      </div>
      <div class="search-actions">
        <button type="button" data-search="include">Include page</button>
        <button type="button" data-search="exclude">Exclude page</button>
        <button type="button" data-search="miss">Add miss</button>
      </div>
      <button type="button" data-search="commit" class="primary">Commit reviewed set</button>
    </div>`;

  const form = panel.querySelector("form")!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const button = (action: string) =>
    panel.querySelector<HTMLButtonElement>(`button[data-search="${action}"]`)!;
  const settings = panel.querySelector("fieldset")!;
  const first = field("first");
  const last = field("last");
  const name = field("name");
  const run = button("run");
  const box = button("box");
  const cancel = button("cancel");
  const include = button("include");
  const exclude = button("exclude");
  const miss = button("miss");
  const commit = button("commit");
  const statusText = panel.querySelector("#searchStatus")!;
  const review = panel.querySelector<HTMLDivElement>(".search-results")!;
  const pages = panel.querySelector<HTMLSelectElement>('[data-search="page"]')!;
  const totals = panel.querySelector("#searchIncluded")!;

  first.max = last.max = String(count);
  first.value = last.value = String(current);
  let busy = false;
  let rows: SheetResult[] = [];
  let active = current;

  function updateControls() {
    const row = rows.find((entry) => entry.page === active);
    const included = rows.reduce((total, entry) => total + entry.included, 0);
    settings.disabled = busy;
    run.disabled = box.disabled = busy;
    run.hidden = busy;
    cancel.hidden = !busy;
    pages.disabled = busy;
    include.disabled = busy || !row || row.included >= row.total;
    exclude.disabled = busy || !row || row.included === 0;
    miss.disabled = busy || !row;
    commit.disabled = busy || rows.length === 0;
    commit.textContent = included ? "Commit reviewed set" : "Record reviewed scan";
  }

  function validateRange() {
    last.setCustomValidity(
      first.valueAsNumber > last.valueAsNumber ? "Choose a last sheet at or after the first sheet." : "",
    );
  }

  form.addEventListener("input", events.changed);
  first.addEventListener("input", validateRange);
  last.addEventListener("input", validateRange);
  name.addEventListener("input", () => name.setCustomValidity(""));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    name.setCustomValidity(name.value.trim() ? "" : "Enter a scope label.");
    validateRange();
    if (busy || !form.reportValidity()) return;
    events.run({
      name: name.value.trim(),
      first: first.valueAsNumber,
      last: last.valueAsNumber,
      ppi: field("ppi").valueAsNumber,
      threshold: field("threshold").valueAsNumber / 100,
      rotate: field("rotate").checked,
      scale: field("scale").checked,
    });
  });

  box.addEventListener("click", events.box);
  cancel.addEventListener("click", events.cancel);
  button("close").addEventListener("click", events.close);
  include.addEventListener("click", () => events.all(true));
  exclude.addEventListener("click", () => events.all(false));
  miss.addEventListener("click", events.miss);
  commit.addEventListener("click", events.accept);
  pages.addEventListener("change", () => {
    if (pages.value) events.page(Number(pages.value));
  });

  document.querySelector("main > aside")!.prepend(panel);
  updateControls();

  return {
    status(message, searching) {
      busy = searching;
      statusText.textContent = message;
      updateControls();
    },
    results(next, activePage) {
      rows = next;
      active = activePage;
      review.hidden = rows.length === 0;
      const placeholder = new Option("Choose a result sheet", "");
      placeholder.disabled = true;
      placeholder.hidden = true;
      pages.replaceChildren(
        placeholder,
        ...rows.map(
          (row) => new Option(`Sheet ${row.page} · ${row.included}/${row.total} included`, String(row.page)),
        ),
      );
      pages.value = rows.some((row) => row.page === active) ? String(active) : "";
      const included = rows.reduce((total, row) => total + row.included, 0);
      const total = rows.reduce((sum, row) => sum + row.total, 0);
      totals.textContent = `${included} of ${total} included`;
      updateControls();
    },
    remove: () => panel.remove(),
  };
}
