import type { CategoryId, FeedItem } from '../types.ts';

const SEEN_NOTIFIED_KEY = 'mmr_monitor_notified_ids_v1';

function loadNotifiedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_NOTIFIED_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr.slice(-150) : []);
  } catch {
    return new Set();
  }
}

function saveNotifiedIds(ids: Set<string>): void {
  try {
    localStorage.setItem(SEEN_NOTIFIED_KEY, JSON.stringify(Array.from(ids).slice(-150)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.requestPermission();
}

export function sendBreakingNotification(title: string, body: string, tag = 'mmr-breaking'): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    new Notification(title, {
      body: body.slice(0, 180),
      icon: '/pwa-192x192.png',
      tag,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks incoming articles against enabled breaking categories and fires
 * deduplicated desktop/mobile notifications.
 */
export function notifyBreakingArticles(
  items: FeedItem[],
  enabledCategories: CategoryId[],
  isEnabled: boolean
): number {
  if (!isEnabled || getNotificationPermission() !== 'granted') return 0;
  const seen = loadNotifiedIds();
  let sent = 0;

  for (const item of items) {
    if (sent >= 2) break; // Avoid notification spam per cycle
    if (seen.has(item.id)) continue;
    if (enabledCategories.includes(item.category) && item.severity >= 8) {
      const ok = sendBreakingNotification(
        `Myanmar Alert · ${item.categoryLabel}`,
        `${item.geo?.location ? `[${item.geo.location}] ` : ''}${item.title}`,
        item.id
      );
      if (ok) {
        seen.add(item.id);
        sent += 1;
      }
    }
  }
  if (sent > 0) saveNotifiedIds(seen);
  return sent;
}
