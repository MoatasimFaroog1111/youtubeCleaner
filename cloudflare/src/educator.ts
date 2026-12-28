// Port of educator.py. Searches cost 100 quota units and one subrequest
// each, so each day runs a rotating slice of the queries and channels
// instead of all 24 queries and 4 channels at once.
import { EDUCATIONAL_QUERIES, isHarmfulTitle, TRUSTED_EDUCATIONAL_CHANNELS } from "./rules";
import { requireWriteApproval, type SafetyEnv } from "./safety";
import { BudgetExhausted, listAll, YouTube } from "./youtube";

export const QUERIES_PER_DAY = 6;
export const CHANNELS_PER_DAY = 2;

interface SearchResult {
  id: { videoId: string };
  snippet: { title: string; channelTitle: string };
}

export interface Video {
  videoId: string;
  title: string;
  channel: string;
  url: string;
}

export interface EduReport {
  dryRun: boolean;
  queries: string[];
  channels: string[];
  found: Video[];
  skippedHarmful: string[];
  wouldAdd: string[];
  added: string[];
  alreadyInPlaylist: string[];
  incomplete: string[];
  errors: string[];
}

/** Picks today's slice, wrapping around so every item runs in turn. */
export function slice<T>(items: T[], count: number, day: number): T[] {
  if (items.length === 0) return [];
  const start = (day * count) % items.length;
  return Array.from({ length: Math.min(count, items.length) }, (_, i) => items[(start + i) % items.length]);
}

export function dayNumber(date: Date): number {
  return Math.floor(date.getTime() / 86_400_000);
}

function toVideo(r: SearchResult): Video {
  return {
    videoId: r.id.videoId,
    title: r.snippet.title,
    channel: r.snippet.channelTitle,
    url: `https://youtu.be/${r.id.videoId}`,
  };
}

export async function runEducator(
  yt: YouTube,
  env: SafetyEnv & { YT_PLAYLIST_ID?: string },
  dryRun: boolean,
  now: Date,
): Promise<EduReport> {
  requireWriteApproval(env, dryRun);
  const day = dayNumber(now);
  const allQueries = Object.values(EDUCATIONAL_QUERIES).flat();
  const queries = slice(allQueries, QUERIES_PER_DAY, day);
  const channels = slice(Object.keys(TRUSTED_EDUCATIONAL_CHANNELS).slice(0, 4), CHANNELS_PER_DAY, day);
  const report: EduReport = {
    dryRun,
    queries,
    channels: channels.map((c) => TRUSTED_EDUCATIONAL_CHANNELS[c]),
    found: [],
    skippedHarmful: [],
    wouldAdd: [],
    added: [],
    alreadyInPlaylist: [],
    incomplete: [],
    errors: [],
  };

  const playlistId = (env.YT_PLAYLIST_ID ?? "").trim();
  const canAdd = playlistId !== "" && playlistId !== "YOUR_CHILD_PLAYLIST_ID";

  try {
    for (const q of queries) {
      const res = await yt.get<{ items?: SearchResult[] }>("search", {
        part: "snippet",
        q,
        type: "video",
        safeSearch: "strict",
        videoEmbeddable: "true",
        videoDuration: "medium",
        maxResults: "2",
        order: "relevance",
        videoCaption: "closedCaption",
      });
      for (const r of res.items ?? []) {
        if (isHarmfulTitle(r.snippet.title)) {
          report.skippedHarmful.push(r.snippet.title);
          continue;
        }
        report.found.push(toVideo(r));
      }
    }
    for (const channelId of channels) {
      const res = await yt.get<{ items?: SearchResult[] }>("search", {
        part: "snippet",
        channelId,
        type: "video",
        order: "date",
        maxResults: "2",
        safeSearch: "strict",
      });
      for (const r of res.items ?? []) {
        if (r.id?.videoId) report.found.push(toVideo(r));
      }
    }
  } catch (e) {
    if (e instanceof BudgetExhausted) report.incomplete.push("search");
    else report.errors.push(`search: ${(e as Error).message}`);
  }

  // Unique videos found today, in order.
  const seen = new Set<string>();
  const candidates = report.found.filter((v) => (seen.has(v.videoId) ? false : (seen.add(v.videoId), true)));

  if (!canAdd) return report;
  if (dryRun) {
    report.wouldAdd = candidates.map((v) => v.videoId);
    return report;
  }

  // Live: skip what the child playlist already holds. This replaces the
  // JSON history file that educator.py kept on disk.
  try {
    const existing = await listAll<{ snippet: { resourceId: { videoId: string } } }>(
      yt,
      "playlistItems",
      { part: "snippet", playlistId },
      0,
    );
    if (!existing.complete) {
      report.incomplete.push("child-playlist-read");
      return report;
    }
    const inPlaylist = new Set(existing.items.map((i) => i.snippet.resourceId.videoId));
    for (const v of candidates) {
      if (inPlaylist.has(v.videoId)) {
        report.alreadyInPlaylist.push(v.videoId);
        continue;
      }
      requireWriteApproval(env, dryRun);
      await yt.post(
        "playlistItems",
        { part: "snippet" },
        { snippet: { playlistId, resourceId: { kind: "youtube#video", videoId: v.videoId } } },
      );
      report.added.push(v.videoId);
      inPlaylist.add(v.videoId);
    }
  } catch (e) {
    if (e instanceof BudgetExhausted) report.incomplete.push("child-playlist-writes");
    else report.errors.push(`add: ${(e as Error).message}`);
  }
  return report;
}
