import { mapLimit } from "./async.mjs";
import { unique } from "./format.mjs";

const lower = (value) => String(value ?? "").toLowerCase();

export const normalizeHomepage = (value) => {
  const url = String(value ?? "").trim();
  if (!url) return "";
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
};

const toProject = (repo, reserved) => ({
  name: repo.name,
  description: repo.description ?? "",
  url: repo.html_url,
  homepage: normalizeHomepage(repo.homepage),
  language: repo.language ?? "",
  topics: (repo.topics ?? []).filter((topic) => !reserved.has(lower(topic))).slice(0, 3),
  stars: repo.stargazers_count ?? 0,
  forks: repo.forks_count ?? 0,
  pushedAt: repo.pushed_at ?? "",
});

export const selectProjects = (repos, settings, username) => {
  const exclude = new Set([...settings.exclude, username].map(lower));
  const pin = settings.pin.map(lower);
  const featured = lower(settings.featuredTopic);
  const hidden = lower(settings.excludeTopic);
  const reserved = new Set([featured, hidden]);

  const topicsOf = (repo) => (repo.topics ?? []).map(lower);

  const eligible = repos.filter(
    (repo) =>
      !repo.private &&
      !repo.disabled &&
      (settings.includeForks || !repo.fork) &&
      (settings.includeArchived || !repo.archived) &&
      !exclude.has(lower(repo.name)) &&
      !topicsOf(repo).includes(hidden),
  );

  const rank = (repo) => {
    const index = pin.indexOf(lower(repo.name));
    if (index !== -1) return index;
    return topicsOf(repo).includes(featured) ? pin.length : pin.length + 1;
  };

  eligible.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0) ||
      String(b.pushed_at ?? "").localeCompare(String(a.pushed_at ?? "")),
  );

  return eligible.slice(0, settings.max).map((repo) => toProject(repo, reserved));
};

export const stackOf = (project) => unique([project.language, ...project.topics]).join(" • ");

// A project homepage is only worth linking when the deployment behind it
// still answers. 2xx/3xx keeps the link; 4xx/5xx drops it. A network error
// keeps the link (fail open) so a transient outage never strips a live badge.
// HEAD is tried first because it is cheap; servers that reject HEAD (405/501)
// fall back to GET.
export const checkHomepage = async (url, fetchFn = fetch) => {
  if (!url) return true;
  const probe = (method) =>
    fetchFn(url, { method, redirect: "follow", signal: AbortSignal.timeout(8000) }).then(
      (response) => response.status,
    );
  try {
    const head = await probe("HEAD");
    if (head === 405 || head === 501) {
      const get = await probe("GET");
      return get >= 200 && get < 400;
    }
    return head >= 200 && head < 400;
  } catch {
    try {
      const get = await probe("GET");
      return get >= 200 && get < 400;
    } catch {
      return true;
    }
  }
};

export const verifyHomepages = async (projects, fetchFn = fetch) =>
  mapLimit(projects, 3, async (project) => {
    if (!project.homepage) return project;
    const alive = await checkHomepage(project.homepage, fetchFn);
    return alive ? project : { ...project, homepage: "" };
  });

export const fromFallback = (entries) =>
  entries.map((entry) => ({
    name: entry.name,
    description: entry.description ?? "",
    url: entry.url,
    homepage: normalizeHomepage(entry.homepage),
    language: entry.language ?? "",
    topics: entry.topics ?? [],
    stars: entry.stars ?? 0,
    forks: 0,
    pushedAt: "",
  }));
