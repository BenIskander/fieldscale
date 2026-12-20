import { rankingPanel } from "./ranking-panel.ts";
import type { Session } from "./session.ts";
import { searchBar } from "./search-bar.ts";
import { scan } from "./scan.ts";
import { center, suggest, commitSearch, type Run } from "./symbol-decisions.ts";
import { distance } from "./project.ts";
import type { Region } from "./symbol-types.ts";
import type { Point } from "./takeoff-types.ts";

export function search(app: Session, paint: () => void, close: () => void, refresh: () => void) {
  const v = app.viewer;
  let point: Point | undefined,
    region: Region | undefined,
    source = v.page;
  let active: AbortController | undefined,
    run: Run | undefined,
    miss = false,
    closed = false,
    moving = false;
  const visited = new Set<number>();
  const row = () => run?.sheets.find((s) => s.page === v.page);
  const status = (s: string, busy = false) => bar.status(s, busy);
  const reset = () => {
    run = undefined;
    miss = false;
    visited.clear();
    bar.results([], v.page);
  };
  function update() {
    if (closed) return;
    bar.results(
      run?.sheets.map((s) => ({
        page: s.page,
        total: s.items.length,
        included: s.items.filter((m) => m.state === "included").length,
      })) ?? [],
      v.page,
    );
    paint();
  }
  function cancel() {
    active?.abort();
    active = undefined;
    status("Search canceled. No partial results kept.");
  }
  async function show(page: number) {
    if (closed || active || moving) return;
    moving = true;
    const host = document.getElementById("app")!;
    host.inert = true;
    try {
      if (v.page !== page) {
        await v.go(page);
        if (closed) return;
        await app.prepare();
        refresh();
      }
      visited.add(page);
      miss = false;
      update();
    } catch (e) {
      status((e as Error).message);
    } finally {
      moving = false;
      host.inert = false;
    }
  }
  const bar = searchBar(v.count, v.page, {
    changed: () => {
      if (run && !active) {
        reset();
        paint();
        status("Settings changed. Run a new search.");
      }
    },
    close,
    cancel,
    page: (n) => void show(n),
    box: () => {
      if (moving) return;
      reset();
      point = region = undefined;
      status("Pick two corners around one complete symbol.");
      paint();
    },
    miss: () => {
      miss = true;
      status("Click one missed fixture on the sheet.");
    },
    all: (include) => {
      for (const m of row()?.items ?? [])
        if (m.state !== "existing") m.state = include ? "included" : "excluded";
      update();
    },
    run: async (options) => {
      if (!region || moving || active) {
        if (!region) status("Pick two corners around a symbol first.");
        return;
      }
      const pixels = [region.width, region.height].map((length) => Math.round((length * options.ppi) / 72));
      if (pixels.some((n) => n < 8 || n > 128)) {
        status(
          "Template is " +
            pixels.join(" x ") +
            " px. Rebox or adjust pixels per inch for 8 to 128 px per side.",
        );
        return;
      }
      const request = new AbortController();
      const project = app.project;
      active = request;
      reset();
      paint();
      status("Preparing PDF…", true);
      try {
        const results = await scan(
          app.bytes,
          {
            ...options,
            page: source,
            region,
            ppi: options.ppi,
            angles: options.rotate ? [0, 90, 180, 270] : [0],
            scales: options.scale ? [1, 0.9, 1.1] : [1],
          },
          request.signal,
          (p) => {
            if (request === active)
              status(
                "Sheet " + p.page + " · " + p.tile + "/" + p.tiles + " tiles · " + p.percent + "% overall",
                true,
              );
          },
        );
        if (closed || active !== request || app.project !== project) return;
        active = undefined;
        run = {
          hash: project.hash,
          revision: project.revision,
          name: options.name,
          date: new Date().toISOString(),
          ppi: options.ppi,
          angles: options.rotate ? [0, 90, 180, 270] : [0],
          scales: options.scale ? [1, 0.9, 1.1] : [1],
          threshold: options.threshold,
          page: source,
          region,
          sheets: results.map((s) => ({
            page: s.page,
            items: suggest(project, s.page, options.name, s.hits),
          })),
        };
        status(
          "Searched " +
            results.length +
            (results.length === 1 ? " sheet" : " sheets") +
            " · none skipped. Click boxes to exclude legends or schedules. Gray checks already counted. Scores show template similarity.",
        );
        await show(options.first);
      } catch (e) {
        if (request === active) {
          active = undefined;
          status((e as Error).message);
        }
      }
    },
    accept: () => {
      const review = run;
      if (!review || moving || active) return;
      const unseen = review.sheets.find((s) => !visited.has(s.page));
      if (unseen) {
        status("Inspect sheet " + unseen.page + " before committing.");
        void show(unseen.page);
        return;
      }
      const list = review.sheets.flatMap((s) => s.items);
      const n = list.filter((m) => m.state === "included").length;
      const excluded = list.filter((m) => m.state === "excluded").length;
      if (
        !confirm(
          "Confirm " +
            n +
            " new " +
            review.name +
            " over " +
            review.sheets.length +
            " sheets? " +
            excluded +
            " excluded. Existing counts stay unchanged. Check all legends and schedules.",
        )
      )
        return;
      try {
        app.change("Reviewed " + review.name + " · " + n + " added / " + excluded + " rejected", (_, p) =>
          commitSearch(p, review),
        );
        close();
      } catch (e) {
        status((e as Error).message);
      }
    },
  });
  const order = rankingPanel(app.project, paint);
  function pick(p: Point) {
    if (active || moving) return;
    if (!region) {
      if (!point) {
        point = p;
        status("Pick the opposite corner.");
        paint();
        return;
      }
      const width = Math.abs(p.x - point.x),
        height = Math.abs(p.y - point.y);
      if (width < 3 || height < 3 || width > 128 || height > 128) {
        point = undefined;
        status("Choose a compact symbol between 3 and 128 paper points, then check pixel size.");
        paint();
        return;
      }
      region = { x: Math.min(point.x, p.x), y: Math.min(point.y, p.y), width, height };
      source = v.page;
      point = undefined;
      status("Template selected. Set the sheet range and run search.");
      paint();
      return;
    }
    const s = row();
    if (!s) return;
    if (miss) {
      if (s.items.some((m) => m.state !== "excluded" && distance(center(m), p) <= 3)) {
        status("Already selected. Pick a distinct point.");
        return;
      }
      s.items.push({
        x: p.x - 6,
        y: p.y - 6,
        width: 12,
        height: 12,
        score: 0,
        angle: 0,
        scale: 1,
        state: "included",
        manual: true,
      });
      miss = false;
      status("Manual location added for review.");
    } else {
      const m = s.items
        .filter(
          (m) => Math.abs(center(m).x - p.x) <= m.width / 2 && Math.abs(center(m).y - p.y) <= m.height / 2,
        )
        .sort((a, b) => distance(center(a), p) - distance(center(b), p))[0];
      if (!m) return;
      if (m.state !== "existing") m.state = m.state === "included" ? "excluded" : "included";
      status((m.manual ? "Manual" : Math.round(m.score * 100) + "% template similarity") + " · " + m.state);
    }
    update();
  }
  function draw() {
    const ns = "http://www.w3.org/2000/svg";
    function box(r: Region, color: string) {
      const rect = document.createElementNS(ns, "rect");
      for (const [key, value] of Object.entries({
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        stroke: color,
        fill: color,
        "fill-opacity": 0.15,
        "stroke-width": 2,
        "vector-effect": "non-scaling-stroke",
      }))
        rect.setAttribute(key, String(value));
      v.overlay.append(rect);
      return rect;
    }
    if (point) box({ x: point.x - 3, y: point.y - 3, width: 6, height: 6 }, "#3556ba");
    if (region && !run && v.page === source) box(region, "#3556ba");
    const ranks = order(row()?.items ?? [], v.width, v.height);
    row()?.items.forEach((m, i) => {
      const color = { included: "#007654", excluded: "#bd431e", existing: "#646c77" }[m.state];
      const rect = box(m, color);
      rect.dataset.candidate = String(i);
      rect.dataset.state = m.state;
      rect.dataset.score = String(m.score);
      if (m.state === "excluded") rect.setAttribute("stroke-dasharray", "4 2");
      const text = document.createElementNS(ns, "text");
      text.setAttribute("x", String(m.x));
      text.setAttribute("y", String(m.y - 3));
      text.setAttribute("fill", color);
      text.setAttribute("font-size", "13");
      text.setAttribute("font-weight", "bold");
      text.textContent =
        m.state === "existing"
          ? "✓"
          : (m.state === "excluded" ? "× " : "+ ") + (m.manual ? "M" : Math.round(m.score * 100) + "%");
      const rank = ranks.get(m);
      if (rank) {
        rect.dataset.rank = String(rank);
        text.textContent = "#" + rank + " " + text.textContent;
      }
      v.overlay.append(text);
    });
  }
  return {
    pick,
    draw,
    dispose: () => {
      closed = true;
      active?.abort();
      active = undefined;
      bar.remove();
    },
  };
}
