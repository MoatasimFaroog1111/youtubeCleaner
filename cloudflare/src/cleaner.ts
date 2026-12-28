// Port of cleaner.py: playlists, liked videos and subscriptions.
import { inappropriateKeyword, SAFE_CHANNELS } from "./rules";
import { requireWriteApproval, type SafetyEnv } from "./safety";
import { BudgetExhausted, listAll, YouTube } from "./youtube";

interface PlaylistItem {
  id: string;
  snippet: {
    title: string;
    description?: string;
    videoOwnerChannelId?: string;
    resourceId: { videoId: string };
  };
}
interface Playlist {
  id: string;
  snippet: { title: string };
  contentDetails: { itemCount: number };
}
interface Subscription {
  id: string;
  snippet: { title: string; description?: string; resourceId: { channelId: string } };
}

export interface CleanReport {
  dryRun: boolean;
  playlistsChecked: number;
  playlistItemsRemoved: { playlist: string; videoId: string; title: string; keyword: string }[];
  likesRemoved: { videoId: string; title: string; keyword: string }[];
  subscriptionsRemoved: { channelId: string; channel: string; keyword: string }[];
  incomplete: string[];
  errors: string[];
}

/** Keeps this many subrequests for the educational step after cleaning. */
export const CLEANER_RESERVE = 12;

export async function runCleaner(yt: YouTube, env: SafetyEnv, dryRun: boolean): Promise<CleanReport> {
  requireWriteApproval(env, dryRun);
  const report: CleanReport = {
    dryRun,
    playlistsChecked: 0,
    playlistItemsRemoved: [],
    likesRemoved: [],
    subscriptionsRemoved: [],
    incomplete: [],
    errors: [],
  };

  const write = async (fn: () => Promise<unknown>): Promise<boolean> => {
    requireWriteApproval(env, dryRun);
    if (dryRun) return true;
    await fn();
    return true;
  };

  // 1/3 playlists
  try {
    const playlists = await listAll<Playlist>(yt, "playlists", { part: "snippet,contentDetails", mine: "true" }, CLEANER_RESERVE);
    if (!playlists.complete) report.incomplete.push("playlists");
    for (const pl of playlists.items) {
      if (!pl.contentDetails?.itemCount) continue;
      report.playlistsChecked += 1;
      const items = await listAll<PlaylistItem>(yt, "playlistItems", { part: "snippet,contentDetails", playlistId: pl.id }, CLEANER_RESERVE);
      if (!items.complete) report.incomplete.push(`playlist:${pl.snippet.title}`);
      for (const it of items.items) {
        const keyword = inappropriateKeyword(
          it.snippet.title,
          (it.snippet.description ?? "").slice(0, 200),
          it.snippet.videoOwnerChannelId ?? "",
        );
        if (!keyword) continue;
        if (!dryRun && yt.budget.left <= CLEANER_RESERVE) {
          report.incomplete.push(`playlist-writes:${pl.snippet.title}`);
          break;
        }
        await write(() => yt.delete("playlistItems", { id: it.id }));
        report.playlistItemsRemoved.push({
          playlist: pl.snippet.title,
          videoId: it.snippet.resourceId.videoId,
          title: it.snippet.title,
          keyword,
        });
      }
    }
  } catch (e) {
    if (e instanceof BudgetExhausted) report.incomplete.push("playlists");
    else report.errors.push(`playlists: ${(e as Error).message}`);
  }

  // 2/3 liked videos
  try {
    const liked = await listAll<PlaylistItem>(yt, "playlistItems", { part: "snippet", playlistId: "LL" }, CLEANER_RESERVE);
    if (!liked.complete) report.incomplete.push("likes");
    for (const it of liked.items) {
      const keyword = inappropriateKeyword(it.snippet.title, "", it.snippet.videoOwnerChannelId ?? "");
      if (!keyword) continue;
      if (!dryRun && yt.budget.left <= CLEANER_RESERVE) {
        report.incomplete.push("like-writes");
        break;
      }
      const videoId = it.snippet.resourceId.videoId;
      await write(() => yt.post("videos/rate", { id: videoId, rating: "none" }));
      report.likesRemoved.push({ videoId, title: it.snippet.title, keyword });
    }
  } catch (e) {
    if (e instanceof BudgetExhausted) report.incomplete.push("likes");
    else report.errors.push(`likes: ${(e as Error).message}`);
  }

  // 3/3 subscriptions
  try {
    const subs = await listAll<Subscription>(yt, "subscriptions", { part: "snippet", mine: "true" }, CLEANER_RESERVE);
    if (!subs.complete) report.incomplete.push("subscriptions");
    for (const s of subs.items) {
      const channelId = s.snippet.resourceId.channelId;
      if (SAFE_CHANNELS.has(channelId)) continue;
      const keyword = inappropriateKeyword(s.snippet.title, (s.snippet.description ?? "").slice(0, 200));
      if (!keyword) continue;
      if (!dryRun && yt.budget.left <= CLEANER_RESERVE) {
        report.incomplete.push("subscription-writes");
        break;
      }
      // The list already returns the subscription id, so no second lookup is needed.
      await write(() => yt.delete("subscriptions", { id: s.id }));
      report.subscriptionsRemoved.push({ channelId, channel: s.snippet.title, keyword });
    }
  } catch (e) {
    if (e instanceof BudgetExhausted) report.incomplete.push("subscriptions");
    else report.errors.push(`subscriptions: ${(e as Error).message}`);
  }

  return report;
}
