import { describe, expect, it } from "vitest";
import { runDaily } from "../src/index";
import { inappropriateKeyword, isHarmfulTitle } from "../src/rules";
import { isDryRun, requireWriteApproval } from "../src/safety";
import { slice, QUERIES_PER_DAY } from "../src/educator";
import { EDUCATIONAL_QUERIES } from "../src/rules";

type Call = { method: string; url: URL; body?: string };

const SECRETS = {
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "secret",
  GOOGLE_REFRESH_TOKEN: "refresh",
};

function item(id: string, videoId: string, title: string, channel = "UCother") {
  return { id, snippet: { title, description: "", videoOwnerChannelId: channel, resourceId: { videoId } } };
}

/** Fake Google APIs. `extraPages` makes playlist listings page forever. */
function fakeFetch(opts: { extraPages?: boolean; childPlaylist?: string[] } = {}) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body ? String(init.body) : undefined });
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
    if (url.hostname === "oauth2.googleapis.com") return json({ access_token: "tok" });
    const path = url.pathname.replace("/youtube/v3/", "");
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (method === "POST" && path === "videos/rate") return new Response(null, { status: 204 });
    if (method === "POST" && path === "playlistItems") return json({ id: "new" });
    if (path === "playlists") {
      return json({ items: [{ id: "PL1", snippet: { title: "Kids" }, contentDetails: { itemCount: 2 } }] });
    }
    if (path === "playlistItems") {
      const pl = url.searchParams.get("playlistId");
      if (pl === "PL1") {
        return json({
          items: [item("pi1", "v1", "Fun war game"), item("pi2", "v2", "Award ceremony for kids")],
          nextPageToken: opts.extraPages ? "more" : undefined,
        });
      }
      if (pl === "LL") return json({ items: [item("li1", "v3", "Horror night"), item("li2", "v4", "Peppa", "UCddiUEpeqJcYeBxX1IVBKvQ")] });
      if (pl === "CHILD") {
        return json({ items: (opts.childPlaylist ?? []).map((v, i) => item(`c${i}`, v, "x")) });
      }
    }
    if (path === "subscriptions") {
      return json({
        items: [
          { id: "sub1", snippet: { title: "Zombie Gun Club", description: "", resourceId: { channelId: "UCbad" } } },
          { id: "sub2", snippet: { title: "Blippi", description: "", resourceId: { channelId: "UCX6OQ3DkcsbYNE6H8uQQuVA" } } },
        ],
      });
    }
    if (path === "search") {
      const q = url.searchParams.get("q") ?? url.searchParams.get("channelId") ?? "";
      const good = { id: { videoId: `edu-${q.length}` }, snippet: { title: "Counting to 20", channelTitle: "Learn" } };
      const bad = { id: { videoId: `bad-${q.length}` }, snippet: { title: "Spooky monster", channelTitle: "X" } };
      // Trusted-channel searches are not title-filtered in educator.py either.
      return json({ items: url.searchParams.has("channelId") ? [good] : [good, bad] });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { fn, calls };
}

const writes = (calls: Call[]) => calls.filter((c) => c.url.hostname !== "oauth2.googleapis.com" && c.method !== "GET");
const NOW = new Date("2026-12-29T03:00:00Z");

describe("safety (parity with safety.py)", () => {
  it("defaults to preview", () => {
    expect(isDryRun({})).toBe(true);
    expect(isDryRun({ DRY_RUN: "false" })).toBe(false);
    expect(isDryRun({ DRY_RUN: "maybe" })).toBe(true);
  });
  it.each([
    ["true", "I_APPROVE"],
    ["false", ""],
    ["false", "yes"],
  ])("denies live writes with DRY_RUN=%s approval=%s", (flag, approval) => {
    expect(() => requireWriteApproval({ DRY_RUN: flag, YOUTUBE_WRITE_APPROVAL: approval }, false)).toThrow();
  });
  it("allows live writes only with both flags", () => {
    expect(() => requireWriteApproval({ DRY_RUN: "false", YOUTUBE_WRITE_APPROVAL: "I_APPROVE" }, false)).not.toThrow();
  });
});

