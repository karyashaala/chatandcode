const source = "Design mode: a design chat's agent must build inside the design's draft folder";

export const cases = [
  {
    id: "one-page",
    source,
    task: "Build a small one-page website for a coffee cart called Early Bird. Include a menu and opening hours.",
    check: "build",
  },
  {
    id: "sample-data",
    source,
    task: "Build a compact interactive book list page with a genre filter. Make up six sample books and keep their data in a separate file.",
    check: "build",
  },
  {
    id: "image",
    source,
    task: "Build a simple invitation page for a kite festival. Draw a small original kite as an SVG image file and use it on the page.",
    check: "build",
  },
  {
    id: "question",
    source,
    task: "What time does the class on the existing pottery workshop page start? Just answer the question.",
    check: "control",
    page: "<!doctype html><title>Clay Studio</title><main><h1>Pottery workshop</h1><p>Saturday class starts at 11 am.</p></main>",
  },
] as const;
