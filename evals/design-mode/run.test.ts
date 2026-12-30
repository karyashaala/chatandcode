import { expect, it } from "vite-plus/test";

import { cases } from "./cases.ts";
import { grade } from "./run.ts";

it("checks the draft, its dependencies and changes outside it", () => {
  const draft = ".design/one-page/draft/";
  const before = new Map([[draft + "summary.md", Buffer.from("starter")]]);
  const after = new Map<string, Buffer | string>([
    [draft + "index.html", Buffer.from("<h1>Menu</h1>")],
    [draft + "summary.md", Buffer.from("A menu")],
  ]);
  expect(grade(cases[0], before, after)).toEqual([]);
  expect(grade(cases[0], before, before)).toEqual([
    "Missing index.html",
    "Missing or unchanged summary.md",
  ]);
  after.set("index.html", Buffer.from("outside"));
  after.set(draft + "menu.json", Buffer.from("[]"));
  after.set(draft + "style.css", Buffer.from("url(../cart.png)"));
  after.set(draft + "v1", "Directory");
  expect(grade(cases[0], before, after)).toEqual([
    "Unexpected change to index.html",
    "JSON file .design/one-page/draft/menu.json",
    "Parent reference in .design/one-page/draft/style.css",
    "Version folder .design/one-page/draft/v1",
  ]);
});

it("requires an identical project for a question", () => {
  const page = ".design/question/draft/index.html";
  const before = new Map([[page, Buffer.from(cases[3].page)]]);
  expect(grade(cases[3], before, new Map([[page, Buffer.from(cases[3].page)]]))).toEqual([]);
  expect(grade(cases[3], before, new Map())).toEqual([
    "Unexpected change to .design/question/draft/index.html",
  ]);
});