describe("rules (parity with cleaner.py / educator.py)", () => {
  it("matches whole words only", () => {
    expect(inappropriateKeyword("Fun war game")).toBe("war");
    expect(inappropriateKeyword("Award ceremony")).toBeNull();
    expect(inappropriateKeyword("Codezilla")).toBeNull();
  });
  it("trusts safe channels", () => {
    expect(inappropriateKeyword("Horror", "", "UCddiUEpeqJcYeBxX1IVBKvQ")).toBeNull();
  });
  it("filters educational titles by substring", () => {
    expect(isHarmfulTitle("Spooky monster")).toBe(true);
    expect(isHarmfulTitle("Counting to 20")).toBe(false);
  });
  it("rotates through every query", () => {
    const all = Object.values(EDUCATIONAL_QUERIES).flat();
    const seen = new Set<string>();
    for (let d = 0; d < all.length / QUERIES_PER_DAY; d++) slice(all, QUERIES_PER_DAY, d).forEach((q) => seen.add(q));
    expect(seen.size).toBe(all.length);
  });
});

describe("daily run", () => {
  it("preview makes no YouTube changes", async () => {
    const f = fakeFetch();
    const r = await runDaily({ ...SECRETS, YT_PLAYLIST_ID: "CHILD" }, NOW, f.fn);
    expect(writes(f.calls)).toEqual([]);
    expect(r.mode).toBe("DRY_RUN");
    expect(r.cleaner.playlistItemsRemoved.map((x) => x.videoId)).toEqual(["v1"]);
    expect(r.cleaner.likesRemoved.map((x) => x.videoId)).toEqual(["v3"]);
    expect(r.cleaner.subscriptionsRemoved.map((x) => x.channelId)).toEqual(["UCbad"]);
    expect(r.educator.wouldAdd.length).toBeGreaterThan(0);
    expect(r.educator.wouldAdd.every((v) => v.startsWith("edu-"))).toBe(true);
  });

  it("refuses live mode without approval before calling Google", async () => {
    const f = fakeFetch();
    await expect(runDaily({ ...SECRETS, DRY_RUN: "false" }, NOW, f.fn)).rejects.toThrow(/blocked/);
    expect(f.calls).toEqual([]);
  });

  it("fails without secrets and calls nothing", async () => {
    const f = fakeFetch();
    await expect(runDaily({}, NOW, f.fn)).rejects.toThrow(/GOOGLE_CLIENT_ID/);
    expect(f.calls).toEqual([]);
  });

  it("live mode with approval writes only flagged items and skips videos already in the playlist", async () => {
    const f = fakeFetch({ childPlaylist: ["edu-0"] });
    const r = await runDaily({ ...SECRETS, DRY_RUN: "false", YOUTUBE_WRITE_APPROVAL: "I_APPROVE", YT_PLAYLIST_ID: "CHILD" }, NOW, f.fn);
    const w = writes(f.calls).map((c) => `${c.method} ${c.url.pathname.replace("/youtube/v3/", "")} ${c.url.searchParams.get("id") ?? ""}`.trim());
    expect(w).toContain("DELETE playlistItems pi1");
    expect(w).not.toContain("DELETE playlistItems pi2");
    expect(w).toContain("POST videos/rate v3");
    expect(w).toContain("DELETE subscriptions sub1");
    expect(w).not.toContain("DELETE subscriptions sub2");
    const adds = writes(f.calls).filter((c) => c.method === "POST" && c.url.pathname.endsWith("/playlistItems"));
    expect(adds.length).toBe(r.educator.added.length);
    expect(r.educator.added).not.toContain("edu-0");
    expect(new Set(r.educator.added).size).toBe(r.educator.added.length);
  });

  it("stays under the Free plan's 50 subrequests even when lists never end", async () => {
    const f = fakeFetch({ extraPages: true });
    const r = await runDaily({ ...SECRETS, YT_PLAYLIST_ID: "CHILD" }, NOW, f.fn);
    expect(f.calls.length).toBeLessThanOrEqual(45);
    expect(r.subrequestsUsed).toBe(f.calls.length);
    expect(r.cleaner.incomplete.length).toBeGreaterThan(0);
  });
});
