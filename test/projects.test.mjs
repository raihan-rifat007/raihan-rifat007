import assert from "node:assert/strict";
import test from "node:test";
import { checkHomepage, normalizeHomepage, selectProjects, stackOf, verifyHomepages } from "../scripts/lib/projects.mjs";
import { repo } from "./helpers.mjs";

const settings = {
  max: 4,
  pin: ["alpha", "beta"],
  exclude: ["ignored"],
  featuredTopic: "featured",
  excludeTopic: "no-showcase",
  includeForks: false,
  includeArchived: false,
};

test("selectProjects filters forks, archived, private, excluded and hidden repositories", () => {
  const repos = [
    repo("kept"),
    repo("forked", { fork: true }),
    repo("old", { archived: true }),
    repo("secret", { private: true }),
    repo("ignored"),
    repo("hidden", { topics: ["no-showcase"] }),
    repo("raihan-rifat007"),
  ];
  const names = selectProjects(repos, settings, "raihan-rifat007").map((project) => project.name);
  assert.deepEqual(names, ["kept"]);
});

test("selectProjects orders pinned first, then featured topic, then stars", () => {
  const repos = [
    repo("popular", { stargazers_count: 99 }),
    repo("beta"),
    repo("starred", { stargazers_count: 5, topics: ["featured"] }),
    repo("alpha"),
  ];
  const names = selectProjects(repos, settings, "x").map((project) => project.name);
  assert.deepEqual(names, ["alpha", "beta", "starred", "popular"]);
});

test("selectProjects respects max and breaks ties by recency", () => {
  const repos = [
    repo("a", { pushed_at: "2026-01-01T00:00:00Z" }),
    repo("b", { pushed_at: "2026-03-01T00:00:00Z" }),
    repo("c", { pushed_at: "2026-02-01T00:00:00Z" }),
  ];
  const names = selectProjects(repos, { ...settings, pin: [], max: 2 }, "x").map((project) => project.name);
  assert.deepEqual(names, ["b", "c"]);
});

test("selectProjects can include forks and archived when enabled", () => {
  const repos = [repo("forked", { fork: true }), repo("old", { archived: true })];
  const result = selectProjects(repos, { ...settings, includeForks: true, includeArchived: true }, "x");
  assert.equal(result.length, 2);
});

test("selectProjects hides reserved topics from the stack", () => {
  const [project] = selectProjects([repo("tagged", { topics: ["featured", "react", "vite", "x", "y"] })], settings, "z");
  assert.deepEqual(project.topics, ["react", "vite", "x"]);
  assert.equal(stackOf(project), "JavaScript • react • vite • x");
});

test("normalizeHomepage adds a protocol and ignores blanks", () => {
  assert.equal(normalizeHomepage("example.com"), "https://example.com");
  assert.equal(normalizeHomepage("http://a.dev"), "http://a.dev");
  assert.equal(normalizeHomepage("  "), "");
  assert.equal(normalizeHomepage(null), "");
});

test("checkHomepage keeps 2xx/3xx, drops 4xx/5xx, and fails open on network errors", async () => {
  const stub = (status) => async () => ({ status });
  assert.equal(await checkHomepage("https://ok.dev", stub(200)), true);
  assert.equal(await checkHomepage("https://moved.dev", stub(301)), true);
  assert.equal(await checkHomepage("https://gone.dev", stub(404)), false);
  assert.equal(await checkHomepage("https://down.dev", stub(500)), false);
  assert.equal(await checkHomepage("https://flaky.dev", async () => { throw new Error("ECONNRESET"); }), true);
});

test("checkHomepage falls back to GET when HEAD is rejected", async () => {
  const fetchFn = async (_url, { method }) => ({ status: method === "HEAD" ? 405 : 200 });
  assert.equal(await checkHomepage("https://no-head.dev", fetchFn), true);
});

test("verifyHomepages drops the homepage of dead deployments only", async () => {
  const fetchFn = async (url) => ({ status: url.includes("dead") ? 404 : 200 });
  const projects = [
    { name: "live", homepage: "https://live.dev" },
    { name: "dead", homepage: "https://dead.dev" },
    { name: "nolink", homepage: "" },
  ];
  const [live, dead, nolink] = await verifyHomepages(projects, fetchFn);
  assert.equal(live.homepage, "https://live.dev");
  assert.equal(dead.homepage, "");
  assert.equal(nolink.homepage, "");
});
